'use strict';
// CLI/lệnh để lại tiến trình nền (Gradle daemon, adb, dev server…) giữ ống xuất: lượt vẫn phải kết thúc, Dừng và
// "Gửi ngay" vẫn có tác dụng, tin nhắn không bao giờ mất. Mọi CLI giả ở đây là tiến trình thật.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const ts = require('typescript');
const cliLib = require('../desktop/cli-runner.cjs');
const tools = require('../desktop/tools.cjs');
const { CliProfileStore } = require('../desktop/cli-profiles.cjs');

let dirs = [], pids = [], sessions = [];
afterEach(() => {
  for (const s of sessions) s.dispose();
  sessions = [];
  for (const f of pids) { try { process.kill(Number(fs.readFileSync(f, 'utf8'))); } catch { /* đã tắt */ } }
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  dirs = []; pids = [];
});
const until = async (fn, what = 'condition', ms = 8000) => {
  const end = Date.now() + ms;
  while (!fn()) { if (Date.now() > end) throw new Error('timeout: ' + what); await new Promise(r => setTimeout(r, 15)); }
};
const THREAD = '01a256ef-e86e-7640-8c26-41251c1736f0';
const OPTS = { profileId: 'codex:main' };
const daemonCode = pidFile => `const d=require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{cwd:require('node:os').tmpdir(),stdio:['ignore','inherit','inherit'],detached:true,windowsHide:true});d.unref();require('node:fs').writeFileSync(${JSON.stringify(pidFile)},String(d.pid));`;

/** Codex giả: prompt chứa DAEMON ⇒ để lại tiến trình nền; KẸT ⇒ báo xong nhưng không thoát; LÂU ⇒ chạy mãi; HỎNG ⇒ lượt thất bại. */
function env({ sessionDir = false, ...deps } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-hang-')); dirs.push(home);
  const root = path.join(home, 'proj'), pidFile = path.join(home, 'pid'); pids.push(pidFile);
  fs.mkdirSync(root); fs.mkdirSync(path.join(home, '.codex-main'));
  const script = path.join(home, 'fake.cjs');
  fs.writeFileSync(script, `let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
    const out=o=>process.stdout.write(JSON.stringify(o)+'\\n');
    out({type:'thread.started',thread_id:'${THREAD}'});
    if(/DAEMON/.test(s)){${daemonCode(pidFile)}}
    out({type:'item.completed',item:{id:'1',type:'agent_message',text:'nhận'}});
    if(/HỎNG/.test(s)){out({type:'turn.failed',error:{message:'hỏng'}});process.exitCode=1;return}
    const slow=/^(DAEMON )?LÂU/.test(s);
    if(!slow)out({type:'turn.completed',usage:{}});
    if(slow||/^KẸT/.test(s))setInterval(()=>{},1000);
  });`);
  const calls = [];
  const spawnImpl = (_exe, args, opts) => {
    // Như Codex thật: hội thoại chưa kịp lưu thì `exec resume` báo lỗi ở stderr rồi thoát 1.
    const lost = args[1] === 'resume' && deps.lostThread;
    const child = spawn(process.execPath, lost ? ['-e', "console.error('Error: thread/resume: thread/resume failed: no rollout found for thread id x (code -32600)');process.exit(1)"] : [script], { ...opts, env: process.env });
    const c = { args, stdin: '', child };
    const end = child.stdin.end.bind(child.stdin);
    child.stdin.end = t => { c.stdin = String(t || ''); return end(t); };
    calls.push(c);
    return child;
  };
  const profiles = new CliProfileStore(path.join(home, 'ud', 'cli.json'), { home });
  const make = () => { const s = new cliLib.CliSession({ id: 'c1', profiles, getRoot: () => root, spawnImpl, env: { PATH: '', GPS_CODEX_EXE: process.execPath }, attachDir: path.join(home, 'att'), ...(sessionDir ? { sessionDir: path.join(home, 'ss') } : {}), ...deps }); sessions.push(s); return s; };
  return { session: make(), make, calls, pidFile };
}
const replied = (s, n = 1) => () => s.state.items.filter(i => i.role === 'assistant').length >= n;

