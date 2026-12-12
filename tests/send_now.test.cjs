'use strict';
// "Gửi ngay" và "Xếp hàng" khi đang có việc chạy: Agent (Gemini giả), CLI (tiến trình thật, CLI giả), Chat (hàm thuần).
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const ts = require('typescript');
const workspace = require('../desktop/workspace.cjs');
const tools = require('../desktop/tools.cjs');
const { Bridge } = require('../desktop/bridge.cjs');
const { CheckpointStore } = require('../desktop/checkpoints.cjs');
const { AgentRunner } = require('../desktop/agent.cjs');
const { CliProfileStore } = require('../desktop/cli-profiles.cjs');
const cliLib = require('../desktop/cli-runner.cjs');

const FENCE = '`'.repeat(3);
const call = body => `${FENCE}gps-tool\n${body}\n${FENCE}`;
const FINISH = call('tool: finish\n---\nXong.');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
let cleanup = [];
afterEach(() => { for (const p of cleanup) fs.rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); cleanup = []; });
function tmp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-now-')); cleanup.push(d); return d; }

/** script(turn, index) trả null ⇒ Gemini chưa trả lời (đang "suy nghĩ"). */
function agentEnv(script, extra = {}) {
  const base = tmp(), root = path.join(base, 'proj');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'a.txt'), 'một\n');
  const bridge = new Bridge();
  const runner = new AgentRunner({ bridge, workspace, tools, checkpoints: new CheckpointStore(path.join(base, 'cp')), getRoot: () => root, ...extra });
  const turns = [];
  bridge.on('job', pub => {
    if (pub.status !== 'queued') return;
    const job = bridge.getJob(pub.id);
    turns.push({ id: job.id, prompt: job.prompt, newChat: job.newChat, attachments: job.attachments, expectConversation: job.expectConversation });
    const i = turns.length - 1;
    setImmediate(() => {
      const answer = script(turns[i], i);
      if (answer == null || job.status === 'cancelled') return;
      bridge.setJob(job, { status: 'final', answer, conversationUrl: 'https://gemini.google.com/app/conv1' });
    });
  });
  return { root, bridge, runner, turns };
}
async function until(pred, what = 'condition', ms = 8000) {
  const end = Date.now() + ms;
  while (!pred()) { if (Date.now() > end) throw new Error('timeout: ' + what); await new Promise(r => setTimeout(r, 10)); }
}

/* ---------- Agent ---------- */
test('agent: send now interrupts the pending Gemini reply and resends that turn with the new message', async () => {
  const env = agentEnv((_t, i) => (i === 0 ? call('tool: read_file\npath: a.txt') : i === 1 ? null : FINISH));
  env.runner.start('Đọc file');
  await until(() => env.turns.length === 2, 'second turn');
  env.runner.enqueuePrompt('Việc để sau');
  env.runner.steer('Dùng tiếng Anh nhé');
  await until(() => env.runner.run.status === 'done', 'done');
  assert.equal(env.bridge.getJob(env.turns[1].id).status, 'cancelled', 'the tab is told to stop the old reply');
  const t = env.turns[2];
  assert.match(t.prompt, /tool=read_file/, 'the tool result of the interrupted turn is sent again');
  assert.match(t.prompt, /CHƯA chạy lệnh nào/);
  assert.match(t.prompt, /Tin nhắn mới từ người dùng:\nDùng tiếng Anh nhé/);
  assert.equal(t.newChat, false);
  assert.equal(t.expectConversation, 'https://gemini.google.com/app/conv1');
  assert.ok(!t.prompt.includes('Việc để sau'), 'queued work stays queued');
  assert.match(env.turns[3].prompt, /Việc để sau/, 'and still runs after the current stage');
  assert.equal(env.turns.length, 4);
});

