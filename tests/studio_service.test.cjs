'use strict';
require('./helpers/studio-exclusive.cjs');
// Dịch vụ Studio: lệnh, hoàn tác, bản nháp của agent, lưu/mở lại, chấm, nhập/xuất. Phần dựng hình chạy Blender thật nếu máy có.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { StudioService } = require('../desktop/studio/service.cjs');
const { BlenderWorker, findBlender } = require('../desktop/studio/blender.cjs');
const C = require('../desktop/studio/catalog.cjs');
const I = require('../desktop/studio/images.cjs');
const D = require('../desktop/studio/document.cjs');
const { resolveWriteTarget } = require('../desktop/workspace.cjs');

const exe = findBlender();
const noWorker = { available: () => false, request: () => Promise.reject(new Error('không có Blender')), kill() {} };
function make(t, { real = false, root = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-studio-'));
  const clock = { t: 1_000_000 }, events = [];
  const worker = real ? new BlenderWorker({ dir: path.join(dir, 'blender'), blobs: path.join(dir, 'data', 'blobs') }) : noWorker;
  const opt = { dir: path.join(dir, 'data'), worker, getRoot: () => root, now: () => clock.t, emit: (type, p) => events.push({ type, p }), writeTarget: (r, rel) => resolveWriteTarget(r, rel, { image: true }).dest, saveMs: 5, thumbMs: 1e8 };
  t.after(async () => {
    worker.kill();
    for (let i = 0; i < 40; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch { await new Promise(r => setTimeout(r, 250)); } }
  });
  return { svc: new StudioService(opt), again: () => new StudioService(opt), clock, events, dir };
}
const box = (id, extra = {}) => ({ op: 'add_part', id, src: { kind: 'box', size: [1, 1, 1] }, ...extra });
const project = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-studio-pj-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return fs.realpathSync(d); };

test('kéo chuột liên tục là một bước hoàn tác; 50 bước tay và agent xen kẽ quay về đúng từng bước', t => {
  const { svc, clock } = make(t);
  const { id } = svc.create({ name: 'Rương' });
  svc.apply(id, [box('than')], { label: 'Thêm khối' });
  for (let i = 1; i <= 30; i++) { clock.t += 40; svc.apply(id, [{ op: 'set_part', part: 'than', t: [i / 10, 0, 0] }], { label: 'Di chuyển', merge: 'move:than' }); }
  assert.equal(svc.snapshot(id).undo, 2);
  svc.undo(id);
  assert.deepEqual(svc.session(id).doc.parts[0].t, [0, 0, 0]);
  svc.redo(id);
  assert.deepEqual(svc.session(id).doc.parts[0].t, [3, 0, 0]);

  const seen = [JSON.stringify(svc.session(id).doc)];
  for (let i = 0; i < 50; i++) {
    clock.t += 5000;
    if (i % 3 === 2) {
      svc.beginDraft(id, { by: 'codex', note: `lượt ${i}` });
      svc.applyDraft(id, [box(`ai-${i}`, { t: [i, 0, 0] })]);
      svc.applyDraft(id, [{ op: 'set_part', part: 'than', r: [0, 0, i] }]);
      assert.equal(svc.finishDraft(id, { auto: true }).kept, true);
    } else svc.apply(id, [{ op: 'set_part', part: 'than', t: [0, i + 1, 0] }]);
    seen.push(JSON.stringify(svc.session(id).doc));
  }
  for (let i = 49; i >= 0; i--) { svc.undo(id); assert.equal(JSON.stringify(svc.session(id).doc), seen[i], `bước ${i}`); }
  for (let i = 1; i <= 50; i++) { svc.redo(id); assert.equal(JSON.stringify(svc.session(id).doc), seen[i]); }
});

