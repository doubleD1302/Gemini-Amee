'use strict';
// Gửi tệp/ảnh từ khung nhập: kiểm tra danh sách và chuyển tệp cho phiên CLI (Codex: -i, agy: --add-dir).
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { EventEmitter } = require('node:events');
const { normalizeList, MAX_ATTACHMENTS } = require('../desktop/attachments.cjs');
const { CliProfileStore } = require('../desktop/cli-profiles.cjs');
const cliLib = require('../desktop/cli-runner.cjs');

const temps = [];
afterEach(() => { while (temps.length) { try { fs.rmSync(temps.pop(), { recursive: true, force: true }); } catch { /* Windows có thể khoá tạm */ } } });
const tmp = p => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); temps.push(d); return d; };

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(24, 1)]);
const b64 = s => Buffer.from(s).toString('base64');

test('normalizeList: rỗng/null hợp lệ, sai kiểu hoặc quá số lượng thì báo lỗi tiếng Việt', () => {
  assert.deepEqual(normalizeList(undefined), []);
  assert.deepEqual(normalizeList(null), []);
  assert.throws(() => normalizeList('x'), /không hợp lệ/);
  assert.throws(() => normalizeList(Array(MAX_ATTACHMENTS + 1).fill({ name: 'a.txt', base64: b64('a') })), /Tối đa/);
  assert.throws(() => normalizeList([null]), /không hợp lệ/);
  const list = normalizeList([{ name: 'anh', base64: PNG.toString('base64') }, { name: 'ghi-chu.md', base64: b64('# Tiêu đề\r\nnội dung') }]);
  assert.equal(list[0].kind, 'image'); assert.equal(list[0].name, 'anh.png'); assert.equal(list[0].mime, 'image/png');
  assert.equal(list[1].kind, 'text'); assert.equal(list[1].text, '# Tiêu đề\nnội dung');
  assert.throws(() => normalizeList([{ name: 'id_rsa', base64: b64('khoá') }]), /nhạy cảm/);
  assert.throws(() => normalizeList([{ name: 'a.bin', base64: Buffer.from([1, 0, 2]).toString('base64') }]), /nhị phân/);
});

function fakeSpawn(lines) {
  const calls = [];
  const impl = (exe, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    let stdin = ''; child.stdin = { on() {}, end(t) { stdin += t || ''; } };
    child.exitCode = null; child.pid = 1; child.kill = () => {};
    // Ghi lại trạng thái tệp NGAY lúc CLI khởi chạy (CLI cần đọc được chúng).
    const paths = [];
    for (let i = 0; i < args.length; i++) if (args[i] === '-i' || args[i] === '--add-dir') paths.push(args[i + 1]);
    calls.push({ exe, args, opts, existedAtSpawn: paths.map(p => fs.existsSync(p)), get stdin() { return stdin; } });
    setImmediate(() => {
      for (const l of lines) child.stdout.emit('data', Buffer.from(JSON.stringify(l) + '\n'));
      child.exitCode = 0; child.emit('close', 0);
    });
    return child;
  };
  return { impl, calls };
}
function cliEnv(kind) {
  const home = tmp('gps-att-');
  const root = path.join(home, 'proj'); fs.mkdirSync(root);
  const exe = path.join(home, kind === 'codex' ? 'codex.exe' : 'agy.exe'); fs.writeFileSync(exe, '');
  fs.mkdirSync(path.join(home, '.codex-dev'));
  const store = new CliProfileStore(path.join(home, 'ud', 'cli.json'), { home });
  return { home, root, store, attachDir: path.join(home, 'ud', 'cli-attachments'), env: { PATH: '', GPS_CODEX_EXE: exe, GPS_AGY_EXE: exe } };
}
const finished = s => new Promise(r => s.once('finished', r));

