'use strict';
// Nhiều tài khoản CLI (agy tách đăng nhập theo profile, Codex thêm profile ở chế độ yolo) và hạn mức tự cập nhật.
// CLI giả; không gọi mạng, không chạy CLI thật.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { EventEmitter } = require('node:events');
const ts = require('typescript');
const { CliProfileStore, withCodexYolo } = require('../desktop/cli-profiles.cjs');
const lib = require('../desktop/cli-runner.cjs');
const { CliWatcher, BUSY_MS, IDLE_MS, LOGIN_POLL_MS } = require('../desktop/cli-watch.cjs');

let cleanup = [];
afterEach(() => { for (const p of cleanup) fs.rmSync(p, { recursive: true, force: true }); cleanup = []; });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-acc-')); cleanup.push(d); return d; };
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };

/* ---------- Codex: thêm profile ---------- */
test('a new Codex profile is created in yolo mode with its own file-based sign-in', () => {
  const home = tmp();
  const store = new CliProfileStore(path.join(home, 'ud', 'p.json'), { home });
  const p = store.add('codex', 'Tài khoản 2');
  assert.equal(p.id, 'codex:tai-khoan-2');
  assert.equal(p.loggedIn, false);
  const cfg = fs.readFileSync(path.join(p.home, 'config.toml'), 'utf8');
  assert.match(cfg, /^approval_policy = "never"$/m);
  assert.match(cfg, /^sandbox_mode = "danger-full-access"$/m);
  assert.match(cfg, /^cli_auth_credentials_store = "file"$/m);
  assert.equal(fs.existsSync(path.join(store.add('agy', 'x').home, 'config.toml')), false);
});
test('adding an existing Codex folder switches it to yolo and keeps the rest of config.toml', () => {
  const src = '# của tôi\r\nmodel = "gpt-x"\r\napproval_policy = "on-request" # cũ\r\n\r\n[features]\r\nsandbox_mode = "giữ nguyên"\r\n';
  const out = withCodexYolo(src);
  const top = out.slice(0, out.indexOf('[features]'));
  assert.equal((top.match(/approval_policy/g) || []).length, 1);
  assert.match(top, /approval_policy = "never"/);
  assert.match(top, /sandbox_mode = "danger-full-access"/);
  assert.match(top, /# của tôi\r\nmodel = "gpt-x"/);
  assert.match(out, /\[features\]\r\nsandbox_mode = "giữ nguyên"\r\n$/);
  assert.equal(withCodexYolo(out), out, 'idempotent');

  const home = tmp();
  fs.mkdirSync(path.join(home, '.codex-old'));
  fs.writeFileSync(path.join(home, '.codex-old', 'auth.json'), '{}');
  const store = new CliProfileStore(path.join(home, 'ud', 'p.json'), { home });
  store.remove('codex:old');
  assert.deepEqual(store.available(), [{ kind: 'codex', name: 'old' }], 'a removed folder is offered again');
  assert.equal(store.add('codex', 'old').loggedIn, true);
  assert.deepEqual(store.available(), []);
});

/* ---------- agy: mỗi profile một tài khoản ---------- */
test('agy sign-in status comes from agy itself per profile; the old shared-store marker file is ignored', async () => {
  const home = tmp();
  const exe = path.join(home, 'agy.exe'); fs.writeFileSync(exe, '');
  const store = new CliProfileStore(path.join(home, 'ud', 'p.json'), { home });
  const marker = path.join(home, '.agy-account1', 'AppData', 'Roaming', 'antigravity');
  fs.mkdirSync(marker, { recursive: true }); fs.writeFileSync(path.join(marker, 'credential-user-scope'), 'x');
  assert.equal(store.describe(store.get('agy:account1')).loggedIn, false);
  const seen = [];
  const svc = new lib.CliService({
    profiles: store, getRoot: () => home, env: { GPS_AGY_EXE: exe, PATH: '' },
    runCaptureImpl: async (_exe, args, env) => {
      seen.push({ args, env });
      if (args.join(' ') !== 'login --status') throw new Error('unexpected ' + args.join(' '));
      if (/account1$/.test(env.HOME)) return 'Signed in as first.user@gmail.com (Google OAuth).';
      if (/account2$/.test(env.HOME)) return 'Signed in as second@example.co.uk (Google OAuth).';
      throw new Error("Error: not signed in; run 'agy.exe login' to sign in");
    }
  });
  await svc.refreshAuth(null, { force: true });
  const agy = store.list().filter(p => p.kind === 'agy');
  assert.deepEqual(agy.map(p => [p.name, p.loggedIn, p.accounts]), [
    ['account1', true, ['fir…@gmail.com']], ['account2', true, ['sec…@example.co.uk']], ['account3', false, []]
  ]);
  assert.ok(seen.every(s => s.env.SSH_TTY), 'every agy process uses the per-profile file store');
});
test('an unclear `agy login --status` answer keeps the previous state', () => {
  assert.equal(lib.parseAgyAuth('spawn ETIMEDOUT'), null);
  assert.equal(lib.parseAgyAuth(''), null);
});

/* ---------- Codex: hạn mức trực tiếp ---------- */
function appServer(reply) {
  const calls = [];
  const impl = (exe, args, opts) => {
    const child = new EventEmitter();
    Object.assign(child, { stdout: new EventEmitter(), exitCode: 0, kill() {} });
    child.stdin = Object.assign(new EventEmitter(), {
      write(line) {
        const m = JSON.parse(line); calls.push(m.method);
        if (m.method === 'initialize') setImmediate(() => child.stdout.emit('data', Buffer.from(JSON.stringify({ id: m.id, result: {} }) + '\n{"method":"note"}\n')));
        if (m.method === 'account/rateLimits/read') { const out = JSON.stringify({ id: m.id, ...reply }) + '\n'; setImmediate(() => { child.stdout.emit('data', Buffer.from(out.slice(0, 20))); child.stdout.emit('data', Buffer.from(out.slice(20))); }); }
      }
    });
    calls.push(args.join(' '), opts.env.CODEX_HOME);
    return child;
  };
  return { impl, calls };
}
test('codex limits are read live from app-server without running a turn', async () => {
  const codex = { limitId: 'codex', primary: { usedPercent: 2, windowDurationMins: 300, resetsAt: 1797045640 }, secondary: { usedPercent: 41, windowDurationMins: 10080, resetsAt: 1797534296 } };
  const f = appServer({ result: { accountId: 'secret', rateLimits: codex, rateLimitsByLimitId: { codex, mini: { limitId: 'mini', limitName: 'GPT mini', primary: { usedPercent: 5, windowDurationMins: 300, resetsAt: null } } } } });
  const { windows } = await lib.codexLiveLimits('codex', { CODEX_HOME: 'h' }, '.', { spawnImpl: f.impl });
  assert.deepEqual(f.calls, ['app-server', 'h', 'initialize', 'initialized', 'account/rateLimits/read']);
  assert.deepEqual(windows, [
    { label: '5 giờ', usedPercent: 2, resetsAt: 1797045640000 },
    { label: 'Tuần', usedPercent: 41, resetsAt: 1797534296000 },
    { label: '5 giờ', usedPercent: 5, resetsAt: null, group: 'GPT mini' }
  ]);
  const bad = appServer({ error: { message: 'codex account authentication required to read rate limits' } });
  await assert.rejects(lib.codexLiveLimits('codex', {}, '.', { spawnImpl: bad.impl }), /chưa đăng nhập/);
});
test('codex quota falls back to the last run, and simultaneous readers share one process', async () => {
  const home = tmp();
  const exe = path.join(home, 'codex.exe'); fs.writeFileSync(exe, '');
  const day = path.join(home, '.codex-main', 'sessions', '2026', '12', '11'); fs.mkdirSync(day, { recursive: true });
  fs.writeFileSync(path.join(day, 'rollout-1.jsonl'), JSON.stringify({ timestamp: '2026-12-11T00:00:00Z', payload: { rate_limits: { primary: { used_percent: 50, window_minutes: 300, resets_at: 1797045640 } } } }) + '\n');
  let n = 0, fail = true;
  const svc = new lib.CliService({ profiles: new CliProfileStore(path.join(home, 'ud', 'p.json'), { home }), getRoot: () => home, env: { GPS_CODEX_EXE: exe, PATH: '' },
    codexLimitsImpl: async () => { n++; if (fail) throw new Error('offline'); return { windows: [{ label: '5 giờ', usedPercent: 10, resetsAt: null }], plan: '' }; } });
  const old = await svc.quota('codex:main', { refresh: true });
  assert.equal(old.windows[0].usedPercent, 50); assert.equal(old.at, Date.parse('2026-12-11T00:00:00Z'));
  fail = false; n = 0;
  const [a, b] = await Promise.all([svc.quota('codex:main', { refresh: true }), svc.quota('codex:main', { refresh: true })]);
  assert.equal(n, 1); assert.equal(a, b); assert.equal(a.windows[0].usedPercent, 10);
});

/* ---------- tự cập nhật ---------- */
function fakeService(list) {
  const svc = {
    sessions: new Map(), reads: [], auths: [], fail: new Set(), gate: null, forgotten: [],
    profiles: { list: () => list.map(p => ({ ...p })), get: id => { const p = list.find(x => x.id === id); if (!p) throw new Error('gone'); return p; } },
    quota: async id => { svc.reads.push(id); if (svc.gate) await svc.gate; if (svc.fail.has(id)) throw new Error('offline'); return { windows: [{ label: 'Tuần', usedPercent: svc.reads.length, resetsAt: null }], at: 1 }; },
    refreshAuth: async id => { svc.auths.push(id); if (svc.onAuth) svc.onAuth(id); },
    forgetModels: id => svc.forgotten.push(id)
  };
  return svc;
}
const prof = (id, loggedIn = true) => ({ id, kind: id.split(':')[0], loggedIn });
function watch(list, extra = {}) {
  const svc = fakeService(list), st = { now: 1_000_000, visible: true }, pushed = [], profiles = [];
  const w = new CliWatcher({ service: svc, now: () => st.now, isVisible: () => st.visible, onQuota: (id, e) => pushed.push([id, e]), onProfiles: l => profiles.push(l), ...extra });
  const step = async ms => { st.now += ms; w.tick(); await settle(); w.tick(); await settle(); };
  return { w, svc, st, pushed, profiles, step };
}
test('watcher: every signed-in profile is read without being asked, then again on schedule', async () => {
  const t = watch([prof('codex:a'), prof('codex:b'), prof('agy:c'), prof('opencode:d'), prof('codex:out', false)]);
  await t.step(0); await t.step(0);
  assert.deepEqual([...t.svc.reads].sort(), ['agy:c', 'codex:a', 'codex:b', 'opencode:d'], 'not the signed-out one');
  assert.equal(t.pushed.length, 4); assert.equal(Object.keys(t.w.snapshot()).length, 4);
  t.svc.reads.length = 0;
  await t.step(IDLE_MS.codex - 1000); assert.deepEqual(t.svc.reads, []);
  await t.step(1000); await t.step(0);
  assert.deepEqual([...t.svc.reads].sort(), ['agy:c', 'codex:a', 'codex:b'], 'OpenCode is read less often');
});
test('watcher: a profile that is running is read every 30s, even while the window is hidden', async () => {
  const t = watch([prof('codex:a'), prof('codex:b')]);
  await t.step(0);
  t.svc.sessions.set('cli1', { isRunning: () => true, state: { profileId: 'codex:a' } });
  t.st.visible = false; t.svc.reads.length = 0; t.svc.auths.length = 0;
  await t.step(BUSY_MS); await t.step(BUSY_MS); await t.step(IDLE_MS.codex);
  assert.deepEqual(t.svc.reads, ['codex:a', 'codex:a', 'codex:a']);
  assert.deepEqual(t.svc.auths, [], 'no sign-in checks while hidden');
  t.st.visible = true; await t.step(0);
  assert.ok(t.svc.reads.includes('codex:b'), 'the rest catches up when the window is back');
});
test('watcher: an account Studio is using counts as running', async () => {
  const using = [];
  const t = watch([prof('codex:a'), prof('codex:b')], { busy: () => using });
  await t.step(0);
  using.push('codex:b'); t.st.visible = false; t.svc.reads.length = 0;
  await t.step(BUSY_MS);
  assert.deepEqual(t.svc.reads, ['codex:b']);
});
test('watcher: a failed read keeps the old numbers and backs off', async () => {
  const t = watch([prof('codex:a')]);
  await t.step(0);
  t.svc.fail.add('codex:a'); t.svc.reads.length = 0;
  await t.step(IDLE_MS.codex);
  const last = t.w.snapshot()['codex:a'];
  assert.equal(last.error, 'offline'); assert.equal(last.quota.windows[0].usedPercent, 1);
  await t.step(IDLE_MS.codex); assert.equal(t.svc.reads.length, 1, 'waits twice as long after an error');
  await t.step(IDLE_MS.codex); assert.equal(t.svc.reads.length, 2);
});
test('watcher: a turn that ends during a read triggers one more read', async () => {
  const t = watch([prof('codex:a')]);
  let open; t.svc.gate = new Promise(r => { open = r; });
  t.w.tick(); await settle();
  void t.w.refresh('codex:a');
  assert.equal(t.svc.reads.length, 1);
  t.svc.gate = null; open(); await settle(); await t.step(0);
  assert.equal(t.svc.reads.length, 2);
});
test('watcher: after opening the sign-in window it notices the new account by itself', async () => {
  const list = [prof('agy:x', false)];
  const t = watch(list);
  await t.step(0); assert.deepEqual(t.svc.reads, []);
  t.svc.onLogin('agy:x');
  assert.deepEqual(t.pushed.at(-1), ['agy:x', null], 'numbers of the previous account are dropped');
  await t.step(LOGIN_POLL_MS); assert.deepEqual(t.svc.reads, []);
  t.svc.onAuth = id => { if (id === 'agy:x') list[0] = { ...list[0], loggedIn: true, accounts: ['a…@b.c'] }; };
  await t.step(LOGIN_POLL_MS); await t.step(0);
  assert.equal(t.profiles.at(-1)[0].loggedIn, true);
  assert.deepEqual(t.svc.reads, ['agy:x']); assert.deepEqual(t.svc.forgotten, ['agy:x']);
  const polls = t.svc.auths.filter(Boolean).length;
  await t.step(LOGIN_POLL_MS); assert.equal(t.svc.auths.filter(Boolean).length, polls, 'stops polling once signed in');
});
test('watcher: at most two reads at once, and a removed profile disappears', async () => {
  const list = [prof('codex:a'), prof('codex:b'), prof('codex:c')];
  const t = watch(list);
  let open; t.svc.gate = new Promise(r => { open = r; });
  t.w.tick(); t.w.tick(); await settle();
  assert.equal(t.svc.reads.length, 2);
  list.shift(); t.svc.gate = null; open(); await settle(); await t.step(0);
  assert.deepEqual(Object.keys(t.w.snapshot()).sort(), ['codex:b', 'codex:c']);
});

/* ---------- con số hiển thị ---------- */
test('quotaLeft picks one honest number per profile', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'utils', 'cliQuota.ts'), 'utf8');
  const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const m = { exports: {} }; new Function('module', 'exports', 'require', out)(m, m.exports, () => ({}));
  const { quotaLeft, quotaLevel } = m.exports, now = 1000;
  const q = windows => ({ windows, at: now });
  const win = (usedPercent, group, resetsAt = 2000) => ({ label: 'x', usedPercent, resetsAt, ...(group ? { group } : {}) });
  assert.equal(quotaLeft(undefined, now), null); assert.equal(quotaLeft(q([]), now), null);
  assert.equal(quotaLeft(q([win(9), win(40)]), now), 60, 'the tightest window');
  assert.equal(quotaLeft(q([win(100, '', 500), win(40)]), now), 60, 'a window past its reset time is full again');
  assert.equal(quotaLeft(q([win(97, 'Gemini'), win(1, 'Gemini'), win(100, 'Claude')]), now), 3, 'agy: best of the independent groups');
  assert.equal(quotaLeft(q([win(95), win(0, 'GPT mini')]), now), 5, 'codex: the shared limit decides');
  assert.deepEqual([5, 20, 60].map(quotaLevel), ['low', 'mid', '']);
});

