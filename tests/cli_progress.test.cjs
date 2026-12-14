'use strict';
// Khung CLI: kế hoạch của từng CLI, ký hiệu tạo/sửa/xoá/đổi tên, số dòng thêm/bớt. CLI giả là tiến trình thật sửa file thật.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const ts = require('typescript');
const cliLib = require('../desktop/cli-runner.cjs');
const { ChangeTracker, FileCache, countLines } = require('../desktop/cli-changes.cjs');
const { CliProfileStore } = require('../desktop/cli-profiles.cjs');

function loadTs(file) {
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { compilerOptions: { module: 'CommonJS', target: 'ES2022' } }).outputText;
  const m = { exports: {} }; new Function('module', 'exports', 'require', js)(m, m.exports, require); return m.exports;
}
const ui = loadTs('src/utils/cliTranscript.ts');

let dirs = [], services = [];
afterEach(() => {
  for (const s of services) s.disposeAll();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  dirs = []; services = [];
});
function tmp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-prog-')); dirs.push(d); return d; }
function write(root, files) { for (const [p, text] of Object.entries(files)) { const f = path.join(root, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); } }
const until = async (fn, what) => { const end = Date.now() + 8000; while (!fn()) { if (Date.now() > end) throw new Error('timeout: ' + what); await new Promise(r => setTimeout(r, 15)); } };

/** Codex giả: mỗi dòng prompt là mã JS chạy trong thư mục dự án; `ev(kind, file)` báo như Codex. */
function service(files, { rejectFlag = false, progress = true } = {}) {
  const home = tmp(), root = path.join(home, 'proj');
  fs.mkdirSync(path.join(home, '.codex-main'), { recursive: true }); fs.mkdirSync(root); write(root, files);
  const script = path.join(home, 'fake.cjs');
  fs.writeFileSync(script, `let s='';process.stdin.on('data',d=>s+=d).on('end',async()=>{
    if(${rejectFlag}&&process.argv.join(' ').includes('tools.update_plan')){console.error('Error loading config.toml: invalid type in \`tools.update_plan\`');process.exit(1)}
    const fs=require('fs'),path=require('path');const out=o=>process.stdout.write(JSON.stringify(o)+'\\n');let n=0;
    const ev=(kind,f)=>out({type:'item.completed',item:{id:'f'+(++n),type:'file_change',changes:[{path:path.resolve(f),kind}],status:'completed'}});
    const say=t=>out({type:'item.completed',item:{id:'m'+(++n),type:'agent_message',text:t}});
    out({type:'thread.started',thread_id:'01a256ef-e86e-7640-8c26-41251c1736f0'});
    await new Promise(r=>setTimeout(r,250));
    await eval('(async()=>{'+s.split('\\n\\n## ')[0]+'})()');
    say('xong');out({type:'turn.completed',usage:{}});
  });`);
  const calls = [];
  const spawnImpl = (_exe, args, opts) => { const c = spawn(process.execPath, [script, ...args], { ...opts, env: process.env }); const call = { args, stdin: '' }; const end = c.stdin.end.bind(c.stdin); c.stdin.end = t => { call.stdin = String(t || ''); return end(t); }; calls.push(call); return c; };
  const profiles = new CliProfileStore(path.join(home, 'ud', 'cli.json'), { home });
  const svc = new cliLib.CliService({ profiles, getRoot: () => root, getFolders: () => [], spawnImpl, env: { PATH: '', GPS_CODEX_EXE: process.execPath }, attachDir: path.join(home, 'att'), progress });
  services.push(svc);
  const run = async (code, sid = 'cli1') => {
    const s = svc.session(sid), done = new Promise(r => s.once('finished', r));
    s.send(code, { profileId: 'codex:main' });
    assert.equal((await done).status, 'done', s.state.error);
    await until(() => !s.state.items.some(i => i.role === 'changes' && i.status === 'running'), 'so thay đổi');
    return s.snapshot().items;
  };
  return { svc, root, calls, run };
}
const last = items => items.filter(i => i.role === 'changes').at(-1).changes;