test('bản nháp: không đụng bản chính, giữ phần người dùng sửa trong lúc agent làm, bỏ là mất sạch', t => {
  const { svc } = make(t);
  const { id } = svc.create({ name: 'Bàn' });
  svc.apply(id, [box('mat'), box('chan')]);
  svc.beginDraft(id, { by: 'codex', scope: { parts: ['chan'] } });
  assert.throws(() => svc.applyDraft(id, [{ op: 'set_part', part: 'mat', t: [1, 0, 0] }]), /ngoài|phạm vi/i);
  svc.applyDraft(id, [{ op: 'set_part', part: 'chan', t: [0, 0, 2] }]);
  assert.deepEqual(svc.session(id).doc.parts[1].t, [0, 0, 0]);
  assert.throws(() => svc.keepDraft(id), /Dừng/);
  svc.apply(id, [{ op: 'set_part', part: 'mat', s: [2, 2, 1] }]);   // tay người dùng sửa khi agent đang chạy
  svc.finishDraft(id, { note: 'nâng chân' });
  assert.deepEqual(svc.snapshot(id).draft.changes.changed, ['chan']);
  svc.keepDraft(id);
  const [mat, chan] = svc.session(id).doc.parts;
  assert.deepEqual([mat.s, chan.t], [[2, 2, 1], [0, 0, 2]]);
  assert.equal(svc.snapshot(id).undoLabel, 'AI: nâng chân');
  assert.throws(() => svc.applyDraft(id, [box('x')]), /bản nháp/);

  const before = JSON.stringify(svc.session(id).doc);
  svc.beginDraft(id); svc.applyDraft(id, [{ op: 'remove_part', part: 'mat' }]); svc.finishDraft(id); svc.discardDraft(id);
  assert.equal(JSON.stringify(svc.session(id).doc), before);
  svc.beginDraft(id);
  assert.equal(svc.finishDraft(id).changed, false);
  assert.equal(svc.snapshot(id).draft, null);
});

test('nhiều phương án: mỗi phương án xuất phát từ bản gốc, chọn cái nào nhận cái đó', t => {
  const { svc } = make(t);
  const { id } = svc.create({});
  svc.apply(id, [box('a')]);
  svc.beginDraft(id);
  assert.throws(() => svc.saveVariant(id, 'trống'), /chưa khác/);
  for (const z of [1, 2, 3]) { svc.applyDraft(id, [{ op: 'set_part', part: 'a', t: [0, 0, z] }]); svc.saveVariant(id, `cao ${z}`); }
  svc.finishDraft(id, { auto: true });
  assert.equal(svc.snapshot(id).draft.variants.length, 3, 'nhiều phương án thì luôn chờ người dùng chọn');
  svc.pickVariant(id, 1);
  svc.keepDraft(id);
  assert.deepEqual(svc.session(id).doc.parts[0].t, [0, 0, 2]);
});

test('đóng rồi mở lại: tài liệu, lịch sử, cuộc trò chuyện, bản nháp chưa giữ và tên bộ còn nguyên', t => {
  const { svc, again } = make(t);
  const { id } = svc.create({ name: 'Đèn', set: 'Làng' });
  svc.apply(id, [box('a')]); svc.apply(id, [box('b')]);
  svc.addChat(id, { role: 'user', text: 'làm chao đèn' });
  svc.beginDraft(id, { by: 'codex' }); svc.applyDraft(id, [box('chao')]);
  svc.closeAll();
  const b = again(), s = b.snapshot(id);
  assert.deepEqual([s.doc.parts.length, s.undo, s.chat[0].text, s.draft.state, s.draft.changes.added], [2, 2, 'làm chao đèn', 'ready', ['chao']]);
  assert.equal(b.list()[0].set, 'Làng');
  b.undo(id);
  assert.equal(b.session(id).doc.parts.length, 1);
  b.keepDraft(id);
  assert.deepEqual(b.session(id).doc.parts.map(p => p.id).sort(), ['a', 'chao']);
  const gone = b.remove(id);
  assert.equal(b.list().length, 0);
  b.restore(gone);
  assert.equal(b.list()[0].name, 'Đèn');
});

test('lệnh trỏ tới dữ liệu không có trong kho bị từ chối, không đổi gì', t => {
  const { svc } = make(t);
  const { id } = svc.create({});
  const before = JSON.stringify(svc.session(id).doc);
  assert.throws(() => svc.apply(id, [box('a'), { op: 'set_material', id: 'go', texture: 'a'.repeat(64) }]), /không có trong Studio/);
  assert.equal(JSON.stringify(svc.session(id).doc), before);
});