test('a background process that keeps the pipes open does not hang the turn or the queue', async () => {
  const { session, calls } = env();
  session.send('DAEMON', OPTS);
  session.enqueue('việc sau', OPTS);
  await until(() => calls.length === 2 && session.state.status === 'done', 'both turns');
  assert.equal(calls[1].stdin, 'việc sau');
  assert.equal(session.isRunning(), false);
});

test('Stop and Send now work while a background process holds the pipes', async () => {
  const { session, calls } = env();
  session.send('DAEMON LÂU', OPTS);
  await until(replied(session));
  session.sendNow('đổi hướng', OPTS);
  await until(() => calls.length === 2 && session.state.status === 'done', 'interrupt delivered');
  assert.match(calls[1].stdin, /đổi hướng/);
  session.send('DAEMON LÂU', OPTS);
  await until(replied(session, 3));
  session.cancel();
  await until(() => session.state.status === 'cancelled', 'stopped');
});

test('a CLI that reports the end of its turn but never exits is closed; a message sent meanwhile goes out as is', async () => {
  const a = env({ doneGraceMs: 200 });
  a.session.send('KẸT', OPTS);
  await until(() => a.session.state.status === 'done', 'closed by itself');
  const b = env();
  b.session.send('KẸT', OPTS);
  await until(() => b.session._turnEnd === 'ok');
  b.session.sendNow('tiếp', OPTS);
  await until(() => b.calls.length === 2 && b.session.state.status === 'done');
  assert.equal(b.calls[1].stdin, 'tiếp', 'the previous turn was complete: no interruption note');
  assert.ok(!b.session.state.items.some(i => /Đã ngắt/.test(i.text || '')));
});

test('a process that refuses to die still releases the session', async () => {
  const { session } = env({ killGraceMs: 80 });
  const stuck = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), stdin: { on() {}, end() {} }, exitCode: null, pid: 0, kill() {} });
  session.spawnImpl = () => stuck;
  session.send('x', OPTS);
  session.cancel();
  await until(() => session.state.status === 'cancelled');
  // Dữ liệu đến muộn của lượt cũ không lẫn vào phiên.
  stuck.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'item.completed', item: { id: '9', type: 'agent_message', text: 'muộn' } }) + '\n'));
  assert.ok(!session.state.items.some(i => i.text === 'muộn'));
});

test('a Send now message is visible at once, and returns to the queue when it cannot be sent or the app closes', async () => {
  const e = env({ sessionDir: true });
  const { session } = e;
  session.send('LÂU', OPTS);
  await until(replied(session));
  const updates = [];
  session.on('update', u => updates.push(u));
  session.sendNow('tin quan trọng', { ...OPTS, attachments: [{ name: 'a.txt', base64: Buffer.from('nội dung kín').toString('base64') }] });
  assert.deepEqual(updates[0].pending, { text: 'tin quan trọng', files: 1 });
  // App đóng đúng lúc này: mở lại vẫn còn tin nhắn, không tự chạy.
  const restored = e.make();
  assert.deepEqual(restored.snapshot().queue.map(q => q.text), ['tin quan trọng']);
  assert.equal(restored.isRunning(), false);
  session.spawnImpl = () => { throw new Error('không mở được'); };
  await until(() => session.state.status === 'error');
  const [q] = session.snapshot().queue;
  assert.deepEqual([q.text, q.files], ['tin quan trọng', 1]);
  assert.equal(session.state.pending, null);
  assert.ok(!fs.readFileSync(session._queueFile, 'utf8').includes(Buffer.from('nội dung kín').toString('base64')), 'attachments stay in memory only');
});

test('a failed turn is an error and pauses the queue; a disk error never blocks a run', async () => {
  const { session, calls } = env({ sessionDir: true });
  session.send('HỎNG', OPTS);
  session.enqueue('sau', OPTS);
  await until(() => session.state.status === 'error');
  assert.equal(calls.length, 1);
  session.onSave = () => { throw new Error('ổ đầy'); };
  const log = console.error; console.error = () => {};
  try {
    session.runNextQueued();
    await until(() => session.state.status === 'done');
  } finally { console.error = log; }
});

