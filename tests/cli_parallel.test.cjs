'use strict';
// Nhiều phiên CLI song song: phiên mới dùng CLI khác (Codex/agy/OpenCode) không nối tiếp hội thoại của phiên cũ
// và không đụng tới tiến trình CLI đang chạy; profile được chọn theo từng phiên.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { EventEmitter } = require('node:events');
const ts = require('typescript');
const { CliProfileStore } = require('../desktop/cli-profiles.cjs');
const cliLib = require('../desktop/cli-runner.cjs');

let cleanup = [];
afterEach(() => { for (const p of cleanup) fs.rmSync(p, { recursive: true, force: true }); cleanup = []; });

function loadTs(rel) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', rel), 'utf8');
  const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', 'require', out)(module, module.exports, () => ({}));
  return module.exports;
}
const S = loadTs('utils/cliSessions.ts');

/* ---------- hàm thuần ---------- */
test('a ninth CLI session can be opened and restored in the same folder', () => {
  assert.equal(S.nextCliId([]), 'cli1');
  assert.equal(S.nextCliId(['cli1', 'cli3']), 'cli2');
  const ids = Array.from({ length: 8 }, (_, i) => 'cli' + (i + 1));
  assert.equal(S.nextCliId(ids), 'cli9');
  assert.deepEqual(S.restoredCliIds([...ids, 'cli9', 'cli10', 'cli1', null, 'cli0', '../bad', 'cli1000']), [...ids, 'cli9', 'cli10']);
  assert.equal(S.MAX_CLI_SESSIONS, cliLib.MAX_CLI_SESSIONS);
  assert.equal(S.nextCliId(Array.from({ length: S.MAX_CLI_SESSIONS }, (_, i) => 'cli' + (i + 1))), '');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-cli-many-'));
  cleanup.push(dir);
  const svc = new cliLib.CliService({ getRoot: () => dir, sessionDir: path.join(dir, 'slots') });
  for (const id of ids) {
    const s = svc.session(id);
    s._push({ role: 'user', text: id, status: 'done' });
    s.state.status = 'done';
    s._saveQueue();
  }
  const previous = ids.map(id => svc.session(id).snapshot());
  const ninth = svc.session('cli9');
  assert.equal(S.isBlankSession(ninth.snapshot()), true);
  ninth._push({ role: 'user', text: 'new', status: 'done' });
  ninth._saveQueue();
  assert.deepEqual(ids.map(id => svc.session(id).snapshot()), previous);
  svc.disposeAll();
  for (const id of ids) assert.equal(svc.session(id).snapshot().items[0].text, id);
  assert.equal(svc.session('cli9').snapshot().items[0].text, 'new');
  svc.disposeAll();
});

test('a new CLI task never lands in a running session or one that already has a conversation', () => {
  const running = { status: 'running', items: [{}] };
  const used = { status: 'done', items: [{}] };
  const queued = { status: 'idle', items: [], queue: [{}] };
  // phiên đang chọn còn trống ⇒ dùng luôn
  assert.deepEqual(S.targetSessionForNewTask('cli1', ['cli1'], { cli1: { status: 'idle', items: [] } }), { id: 'cli1', create: false });
  assert.deepEqual(S.targetSessionForNewTask('cli1', ['cli1'], {}), { id: 'cli2', create: true }, 'unloaded history is not blank');
  assert.equal(S.isBlankSession({ thread: 'existing', items: [] }), false);
  assert.equal(S.isBlankSession({ pending: { text: 'waiting' } }), false);
  // phiên đang chạy OpenCode ⇒ mở phiên mới
  assert.deepEqual(S.targetSessionForNewTask('cli1', ['cli1'], { cli1: running }), { id: 'cli2', create: true });
  // đã có phiên trống khác ⇒ dùng lại phiên đó
  assert.deepEqual(S.targetSessionForNewTask('cli1', ['cli1', 'cli2', 'cli3'], { cli1: running, cli2: used, cli3: { status: 'idle', items: [] } }), { id: 'cli3', create: false });
  // hàng đợi chặng cũng tính là đang có việc
  assert.deepEqual(S.targetSessionForNewTask('cli1', ['cli1'], { cli1: queued }), { id: 'cli2', create: true });
  // Bảy phiên đã xong và phiên thứ tám đang chạy vẫn cho phép mở phiên mới.
  const ids = ['cli1', 'cli2', 'cli3', 'cli4', 'cli5', 'cli6', 'cli7', 'cli8'];
  const states = Object.fromEntries(ids.map(id => [id, used]));
  states.cli8 = running;
  assert.deepEqual(S.targetSessionForNewTask('cli8', ids, states), { id: 'cli9', create: true });
  states.cli3 = queued;
  assert.deepEqual(S.targetSessionForNewTask('cli1', ids, states), { id: 'cli9', create: true });
});

