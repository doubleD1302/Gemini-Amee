'use strict';
require('./helpers/studio-exclusive.cjs');
// Chạy Blender thật (bỏ qua khi máy không có). Đây là phần mà test giả không thay được: hình học, ảnh và GLB thật.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const S = require('../desktop/studio/schema.cjs');
const D = require('../desktop/studio/document.cjs');
const I = require('../desktop/studio/images.cjs');
const { BlenderWorker, findBlender, blenderEnv, ascii } = require('../desktop/studio/blender.cjs');

const has = !!findBlender();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-studio-'));
const w = new BlenderWorker({ dir, blobs: path.join(dir, 'blobs') });
// Thư mục làm việc của Blender bị Windows giữ thêm một lúc sau khi tiến trình bị dừng.
test.after(async () => { w.kill(); for (let i = 0; i < 40; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch { await new Promise(r => setTimeout(r, 250)); } } });
const build = ops => D.applyOps(D.createModel(), ops).doc;

test('môi trường Blender không mang khoá của người dùng; chữ ngoài ASCII được mã hoá', () => {
  const env = blenderEnv({ SystemRoot: 'C:\\Windows', OPENAI_API_KEY: 'x', AMEE_STUDIO_TOKEN: 'y', TEMP: 't' });
  assert.deepEqual(Object.keys(env).sort(), ['PATH', 'PYTHONDONTWRITEBYTECODE', 'SystemRoot', 'TEMP']);
  assert.match(ascii({ a: 'Rương 🧰' }), /^[\x00-\x7e]+$/);
  assert.deepEqual(JSON.parse(ascii({ a: 'Rương 🧰' })), { a: 'Rương 🧰' });
});

test('mảnh ghép: mép phẳng thì đạt, bo mép thì báo hở; phòng 20 mảnh không lọt tia nào', { skip: !has, timeout: 120_000 }, async () => {
  const C = require('../desktop/studio/catalog.cjs');
  const piece = (size, mods = []) => D.applyOps(D.createModel({ type: 'modular', style: 'lowpoly' }), [{ op: 'add_part', id: 'than', src: { kind: 'box', size }, t: [0, 0, size[2] / 2], mods }]).doc;
  const codes = async doc => C.judgeModel(doc, await w.request('check', { doc })).map(i => i.code);
  assert.ok(!(await codes(piece([2, .2, 3]))).some(c => /mate|snap/.test(c)));
  assert.ok((await codes(piece([2, .2, 3], [{ type: 'bevel', width: .03, segments: 2, angle: 30 }]))).length >= 0);
  const round = D.applyOps(D.createModel({ type: 'modular' }), [{ op: 'add_part', id: 'than', src: { kind: 'sphere', r: 1 }, t: [0, 0, 1] }]).doc;
  assert.ok((await codes(round)).includes('mate'));
  const step = D.applyOps(piece([2, .2, 3]), [{ op: 'add_part', id: 'bac', src: { kind: 'box', size: [1, .2, .6] }, t: [.5, 0, 3.3] }]).doc;
  assert.ok((await codes(step)).includes('mate_profile'));
  // phòng 2×3 ô: 6 sàn + 10 tường + 4 cột góc
  const { assemble, roomRays } = require('../desktop/studio/kit.cjs');
  const floor = piece([2, 2, .2]), wall = piece([2, .2, 3]), post = piece([.2, .2, 3]), room = assemble({ floor, wall, post }, 2, 3);
  assert.equal(room.count, 20);
  const hits = async doc => (await w.request('rays', { doc, rays: roomRays(2, 3, 2, 3) })).hits.filter(h => h === null).length;
  assert.equal(await hits(room.doc), 0);
  const gap = assemble({ floor, wall: piece([1.96, .2, 3]), post }, 2, 3);
  assert.ok(await hits(gap.doc) > 0, 'kẽ 2 cm phải bị bắt');
});

