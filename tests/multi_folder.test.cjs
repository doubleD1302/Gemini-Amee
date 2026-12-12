'use strict';
// Nhiều thư mục mở cùng lúc: đường dẫn `tên:/…`, ranh giới an toàn từng thư mục, Agent, Git, CLI, kho dự án.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const workspace = require('../desktop/workspace.cjs');
const tools = require('../desktop/tools.cjs');
const git = require('../desktop/git.cjs');
const { Bridge } = require('../desktop/bridge.cjs');
const { CheckpointStore } = require('../desktop/checkpoints.cjs');
const { AgentRunner } = require('../desktop/agent.cjs');
const { ProjectStore } = require('../desktop/projects.cjs');
const { CliProfileStore } = require('../desktop/cli-profiles.cjs');
const cliLib = require('../desktop/cli-runner.cjs');

let cleanup = [];
afterEach(() => { for (const p of cleanup) fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); cleanup = []; });

function write(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
}
/** web = thư mục chính, api = thư mục mở kèm, ngoai = thư mục không được mở. */
function fixture(options) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'amee-multi-')));
  cleanup.push(base);
  const make = (name, files = {}) => { const dir = path.join(base, name); fs.mkdirSync(dir, { recursive: true }); write(dir, files); return dir; };
  const web = make('web', { 'src/app.ts': 'export const web = 1;\n', 'README.md': '# Web\n' });
  const api = make('api', { 'src/server.ts': 'export const serverPort = 8080;\n', 'src/app.ts': 'export const api = 1;\n', '.env': 'KEY=bi-mat', '.gitignore': 'tam/\n', 'tam/x.ts': 'x' });
  const other = make('ngoai', { 'a.ts': 'export const outside = 1;\n' });
  workspace.clearScanCache();
  workspace.setExtraFolders(web, [api], options);
  return { base, make, web, api, other };
}
const ctxOf = (env, extra = {}) => ({ root: env.web, source: 'agent', checkpoints: new CheckpointStore(path.join(env.base, 'cp')), ...extra });
const run = (name, ctx, args) => tools.TOOLS[name].run(ctx, args);

