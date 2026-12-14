'use strict';
/**
 * OpenCode CLI làm backend CLI thứ ba (ngang Codex/agy): profile tách bằng XDG_*, profile "default" = cấu hình sẵn có,
 * `opencode run --standalone --format json --auto`, model provider/model#variant, tiếp nối bằng -s, hạn mức/usage,
 * đăng nhập bằng cửa sổ console, tự đảo profile khi chạm hạn mức. CLI giả (spawn giả / http cục bộ), không gọi mạng.
 */
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { EventEmitter } = require('node:events');
const { CliProfileStore, envFor, isSystemOpencode } = require('../desktop/cli-profiles.cjs');
const cliLib = require('../desktop/cli-runner.cjs');

let cleanup = [];
afterEach(() => { for (const p of cleanup) fs.rmSync(p, { recursive: true, force: true }); cleanup = []; });
const tmp = prefix => { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); cleanup.push(d); return d; };

/* ---------- profile ---------- */
test('opencode profiles: "default" uses the existing OpenCode setup, ~/.opencode-* folders are loaded, ~/.opencode is not created', () => {
  const home = tmp('gps-oc-home-');
  fs.mkdirSync(path.join(home, '.opencode-zen'));
  fs.mkdirSync(path.join(home, '.opencode-Bad Name'));
  const store = new CliProfileStore(path.join(home, 'ud', 'cli.json'), { home });
  const oc = store.list().filter(p => p.kind === 'opencode');
  assert.deepEqual(oc.map(p => p.name), ['default', 'zen']);
  assert.equal(fs.existsSync(path.join(home, '.opencode')), false, 'the default profile does not create a folder');
  const def = oc[0];
  assert.equal(def.system, true);
  assert.equal(def.kindLabel, 'OpenCode CLI');
  assert.equal(def.home, path.join(home, '.local', 'share', 'opencode'), 'shows the real OpenCode data folder');
  assert.equal(def.loggedIn, false);
  // v1 lưu auth.json: chỉ kiểm tra có tồn tại
  fs.mkdirSync(path.join(home, '.local', 'share', 'opencode'), { recursive: true });
  fs.writeFileSync(path.join(home, '.local', 'share', 'opencode', 'auth.json'), '{"secret":"x"}');
  assert.equal(store.describe(store.get('opencode:default')).loggedIn, true);
  // v2 (opencode.db): trạng thái từ `auth list` do CliService ghi vào, chỉ giữ tên integration
  store.setAuth('opencode:zen', { loggedIn: true, accounts: ['Google AI Ultra plan', 'x\u0007y'] });
  const zen = store.describe(store.get('opencode:zen'));
  assert.equal(zen.loggedIn, true);
  assert.deepEqual(zen.accounts, ['Google AI Ultra plan', 'xy']);
  assert.equal(zen.home, path.join(home, '.opencode-zen'));
  const added = store.add('opencode', 'Work');
  assert.equal(added.id, 'opencode:work');
  assert.ok(fs.statSync(path.join(home, '.opencode-work', '.local', 'share')).isDirectory());
  assert.throws(() => store.add('opencode', 'default'), /Đã có/);
});

test('opencode profiles: an older list (codex/agy only) gains opencode "default" once; removing it sticks', () => {
  const home = tmp('gps-oc-home-');
  const file = path.join(home, 'ud', 'cli.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ version: 1, profiles: [{ kind: 'codex', name: 'main', home: path.join(home, '.codex-main') }] }));
  const store = new CliProfileStore(file, { home });
  assert.deepEqual(store.list().map(p => p.id), ['codex:main', 'opencode:default']);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).seeded, ['codex', 'agy', 'opencode']);
  store.remove('opencode:default');
  assert.deepEqual(new CliProfileStore(file, { home }).list().map(p => p.id), ['codex:main'], 'not re-added after the user removed it');
});