test('each session keeps its own profile; choosing a CLI in one session does not switch the others', () => {
  const profiles = [
    { id: 'opencode:default', kind: 'opencode', loggedIn: true },
    { id: 'codex:main', kind: 'codex', loggedIn: true },
    { id: 'agy:account1', kind: 'agy', loggedIn: false },
  ];
  let prefs = { profileId: '', bySession: {} };
  prefs = S.rememberSessionProfile(prefs, 'cli1', 'opencode:default');
  prefs = S.rememberSessionProfile(prefs, 'cli2', 'codex:main');
  assert.equal(S.sessionProfileId(prefs, 'cli1', '', profiles), 'opencode:default');
  assert.equal(S.sessionProfileId(prefs, 'cli2', '', profiles), 'codex:main');
  // phiên mới chưa chọn ⇒ lấy lựa chọn gần nhất làm mặc định
  assert.equal(S.sessionProfileId(prefs, 'cli3', '', profiles), 'codex:main');
  // phiên đã chạy bằng một profile (mở lại app, chưa có lựa chọn riêng) ⇒ giữ profile đó
  assert.equal(S.sessionProfileId({ profileId: 'codex:main' }, 'cli4', 'agy:account1', profiles), 'agy:account1');
  // profile đã gỡ ⇒ rơi về profile đã đăng nhập đầu tiên
  assert.equal(S.sessionProfileId({ profileId: 'codex:gone', bySession: { cli1: 'x:y' } }, 'cli1', '', profiles), 'opencode:default');
  assert.equal(S.sessionProfileId({ profileId: '' }, 'cli1', '', []), '');
  // đóng phiên ⇒ bỏ lựa chọn riêng
  const f = S.forgetSession(prefs, 'cli1');
  assert.deepEqual(Object.keys(f.bySession), ['cli2']);
  assert.equal(S.forgetSession(f, 'cli9'), f);
  // giới hạn số phiên được nhớ
  let many = { profileId: '' };
  for (let i = 1; i <= 30; i++) many = S.rememberSessionProfile(many, `cli${i}`, 'codex:main');
  assert.equal(Object.keys(many.bySession).length, 30);
  assert.ok('cli30' in many.bySession && 'cli1' in many.bySession);
});

/* ---------- CliService: hai phiên chạy cùng lúc ---------- */
function manualSpawn() {
  const children = [];
  const impl = (exe, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.stdin = { on() {}, end() {} };
    child.exitCode = null; child.pid = children.length + 1; child.killed = false;
    child.kill = () => { child.killed = true; };
    child.finish = (lines) => {
      for (const l of lines) child.stdout.emit('data', Buffer.from(JSON.stringify(l) + '\n'));
      child.exitCode = 0; child.emit('close', 0);
    };
    children.push({ exe, args, opts, child });
    return child;
  };
  return { impl, children };
}

test('a Codex session started while an agy session runs gets its own process and a fresh conversation', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-par-'));
  cleanup.push(home);
  const root = path.join(home, 'proj'); fs.mkdirSync(root);
  const codexExe = path.join(home, 'codex.exe'), agyExe = path.join(home, 'agy.exe');
  fs.writeFileSync(codexExe, ''); fs.writeFileSync(agyExe, '');
  fs.mkdirSync(path.join(home, '.codex-main'));
  const store = new CliProfileStore(path.join(home, 'ud', 'cli.json'), { home });
  const agy = store.list().find(p => p.kind === 'agy');
  assert.ok(agy, 'agy profile seeded');
  const sp = manualSpawn();
  const svc = new cliLib.CliService({ profiles: store, getRoot: () => root, env: { PATH: '', GPS_CODEX_EXE: codexExe, GPS_AGY_EXE: agyExe }, spawnImpl: sp.impl });

  // phiên 1: agy, đã có hội thoại và đang chạy lượt thứ hai
  const s1 = svc.session('cli1');
  let done1 = new Promise(r => s1.once('finished', r));
  s1.send('task1', { profileId: agy.id });
  sp.children[0].child.finish([{ event: 'init', conversation_id: '73297202-a4a3-4d06-ba98-c8e24619fee7' }, { event: 'result', result: { status: 'SUCCESS' } }]);
  await done1;
  s1.send('task1 tiếp', { profileId: agy.id });
  assert.ok(sp.children[1].args.includes('73297202-a4a3-4d06-ba98-c8e24619fee7'), 'session 1 resumes its own conversation');
  assert.equal(s1.snapshot().status, 'running');

  // phiên 2: Codex, mở trong lúc phiên 1 đang chạy
  const s2 = svc.session('cli2');
  assert.notEqual(s2, s1);
  const done2 = new Promise(r => s2.once('finished', r));
  s2.send('task2', { profileId: 'codex:main' });
  const c2 = sp.children[2];
  assert.equal(c2.exe, codexExe);
  assert.deepEqual(c2.args.slice(0, 2), ['exec', '--json'], 'fresh Codex thread, not a resume');
  assert.ok(!c2.args.some(a => /73297202/.test(a)), 'does not reuse the agy conversation');
  assert.equal(sp.children[1].child.killed, false, 'the running agy process is untouched');
  assert.equal(s1.snapshot().status, 'running');
  c2.child.finish([
    { type: 'thread.started', thread_id: '01a256ef-e86e-7640-8c26-41251c1736f0' },
    { type: 'item.completed', item: { id: 'a', type: 'agent_message', text: 'Bạn chọn cách nào?\nA) Nhanh\nB) Chi tiết' } },
    { type: 'turn.completed', usage: {} }
  ]);
  assert.equal((await done2).status, 'done');
  assert.equal(s1.snapshot().status, 'running', 'session 1 still running after session 2 finished');
  assert.equal(s1.snapshot().thread, '73297202-a4a3-4d06-ba98-c8e24619fee7');
  assert.equal(s2.snapshot().thread, '01a256ef-e86e-7640-8c26-41251c1736f0');
  const { items, replyTo } = s2.snapshot().choices;
  assert.deepEqual(items, ['Nhanh', 'Chi tiết']);
  assert.equal(s1.snapshot().choices, null);
  assert.throws(() => s2.send('Nhanh', { profileId: agy.id, replyTo }), /profile/);
  const resumed = new Promise(r => s2.once('finished', r));
  s2.send('Chi tiết', { profileId: 'codex:main', replyTo });
  assert.equal(s2.snapshot().choices, null);
  assert.ok(sp.children[3].args.includes('01a256ef-e86e-7640-8c26-41251c1736f0'));
  sp.children[3].child.finish([{ type: 'turn.completed', usage: {} }]);
  await resumed;
  assert.throws(() => s2.send('Chi tiết', { profileId: 'codex:main', replyTo }), /hết hạn/);

  done1 = new Promise(r => s1.once('finished', r));
  sp.children[1].child.finish([{ event: 'result', result: { status: 'SUCCESS' } }]);
  assert.equal((await done1).status, 'done');
  for (const s of svc.sessions.values()) s.dispose();
});