test('line counts match a minimal diff, including edits at both ends of a long file', () => {
  assert.deepEqual(countLines('mot\nhai\nba\n', 'mot\nHAI\nba\nbon\n'), { added: 2, removed: 1 });
  assert.deepEqual(countLines('', 'a\nb\n'), { added: 2, removed: 0 });
  assert.deepEqual(countLines('a\r\nb\r\n', 'a\nb\n'), { added: 0, removed: 0 }, 'chỉ đổi kiểu xuống dòng');
  const a = Array.from({ length: 12000 }, (_, i) => 'd' + i), b = a.slice(); b[0] = 'x'; b.push('y');
  assert.deepEqual(countLines(a.join('\n'), b.join('\n')), { added: 2, removed: 1 });
});

test('each edit shows its own kind and line count, and the turn ends with the net changes', async () => {
  const e = service({ 'a.txt': 'mot\nhai\nba\n', 'b.txt': 'x\ny\n' });
  const items = await e.run(`
    fs.writeFileSync('moi.txt','1\\n2\\n3\\n');ev('add','moi.txt');
    fs.writeFileSync('a.txt','mot\\nHAI\\nba\\nbon\\n');ev('update','a.txt');
    await new Promise(r=>setTimeout(r,300));
    fs.writeFileSync('a.txt','mot\\nHAI\\nba\\n');ev('update','a.txt');
    fs.rmSync('b.txt');ev('delete','b.txt');`);
  assert.deepEqual(items.filter(i => i.role === 'file').flatMap(i => i.changes), [
    { path: 'moi.txt', kind: 'add', added: 3, removed: 0 },
    { path: 'a.txt', kind: 'update', added: 2, removed: 1 },
    { path: 'a.txt', kind: 'update', added: 0, removed: 1 },
    { path: 'b.txt', kind: 'delete', added: 0, removed: 2 }
  ]);
  assert.deepEqual(last(items), [
    { path: 'a.txt', kind: 'update', added: 1, removed: 1 },
    { path: 'b.txt', kind: 'delete', added: 0, removed: 2 },
    { path: 'moi.txt', kind: 'add', added: 3, removed: 0 }
  ]);
  assert.equal(items.at(-1).role, 'changes', 'tổng kết nằm cuối lượt');
});

test('files changed by shell commands are found too; moves are shown as renames', async () => {
  const e = service({ 'src/cu.ts': 'a\nb\nc\n', 'src/xoa.ts': 'q\n', 'src/sua.ts': '1\n2\n' });
  const items = await e.run(`fs.renameSync('src/cu.ts','src/ten-moi.ts');fs.rmSync('src/xoa.ts');fs.appendFileSync('src/sua.ts','3\\n');`);
  assert.deepEqual(last(items), [
    { path: 'src/sua.ts', kind: 'update', added: 1, removed: 0, viaShell: true },
    { path: 'src/ten-moi.ts', kind: 'rename', added: 0, removed: 0, viaShell: true, from: 'src/cu.ts' },
    { path: 'src/xoa.ts', kind: 'delete', added: 0, removed: 1, viaShell: true }
  ]);
  const again = await e.run(`say('chỉ trả lời')`);
  assert.deepEqual(last(again), [], 'lượt sau so với đầu lượt đó, không cộng dồn');
});

test('secrets are never read and ignored folders only show what the CLI reported', async () => {
  const e = service({ '.env': 'K=1\n', '.gitignore': 'tam/\n', 'tam/x.txt': 'a\n' });
  const items = await e.run(`fs.writeFileSync('.env','K=bi-mat\\nB=2\\n');ev('update','.env');fs.writeFileSync('tam/y.txt','a\\n');fs.writeFileSync('tam/x.txt','a\\nb\\n');ev('update','tam/x.txt');`);
  const env = items.find(i => i.role === 'file' && i.title === '.env').changes[0];
  assert.deepEqual(env, { path: '.env', kind: 'update' });
  assert.ok(!JSON.stringify(items).includes('"tam/y.txt"'));
  assert.deepEqual(last(items).map(c => [c.path, c.added]), [['.env', undefined], ['tam/x.txt', undefined]]);
  for (const c of e.svc.progress.cache.map.values()) assert.ok(!/bi-mat|K=1/.test(c.text || ''));
});