test('agent: interrupting the very first turn keeps the system prompt, goal and images in a new chat', async () => {
  const env = agentEnv((_t, i) => (i === 0 ? null : FINISH));
  env.runner.attach('loi.png', PNG);
  env.runner.start('Mục tiêu đầu');
  await until(() => env.turns.length === 1);
  env.runner.attach('them.png', PNG);
  env.runner.steer('Thêm ảnh này');
  await until(() => env.runner.run.status === 'done');
  assert.equal(env.turns[1].newChat, true);
  assert.match(env.turns[1].prompt, /### edit_file/);
  assert.match(env.turns[1].prompt, /Mục tiêu đầu[\s\S]*Thêm ảnh này/);
  assert.equal(env.turns[1].attachments.length, 2);
});

test('agent: more than 3 images across the interrupted turn is refused instead of dropped silently', async () => {
  const env = agentEnv(() => null);
  env.runner.attach('1.png', PNG); env.runner.attach('2.png', PNG);
  env.runner.start('x');
  await until(() => env.turns.length === 1);
  env.runner.attach('3.png', PNG); env.runner.attach('4.png', PNG);
  assert.throws(() => env.runner.steer('thêm'), /tối đa 3 ảnh/);
  assert.equal(env.turns.length, 1, 'the running reply is untouched');
  assert.equal(env.runner.attachments.length, 2);
  env.runner.cancel();
});

test('agent: a message sent while an approval waits never decides it; the rest of that turn is skipped', async () => {
  const write = n => call(`tool: write_file\npath: ${n}.txt\n---\n${n}`);
  const env = agentEnv((_t, i) => (i === 0 ? `${write('x')}\n${write('y')}` : FINISH));
  env.runner.start('Tạo hai file');
  await until(() => env.runner.run.status === 'waiting_approval');
  env.runner.steer('Không cần file y nữa');
  assert.equal(env.runner.run.status, 'waiting_approval');
  assert.equal(env.turns.length, 1);
  assert.equal(fs.existsSync(path.join(env.root, 'x.txt')), false);
  await env.runner.approve(env.runner.pending[0].id, 'approve');
  await until(() => env.runner.run.status === 'done');
  assert.equal(fs.existsSync(path.join(env.root, 'x.txt')), true);
  assert.equal(fs.existsSync(path.join(env.root, 'y.txt')), false);
  assert.match(env.turns[1].prompt, /status=skipped/);
  assert.match(env.turns[1].prompt, /Không cần file y nữa/);
});

test('agent: Stop drops an undelivered message and an idle session just replies', async () => {
  const env = agentEnv((_t, i) => (i === 0 ? call('tool: write_file\npath: x.txt\n---\nx') : FINISH));
  env.runner.start('x');
  await until(() => env.runner.run.status === 'waiting_approval');
  env.runner.steer('tin nhắn cũ');
  env.runner.cancel();
  await until(() => !env.runner._running);
  env.runner.steer('làm lại');
  await until(() => env.runner.run.status === 'done');
  assert.equal(env.turns.length, 2);
  assert.match(env.turns[1].prompt, /làm lại/);
  assert.ok(!env.turns[1].prompt.includes('tin nhắn cũ'));
});

test('agent: one queued item can be sent right away, the others keep their order', async () => {
  const env = agentEnv((_t, i) => (i === 0 ? null : FINISH));
  env.runner.start('x');
  await until(() => env.turns.length === 1);
  for (const q of ['A', 'B', 'C']) env.runner.enqueuePrompt('việc ' + q);
  env.runner.sendQueuedNow(env.runner.queue[1].id);
  assert.deepEqual(env.runner.queue.map(q => q.text), ['việc A', 'việc C']);
  assert.throws(() => env.runner.sendQueuedNow('khong-co'), /không còn/);
  await until(() => env.runner.run.status === 'done' && !env.runner.queue.length);
  assert.deepEqual(env.turns.slice(1).map(t => /việc [ABC]$/.exec(t.prompt)?.[0]), ['việc B', 'việc A', 'việc C']);
});

/* ---------- CLI ---------- */
const THREAD = '01a256ef-e86e-7640-8c26-41251c1736f0';
/** Codex giả: chạy thật như một tiến trình. Prompt có "LÂU" ⇒ treo tới khi bị dừng. */
function cliEnv({ announceThread = true } = {}) {
  const home = tmp(), root = path.join(home, 'proj');
  fs.mkdirSync(root);
  fs.mkdirSync(path.join(home, '.codex-main'));
  const script = path.join(home, 'fake.cjs');
  fs.writeFileSync(script, `let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
    const out=o=>process.stdout.write(JSON.stringify(o)+'\\n');
    const slow=/^LÂU/.test(s);
    if(${announceThread}||!slow)out({type:'thread.started',thread_id:'${THREAD}'});
    out({type:'item.completed',item:{id:'1',type:'agent_message',text:'nhận'}});
    if(slow)setInterval(()=>{},1000);else out({type:'turn.completed',usage:{}});
  });`);
  const store = new CliProfileStore(path.join(home, 'ud', 'cli.json'), { home });
  const calls = [];
  const spawnImpl = (_exe, args, opts) => {
    const child = spawn(process.execPath, [script], { ...opts, env: process.env });
    const c = { args, stdin: '', child };
    const end = child.stdin.end.bind(child.stdin);
    child.stdin.end = t => { c.stdin = String(t || ''); return end(t); };
    calls.push(c);
    return child;
  };
  const session = new cliLib.CliSession({ id: 'c1', profiles: store, getRoot: () => root, spawnImpl, env: { PATH: '', GPS_CODEX_EXE: process.execPath }, attachDir: path.join(home, 'att') });
  return { session, calls };
}
const OPTS = { profileId: 'codex:main' };

test('cli: send now stops the running turn, resumes the same conversation and leaves the queue alone', async () => {
  const { session, calls } = cliEnv();
  const seen = [];
  session.on('finished', f => seen.push(f.status));
  session.send('LÂU việc một', OPTS);
  await until(() => session.state.items.some(i => i.role === 'assistant'), 'first output');
  session.enqueue('việc để sau', OPTS);
  assert.deepEqual(session.sendNow('đổi hướng', OPTS), { ok: true, interrupted: true });
  session.sendNow('và thêm ý này', { ...OPTS, attachments: [{ name: 'n.txt', base64: Buffer.from('ghi chú').toString('base64') }] });
  await until(() => seen.length === 3, 'all turns');
  assert.deepEqual(seen, ['interrupted', 'done', 'done']);
  assert.notEqual(calls[0].child.exitCode ?? calls[0].child.signalCode, null, 'the old process is really gone');
  assert.deepEqual(calls[1].args.slice(0, 2), ['exec', 'resume']);
  assert.equal(calls[1].args.at(-2), THREAD);
  assert.match(calls[1].stdin, /ngắt giữa chừng[\s\S]*đổi hướng\n\nvà thêm ý này[\s\S]*ghi chú/);
  assert.ok(!calls[1].stdin.includes('việc một'), 'the CLI already has the old request');
  assert.equal(calls[2].stdin, 'việc để sau');
  assert.deepEqual(session.state.items.filter(i => i.role === 'user').map(i => i.text), ['LÂU việc một', 'đổi hướng\n\nvà thêm ý này', 'việc để sau']);
});

test('cli: interrupted before the CLI reported a conversation id, the old request is repeated', async () => {
  const { session, calls } = cliEnv({ announceThread: false });
  session.send('LÂU việc một', OPTS);
  await until(() => session.state.items.some(i => i.role === 'assistant'));
  session.sendNow('đổi hướng', OPTS);
  await until(() => session.state.status === 'done');
  assert.ok(!calls[1].args.includes('resume'));
  assert.match(calls[1].stdin, /Yêu cầu bị ngắt:\nLÂU việc một\n\nTin nhắn mới:\nđổi hướng/);
});

test('cli: Stop right after send now keeps the message at the head of the queue; a queued item can be sent right away', async () => {
  const { session, calls } = cliEnv();
  session.send('LÂU một', OPTS);
  await until(() => session.state.items.some(i => i.role === 'assistant'));
  session.sendNow('hai', OPTS);
  session.cancel();
  await until(() => session.state.status === 'cancelled');
  assert.equal(calls.length, 1, 'nothing runs after Stop');
  assert.deepEqual(session.snapshot().queue.map(q => q.text), ['hai'], 'the message is not lost');
  session.removeQueued(session.state.queue[0].id);
  session.send('LÂU ba', OPTS);
  session.enqueue('A', OPTS); session.enqueue('B', OPTS);
  await until(() => session.state.items.filter(i => i.role === 'assistant').length === 2);
  session.sendQueuedNow(session.state.queue[1].id);
  await until(() => calls.length === 4 && session.state.status === 'done');
  assert.match(calls[2].stdin, /B$/);
  assert.equal(calls[3].stdin, 'A');
});

/* ---------- Chat + cách gửi ---------- */
function loadTs(rel) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', rel), 'utf8');
  const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', 'require', out)(module, module.exports, () => ({}));
  return module.exports;
}
const M = loadTs('utils/sendMode.ts');