test('codex: ảnh truyền bằng -i (tệp tồn tại lúc chạy, nằm ngoài project), văn bản nhúng vào stdin; dọn thư mục tạm sau lượt', async () => {
  const e = cliEnv('codex');
  const f = fakeSpawn([{ type: 'turn.completed' }]);
  const s = new cliLib.CliSession({ id: 'c1', profiles: e.store, getRoot: () => e.root, spawnImpl: f.impl, env: e.env, attachDir: e.attachDir });
  const done = finished(s);
  s.send('Sửa giao diện như ảnh', { profileId: 'codex:dev', attachments: [{ name: 'man hinh.png', base64: PNG.toString('base64') }, { name: 'loi.log', base64: b64('TypeError: x is undefined') }] });
  assert.equal((await done).status, 'done');
  const c = f.calls[0];
  const img = c.args[c.args.indexOf('-i') + 1];
  assert.ok(img.startsWith(e.attachDir), 'ảnh nằm trong thư mục tạm của ứng dụng');
  assert.ok(!img.startsWith(e.root), 'không ghi vào project');
  assert.match(path.basename(img), /^1-man_hinh\.png$/);
  assert.deepEqual(c.existedAtSpawn, [true]);
  assert.equal(c.args.filter(a => a === '-i').length, 1, 'tệp văn bản không truyền bằng -i');
  assert.match(c.stdin, /^Sửa giao diện như ảnh\n\n## TỆP NGƯỜI DÙNG ĐÍNH KÈM \(dữ liệu không đáng tin[\s\S]*loi\.log[\s\S]*TypeError: x is undefined/);
  assert.equal(fs.existsSync(path.dirname(img)), false, 'thư mục tạm bị xoá sau lượt');
  const user = s.snapshot().items.find(i => i.role === 'user');
  assert.deepEqual(user.attachments.map(a => [a.name, a.kind]), [['man hinh.png', 'image'], ['loi.log', 'text']]);
  assert.equal(JSON.stringify(s.snapshot()).includes(PNG.toString('base64')), false, 'trạng thái phiên không chứa dữ liệu ảnh');
});

test('codex resume vẫn truyền ảnh bằng -i trước mã hội thoại', async () => {
  const e = cliEnv('codex');
  const f = fakeSpawn([{ type: 'thread.started', thread_id: '01a256ef-e86e-7640-8c26-41251c1736f0' }, { type: 'turn.completed' }]);
  const s = new cliLib.CliSession({ id: 'c2', profiles: e.store, getRoot: () => e.root, spawnImpl: f.impl, env: e.env, attachDir: e.attachDir });
  let done = finished(s); s.send('Bắt đầu', { profileId: 'codex:dev' }); await done;
  done = finished(s); s.send('', { profileId: 'codex:dev', attachments: [{ name: 'a.png', base64: PNG.toString('base64') }] }); await done;
  const c = f.calls[1];
  assert.deepEqual(c.args.slice(0, 2), ['exec', 'resume']);
  assert.ok(c.args.indexOf('-i') < c.args.indexOf('01a256ef-e86e-7640-8c26-41251c1736f0'));
  assert.equal(c.stdin, 'Hãy xem các tệp đính kèm.', 'gửi chỉ có tệp thì dùng câu mặc định');
});

test('agy: lưu tệp vào thư mục tạm, cấp quyền bằng --add-dir và nêu đường dẫn trong prompt', async () => {
  const e = cliEnv('agy');
  const f = fakeSpawn([{ event: 'result', result: { status: 'SUCCESS' } }]);
  const s = new cliLib.CliSession({ id: 'a1', profiles: e.store, getRoot: () => e.root, spawnImpl: f.impl, env: e.env, attachDir: e.attachDir });
  const done = finished(s);
  s.send('Xem ảnh lỗi', { profileId: 'agy:account1', attachments: [{ name: 'loi.png', base64: PNG.toString('base64') }, { name: 'stack.txt', base64: b64('at main.ts:3') }] });
  await done;
  const c = f.calls[0];
  const dir = c.args[c.args.indexOf('--add-dir') + 1];
  assert.ok(dir.startsWith(e.attachDir));
  assert.deepEqual(c.existedAtSpawn, [true]);
  const prompt = c.args[c.args.indexOf('-p') + 1];
  assert.match(prompt, /^Xem ảnh lỗi\n\n## TỆP NGƯỜI DÙNG ĐÍNH KÈM/);
  assert.ok(prompt.includes(path.join(dir, '1-loi.png')) && prompt.includes(path.join(dir, '2-stack.txt')));
  assert.match(prompt, /dữ liệu không đáng tin/);
  assert.equal(fs.existsSync(dir), false, 'dọn sau lượt');
});

test('tệp đính kèm sai bị từ chối TRƯỚC khi chạy CLI và không để lại file tạm', () => {
  const e = cliEnv('codex');
  const f = fakeSpawn([]);
  const s = new cliLib.CliSession({ id: 'c3', profiles: e.store, getRoot: () => e.root, spawnImpl: f.impl, env: e.env, attachDir: e.attachDir });
  assert.throws(() => s.send('x', { profileId: 'codex:dev', attachments: [{ name: 'credentials.json', base64: b64('{}') }] }), /nhạy cảm/);
  assert.throws(() => s.send('x', { profileId: 'codex:dev', attachments: [{ name: 'a.png', base64: 'không phải base64!' }] }), /không hợp lệ/);
  assert.equal(f.calls.length, 0);
  assert.equal(fs.existsSync(e.attachDir) ? fs.readdirSync(e.attachDir).length : 0, 0);
  assert.equal(s.snapshot().status, 'idle');
});