test('editing an existing image or other unlisted file is not shown as a new file', async () => {
  const e = service({ 'anh.png': 'cũ', 'node_modules/x/i.js': '1\n' });
  const items = await e.run(`fs.writeFileSync('anh.png','mới');ev('update','anh.png');fs.writeFileSync('node_modules/x/i.js','2\\n');ev('update','node_modules/x/i.js');fs.writeFileSync('moi.ts','1\\n');ev('update','moi.ts');`);
  assert.deepEqual(last(items).map(c => [c.path, c.kind]), [['anh.png', 'update'], ['moi.ts', 'add'], ['node_modules/x/i.js', 'update']]);
});

test('a parallel session’s reported files are not counted as this session’s changes', async () => {
  const root = tmp(); write(root, { 'a.txt': '1\n', 'b.txt': '1\n' });
  const shared = { cache: new FileCache(), edits: new Map() };
  const one = new ChangeTracker({ roots: [root], owner: 'cli1', ...shared }), two = new ChangeTracker({ roots: [root], owner: 'cli2', ...shared });
  await Promise.all([one.ready, two.ready]);
  write(root, { 'a.txt': '1\n2\n' }); one.step('a.txt', 'update');
  write(root, { 'b.txt': '1\n2\n3\n' }); two.step('b.txt', 'update');
  assert.deepEqual((await one.finish()).files.map(f => path.basename(f.path)), ['a.txt']);
  assert.deepEqual((await two.finish()).files.map(f => [path.basename(f.path), f.added]), [['b.txt', 2]]);
});

test('an edit made before the starting copy was taken shows no number instead of a wrong one', async () => {
  const root = tmp(); write(root, { 'a.txt': '1\n2\n' });
  const t = new ChangeTracker({ roots: [root] });
  write(root, { 'a.txt': '1\n2\n3\n' });
  assert.deepEqual(t.step('a.txt', 'update'), { kind: 'update' });
  assert.deepEqual(t.step('a.txt', 'update', { added: 1, removed: 0 }), { kind: 'update', added: 1, removed: 0 }, 'dùng số CLI báo');
  const r = await t.finish();
  assert.equal(r.files.length, 1);
});

test('plans from every CLI become the same checklist', () => {
  const feed = (parse, evs) => { const s = new cliLib.CliSession({ id: 't', profiles: null, getRoot: () => null }); for (const ev of evs) for (const op of parse(ev)) s.apply(op); return s.snapshot().items; };
  const shape = items => items.filter(i => i.role === 'plan').map(i => i.items.map(x => [x.text, x.status]));
  const want = [[['Đọc', 'done'], ['Sửa', 'in_progress'], ['Thử', 'pending']]];
  const codex = [0, 1].map(n => ({ type: n ? 'item.updated' : 'item.started', item: { id: 'i1', type: 'todo_list', items: ['Đọc', 'Sửa', 'Thử'].map((text, i) => ({ text, completed: i < n })) } }));
  assert.deepEqual(shape(feed(cliLib.codexEventOps, codex)), want);
  const agy = [['in_progress', 'pending', 'pending'], ['done', 'in_progress', 'pending']].map((st, i) => ({ event: 'step_update', step_update: { step_index: i, state: 'DONE', step_type: 'tool', tool_name: 'update_steps', tool_info: { parameters: { steps: ['Đọc', 'Sửa', 'Thử'].map((title, k) => ({ title, status: st[k] })) } } } }));
  assert.deepEqual(shape(feed(cliLib.agyEventOps, agy)), want, 'cập nhật tại chỗ, không thêm mục mới');
  const oc = feed(cliLib.opencodeParser(), [
    { type: 'text', part: { id: 'p1', text: 'Tôi bắt đầu.\n\n```amee-plan\n- [~] Đọc\n- [ ] Sửa\n- [ ] Thử\n```', time: { end: 1 } } },
    { type: 'text', part: { id: 'p2', text: '```amee-plan\n- [x] Đọc\n- [~] Sửa\n- [ ] Thử\n```\n', time: { end: 1 } } }
  ]);
  assert.deepEqual(shape(oc), want);
  assert.deepEqual(oc.filter(i => i.role === 'assistant').map(i => i.text), ['Tôi bắt đầu.'], 'khối kế hoạch không hiện lại trong lời văn');
  const code = '```md\n- [ ] ví dụ\n```';
  assert.deepEqual(feed(cliLib.opencodeParser(), [{ type: 'text', part: { id: 'p', text: code, time: { end: 1 } } }]).map(i => i.text), [code]);
});

