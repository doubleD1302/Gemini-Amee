'use strict';
require('./helpers/studio-exclusive.cjs');
// Vẽ thẳng lên bề mặt model (src/studio/texpaint.ts) và nướng ảnh phủ bằng Blender thật.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');
const D = require('../desktop/studio/document.cjs');
const I = require('../desktop/studio/images.cjs');
const { StudioService } = require('../desktop/studio/service.cjs');
const { BlenderWorker, findBlender } = require('../desktop/studio/blender.cjs');

const m = { exports: {} };
new Function('module', 'exports', ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', 'src', 'studio', 'texpaint.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(m, m.exports);
const { SurfaceStroke } = m.exports;

// Hai tam giác kề nhau trong không gian (vuông 1×1 trên mặt phẳng Z=0) nhưng nằm ở hai đảo UV tách rời.
const surface = {
  pos: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]),
  uv: new Float32Array([0, 0, .4, 0, .4, .4, .6, .6, 1, 1, .6, 1])
};
const at = (s, w, u, v) => s.cover[Math.floor((1 - v) * w) * w + Math.floor(u * w)];

test('nét vẽ liền qua đường nối UV, không chạm mặt quay đi', () => {
  const s = new SurfaceStroke(surface, 100, 100, 0);
  s.dab({ p: [.5, .5, 0], n: [0, 0, 1], r: .2 });
  assert.equal(at(s, 100, .2, .17), 1, 'đảo thứ nhất có màu');
  assert.equal(at(s, 100, .77, .83), 1, 'đảo thứ hai cũng có màu');
  assert.equal(at(s, 100, .39, .02), 0, 'ngoài cọ giữ nguyên');
  assert.equal(at(s, 100, .5, .5), 0, 'chỗ trống giữa hai đảo giữ nguyên');
  const back = new SurfaceStroke(surface, 100, 100, 0);
  back.dab({ p: [.5, .5, 0], n: [0, 0, -1], r: .2 });
  assert.equal(back.box, null);
});
test('trong một nét, chấm chồng nhau không đậm lên; chỉ khung bị đụng mới đổi', () => {
  const s = new SurfaceStroke(surface, 64, 64, 1), base = new Uint8ClampedArray(64 * 64 * 4).fill(255), out = base.slice();
  s.dab({ p: [.7, .3, 0], n: [0, 0, 1], r: .2 });
  const once = s.cover.slice();
  for (let i = 0; i < 5; i++) s.dab({ p: [.7, .3, 0], n: [0, 0, 1], r: .2 });
  assert.deepEqual(s.cover, once);
  s.blend(base, out, [255, 0, 0], .5, s.box);
  let changed = 0, min = 255;
  for (let i = 0; i < out.length; i += 4) if (out[i + 1] !== 255) { changed++; min = Math.min(min, out[i + 1]); const x = (i / 4) % 64, y = Math.floor(i / 256); assert.ok(x >= s.box.x0 && x < s.box.x1 && y >= s.box.y0 && y < s.box.y1); }
  assert.ok(changed > 20 && min >= 127, `${changed} ${min}`);
});

const has = !!findBlender();
test('nướng ảnh phủ: giữ màu cũ, khe tối hơn, vật liệu dùng chung không bị đụng', { skip: !has, timeout: 240_000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-paint-')), w = new BlenderWorker({ dir: path.join(dir, 'b'), blobs: path.join(dir, 'blobs') });
  const svc = new StudioService({ dir, worker: w, thumbMs: 1e9 });
  t.after(async () => { svc.closeAll(); w.kill(); for (let i = 0; i < 40; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch { await new Promise(r => setTimeout(r, 250)); } } });
  const { id } = svc.create({ name: 'Bậc' });
  // Texture nửa đỏ nửa xanh trải kiểu hộp trên bệ; một khối đứng trên bệ tạo khe.
  const tex = I.create(8, 8, [200, 40, 40, 255]); I.rect(tex, 4, 0, 4, 8, [40, 40, 200]);
  const blob = svc.putImage(tex);
  svc.apply(id, [
    { op: 'set_material', id: 'chung', color: '#ffffff', texture: blob },
    { op: 'add_part', id: 'be', name: 'Bệ', material: 'chung', src: { kind: 'box', size: [2, 2, .2] }, mods: [{ type: 'uv', mode: 'box', scale: 1 }] },
    { op: 'add_part', id: 'khoi', name: 'Khối', material: 'chung', t: [0, 0, .6], src: { kind: 'box', size: [.8, .8, 1] }, mods: [{ type: 'uv', mode: 'box', scale: 1 }] }
  ]);
  const before = svc.session(id).undo.length;
  await svc.preparePaint(id, 'be', { size: 128, ao: 0 });
  assert.equal(svc.session(id).undo.length, before + 1, 'một bước hoàn tác');
  let doc = svc.session(id).doc, be = doc.parts.find(p => p.id === 'be');
  assert.notEqual(be.material, 'chung'); assert.equal(doc.parts[1].material, 'chung'); assert.equal(doc.materials.chung.texture, blob);
  assert.deepEqual(be.mods.at(-1).mode, 'smart');
  const flat = svc.image(doc.materials[be.material].texture);
  assert.equal(flat.w, 128);
  const count = (img, f) => { let n = 0; for (let i = 0; i < img.data.length; i += 4) if (f(img.data[i], img.data[i + 2])) n++; return n / (img.w * img.h); };
  const red = count(flat, (r, b) => r > 150 && b < 90), blue = count(flat, (r, b) => b > 150 && r < 90);
  assert.ok(red > .15 && blue > .15 && Math.abs(red - blue) < .12, `đỏ ${red} xanh ${blue}`);
  // nhìn từ ngoài vẫn như cũ
  const shot = async d => I.decodePng((await svc.render(d, [{ az: 30, el: 30 }], { size: 160 }))[0]);
  const diff = I.compare(await shot(svc.session(id).undo.at(-1).doc), await shot(doc), 24);
  assert.ok(diff.ratio < .03, `lệch ${diff.ratio}`);
  svc.undo(id);
  await svc.preparePaint(id, 'be', { size: 128, ao: 1 });
  doc = svc.session(id).doc; be = doc.parts.find(p => p.id === 'be');
  const shaded = svc.image(doc.materials[be.material].texture), sum = img => { let n = 0; for (let i = 0; i < img.data.length; i += 4) n += img.data[i] + img.data[i + 2]; return n; };
  assert.ok(sum(shaded) < sum(flat) * .97, 'có bóng ở khe');
  // lần hai: đã có ảnh riêng thì chỉ nướng lại, không thêm UV hay vật liệu
  const mods = be.mods.length, mats = Object.keys(doc.materials).length;
  await svc.preparePaint(id, 'be', { size: 64, ao: 0 });
  doc = svc.session(id).doc; be = doc.parts.find(p => p.id === 'be');
  assert.equal(be.mods.length, mods); assert.equal(Object.keys(doc.materials).length, mats);
  // bộ phận chưa hề có UV
  svc.apply(id, [{ op: 'add_part', id: 'bi', name: 'Bi', src: { kind: 'sphere', r: .3 }, t: [2, 0, 0] }]);
  await svc.preparePaint(id, 'bi', { size: 64, ao: 0 });
  assert.ok(svc.session(id).doc.materials[svc.session(id).doc.parts.find(p => p.id === 'bi').material].texture);
  await assert.rejects(svc.preparePaint(id, 'khong-co', {}), /Không có bộ phận/);
});