/* ---------- UI nối dây ---------- */
test('UI: picking another CLI in a busy session opens a new session; profile choice is per session', () => {
  const ws = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'CliWorkspace.tsx'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.tsx'), 'utf8');
  assert.match(ws, /sessionProfileId\(prefs, sessionId, state\?\.profileId, profiles\)/);
  assert.match(ws, /rememberSessionProfile\(p, sessionId,/);
  assert.match(ws, /onNewSession && b !== profile\?\.kind && !isBlankSession\(state\)\) onNewSession\(b\)/);
  assert.ok(!/updatePrefs\(p => \(\{ \.\.\.p, profileId:/.test(ws), 'no session writes the shared profile directly');
  assert.match(app, /targetSessionForNewTask\(activeCliId, cliIds, cliStates\)/);
  assert.match(app, /onNewSession=\{kind => \{ openCliForTask\(kind\); \}\}/);
  // chọn CLI từ khung nhập Agent cũng đi qua openCliForTask (không chen vào phiên đang chạy)
  const choose = app.slice(app.indexOf('const chooseAgentBackend'), app.indexOf('const chooseAgentBackend') + 700);
  assert.match(choose, /openCliForTask\(b,/);
});

test('cli1 runs in two folders and a queued task keeps its original cwd and history', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-par-'));
  cleanup.push(home);
  const a = path.join(home, 'a'), b = path.join(home, 'b');
  for (const dir of [a, b, path.join(home, '.codex-main')]) fs.mkdirSync(dir);
  const profiles = new CliProfileStore(path.join(home, 'ud', 'cli.json'), { home });
  const sp = manualSpawn(), saved = [];
  let root = a;
  const svc = new cliLib.CliService({
    profiles, getRoot: () => root, getFolders: dir => [{ alias: 'extra', root: dir + '-extra' }],
    sessionDir: path.join(home, 'sessions'), onSave: (dir, slot, data) => saved.push({ dir, slot, data }),
    env: { PATH: '', GPS_CODEX_EXE: process.execPath }, spawnImpl: sp.impl
  });
  const opts = { profileId: 'codex:main' };
  const first = svc.session('cli1');
  first.send('A one', opts);
  first.enqueue('A two', opts);
  root = b;
  const second = svc.session('cli1');
  assert.notEqual(first, second);
  second.send('B one', opts);
  assert.equal([...svc.allSessions()].length, 2);
  const finish = i => sp.children[i].child.finish([{ type: 'turn.completed', usage: {} }]);
  finish(0);
  for (let i = 0; i < 50 && sp.children.length < 3; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(sp.children.map(c => c.opts.cwd), [a, b, a]);
  assert.ok(sp.children[2].args.includes(a + '-extra'));
  assert.equal(second.snapshot().status, 'running');
  finish(1);
  assert.equal(first.snapshot().status, 'running');
  finish(2);
  assert.ok(saved.some(row => row.dir === a && row.data.items.some(item => item.text === 'A two')));
  assert.ok(saved.filter(row => row.dir === b).every(row => !row.data.items.some(item => item.text === 'A two')));
  svc.closeSession('cli1');
  root = a;
  assert.equal(svc.session('cli1'), first);
  assert.equal(first.snapshot().status, 'done');
  svc.disposeAll();
  assert.equal([...svc.allSessions()].length, 0);
});