test('interrupting a conversation the CLI has not saved yet opens a new one with the earlier messages and files', async () => {
  const { session, calls } = env({ lostThread: true });
  session.send('LÂU: từ khoá là KIWI', OPTS);
  await until(() => session.state.thread);
  session.sendNow('nhắc lại từ đó', { ...OPTS, attachments: [{ name: 'a.txt', base64: Buffer.from('tệp kèm').toString('base64') }] });
  await until(() => calls.length === 3 && !session.isRunning());
  assert.equal(session.state.status, 'done');
  assert.deepEqual(calls.map(c => c.args[1] === 'resume'), [false, true, false], 'retried once in a new conversation');
  assert.match(calls[2].stdin, /từ khoá là KIWI[\s\S]*nhắc lại từ đó[\s\S]*tệp kèm/);
  assert.equal(session.state.items.filter(i => i.role === 'user').length, 2);
  assert.ok(!session.state.items.some(i => i.role === 'error'));
});

test('Vietnamese text split between two chunks is decoded correctly, also without a final newline', async () => {
  const { session } = env();
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), stdin: { on() {}, end() {} }, exitCode: null, pid: 0, kill() {} });
  session.spawnImpl = () => child;
  session.send('x', OPTS);
  const bytes = Buffer.from(JSON.stringify({ type: 'item.completed', item: { id: '1', type: 'agent_message', text: 'Đã sửa lỗi ở đường dẫn' } }));
  for (const b of bytes) child.stdout.emit('data', Buffer.from([b]));
  child.emit('close', 0);
  assert.equal(session.state.items.at(-1).text, 'Đã sửa lỗi ở đường dẫn');
});

test('agent run_command returns when the command exits, even if it left a background process behind', async () => {
  const { pidFile } = env();
  const root = path.dirname(pidFile);
  fs.writeFileSync(path.join(root, 'cmd.cjs'), daemonCode(pidFile) + "console.log('xong')");
  const started = Date.now();
  const res = await tools.TOOLS.run_command.run({ root }, { command: 'node cmd.cjs', timeout_sec: '20' });
  assert.ok(Date.now() - started < 8000);
  assert.equal(res.ok, true);
  assert.match(res.output, /Exit code: 0\nxong/);
});

/* ---------- cập nhật từng phần cho giao diện ---------- */
const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'utils', 'cliSessions.ts'), 'utf8');
const mod = { exports: {} };
new Function('module', 'exports', 'require', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod, mod.exports, () => ({}));
const { applyCliUpdate } = mod.exports;

test('partial updates rebuild exactly the full state, keep unchanged items and detect gaps', () => {
  const { session } = env();
  let ui = session.snapshot();
  session.on('update', u => { ui = applyCliUpdate(ui, JSON.parse(JSON.stringify(u))) || assert.fail('gap'); });
  const flush = () => { session._send(); assert.deepEqual(ui, JSON.parse(JSON.stringify(session.snapshot()))); };
  session._push({ role: 'user', text: 'a', status: 'done' }); flush();
  session.apply({ op: 'append', key: 'k', role: 'assistant', delta: 'xin', status: 'running' }); flush();
  const first = ui.items[0];
  const size = []; session.on('update', u => size.push(u.items.length));
  session.apply({ op: 'append', key: 'k', role: 'assistant', delta: ' chào', status: 'done' }); flush();
  assert.equal(ui.items[0], first, 'unchanged items keep their identity');
  assert.deepEqual(size, [1]);
  for (let i = 0; i < 450; i++) session._push({ role: 'info', text: String(i), status: 'done' });
  flush();
  assert.equal(ui.items.length, 400);
  const old = ui;
  session._push({ role: 'info', text: 'lỡ' }); session._send();
  session._push({ role: 'info', text: 'mới' });
  assert.equal(applyCliUpdate(old, session._update()), null);
  session.removeAllListeners();
  session.reset();
});