test('the index, reads and searches cover every open folder; the primary folder keeps its plain paths', async () => {
  const env = fixture();
  const index = workspace.scanProject(env.web);
  const paths = index.files.map(f => f.path);
  for (const p of ['src/app.ts', 'README.md', 'api:/src/app.ts', 'api:/src/server.ts']) assert.ok(paths.includes(p), p);
  assert.ok(!paths.some(p => /\.env|tam\//.test(p)), 'mỗi thư mục vẫn áp dụng luật chặn và .gitignore của riêng nó');
  assert.deepEqual(index.extras.map(f => [f.alias, f.fileCount, f.missing]), [['api', 3, false]]);
  assert.equal(workspace.readProjectFile(env.web, 'src/app.ts').content, 'export const web = 1;\n');
  assert.equal(workspace.readProjectFile(env.web, 'api:/src/app.ts').content, 'export const api = 1;\n');
  assert.equal(workspace.readProjectFile(env.web, 'API:\\src\\app.ts').content, 'export const api = 1;\n');
  const hits = await workspace.grepProject(env.web, 'serverPort');
  assert.deepEqual(hits.map(h => h.path), ['api:/src/server.ts']);
  assert.deepEqual((await workspace.grepProject(env.web, 'export', { pathPrefix: 'api:/src' })).map(h => h.path), ['api:/src/app.ts', 'api:/src/server.ts']);
  assert.deepEqual((await workspace.grepProject(env.web, 'serverPort', { single: true })), []);
  assert.equal(workspace.searchCode(env.web, 'serverPort').results[0].path, 'api:/src/server.ts');
  // Đúng một thư mục khi được yêu cầu (worktree, trợ lý gợi ý).
  assert.ok(workspace.scanFolder(env.web).files.every(f => !f.path.includes(':')));
  // Tắt thư mục ⇒ hết quyền ngay.
  workspace.setExtraFolders(env.web, []);
  assert.ok(workspace.scanProject(env.web).files.every(f => !f.path.includes(':')));
  assert.throws(() => workspace.readProjectFile(env.web, 'api:/src/app.ts'));
});

test('each folder keeps its own boundary: no escapes, secrets, unopened folders or swapped junctions', () => {
  const env = fixture();
  for (const p of ['api:/../ngoai/a.ts', 'api:/../web/src/app.ts', 'api:/.env', 'ngoai:/a.ts', 'api:/', 'api:', 'api:/C:/x.ts']) {
    assert.throws(() => workspace.readProjectFile(env.web, p), undefined, p);
    assert.throws(() => workspace.writeProjectFile(env.web, p, 'x'), undefined, p);
  }
  assert.throws(() => workspace.readProjectFile(env.web, 'ngoai:/a.ts'), /Không có thư mục "ngoai"/);
  const link = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(env.other, path.join(env.api, 'link'), link);
  assert.throws(() => workspace.writeProjectFile(env.web, 'api:/link/b.ts', 'x'));
  assert.equal(fs.existsSync(path.join(env.other, 'b.ts')), false);
  // Thư mục đã chọn bị thay bằng junction sang chỗ khác ⇒ không đi theo, thư mục chính vẫn dùng được.
  fs.renameSync(env.api, env.api + '-cu');
  fs.symlinkSync(env.other, env.api, link);
  workspace.clearScanCache();
  assert.throws(() => workspace.readProjectFile(env.web, 'api:/a.ts'), /Không mở được thư mục "api"/);
  const index = workspace.scanProject(env.web);
  assert.equal(index.extras[0].missing, true);
  assert.ok(index.files.some(f => f.path === 'src/app.ts'));
});

test('aliases stay unique and readable; nested and duplicate folders are not opened twice', () => {
  const env = fixture();
  const twin = env.make('khach/api', { 'b.ts': 'b' });
  const viet = env.make('Máy tính Đỏ', { 'c.ts': 'c' });
  const nested = env.make('web/packages/ui', { 'd.ts': 'd' });
  const list = workspace.setExtraFolders(env.web, [env.api, twin, viet, nested, env.api, env.web, path.join(env.base, 'khong-co')]);
  assert.deepEqual(list.map(f => f.root), [env.api, twin, viet]);
  assert.equal(list[0].alias, 'api');
  assert.match(list[1].alias, /^api-[0-9a-f]{4}$/);
  assert.equal(list[2].alias, 'May-tinh-Do');
  assert.equal(workspace.readProjectFile(env.web, `${list[1].alias}:/b.ts`).content, 'b');
});

test('chat context names the extra folders, includes their files and honours @name:/ pins', () => {
  const env = fixture();
  const ctx = workspace.buildContext(env.web, 'serverPort được đặt ở đâu?');
  assert.ok(ctx.included.includes('api:/src/server.ts'));
  assert.match(ctx.prompt, /ADDITIONAL FOLDERS OPEN[\s\S]*`api:\/`/);
  assert.match(ctx.prompt, /FILE TREE:[\s\S]*api:\/src\/server\.ts/);
  assert.deepEqual(workspace.buildContext(env.web, 'xem @api:/src/app.ts', { pinsOnly: true }).included, ['api:/src/app.ts']);
  assert.deepEqual(workspace.buildContext(env.web, 'xem @api:/src/', { pinsOnly: true }).included.sort(), ['api:/src/app.ts', 'api:/src/server.ts']);
  const tree = workspace.buildCondensedTree([...Array(400)].map((_, i) => ({ path: `src/file-${i}.ts` })).concat([{ path: 'api:/src/server.ts' }]), 2000);
  assert.ok(tree.includes('api:/src/server.ts'), 'thư mục chính lớn không che mất thư mục mở kèm');
  assert.ok(tree.length < 2400);
  workspace.setExtraFolders(env.web, []);
  assert.doesNotMatch(workspace.buildContext(env.web, 'xin chào').prompt, /ADDITIONAL FOLDERS/);
});

test('tools list, run commands and edit in an extra folder; undo restores the right file and refuses a re-used name', async () => {
  const env = fixture();
  const ctx = ctxOf(env);
  assert.match((await run('list_dir', ctx, {})).output, /^api:\/$/m);
  assert.match((await run('list_dir', ctx, { path: 'api:/' })).output, /src\/server\.ts {2}\(\d+ B\)/);
  const cwd = await run('run_command', ctx, { command: 'node -p process.cwd()', folder: 'api' });
  assert.ok(cwd.output.includes(env.api), cwd.output);
  assert.ok((await run('run_command', ctx, { command: 'node -p process.cwd()' })).output.includes(env.web));
  assert.equal(tools.TOOLS.run_command.prepare(ctx, { command: 'npm test', folder: 'api' }).label, 'npm test [api]');
  assert.throws(() => tools.TOOLS.run_command.prepare(ctx, { command: 'npm test', folder: '../ngoai' }), /Không có thư mục/);

  const edit = { path: 'api:/src/app.ts', edits: [{ search: 'api = 1', replace: 'api = 2' }] };
  assert.equal(tools.TOOLS.edit_file.prepare(ctx, edit).label, 'api:/src/app.ts');
  const res = await run('edit_file', ctx, edit);
  assert.equal(fs.readFileSync(path.join(env.api, 'src/app.ts'), 'utf8'), 'export const api = 2;\n');
  assert.equal(fs.readFileSync(path.join(env.web, 'src/app.ts'), 'utf8'), 'export const web = 1;\n');
  const io = {
    read: rel => { const { dest } = workspace.resolveWriteTarget(env.web, rel); return fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null; },
    write: (rel, text) => workspace.writeProjectFile(env.web, rel, text), remove: rel => workspace.removeProjectFile(env.web, rel)
  };
  // Tên "api" giờ trỏ sang thư mục khác ⇒ không hoàn tác nhầm chỗ, kể cả khi ép.
  const twin = env.make('khach/api', { 'src/app.ts': 'export const api = 2;\n' });
  workspace.setExtraFolders(env.web, [twin]);
  assert.throws(() => ctx.checkpoints.undo(env.web, res.checkpoint, io, { force: true }), /không còn mở cùng dự án/);
  assert.equal(fs.readFileSync(path.join(twin, 'src/app.ts'), 'utf8'), 'export const api = 2;\n');
  workspace.setExtraFolders(env.web, [env.api]);
  ctx.checkpoints.undo(env.web, res.checkpoint, io, {});
  assert.equal(fs.readFileSync(path.join(env.api, 'src/app.ts'), 'utf8'), 'export const api = 1;\n');
});

test('code navigation works inside an extra folder and reports prefixed locations', async () => {
  const env = fixture();
  write(env.api, { 'src/use.ts': "import { serverPort } from './server';\nconsole.log(serverPort);\n" });
  workspace.clearScanCache();
  const res = await run('find_definition', ctxOf(env), { path: 'api:/src/use.ts', line: '2', column: '13' });
  assert.match(res.output, /^api:\/src\/(server|use)\.ts:\d+:\d+$/m);
});

test('a session in its own worktree reads extra folders but cannot change them', async () => {
  const env = fixture({ readOnly: true });
  const ctx = ctxOf(env);
  assert.match((await run('read_file', ctx, { path: 'api:/src/app.ts' })).output, /api = 1/);
  assert.throws(() => tools.TOOLS.write_file.prepare(ctx, { path: 'api:/moi.ts', body: 'x' }), /chỉ đọc/);
  assert.throws(() => tools.TOOLS.run_command.prepare(ctx, { command: 'npm test', folder: 'api' }), /chỉ đọc/);
  await assert.rejects(async () => run('delete_file', ctx, { path: 'api:/src/app.ts' }), /chỉ đọc/);
});

const hasGit = (() => { try { execFileSync('git', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
test('git tools target the repository of each folder and never mix two folders in one commit', { skip: !hasGit }, async () => {
  const env = fixture();
  for (const root of [env.web, env.api]) {
    const g = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
    g('init', '-q'); g('config', 'user.email', 't@example.test'); g('config', 'user.name', 'T'); g('config', 'commit.gpgsign', 'false');
    write(root, { '.gitignore': 'tam/\n.env\n' });
    g('add', '.'); g('commit', '-qm', 'dau');
  }
  write(env.web, { 'src/app.ts': 'export const web = 2;\n' });
  write(env.api, { 'src/app.ts': 'export const api = 2;\n' });
  const ctx = ctxOf(env);
  const all = (await run('git_status', ctx, {})).output;
  assert.match(all, /## Thư mục chính[\s\S]*\] src\/app\.ts[\s\S]*## api:\/[\s\S]*\] api:\/src\/app\.ts/);
  assert.match((await run('git_diff', ctx, { path: 'api:/src/app.ts' })).output, /\+export const api = 2;/);
  await assert.rejects(() => tools.TOOLS.git_commit.prepare(ctx, { message: 'x', body: 'src/app.ts\napi:/src/app.ts' }), /nhiều thư mục/);
  await run('git_commit', ctx, { message: 'sửa api', body: 'api:/src/app.ts' });
  assert.equal(execFileSync('git', ['log', '-1', '--format=%s'], { cwd: env.api, encoding: 'utf8' }).trim(), 'sửa api');
  assert.equal(execFileSync('git', ['log', '-1', '--format=%s'], { cwd: env.web, encoding: 'utf8' }).trim(), 'dau');
  // Worktree của thư mục chính không kéo theo file của thư mục mở kèm.
  const dir = path.join(env.base, 'wt');
  const wt = await git.createWorktree(env.web, dir);
  assert.ok(Object.keys(wt.baseline).length && Object.keys(wt.baseline).every(p => !p.includes(':')));
  assert.deepEqual(git.diffWorktree(env.web, dir, wt.baseline).files, []);
  await git.removeWorktree(env.web, dir);
});

/* ---------- vòng lặp Agent ---------- */
const call = body => '```gps-tool\n' + body + '\n```';
function agent(env, script, detectChecks) {
  const bridge = new Bridge();
  const runner = new AgentRunner({ bridge, workspace, tools, checkpoints: new CheckpointStore(path.join(env.base, 'cp')), getRoot: () => env.web, defaultAutoEdits: true, defaultAutoExec: true });
  if (detectChecks) runner.detectChecks = detectChecks;
  const turns = [];
  bridge.on('job', pub => {
    if (pub.status !== 'queued' || pub.kind !== 'agent') return;
    const job = bridge.getJob(pub.id);
    turns.push({ prompt: job.prompt, newChat: job.newChat });
    setImmediate(() => bridge.setJob(job, { status: 'final', answer: script(turns.length - 1), conversationUrl: 'https://gemini.google.com/app/c' + turns.length }));
  });
  const until = status => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout ' + JSON.stringify(runner.snapshot().steps.slice(-3)))), 15000);
    const check = () => { if (runner.snapshot().status === status && !runner._running) { clearTimeout(timer); clearInterval(poll); resolve(runner.snapshot()); } };
    const poll = setInterval(check, 10);
  });
  return { runner, turns, until };
}

test('agent: the prompt lists the folders, and only checks of the edited folder must pass before finishing', async () => {
  const env = fixture();
  const log = path.join(env.base, 'checks.log');
  write(env.base, { 'check.cjs': `require('node:fs').appendFileSync(${JSON.stringify(log)}, require('node:path').basename(process.cwd()) + '\\n')` });
  const command = `node "${path.join(env.base, 'check.cjs')}"`;
  const a = agent(env, i => i === 0
    ? call('tool: edit_file\npath: API:/src/app.ts\n<<<<<<< SEARCH\nexport const api = 1;\n=======\nexport const api = 2;\n>>>>>>> REPLACE')
    : call('tool: finish\n---\nXong.'), () => [{ command, kind: 'test', source: 'package.json' }]);
  a.runner.start('Đổi api');
  const done = await a.until('done');
  assert.match(a.turns[0].prompt, /các thư mục sau đang mở cùng lúc[\s\S]*`api:\/`/);
  assert.match(a.turns[0].prompt, /chạy với folder: api/);
  assert.equal(fs.readFileSync(path.join(env.api, 'src/app.ts'), 'utf8'), 'export const api = 2;\n');
  const ran = fs.readFileSync(log, 'utf8').trim().split('\n');
  assert.ok(ran.length >= 1 && ran.every(name => name === 'api'), 'lệnh kiểm tra chạy ở thư mục đã sửa, không chạy ở thư mục chính: ' + ran);
  assert.ok(done.steps.some(s => s.tool === 'finish' && s.text.includes('[api] ✓')));
});

test('agent: turning a folder on or off reopens the Gemini chat with an updated prompt on the next message', async () => {
  const env = fixture();
  const a = agent(env, () => call('tool: finish\n---\nXong.'));
  a.runner.start('Xem qua');
  await a.until('done');
  a.runner.reply('Tiếp');
  await a.until('done');
  assert.equal(a.turns[1].newChat, false);
  workspace.setExtraFolders(env.web, [env.api, env.other]);
  a.runner.reply('Giờ xem thư mục mới');
  await a.until('done');
  assert.equal(a.turns[2].newChat, true);
  assert.match(a.turns[2].prompt, /`ngoai:\/`/);
  assert.match(a.turns[2].prompt, /Giờ xem thư mục mới/);
  assert.ok(a.runner.snapshot().steps.some(s => /Danh sách thư mục đang mở đã thay đổi/.test(s.text || '')));
});

/* ---------- CLI ---------- */
test('CLI sessions get every open folder: flags on a new thread, a note only when the list changes, short display paths', async () => {
  const env = fixture();
  const home = env.make('home');
  for (const name of ['.codex-dev', '.agy-a']) fs.mkdirSync(path.join(home, name));
  write(home, { 'cli.exe': '' });
  const exe = path.join(home, 'cli.exe');
  const calls = [];
  const events = { codex: [{ type: 'thread.started', thread_id: '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000' }, { type: 'item.completed', item: { id: 'i1', type: 'file_change', status: 'completed', changes: [{ path: path.join(env.api, 'src', 'app.ts'), kind: 'update' }] } }, { type: 'turn.completed' }], agy: [{ event: 'result', result: { status: 'SUCCESS' } }] };
  const spawnImpl = (_exe, args, opts) => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), exitCode: null, pid: 1, kill() {} });
    const record = { args, cwd: opts.cwd, stdin: '' };
    child.stdin = { on() {}, end(text) { record.stdin += text || ''; } };
    calls.push(record);
    setImmediate(() => { for (const ev of events[args[0] === 'exec' ? 'codex' : 'agy']) child.stdout.emit('data', Buffer.from(JSON.stringify(ev) + '\n')); child.emit('close', 0); });
    return child;
  };
  const deps = { profiles: new CliProfileStore(path.join(home, 'ud', 'cli.json'), { home }), getRoot: () => env.web, getFolders: () => workspace.extraFolders(env.web), spawnImpl, env: { PATH: '', GPS_CODEX_EXE: exe, GPS_AGY_EXE: exe } };
  const turn = async (s, text, profileId) => { const end = new Promise(r => s.once('finished', r)); s.send(text, { profileId }); await end; return calls.at(-1); };

  const codex = new cliLib.CliSession({ id: 'cli1', ...deps });
  const first = await turn(codex, 'Sửa cả hai', 'codex:dev');
  assert.equal(first.cwd, env.web);
  assert.equal(first.args[first.args.indexOf('--add-dir') + 1], env.api);
  assert.ok(first.stdin.startsWith('Sửa cả hai\n\n## THƯ MỤC LÀM VIỆC') && first.stdin.includes(`- ${env.api}`));
  assert.equal(codex.snapshot().items.find(i => i.role === 'user').text, 'Sửa cả hai', 'ghi chú không hiện trong tin nhắn');
  assert.ok(codex.snapshot().items.some(i => i.changes?.[0].path === 'api:/src/app.ts'));
  const second = await turn(codex, 'Tiếp', 'codex:dev');
  assert.equal(second.args[1], 'resume');
  assert.ok(!second.args.includes('--add-dir'), 'exec resume không có cờ này');
  assert.equal(second.stdin, 'Tiếp');
  workspace.setExtraFolders(env.web, []);
  assert.match((await turn(codex, 'Nữa', 'codex:dev')).stdin, /Chỉ còn thư mục hiện tại/);
  assert.equal((await turn(codex, 'Cuối', 'codex:dev')).stdin, 'Cuối');

  workspace.setExtraFolders(env.web, [env.api]);
  const agy = await turn(new cliLib.CliSession({ id: 'cli2', ...deps }), 'Xem', 'agy:a');
  assert.equal(agy.args[agy.args.indexOf('--add-dir') + 1], env.api);
  assert.ok(agy.args[1].includes(env.api));
});

/* ---------- danh sách dự án ---------- */
test('project store: added folders join the working set, toggles persist, opening another folder alone leaves the set', () => {
  const env = fixture();
  const file = path.join(env.base, 'ud', 'projects.json');
  const store = new ProjectStore(file);
  const id = store.openFolder(env.web).active.projectId;
  assert.deepEqual(store.companions(id, env.web), []);
  const nested = env.make('web/packages/ui');
  store.addFolders(id, [env.api, nested]);
  assert.deepEqual(store.companions(id, env.web), [env.api], 'thư mục lồng nhau chỉ nằm trong danh sách');
  assert.throws(() => store.setTogether(id, nested, true), /lồng nhau/);
  assert.throws(() => store.setTogether(id, env.web, false), /luôn được dùng/);
  assert.throws(() => store.setTogether(id, env.other, true), /chưa được thêm/);
  assert.deepEqual(new ProjectStore(file).companions(id, env.web), [env.api]);
  store.activate(id, env.api);
  assert.deepEqual(store.companions(id, env.api), [env.web], 'đổi thư mục chính trong nhóm giữ nguyên nhóm');
  store.setTogether(id, env.web, false);
  assert.deepEqual(store.companions(id, env.api), []);
  store.setTogether(id, env.web, true);
  store.activate(id, nested);
  assert.deepEqual(store.get(id).together, []);
  store.activate(id, env.api);
  store.setTogether(id, env.web, true);
  store.removeFolder(id, env.web);
  assert.deepEqual(new ProjectStore(file).get(id).together, []);
  // Dự án lưu từ bản cũ: không thư mục nào tự được mở kèm.
  const old = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete old.projects[0].together;
  old.projects[0].folders = [env.web, env.api];
  fs.writeFileSync(file, JSON.stringify(old));
  assert.deepEqual(new ProjectStore(file).companions(id, env.web), []);
});