test('envFor opencode: own profile → XDG folders inside it; "default" leaves the environment untouched', () => {
  const h = path.join('h', '.opencode-zen');
  const e = envFor({ kind: 'opencode', home: h }, { PATH: 'p', HOME: 'real' });
  assert.equal(e.XDG_DATA_HOME, path.join(h, '.local', 'share'));
  assert.equal(e.XDG_CONFIG_HOME, path.join(h, '.config'));
  assert.equal(e.XDG_STATE_HOME, path.join(h, '.local', 'state'));
  assert.equal(e.XDG_CACHE_HOME, path.join(h, '.cache'));
  assert.equal(e.HOME, 'real', 'HOME stays (git config etc.)');
  const sys = { kind: 'opencode', home: path.join('h', '.opencode') };
  assert.equal(isSystemOpencode(sys), true);
  assert.deepEqual(envFor(sys, { PATH: 'p', XDG_DATA_HOME: '/x' }), { PATH: 'p', XDG_DATA_HOME: '/x' });
});

test('resolveOpencode: env override, then the npm @opencode/cli layout (no .cmd shim)', () => {
  const home = tmp('gps-oc-exe-');
  const exe = path.join(home, 'oc.exe'); fs.writeFileSync(exe, '');
  assert.equal(cliLib.resolveOpencode({ GPS_OPENCODE_EXE: exe, PATH: '' }).exe, exe);
  if (process.platform === 'win32') {
    const npmExe = path.join(home, 'AppData', 'npm', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe');
    fs.mkdirSync(path.dirname(npmExe), { recursive: true }); fs.writeFileSync(npmExe, '');
    assert.equal(cliLib.resolveOpencode({ APPDATA: path.join(home, 'AppData'), PATH: '' }).exe, npmExe);
  }
  assert.equal(cliLib.resolveOpencode({ PATH: '', USERPROFILE: tmp('gps-oc-none-') }), null);
});

/* ---------- parser ---------- */
test('opencode models: provider/model ids with variants; settings (API keys) are dropped', () => {
  const list = cliLib.parseOpencodeModels({ data: [
    { id: 'gemini-4-carbon', providerID: 'google-ai-plan', type: 'chat', name: 'Gemini 4 Carbon', settings: { apiKey: 'SECRET' }, variants: [{ id: 'low', settings: {} }, { id: 'high' }, { id: 'bad id"' }], enabled: true },
    { id: 'big-pickle', providerID: 'opencode', name: 'Big Pickle', variants: [] },
    { id: 'off', providerID: 'opencode', enabled: false },
    { id: 'tts', providerID: 'opencode', type: 'speech' },
    { id: 'x" -evil', providerID: 'opencode' }
  ] });
  assert.deepEqual(list.map(m => m.id), ['google-ai-plan/gemini-4-carbon', 'opencode/big-pickle']);
  assert.deepEqual(list[0].efforts, ['low', 'high']);
  assert.equal(list[0].label, 'google-ai-plan/gemini-4-carbon · Gemini 4 Carbon', 'label keeps the exact id');
  assert.equal(list[0].group, 'google-ai-plan');
  assert.equal(list[1].label, 'opencode/big-pickle · Big Pickle');
  assert.equal(cliLib.parseOpencodeModels([{ id: 'x1', providerID: 'p', name: 'x1' }])[0].label, 'p/x1', 'no duplicate name');
  const merged = cliLib.mergeOpencodeModels(list, cliLib.parseOpencodeModelLines('opencode/big-pickle\nopenrouter/anthropic/claude-x\n'));
  assert.deepEqual(merged.map(m => [m.id, m.efforts.length]), [['google-ai-plan/gemini-4-carbon', 2], ['opencode/big-pickle', 0], ['openrouter/anthropic/claude-x', 0]], 'nothing listed by the CLI is dropped');
  assert.doesNotMatch(JSON.stringify(list), /SECRET/);
  assert.deepEqual(cliLib.parseOpencodeModelLines('google-ai-plan/gemini-4-neon\nopencode/big-pickle\n\nnot a model\n').map(m => m.id), ['google-ai-plan/gemini-4-neon', 'opencode/big-pickle']);
});

test('opencode limits/stats/auth parsing', () => {
  assert.deepEqual(cliLib.parseOpencodeLimits({ data: null }), []);
  const w = cliLib.parseOpencodeLimits({ data: { workspace: { id: 'w', name: 'Nhóm', usageURL: 'u' }, go: { rolling: { percent: 12, limited: false, resetsAt: 1800000000000 }, weekly: { percent: 40, limited: true, resetsAt: 1800000000 }, monthly: { percent: 5, limited: false, resetsAt: 0 } }, budgets: [{ limit: 20, spent: 5, resetsAt: 1800000000000 }] } });
  assert.deepEqual(w.map(x => [x.label, x.usedPercent]), [['Ngắn hạn', 12], ['Tuần', 100], ['Tháng', 5], ['$5.00 / $20.00', 25]]);
  assert.equal(w[1].resetsAt, 1800000000000, 'seconds become milliseconds');
  assert.equal(w[2].resetsAt, null);
  assert.match(cliLib.summarizeOpencodeStats(JSON.stringify({ prompts: 2, tokens: { input: 15369, output: 112, reasoning: 0 }, cost: 0.5 })), /token vào .* ra .*\$0\.50 \(2 yêu cầu\)/);
  assert.equal(cliLib.summarizeOpencodeStats('oops'), '');
  const a = cliLib.parseOpencodeAuth(JSON.stringify([{ id: 'google-ai-plan', name: 'Google AI Ultra plan', connections: [{ type: 'credential', id: 'cred_1', label: 'someone@example.com', method: 'oauth' }] }, { id: 'openai', name: 'OpenAI', connections: [] }]));
  assert.deepEqual(a, { loggedIn: true, accounts: ['Google AI Ultra plan'] });
  assert.doesNotMatch(JSON.stringify(a), /example\.com|cred_1/, 'account labels and ids are not kept');
  assert.deepEqual(cliLib.parseOpencodeAuth('[]'), { loggedIn: false, accounts: [] });
  assert.throws(() => cliLib.parseOpencodeAuth('nope'), /OpenCode/);
});

test('opencode JSON events become transcript items; tokens add up across steps', () => {
  const root = tmp('gps-oc-root-');
  const s = new cliLib.CliSession({ id: 't', profiles: null, getRoot: () => root });
  s.state.root = root;
  const parse = cliLib.opencodeParser();
  const sid = 'ses_da03d4164ffejjKPMf8kslZ3Pe';
  const feed = ev => { for (const op of parse({ sessionID: sid, ...ev })) s.apply(op); };
  feed({ type: 'step_start', part: { id: 'p0', type: 'step-start' } });
  feed({ type: 'reasoning', part: { id: 'p1', type: 'reasoning', text: 'nghĩ…', time: { start: 1, end: 2 } } });
  feed({ type: 'tool_use', part: { id: 'p2', tool: 'bash', state: { status: 'completed', input: { command: 'npm test' }, output: 'ok 1' } } });
  feed({ type: 'tool_use', part: { id: 'p3', tool: 'write', state: { status: 'completed', input: { path: path.join(root, 'src', 'a.ts'), content: 'x' }, output: 'Created file successfully: a.ts' } } });
  feed({ type: 'tool_use', part: { id: 'p4', tool: 'edit', state: { status: 'error', input: { filePath: 'b.ts' }, error: 'no match' } } });
  feed({ type: 'tool_use', part: { id: 'p5', tool: 'todowrite', state: { status: 'completed', input: { todos: [{ content: 'Bước 1', status: 'completed' }, { content: 'Bước 2', status: 'pending' }] } } } });
  feed({ type: 'step_finish', part: { id: 'p6', reason: 'tool-calls', cost: 0.01, tokens: { input: 100, output: 10, reasoning: 5, cache: { read: 50 } } } });
  feed({ type: 'text', part: { id: 'p7', type: 'text', text: 'Xong.', time: { start: 3, end: 4 } } });
  feed({ type: 'step_finish', part: { id: 'p8', reason: 'stop', cost: 0, tokens: { input: 20, output: 2, reasoning: 0, cache: { read: 0 } } } });
  const st = s.snapshot();
  assert.equal(st.thread, sid, 'opencode session ids (with "_") are accepted for resume');
  assert.deepEqual(st.items.map(i => i.role), ['thinking', 'tool', 'file', 'file', 'plan', 'assistant']);
  assert.equal(st.items[1].title, 'npm test'); assert.equal(st.items[1].detail, 'ok 1');
  assert.deepEqual(st.items[2].changes, [{ path: 'src/a.ts', kind: 'add' }], 'shown relative to the project');
  assert.equal(st.items[3].status, 'failed');
  assert.deepEqual(st.items[4].items, [{ text: 'Bước 1', status: 'done', done: true }, { text: 'Bước 2', status: 'pending', done: false }]);
  assert.equal(st.items[5].text, 'Xong.');
  assert.deepEqual(st.usage, { input_tokens: 120, output_tokens: 12, reasoning_tokens: 5, cached_input_tokens: 50, cost: 0.01 });
  const err = cliLib.opencodeParser()({ type: 'error', sessionID: sid, error: { type: 'provider.rate-limit', message: 'Slow down' } });
  assert.equal(err[1].message, 'Slow down (provider.rate-limit)');
  assert.ok(cliLib.isQuotaError(err[1].message), 'hyphenated rate-limit counts as a quota error');
});

/* ---------- chạy (spawn giả) ---------- */
function fakeSpawn(script) {
  const calls = [];
  const impl = (exe, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    let stdin = ''; child.stdin = { on() {}, end(t) { stdin += t || ''; } };
    child.exitCode = null; child.pid = 1; child.kill = () => {};
    const call = { exe, args, opts, get stdin() { return stdin; } };
    calls.push(call);
    const { lines = [], code = 0, stderr = '' } = typeof script === 'function' ? script(call, calls.length - 1) : script;
    setImmediate(() => {
      for (const l of lines) child.stdout.emit('data', Buffer.from(JSON.stringify(l) + '\n'));
      if (stderr) child.stderr.emit('data', Buffer.from(stderr));
      child.exitCode = code; child.emit('close', code);
    });
    return child;
  };
  return { impl, calls };
}
function ocEnv() {
  const home = tmp('gps-oc-home-'); const root = path.join(home, 'proj'); fs.mkdirSync(root);
  const exe = path.join(home, 'opencode.exe'); fs.writeFileSync(exe, '');
  for (const n of ['a1', 'a2']) fs.mkdirSync(path.join(home, `.opencode-${n}`));
  const store = new CliProfileStore(path.join(home, 'ud', 'cli.json'), { home });
  return { home, root, store, env: { PATH: '', GPS_OPENCODE_EXE: exe } };
}
const finished = s => new Promise(r => s.once('finished', r));
const SID = 'ses_da0342c36ffeHX705HJgZMCUYw';

test('opencode session: run --standalone --format json --auto in the project, prompt on stdin, model#variant, -f image, -s resume', async () => {
  const e = ocEnv();
  const f = fakeSpawn({ lines: [{ type: 'text', sessionID: SID, part: { id: 'p1', text: 'ok', time: { end: 1 } } }, { type: 'step_finish', sessionID: SID, part: { tokens: { input: 1, output: 1 } } }] });
  const s = new cliLib.CliSession({ id: 'o1', profiles: e.store, getRoot: () => e.root, spawnImpl: f.impl, env: e.env, attachDir: path.join(e.home, 'att') });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  let done = finished(s);
  s.send('-x sửa bug', { profileId: 'opencode:a1', model: 'google-ai-plan/gemini-4-carbon', effort: 'high', attachments: [{ name: 'a.png', base64: png.toString('base64') }, { name: 'n.txt', base64: Buffer.from('ghi chú').toString('base64') }] });
  assert.equal((await done).status, 'done');
  const c = f.calls[0];
  assert.equal(c.exe, e.env.GPS_OPENCODE_EXE);
  assert.deepEqual(c.args.slice(0, 6), ['run', '--standalone', '--format', 'json', '--auto', '--thinking']);
  assert.equal(c.args[c.args.indexOf('-m') + 1], 'google-ai-plan/gemini-4-carbon#high');
  const fi = c.args.indexOf('-f');
  assert.ok(fi > 0 && /a\.png$/.test(c.args[fi + 1]) && !c.args[fi + 1].startsWith(e.root), 'image goes by -f from a temp folder outside the project');
  assert.ok(!c.args.includes('-s'));
  assert.match(c.stdin, /^-x sửa bug/, 'prompt (even starting with "-") goes on stdin');
  assert.match(c.stdin, /ghi chú/); assert.match(c.stdin, /không đáng tin|không tin cậy/i);
  assert.equal(c.opts.cwd, e.root);
  assert.equal(c.opts.env.XDG_DATA_HOME, path.join(e.home, '.opencode-a1', '.local', 'share'));
  const st = s.snapshot();
  assert.equal(st.thread, SID); assert.equal(st.kind, 'opencode');
  assert.match(st.items[0].meta, /^OpenCode · a1 · google-ai-plan\/gemini-4-carbon · high/);
  assert.equal(fs.readdirSync(path.join(e.home, 'att')).length, 0, 'temp attachments are removed after the turn');
  done = finished(s);
  s.send('tiếp', { profileId: 'opencode:a1', effort: 'high' });
  await done;
  const c2 = f.calls[1];
  assert.equal(c2.args[c2.args.indexOf('-s') + 1], SID);
  assert.ok(!c2.args.includes('-m'), 'a variant without a model is not sent (OpenCode needs provider/model#variant)');
  done = finished(s);
  s.send('khác', { profileId: 'opencode:a2', model: 'a" --evil' });
  await done;
  assert.ok(!f.calls[2].args.includes('-s'), 'another profile starts a new conversation');
  assert.ok(!f.calls[2].args.includes('-m') && !f.calls[2].args.some(a => /evil/.test(a)));
});

test('opencode session: an error event with exit code 0 is an error, reported once', async () => {
  const e = ocEnv();
  const f = fakeSpawn({ lines: [{ type: 'error', sessionID: SID, error: { type: 'provider.no-route', message: 'Variant unavailable for opencode/big-pickle: xhigh' } }], code: 0 });
  const s = new cliLib.CliSession({ id: 'o1', profiles: e.store, getRoot: () => e.root, spawnImpl: f.impl, env: e.env });
  const done = finished(s);
  s.send('x', { profileId: 'opencode:a1', model: 'opencode/big-pickle', effort: 'xhigh' });
  assert.equal((await done).status, 'error');
  assert.match(s.snapshot().error, /Variant unavailable/);
  assert.equal(s.snapshot().items.filter(i => i.role === 'error').length, 1);
  const f2 = fakeSpawn({ lines: [{ type: 'error', sessionID: SID, error: { message: 'boom' } }], code: 1 });
  const s2 = new cliLib.CliSession({ id: 'o2', profiles: e.store, getRoot: () => e.root, spawnImpl: f2.impl, env: e.env });
  const d2 = finished(s2);
  s2.send('x', { profileId: 'opencode:a1' });
  await d2;
  assert.deepEqual(s2.snapshot().items.filter(i => i.role === 'error').map(i => i.text), ['boom'], 'no extra "exit code" line');
});

test('opencode session: a rate-limit error rotates to the next signed-in OpenCode profile', async () => {
  const e = ocEnv();
  e.store.setAuth('opencode:a1', { loggedIn: true, accounts: ['A'] });
  e.store.setAuth('opencode:a2', { loggedIn: true, accounts: ['B'] });
  const f = fakeSpawn(call => call.opts.env.XDG_DATA_HOME.includes('.opencode-a1')
    ? { lines: [{ type: 'error', sessionID: SID, error: { type: 'provider.rate-limit', message: 'Too many requests' } }] }
    : { lines: [{ type: 'text', sessionID: 'ses_secondsession01', part: { id: 'p', text: 'ok', time: { end: 1 } } }] });
  const s = new cliLib.CliSession({ id: 'o1', profiles: e.store, getRoot: () => e.root, spawnImpl: f.impl, env: e.env });
  const done = new Promise(r => s.on('finished', info => { if (info.status !== 'failover') r(info); }));
  s.send('làm việc', { profileId: 'opencode:a1' });
  assert.equal((await done).status, 'done');
  assert.equal(f.calls.length, 2);
  assert.ok(f.calls[1].opts.env.XDG_DATA_HOME.includes('.opencode-a2'));
  assert.equal(s.snapshot().profileId, 'opencode:a2');
  assert.ok(s.snapshot().items.some(i => i.role === 'info' && /chạm hạn mức/.test(i.text)));
});

/* ---------- dịch vụ ---------- */
test('opencode service: models with variants from a temporary server, fallback to `opencode models`, auth and quota', async () => {
  const e = ocEnv();
  const captures = [];
  let queryFails = false;
  const svc = new cliLib.CliService({
    profiles: e.store, getRoot: () => e.root, env: e.env,
    opencodeQueryImpl: async (exe, env, cwd, paths) => {
      captures.push({ q: paths, env, cwd });
      if (queryFails) throw new Error('serve failed');
      const extra = Object.fromEntries(paths.map(p => [p, { data: null }]));
      if (paths.includes('/api/model/default')) extra['/api/model/default'] = { data: { id: 'gemini-4-neon', providerID: 'google-ai-plan' } };
      return { models: [{ id: 'gemini-4-neon', providerID: 'google-ai-plan', name: 'Gemini 4 Neon', variants: [{ id: 'low' }, { id: 'xhigh' }] }], extra };
    },
    runCaptureImpl: async (exe, args, env, timeout, opts) => {
      captures.push({ args, env, cwd: opts && opts.cwd });
      if (args[0] === 'auth') return JSON.stringify([{ id: 'opencode', name: 'OpenCode Zen', connections: [{ label: 'me@example.com' }] }]);
      if (args[0] === 'stats') return JSON.stringify({ prompts: 3, tokens: { input: 1000, output: 50 }, cost: 0 });
      if (args[0] === 'models') return 'opencode/big-pickle\n';
      throw new Error('unexpected ' + args.join(' '));
    }
  });
  const m = await svc.models('opencode:a1');
  assert.deepEqual(m.models.map(x => [x.id, x.efforts]), [['google-ai-plan/gemini-4-neon', ['low', 'xhigh']], ['opencode/big-pickle', []]], 'server list (variants) merged with `opencode models`');
  assert.equal(m.defaultModel, 'google-ai-plan/gemini-4-neon');
  assert.equal(captures[0].cwd, e.root, 'asks in the project folder (project opencode.json)');
  assert.equal(captures[0].env.XDG_CONFIG_HOME, path.join(e.home, '.opencode-a1', '.config'));
  queryFails = true;
  const m2 = await svc.models('opencode:a2', { refresh: true });
  assert.deepEqual(m2.models.map(x => x.id), ['opencode/big-pickle']);
  assert.match(m2.note, /mức suy nghĩ/);
  assert.ok(captures.some(c => c.args && c.args.join(' ') === 'models --standalone'));
  await svc.refreshAuth(null, { force: true });
  const a1 = e.store.list().find(p => p.id === 'opencode:a1');
  assert.equal(a1.loggedIn, true); assert.deepEqual(a1.accounts, ['OpenCode Zen']);
  assert.ok(captures.some(c => c.args && c.args.join(' ') === 'auth list --format json --standalone'));
  queryFails = false;
  const q = await svc.quota('opencode:a1');
  assert.deepEqual(q.windows, []);
  assert.match(q.note, /không cung cấp hạn mức/);
  assert.match(q.note, /1\.000 token vào/);
  assert.ok(captures.some(c => c.q && c.q.includes('/api/experimental/usage/limits')));
  assert.ok(captures.some(c => c.args && c.args.join(' ') === 'stats --json --days 0 --standalone'));
});

test('opencodeServerQuery: random password via env, Basic auth, waits for a stable model list, then stops the server', async () => {
  let modelCalls = 0, seenAuth = '';
  const server = http.createServer((req, res) => {
    seenAuth = req.headers.authorization || '';
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/model') { modelCalls++; res.end(JSON.stringify({ data: modelCalls === 1 ? [] : modelCalls <= 4 ? [{ id: 'a' }] : [{ id: 'a' }, { id: 'b' }] })); return; }
    if (req.url === '/api/experimental/usage/limits') { res.end(JSON.stringify({ data: null })); return; }
    res.statusCode = 404; res.end('{}');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  let spawned = null, killed = false;
  const spawnImpl = (exe, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.exitCode = null; child.pid = 999999; child.kill = () => { killed = true; };
    spawned = { exe, args, opts };
    setImmediate(() => child.stdout.emit('data', Buffer.from(`server listening on http://127.0.0.1:${port}\nserver password ${opts.env.OPENCODE_SERVER_PASSWORD}\n`)));
    return child;
  };
  try {
    // "a" đứng yên 3 lần liền nhưng `opencode models` báo 2 model ⇒ chờ tiếp tới khi đủ.
    const r = await cliLib.opencodeServerQuery('oc.exe', { PATH: '' }, os.tmpdir(), ['/api/experimental/usage/limits'], { spawnImpl, pollMs: 10, timeoutMs: 5000, minCount: () => 2 });
    assert.deepEqual(spawned.args, ['serve', '--hostname', '127.0.0.1', '--port', '0']);
    const pw = spawned.opts.env.OPENCODE_SERVER_PASSWORD;
    assert.match(pw, /^[0-9a-f]{48}$/);
    assert.equal(seenAuth, 'Basic ' + Buffer.from(`opencode:${pw}`).toString('base64'));
    assert.deepEqual(r.models.map(m => m.id), ['a', 'b'], 'waited for a stable list with at least the expected count');
    assert.deepEqual(r.extra['/api/experimental/usage/limits'], { data: null });
    assert.ok(process.platform === 'win32' || killed, 'server stopped');
  } finally { server.close(); }
});

test('opencode login opens a console with `auth login --standalone` (Windows); "default" needs no folder', { skip: process.platform !== 'win32' }, () => {
  const e = ocEnv(); const calls = [];
  const svc = new cliLib.CliService({ profiles: e.store, getRoot: () => e.root, env: e.env, spawnImpl: (exe, args, opts) => { calls.push({ exe, args, opts }); return { unref() {} }; } });
  const r = svc.login('opencode:a1');
  assert.match(calls[0].args[0], /start "GPS OpenCode a1" cmd \/k ""[^"]+opencode\.exe" auth login --standalone"$/);
  assert.equal(calls[0].opts.env.XDG_DATA_HOME, path.join(e.home, '.opencode-a1', '.local', 'share'));
  assert.match(r.hint, /tự cập nhật khi xong/);
  svc.login('opencode:default');
  assert.equal(calls[1].opts.cwd, e.home);
  assert.equal(calls[1].opts.env.XDG_DATA_HOME, undefined);
  assert.equal(fs.existsSync(path.join(e.home, '.opencode')), false);
});