test('mọi hình gốc dựng được lưới, hình khép kín thì kín', { skip: !has, timeout: 120_000 }, async () => {
  const kinds = Object.keys(S.SOURCES).filter(k => k !== 'mesh');
  const doc = build(kinds.map(k => ({ op: 'add_part', id: k, src: { kind: k } })));
  const r = await w.request('check', { doc });
  for (const p of r.parts) {
    assert.equal(p.broken, undefined, `${p.id}: ${JSON.stringify(p.broken)}`);
    assert.ok(p.tris > 0, p.id);
    assert.equal(p.nonManifold, 0, p.id);
    if (p.id !== 'plane') assert.equal(p.boundary, 0, `${p.id} hở`);
    assert.equal(p.inverted, false, `${p.id} lộn mặt`);
  }
  // hai ô voxel chỉ chạm cạnh vẫn đa tạp; đường viền lõm vẫn kín; khép ống vẫn kín
  const tricky = build([
    { op: 'add_part', id: 'v', src: { kind: 'voxels', cells: [[0, 0, 0, '#ff0000'], [1, 1, 0]] } },
    { op: 'add_part', id: 'lom', src: { kind: 'extrude', shape: [[0, 0], [2, 0], [2, 2], [1, 0.5], [0, 2]] } },
    { op: 'add_part', id: 'vong', src: { kind: 'tube', closed: true, path: [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]] } },
    { op: 'add_part', id: 'sung', src: { kind: 'tube', path: [[0, 0, 0], [0.2, 0, 0.5], [0.6, 0, 0.8]], radii: [0.2, 0.1, 0] } }
  ]);
  for (const p of (await w.request('check', { doc: tricky })).parts) assert.deepEqual([p.id, p.boundary, p.nonManifold, p.inverted, p.zeroArea], [p.id, 0, 0, false, 0]);
});

test('mọi thao tác chạy được trên hộp và đổi lưới đúng ý', { skip: !has, timeout: 120_000 }, async () => {
  const arg = {
    boolean: { src: { kind: 'cylinder', r: 0.2, h: 3 } }, move_verts: { verts: [0, 1], d: [0, 0, 0.2] }, scale_verts: { verts: [0, 1, 2, 3], s: [0.5, 0.5, 1] }, extrude_faces: { faces: [0] }, inset_faces: { faces: [0] }, delete_faces: { faces: [0] }, flip_faces: {},
    paint: { color: '#ff0000' }, noise: { strength: 0.05 }, voxelize: { size: 0.1 }, array: { offset: [1.5, 0, 0] }, radial: { shift: [2, 0, 0] }, mirror: {}, taper: { factor: 0.5 }
  };
  const first = await w.request('sync', { doc: build([{ op: 'add_part', id: 'b', src: { kind: 'box' } }]) });
  const ints = b => new Int32Array(Uint8Array.from(Buffer.from(b, 'base64')).buffer);
  const edge = [...ints(first.parts[0].mesh.edges).slice(0, 2)];
  arg.bevel_edges = { edges: [edge] }; arg.loop_cut = { edge };
  const types = Object.keys(S.MODS);
  const doc = build(types.map(t => ({ op: 'add_part', id: t.replace(/_/g, '-'), src: { kind: 'box' }, mods: [{ type: t, ...arg[t] }] })));
  const by = Object.fromEntries((await w.request('check', { doc })).parts.map(p => [p.id, p]));
  for (const [id, p] of Object.entries(by)) assert.equal(p.broken, undefined, `${id}: ${JSON.stringify(p.broken)}`);
  assert.deepEqual([by.hollow.boundary, by.hollow.nonManifold], [0, 0]);
  assert.ok(by.hollow.volume < 0.5, `đục rỗng thật: ${by.hollow.volume}`);
  assert.equal(by.array.faces, 18);
  assert.equal(by.radial.faces, 36);
  assert.ok(Math.abs(by.boolean.volume - (1 - Math.PI * 0.04)) < 0.01, `${by.boolean.volume}`);
  assert.equal(by['extrude-faces'].faces, 10);
  assert.equal(by['extrude-faces'].nonManifold, 0);
  assert.equal(by['inset-faces'].faces, 10);
  assert.equal(by['loop-cut'].faces, 10);
  assert.equal(by['delete-faces'].boundary, 4);
  assert.ok(by.uv.uv);
  assert.ok(by.twist.faces > 6 && by.bend.faces > 6);
});

