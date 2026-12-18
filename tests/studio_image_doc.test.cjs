'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const I = require('../desktop/studio/images.cjs');
const R = require('../desktop/studio/raster.cjs');
const M = require('../desktop/studio/imagedoc.cjs');
const D = require('../desktop/studio/document.cjs');
const { StudioStore } = require('../desktop/studio/store.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-store-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const store = new StudioStore(dir);
const io = { get: b => I.decodePng(store.getBlob(b)), put: img => store.putBlob(I.encodePng(img)) };
const run = (doc, ops, opt = {}) => M.applyImageOps(doc, ops, { io, ...opt }).doc;
const px = (img, x, y) => [...img.data.slice((y * img.w + x) * 4, (y * img.w + x) * 4 + 4)];
const flat = (d, f) => M.flatten(d, f, io);

test('creative mode keeps a reference through edits, packaging and draft merges', () => {
  const blank = M.createImage({w:12,h:12});
  assert.throws(()=>run(blank,[{op:'capture_design'}]),/trống/);
  const d=run(blank,[{op:'flood',x:1,y:1,color:'#123456'},{op:'capture_design',traits:'Blue hat'}]);
  const edited=run(d,[{op:'clear'},{op:'set_meta',notes:'Please review the hat'}]);
  assert.deepEqual(edited.design.palette,['#123456']);
  assert.deepEqual(px(io.get(edited.design.blob),1,1),[18,52,86,255]);
  assert.throws(()=>run(d,[{op:'release_design'}],{actor:'agent'}),/người dùng/);
  const other=new StudioStore(path.join(dir,'reviewer'));
  const copy=other.unpack(store.pack(edited));
  assert.notEqual(copy.id,d.id);
  assert.deepEqual(copy.design,d.design);
  assert.ok(other.hasBlob(copy.design.blob));
  assert.equal(copy.notes,edited.notes);
  const current=run(d,[{op:'release_design'}]);
  assert.equal(M.mergeImageDraft(d,current,edited).doc.design,undefined);
});

test('creative edits enforce the selected frame, layer and freehand mask', () => {
  const d=run(M.createImage({w:12,h:12}),[{op:'flood',x:1,y:1,color:'#865432'},{op:'add_frame',copy:'f1',id:'f2'},{op:'add_layer',id:'front'}]);
  const mask=I.create(12,12);
  for(let i=0;i<12;i++) mask.data[4*(i*12+i)+3]=255;
  const scope={region:{x:2,y:2,w:6,h:6},layers:['lop-1'],mask:io.put(mask),frame:'f2'};
  const edit=op=>run(d,[op],{scope,actor:'agent'});
  const out=edit({op:'clear'});
  assert.deepEqual(out.frames[0],d.frames[0]);
  assert.equal(px(flat(out,'f2'),4,4)[3],0);
  assert.equal(px(flat(out,'f2'),5,4)[3],255);
  assert.equal(px(flat(out,'f2'),9,9)[3],255);
  for(const op of [{op:'clear',frame:'all'},{op:'clear',frame:'f1'},{op:'clear',layer:'front'},
    {op:'set_cel',frame:'f2',layer:'lop-1',blob:null},{op:'add_layer',copy:'lop-1'},{op:'remove_layer',layer:'lop-1'}])
    assert.throws(()=>edit(op),/phạm vi/);
});

test('vẽ hình: pixel không răng cưa mềm, ảnh thường có; path, chuyển màu, xoá', () => {
  const p = run(M.createImage({ w: 16, h: 16 }), [{ op: 'draw', shapes: [{ shape: 'ellipse', x: 8, y: 8, rx: 6, fill: '#ff0000' }] }]);
  const a = flat(p);
  assert.deepEqual(new Set([...a.data].filter((_, i) => i % 4 === 3)), new Set([0, 255]));
  assert.deepEqual(px(a, 8, 8), [255, 0, 0, 255]);
  const s = run(M.createImage({ w: 32, h: 32, pixel: false }), [{ op: 'draw', shapes: [{ shape: 'path', d: 'M4 28 Q16 -10 28 28 Z', fill: { type: 'linear', from: [0, 0], to: [0, 32], stops: [[0, '#000000'], [1, '#ffffff']] } }, { shape: 'rect', x: 14, y: 20, w: 4, h: 4, erase: true }] }]);
  const b = flat(s);
  assert.ok([...b.data].some((v, i) => i % 4 === 3 && v > 0 && v < 255), 'có mép mềm');
  assert.equal(px(b, 15, 21)[3], 0);
  assert.ok(px(b, 10, 26)[0] > px(b, 16, 12)[0], 'màu chuyển từ tối sang sáng');
  assert.throws(() => run(p, [{ op: 'draw', shapes: [{ shape: 'path', d: 'M0 0 A5 5 0 0 1 9 9', fill: '#000000' }] }]), /không hỗ trợ/);
});

test('sửa một vùng: không điểm nào ngoài vùng đổi, kể cả với lệnh làm mờ cả ảnh', () => {
  let d = run(M.createImage({ w: 40, h: 30, pixel: false }), [{ op: 'noise', colors: ['#203040', '#e0d0a0'] }]);
  const before = flat(d), region = { x: 10, y: 5, w: 12, h: 9 };
  for (const op of [{ op: 'blur', radius: 4 }, { op: 'adjust', hue: 90 }, { op: 'clear' }, { op: 'make_seamless' }, { op: 'transform', dx: 7 }]) {
    const diff = I.compare(before, flat(run(d, [{ ...op, region }])));
    assert.ok(diff.changed > 0, op.op);
    assert.ok(diff.box.x >= 10 && diff.box.y >= 5 && diff.box.x + diff.box.w <= 22 && diff.box.y + diff.box.h <= 14, `${op.op}: ${JSON.stringify(diff.box)}`);
  }
  // phạm vi của agent được ép dù lệnh không ghi region
  const diff = I.compare(before, flat(run(d, [{ op: 'clear' }], { actor: 'agent', scope: { region } })));
  assert.equal(diff.changed, 12 * 9);
  assert.throws(() => run(d, [{ op: 'clear', region: { x: 0, y: 0, w: 3, h: 3 } }], { actor: 'agent', scope: { region } }), /ngoài phạm vi/);
  assert.throws(() => run(d, [{ op: 'resize', w: 10, h: 10 }], { actor: 'agent', scope: { region } }), /đổi cỡ/);
  d = run(d, [{ op: 'lock_layer', layer: 'lop-1', locked: true }]);
  assert.throws(() => run(d, [{ op: 'clear' }]), /đang khoá/);
});

test('texture lặp: mép khớp sau make_seamless, nhiễu sinh ra lặp sẵn', () => {
  const img = I.create(64, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) img.data.set([x * 4, y * 4, ((x * 7 + y * 13) % 32) * 8, 255], (y * 64 + x) * 4);
  assert.ok(R.seamScore(img) > 2.5, `ảnh gốc lộ nối: ${R.seamScore(img)}`);
  assert.ok(R.seamScore(R.makeSeamless(img)) < 1.6, `${R.seamScore(R.makeSeamless(img))}`);
  assert.ok(R.seamScore(flat(run(M.createImage({ w: 64, h: 64 }), [{ op: 'noise', colors: ['#000000', '#ffffff'] }]))) < 1.6);
});

test('tách nền: bỏ nền trắng, giữ vùng trắng bên trong hình', () => {
  const d = run(M.createImage({ w: 32, h: 32, pixel: false }), [{ op: 'draw', shapes: [{ shape: 'rect', x: 0, y: 0, w: 32, h: 32, fill: '#ffffff' }, { shape: 'ellipse', x: 16, y: 16, rx: 12, fill: '#2060c0' }, { shape: 'ellipse', x: 16, y: 16, rx: 4, fill: '#ffffff' }] }]);
  const a = flat(run(d, [{ op: 'remove_background' }]));
  assert.equal(px(a, 1, 1)[3], 0);
  assert.equal(px(a, 16, 16)[3], 255);
  const mid = px(a, 16, 8);
  assert.deepEqual(mid, [32, 96, 192, 255]);
  assert.throws(() => run(run(M.createImage({ w: 8, h: 8 }), [{ op: 'draw', shapes: [{ shape: 'rect', x: 0, y: 0, w: 8, h: 8, fill: '#ffffff' }] }]), [{ op: 'remove_background' }]), /xoá hết/);
});

test('pixel art: vẽ bằng chữ, ép bảng màu, viền', () => {
  let d = run(M.createImage({ w: 8, h: 8, palette: ['#000000', '#ff0000'] }), [{ op: 'pixels', x: 2, y: 2, rows: ['abba', 'a..a'], key: { a: '#e01010', b: '#101010' } }]);
  d = run(d, [{ op: 'quantize' }]);
  assert.deepEqual([px(flat(d), 2, 2), px(flat(d), 3, 2), px(flat(d), 3, 3)], [[255, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 0]]);
  assert.deepEqual(px(flat(run(d, [{ op: 'outline', color: '#ffffff' }])), 1, 2), [255, 255, 255, 255]);
  assert.throws(() => run(d, [{ op: 'pixels', rows: ['z'], key: {} }]), /không có trong key/);
  assert.equal(R.extractPalette(flat(d), 8).length, 2);
});

test('dải sprite AI vẽ: cắt khung, tách nền, canh chân để không giật', () => {
  // 8 khung, nhân vật cố ý lệch mỗi khung một kiểu
  const strip = I.create(8 * 40, 40, [255, 255, 255, 255]), off = [0, 3, -2, 4, 1, -3, 2, 0];
  off.forEach((o, i) => I.rect(strip, i * 40 + 14 + o, 10 + (o > 0 ? 2 : 0), 12, 24, [40, 90, 200]));
  let d = run(M.createImage({ w: 40, h: 40, pixel: false }), [{ op: 'import_sheet', blob: io.put(strip), cols: 8, remove_background: true }]);
  assert.equal(d.frames.length, 8);
  const feet = doc => doc.frames.map(f => { const b = I.opaqueBox(flat(doc, f.id)); return [b.x + b.w / 2, b.y + b.h]; });
  assert.ok(new Set(feet(d).map(String)).size > 1);
  d = run(d, [{ op: 'align_frames' }, { op: 'set_tags', tags: [{ name: 'Chạy', from: 0, to: 7 }] }]);
  assert.equal(new Set(feet(d).map(String)).size, 1, 'mọi khung cùng điểm chân');
  const sh = M.sheet(d, io, { cols: 4, pad: 2 });
  assert.deepEqual([sh.img.w, sh.img.h, sh.frames[5].x, sh.frames[5].y], [166, 82, 42, 42]);
  d = run(d, [{ op: 'remove_frame', frame: 'f2' }]);
  assert.deepEqual([d.tags[0].from, d.tags[0].to], [0, 6]);
});

test('lớp: gộp lớp cho đúng ảnh như lúc chồng; ghép nháp giữ nét vẽ của người dùng', () => {
  const b = run(M.createImage({ w: 8, h: 8, pixel: false }), [{ op: 'draw', shapes: [{ shape: 'rect', x: 0, y: 0, w: 8, h: 8, fill: '#808080' }] }, { op: 'add_layer', id: 'bong', name: 'Bóng', blend: 'multiply', opacity: 0.5 }, { op: 'draw', layer: 'bong', shapes: [{ shape: 'rect', x: 0, y: 0, w: 4, h: 8, fill: '#400000' }] }]);
  assert.ok(I.compare(flat(b), flat(run(b, [{ op: 'merge_layer', layer: 'bong' }])), 1).changed === 0);
  const mine = run(b, [{ op: 'draw', layer: 'bong', shapes: [{ shape: 'rect', x: 4, y: 0, w: 4, h: 8, fill: '#00ff00' }] }]);
  const draft = run(b, [{ op: 'clear', layer: 'bong' }, { op: 'adjust', lightness: 0.5 }, { op: 'add_layer', id: 'moi', name: 'Mới' }], { actor: 'agent' });
  const m = M.mergeImageDraft(b, mine, draft);
  assert.equal(m.doc.frames[0].cels.bong, mine.frames[0].cels.bong);
  assert.equal(m.doc.frames[0].cels['lop-1'], draft.frames[0].cels['lop-1']);
  assert.equal(m.doc.layers.length, 3);
  assert.deepEqual(m.conflicts, ['bong ở f1']);
});

test('kho lưu: lưu/mở/đóng gói/thùng rác/dọn rác; dữ liệu hỏng không làm hỏng thư viện', () => {
  const lib = store.library('C:\\Game');
  assert.match(lib, /^[0-9a-f]{16}$/);
  const d = run(M.createImage({ title: 'Nút', w: 12, h: 12 }), [{ op: 'draw', shapes: [{ shape: 'rect', x: 1, y: 1, w: 10, h: 10, r: 3, fill: '#c8f169' }] }, { op: 'set_meta', nine: { l: 3, t: 3, r: 3, b: 3 } }]);
  const m = D.applyOps(D.createModel({ title: 'Rương' }), [{ op: 'add_part', src: { kind: 'box' } }]).doc;
  store.save(lib, d); store.save(lib, m);
  fs.writeFileSync(path.join(dir, 'assets', lib, 'a'.repeat(16) + '.json'), '{hỏng');
  assert.deepEqual(store.list(lib).map(a => a.name).sort(), ['Nút', 'Rương']);
  assert.deepEqual(store.load(lib, d.id), d);
  assert.throws(() => store.load(lib, '../../x'), /không hợp lệ/);
  store.saveExtra(lib, d.id, { undo: [{ label: 'x', doc: d }], chat: [{ text: 'hi' }] });
  assert.equal(store.loadExtra(lib, d.id).undo.length, 1);
  const copy = store.unpack(store.pack(d));
  assert.notEqual(copy.id, d.id);
  assert.deepEqual({ ...copy, id: 0 }, { ...d, id: 0 });
  assert.throws(() => store.unpack(Buffer.from('x')));
  const lone = store.putBlob(Buffer.from('không ai dùng')), used = d.frames[0].cels['lop-1'];
  const future = Date.now() + 2 * 86400_000;
  store.sweep(future);
  assert.deepEqual([store.hasBlob(lone), store.hasBlob(used)], [false, true]);
  const token = store.trash(lib, d.id);
  assert.equal(store.list(lib).length, 1);
  store.sweep(future);
  assert.ok(store.hasBlob(used), 'còn trong thùng rác thì còn dữ liệu');
  store.restore(token, d.id);
  assert.equal(store.list(lib).length, 2);
});

test('tileset nối mép: 16 ô từ hai ô đất khớp nhau ở mọi cách ghép; khung 9 mảnh giữ góc; đổi cỡ thì bỏ dấu bộ ô', () => {
  const t = 16;
  let d = M.createImage({ type: 'tileset', w: 32, h: 16 });
  d = run(d, [{ op: 'set_meta', grid: { w: t, h: t } }, { op: 'draw', shapes: [{ shape: 'rect', x: 0, y: 0, w: 16, h: 16, fill: '#30a030' }, { shape: 'rect', x: 16, y: 0, w: 16, h: 16, fill: '#3050c0' }] }, { op: 'autotile', a: [0, 0], b: [1, 0], rough: .5 }]);
  assert.deepEqual([d.w, d.h, d.auto], [64, 80, { x: 0, y: 1 }]);
  const set = M.autoSet(d, io), green = (i, x, y) => px(set, (i % 4) * t + x, (i >> 2) * t + y)[1] === 0xa0;
  assert.ok(green(15, 8, 8) && !green(0, 8, 8));
  // Hai ô chung một cạnh (cùng hai góc) phải có cùng ranh giới trên cạnh đó, lệch tối đa 1 điểm vì nằm ở hai hàng liền nhau.
  for (let l = 0; l < 16; l++) for (let r = 0; r < 16; r++) {
    if ((l >> 2 & 1) !== (r >> 3 & 1) || (l & 1) !== (r >> 1 & 1)) continue;
    let diff = 0;
    for (let y = 0; y < t; y++) diff += green(l, t - 1, y) !== green(r, 0, y);
    assert.ok(diff <= 2, `ô ${l} cạnh ô ${r} lệch ${diff}`);
  }
  assert.equal(M.sanitizeImage(JSON.parse(JSON.stringify(d))).auto.y, 1);
  assert.equal(run(d, [{ op: 'resize', w: 128, h: 160, mode: 'scale' }]).auto, null);
  assert.throws(() => run(d, [{ op: 'autotile', a: [0, 0], b: [9, 9] }]), /ngoài lưới/);
  assert.throws(() => M.applyImageOps(d, [{ op: 'autotile', a: [0, 0], b: [1, 0] }], { io, actor: 'agent', scope: { region: { x: 0, y: 0, w: 4, h: 4 } } }), /một vùng/);
  const b = I.create(12, 12, [10, 10, 10, 255]);
  b.data.set([255, 0, 0, 255], 0); b.data.set([0, 255, 0, 255], (11 * 12 + 11) * 4);
  const big = R.nineSlice(b, { l: 3, t: 3, r: 3, b: 3 }, 40, 30);
  assert.deepEqual([px(big, 0, 0), px(big, 39, 29), px(big, 20, 15)], [[255, 0, 0, 255], [0, 255, 0, 255], [10, 10, 10, 255]]);
});