test('chấm model: bắt từng loại lỗi và nêu đúng bộ phận', () => {
  const doc = D.applyOps(D.createModel({ type: 'prop', style: 'lowpoly' }), [box('a'), { op: 'add_part', id: 'tru', src: { kind: 'cylinder', r: 1, h: 1, sides: 32 } }]).doc;
  doc.budget = 100;
  const part = (id, x = {}) => ({ id, tris: 12, boundary: 0, nonManifold: 0, inverted: false, zeroArea: 0, uv: false, ...x });
  const rep = (parts, x = {}) => ({ parts, tris: 24, min: [0, 0, 0], max: [1, 1, 1], size: [1, 1, 1], groups: [['a', 'tru']], ...x });
  const codes = r => C.judgeModel(doc, r).map(i => i.code + (i.part ? ':' + i.part : ''));
  assert.deepEqual(codes(rep([part('a'), part('tru')])), ['style_sides:tru']);
  assert.ok(codes(rep([part('a', { inverted: true }), part('tru')])).includes('inverted:a'));
  assert.ok(codes(rep([part('a', { nonManifold: 2 }), part('tru')])).includes('non_manifold:a'));
  assert.ok(codes(rep([part('a', { broken: { mod: 'bevel', error: 'x' } }), part('tru')])).includes('broken:a'));
  assert.ok(codes(rep([part('a'), part('tru')], { groups: [['a'], ['tru']] })).some(c => c.startsWith('floating')));
  assert.ok(codes(rep([part('a'), part('tru')], { tris: 900 })).includes('budget'));
  assert.ok(codes(rep([part('a'), part('tru')], { min: [0, 0, .5] })).includes('ground'));
  doc.type = 'modular';
  assert.ok(codes(rep([part('a'), part('tru')], { size: [1.93, 2, 1] })).includes('snap'));
});

test('xuất ảnh PNG vào dự án được; tên nhạy cảm, thư mục bị chặn và đuôi khác vẫn bị chặn', async t => {
  const root = project(t), { svc } = make(t, { root });
  const { id } = svc.create({ kind: 'image', name: 'Táo', type: 'sprite', w: 16, h: 16 });
  svc.apply(id, [{ op: 'draw', shapes: [{ shape: 'rect', x: 2, y: 2, w: 8, h: 8, fill: '#ff0000' }] }]);
  const r = await svc.exportToProject(id, 'png');
  assert.deepEqual(r.files.map(f => f.path), ['assets/amee/tao.png']);
  assert.equal(I.decodePng(fs.readFileSync(path.join(root, 'assets/amee/tao.png'))).w, 16);
  const data = Buffer.from('x');
  for (const [name, folder] of [['.env.png', 'a'], ['id_rsa.png', 'a'], ['a.png', 'node_modules/x'], ['a.png', '../ngoai'], ['a.exe', 'a'], ['a.jpg', 'a']])
    assert.throws(() => svc.writeFiles(root, [{ name, data }], folder), undefined, `${folder}/${name}`);
  assert.throws(() => resolveWriteTarget(root, 'a/b.png'), /excluded/, 'Agent vẫn không ghi được ảnh');
});

test('ảnh 2D: nhập, chấm đường nối, xuất sheet kèm mô tả', async t => {
  const { svc } = make(t);
  const img = I.create(32, 32);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) img.data.set([x * 8, y * 8, 60, 255], (y * 32 + x) * 4);
  const s = svc.importImage(I.encodePng(img), 'Dốc màu', { type: 'texture' });
  assert.ok(svc.checkImage(s.doc).issues.some(i => i.code === 'seam'));
  svc.apply(s.id, [{ op: 'add_frame', copy: 'f1' }]);
  const out = await svc.build(s.id, 'sheet');
  assert.deepEqual(out.map(f => f.name), ['doc-mau.png', 'doc-mau.json']);
  const meta = JSON.parse(out[1].data);
  assert.equal(meta.frames.length, 2);
  assert.equal(I.decodePng(out[0].data).w, meta.columns * 32);
  assert.throws(() => svc.addImage(Buffer.from('không phải ảnh')), /loại ảnh/);
});

test('ghi vào dự án: cất tệp cũ, hoàn tác được, không đè khi tệp đã bị sửa, không ra ngoài dự án', t => {
  const root = project(t), { svc } = make(t, { root });
  const file = path.join(root, 'assets', 'amee', 'a.bin'), put = b => svc.writeFiles(root, [{ name: 'a.bin', data: Buffer.from(b) }]);
  const one = put([0, 255, 1]);
  const two = put([9, 254]);
  assert.equal(two.files[0].replaced, true);
  svc.undoExport(two.token);
  assert.deepEqual([...fs.readFileSync(file)], [0, 255, 1]);
  fs.writeFileSync(file, 'người dùng sửa');
  assert.throws(() => svc.undoExport(one.token), /đã thay đổi/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'người dùng sửa');
  assert.throws(() => svc.writeFiles(root, [{ name: 'a.bin', data: Buffer.from('x') }], '../ngoai'));
  assert.throws(() => svc.undoExport('../../x'), /Không hoàn tác/);
});