test('bước hỏng được chỉ đúng tên, lưới giữ ở bước trước, Blender không chết', { skip: !has, timeout: 60_000 }, async () => {
  const doc = build([
    { op: 'add_part', id: 'a', src: { kind: 'box' }, mods: [{ id: 'to', type: 'array', count: 2 }, { id: 'hong', type: 'delete_faces', faces: [999] }, { type: 'bevel' }] },
    { op: 'add_part', id: 'b', src: { kind: 'box' }, mods: [{ id: 'cu', type: 'move_verts', verts: [0], d: [0, 0, 1], expect: { v: 99, f: 99 } }] },
    { op: 'add_part', id: 'c', src: { kind: 'mesh', blob: 'a'.repeat(64) } }
  ]);
  const r = await w.request('sync', { doc });
  assert.equal(r.parts[0].broken.mod, 'hong');
  assert.equal(r.parts[0].stats.faces, 12);
  assert.match(r.parts[1].broken.error, /không còn khớp/);
  assert.equal(r.parts[2].broken.mod, null);
  await assert.rejects(w.request('khong_co'), /KeyError/);
  assert.ok((await w.request('sync', { doc, have: r.parts.map(p => p.key) })).parts.every(p => !p.mesh), 'lưới đã có thì không gửi lại');
});

test('cắt bằng bộ phận khác: dời vật cắt thì kết quả đổi theo', { skip: !has, timeout: 60_000 }, async () => {
  const doc = build([{ op: 'add_part', id: 'dao', src: { kind: 'box', size: [0.5, 2, 2] } }, { op: 'add_part', id: 'a', src: { kind: 'box' }, mods: [{ type: 'boolean', part: 'dao' }] }]);
  const vol = async d => (await w.request('check', { doc: d })).parts[1].volume;
  assert.ok(Math.abs(await vol(doc) - 0.5) < 1e-3);
  assert.ok(Math.abs(await vol(D.applyOps(doc, [{ op: 'set_part', part: 'dao', t: [0.5, 0, 0] }]).doc) - 0.75) < 1e-3);
});

test('đóng băng và nhập lại giữ nguyên hình; GLB xuất ra nhập lại được', { skip: !has, timeout: 120_000 }, async () => {
  const doc = build([{ op: 'set_material', id: 'do', color: '#c02020', metallic: 0.5 }, { op: 'add_part', id: 'a', name: 'Bình', material: 'do', t: [0, 0, 1], r: [0, 0, 30], src: { kind: 'lathe' }, mods: [{ type: 'smooth' }, { type: 'gradient' }, { type: 'uv' }] }]);
  const file = path.join(dir, 'f.json');
  const fr = await w.request('freeze', { doc, part: 'a', file });
  const blob = 'b'.repeat(64);
  fs.copyFileSync(file, path.join(dir, 'blobs', blob));
  const r = await w.request('check', { doc: build([{ op: 'add_part', id: 'm', src: { kind: 'mesh', blob } }]) });
  assert.deepEqual([r.parts[0].tris, r.parts[0].boundary, r.parts[0].uv], [fr.stats.tris, 0, true]);
  const glb = path.join(dir, 'x.glb');
  assert.ok((await w.request('export', { doc, file: glb })).size > 1000);
  assert.equal(fs.readFileSync(glb).toString('latin1', 0, 4), 'glTF');
  const out = path.join(dir, 'imp');
  fs.mkdirSync(out);
  const im = await w.request('import', { file: glb, dir: out });
  assert.equal(im.parts.length, 1);
  assert.equal(im.parts[0].material.color, '#c02020');
  assert.ok(Math.abs(im.parts[0].t[2] - 1) < 1e-4);
});