test('quotaParts shows every window of an account, or one number per independent model group', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'utils', 'cliQuota.ts'), 'utf8');
  const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const m = { exports: {} }; new Function('module', 'exports', 'require', out)(m, m.exports, () => ({}));
  const win = (label, usedPercent, group, resetsAt = 2000) => ({ label, usedPercent, resetsAt, ...(group ? { group } : {}) });
  const show = windows => m.exports.quotaParts({ windows, at: 1 }, 1000).map(p => `${p.label} ${p.left}`);
  assert.deepEqual(show([win('5 giờ', 63), win('Tuần', 38), win('Tuần', 100, 'GPT-Spark')]), ['5 giờ 37', 'Tuần 62']);
  assert.deepEqual(show([win('5 giờ', 100, '', 500)]), ['5 giờ 100'], 'đã qua giờ hồi');
  assert.deepEqual(show([win('5 giờ', 20, 'Gemini Models'), win('Tuần', 90, 'Gemini Models'), win('Tuần', 5, 'Claude and GPT models')]), ['Gemini 10', 'Claude 95']);
  assert.deepEqual(show([win('Tuần', 5, 'OpenCode Go')]), ['Tuần 95']);
  assert.deepEqual(show([]), []); assert.deepEqual(m.exports.quotaParts(null, 1), []);
});

test('profile dashboard: signed-in profiles first, then by name', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'utils', 'cliQuota.ts'), 'utf8');
  const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const m = { exports: {} }; new Function('module', 'exports', 'require', out)(m, m.exports, () => ({}));
  const p = (name, loggedIn = true) => ({ id: 'codex:' + name, name, loggedIn });
  const list = [p('account10'), p('old', false), p('account2'), p('blank')];
  const names = g => g.list.map(x => x.name);
  const a = m.exports.groupProfiles(list);
  assert.deepEqual(names(a), ['account2', 'account10', 'blank', 'old']);
  assert.equal(a.signedIn, 3);
  assert.deepEqual(names({ list }), ['account10', 'old', 'account2', 'blank'], 'the input is not reordered');
});

test('CLI header keeps only the Profile button, which opens the dashboard', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'CliWorkspace.tsx'), 'utf8');
  const head = src.slice(src.indexOf('className="cli-head-actions"'), src.indexOf('className="cli-body"'));
  assert.equal((head.match(/<button/g) || []).length, 1);
  assert.match(head, /onClick=\{\(\) => setPanelOpen\(true\)\}/);
  assert.match(src, /panelOpen && !guideKind && \(\s*<CliProfilesDashboard/);
});