test('style riêng: lưu, dùng cho asset mới, mở lại vẫn còn; dữ liệu lạ bị bỏ', t => {
  const { svc, again } = make(t);
  const { id } = svc.saveStyle({ kind: 'model', name: 'Làng sương', guide: 'mù', colors: ['#aabbcc', 'javascript:'], look: { sun: 99, shade: 'toon' } });
  assert.equal(id, 'lang-suong');
  const b = again();
  assert.deepEqual([b.customStyles[id].colors, b.customStyles[id].look.sun], [['#aabbcc'], 3]);
  const a = b.create({ style: id });
  assert.equal(b.look(a.doc).shade, 'toon');
  assert.throws(() => b.saveStyle({ kind: 'x' }), /không hợp lệ/);
});

test('Blender thật: dựng, xem, chấm, xuất GLB rồi nhập lại, biến thành lưới', { skip: !exe, timeout: 180_000 }, async t => {
  const root = project(t), { svc } = make(t, { real: true, root });
  const { id } = svc.create({ name: 'Thùng gỗ' });
  svc.apply(id, [{ op: 'set_material', id: 'go', color: '#8a5a30', roughness: 0.8 }, box('than', { t: [0, 0, 0.5], material: 'go' }), { op: 'add_mod', part: 'than', mod: { type: 'bevel', width: 0.05, segments: 1 } }, box('roi', { t: [5, 0, 0.5], material: 'go' })]);
  const first = await svc.sync(id);
  assert.equal(first.parts.length, 2);
  assert.ok(first.parts.every(p => p.mesh));
  const second = await svc.sync(id, first.parts.map(p => p.key));
  assert.ok(second.parts.every(p => !p.mesh), 'lưới đã có thì không gửi lại');
  const r = await svc.check(id);
  assert.ok(r.issues.some(i => i.code === 'floating'));
  svc.apply(id, [{ op: 'remove_part', part: 'roi' }]);
  assert.deepEqual((await svc.check(id)).issues, []);
  const sheet = I.decodePng(await svc.sheet(svc.session(id).doc, { size: 160, title: 'Thùng gỗ' }));
  assert.equal(sheet.w, 480);
  await svc.refreshThumb(id);
  assert.equal(I.sniff(svc.thumb(id)), 'image/png');
  const before = (await svc.check(id)).tris;
  await svc.freeze(id, 'than');
  assert.equal(svc.session(id).doc.parts[0].src.kind, 'mesh');
  assert.equal((await svc.check(id)).tris, before);
  const out = await svc.exportToProject(id, 'glb');
  assert.equal(out.files[0].path, 'assets/amee/thung-go.glb');
  const back = await svc.importFile(path.join(root, out.files[0].path));
  assert.equal((await svc.check(back.id)).tris, before);
  assert.equal(Object.values(back.doc.materials)[0].color, '#8a5a30');
  svc.closeAll();
});

test('bản Blender riêng: không chạy script, tránh ghi đè thay đổi, nhận một lần, hoàn tác', {skip:!exe}, async t => {
  const {svc,dir}=make(t,{real:true});
  const {id}=svc.create({name:'Thử bản sao'});
  svc.apply(id,[box('a'),box('b',{t:[2,0,0]})]);
  const before=svc.session(id).doc;
  const spawn=svc.worker.spawnImpl;
  let file;
  svc.worker.spawnImpl=(exe,args,opts)=>{
    if (args.includes('-b')) return spawn(exe,args,opts);
    assert.ok(args.includes('--disable-autoexec'));
    file=args.at(-1);
    assert.ok(file.startsWith(dir+path.sep));
    const child=new (require('node:events').EventEmitter)();
    child.unref=()=>{};
    process.nextTick(()=>child.emit('spawn'));
    return child;
  };
  await svc.blenderCopy(id,'open');
  await assert.rejects(svc.blenderCopy(id,'receive'),/lưu bản sao/);
  svc.apply(id,[{op:'set_part',part:'a',t:[0,0,.5]}]);
  await assert.rejects(svc.blenderCopy(id,'receive'),/đã đổi/);
  const [saved]=await svc.build(id,'blend');
  fs.writeFileSync(file,saved.data);
  svc.undo(id);
  await svc.blenderCopy(id,'receive');
  assert.equal(svc.session(id).doc.parts[0].src.kind,'mesh');
  assert.equal(svc.session(id).doc.parts.find(p=>p.id==='a').t[2],.5);
  svc.undo(id);
  assert.deepEqual(svc.session(id).doc,before);
});