test('the plan request goes out once per conversation and never shows in the user message', async () => {
  const e = service({});
  const items = await e.run(`say('một')`); await e.run(`say('hai')`);
  assert.match(e.calls[0].stdin, /## KẾ HOẠCH[\s\S]*update_plan/);
  assert.doesNotMatch(e.calls[1].stdin, /KẾ HOẠCH/);
  assert.equal(items[0].text, `say('một')`);
  for (const c of e.calls) assert.ok(c.args.includes('tools.update_plan={enabled=true}'));
  const plain = service({}, { progress: false }); await new Promise(r => { const s = plain.svc.session('cli1'); s.once('finished', r); s.send(`say('x')`, { profileId: 'codex:main' }); });
  assert.equal(plain.calls[0].stdin, `say('x')`); assert.ok(!plain.calls[0].args.includes('tools.update_plan={enabled=true}'));
});

test('a Codex build that rejects the plan setting still runs the request', async () => {
  const e = service({}, { rejectFlag: true }), s = e.svc.session('cli1');
  const done = new Promise(r => s.on('finished', r));
  s.send(`say('được')`, { profileId: 'codex:main' });
  assert.equal((await done).status, 'done');
  assert.equal(e.calls.length, 2); assert.ok(!e.calls[1].args.join(' ').includes('update_plan'));
  assert.deepEqual(s.snapshot().items.filter(i => i.role !== 'changes').map(i => i.role), ['user', 'assistant', 'assistant'], 'một tin của người dùng, hai câu trả lời, không hiện lỗi');
  await e.run(`say('nữa')`); assert.equal(e.calls.length, 3);
});

test('transcript helpers: step icons and the pinned plan', () => {
  const kind = (title, role = 'tool') => ui.toolKind({ id: '1', role, title });
  assert.deepEqual(['"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'Get-Content a.ts\'', 'rg -n x', 'Remove-Item b.txt', 'npm test', 'Tìm web: thời tiết', 'github.list_prs', 'read_file · a.ts', 'python a.py'].map(x => kind(x)), ['read', 'search', 'delete', 'command', 'web', 'mcp', 'read', 'command']);
  assert.equal(kind('', 'thinking'), 'think');
  assert.deepEqual(['add', 'write_file', 'delete', 'move_file', 'update'].map(ui.changeKind), ['add', 'update', 'delete', 'rename', 'update']);
  assert.deepEqual(ui.changeTotals([{ added: 2, removed: 1 }, {}, { added: 3, removed: 0 }]), { added: 5, removed: 1 });
  assert.deepEqual(ui.changeTotals([{}]), {});
  const u = { id: 'u', role: 'user' }, plan = done => ({ id: 'p', role: 'plan', items: [{ text: 'a', done: true }, { text: 'b', done }] });
  assert.equal(ui.pinnedPlan([u, plan(true)]).id, 'p');
  assert.equal(ui.pinnedPlan([u, plan(true), u]), null, 'đã xong và có yêu cầu mới ⇒ trả về transcript');
  assert.equal(ui.pinnedPlan([u, plan(false), u]).items[1].status, 'pending', 'còn dở thì vẫn ghim');
});