test('chat: the queue only advances after the reply it waits for has finished', () => {
  const q = [{ id: 'q', text: 'tiếp', tool: '', analysisMode: 'general', afterJobId: '3' }];
  const msg = (status, jobId = '3') => ({ role: 'assistant', jobId, status });
  assert.equal(M.nextChatItem(q, [msg('streaming')], true), null);
  assert.equal(M.nextChatItem(q, [msg('final')], false), q[0]);
  for (const s of ['error', 'cancelled']) assert.equal(M.nextChatItem(q, [msg(s)], false), null, s + ' pauses the queue');
  assert.equal(M.nextChatItem(q, [msg('final'), msg('error')], false), null, 'job ids restart per launch: the newest one counts');
  assert.equal(M.nextChatItem([], [msg('final')], false), null);
});

test('chat: a restored queue is validated and never sends by itself', () => {
  const raw = JSON.stringify({ s1: [{ id: 'a', text: 'x', afterJobId: '3', tool: 5 }, { id: 1, text: 'y' }, { id: 'b', text: ' ' }], s2: 'hỏng' });
  const queues = M.parseChatQueues(raw);
  assert.deepEqual(queues, { s1: [{ id: 'a', text: 'x', tool: '', analysisMode: '', afterJobId: '' }] });
  assert.equal(M.nextChatItem(queues.s1, [{ role: 'assistant', jobId: '3', status: 'final' }], false), null);
  for (const bad of [null, '{', '[]', 'null']) assert.deepEqual(M.parseChatQueues(bad), {});
});

test('send mode: direct by default, Ctrl+Enter uses the other mode, an interrupted question is repeated', () => {
  assert.equal(M.parseSendMode(null), 'now');
  assert.equal(M.parseSendMode('queue'), 'queue');
  assert.equal(M.modeForKey('now', { ctrlKey: false, metaKey: false }), 'now');
  assert.equal(M.modeForKey('now', { ctrlKey: true, metaKey: false }), 'queue');
  assert.equal(M.modeForKey('queue', { ctrlKey: false, metaKey: true }), 'now');
  assert.equal(M.withInterrupted('mới', ''), 'mới');
  assert.match(M.withInterrupted('mới', 'cũ'), /cũ[\s\S]*mới$/);
});