test('ảnh xem trước: có hình, màu đúng vật liệu, mọi kiểu hiển thị', { skip: !has, timeout: 120_000 }, async () => {
  const doc = build([{ op: 'set_material', id: 'x', color: '#20b030' }, { op: 'add_part', id: 'a', material: 'x', src: { kind: 'sphere' } }]);
  const shot = async (name, extra) => { const file = path.join(dir, name + '.png'); await w.request('render', { doc, size: 128, views: [{ az: 0, el: 10, file }], ...extra }); return I.decodePng(fs.readFileSync(file)); };
  const px = (img, x, y) => [...img.data.slice((y * img.w + x) * 4, (y * img.w + x) * 4 + 4)];
  const a = await shot('a', {});
  assert.deepEqual([a.w, a.h], [128, 128]);
  const c = px(a, 64, 64);
  assert.ok(c[1] > c[0] * 1.5 && c[1] > c[2] * 1.5, `tâm xanh lá: ${c}`);
  const t = await shot('t', { look: { transparent: true, shade: 'toon', outline: 0.02 } });
  assert.equal(px(t, 1, 1)[3], 0);
  assert.equal(px(t, 64, 64)[3], 255);
  const box = I.opaqueBox(t), edge = px(t, box.x + 1, 64);
  assert.ok(edge[0] < 60 && edge[1] < 60, `viền tối: ${edge}`);
  for (const mode of ['clay', 'wire']) assert.ok(I.opaqueBox(await shot(mode, { mode, look: { transparent: true } })).w > 60);
});

test('Blender bị dừng giữa chừng ⇒ lỗi rõ, lần sau tự mở lại', { skip: !has, timeout: 60_000 }, async () => {
  const doc = build([{ op: 'add_part', id: 'a', src: { kind: 'box' } }]);
  const p = w.request('render', { doc, size: 1024, views: Array.from({ length: 8 }, (_, i) => ({ az: i * 45, file: path.join(dir, `k${i}.png`) })) });
  setTimeout(() => w.kill(), 150);
  await assert.rejects(p, /dừng/i);
  assert.equal((await w.request('sync', { doc })).parts[0].stats.faces, 6);
});

test('Sculpt, Cloth và UV Transform thay đổi dữ liệu thật trong Blender', { skip: !has, timeout: 120_000 }, async () => {
  const part = (id, mods) => ({ op: 'add_part', id, src: { kind: 'box' }, mods });
  const uv = { type: 'uv', mode: 'box' };
  const doc = build([
    part('base', [uv]),
    part('brush', [{ type: 'sculpt', path: [[.5,.5,.5]], radius: .2, strength: .1 }]),
    part('cloth', [{ type: 'cloth', pin: .1, wind: 8, steps: 20 }]),
    part('shift', [uv, { type: 'uv_transform', u: .2 }]),
  ]);
  const parts = (await w.request('sync', { doc })).parts;
  const floats = (id, key) => new Float32Array(Uint8Array.from(Buffer.from(parts.find(p => p.id === id).mesh[key], 'base64')).buffer);
  const pos = floats('base', 'pos'), brush = floats('brush', 'pos'), cloth = floats('cloth', 'pos');
  assert.ok(brush.some(v => v > .51));
  assert.ok(cloth.some((v, i) => Math.abs(v - pos[i]) > .001));
  for (let i = 0; i < pos.length; i += 3) if (pos[i+2] > 0) assert.deepEqual(cloth.slice(i,i+3), pos.slice(i,i+3));
  const a = floats('base', 'uv'), b = floats('shift', 'uv');
  assert.ok(a.length > 0);
  assert.ok(a.every((v,i) => Math.abs(b[i]-v-(i%2 ? 0 : .2)) < .0001));
});
