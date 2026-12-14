'use strict';
// Ảnh thành 3D: tách nền, đọc tiến độ, lỗi, dừng (TripoSG giả) và đường thật (Blender thật; TripoSG thật khi đặt GPS_TRIPOSG_DIR).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const I = require('../desktop/studio/images.cjs');
const { Image3D, missing, cutout, mainColor, explain, pythonOf } = require('../desktop/studio/image3d.cjs');
const { StudioService } = require('../desktop/studio/service.cjs');
const { BlenderWorker, findBlender } = require('../desktop/studio/blender.cjs');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-3d-')), workers = [];
test.after(async () => { workers.forEach(w => w.kill()); for (let i = 0; i < 40; i++) { try { fs.rmSync(root, { recursive: true, force: true }); return; } catch { await new Promise(r => setTimeout(r, 250)); } } });
const paint = (w, h, fn) => { const m = I.create(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m.data.set(fn(x, y), (y * w + x) * 4); return m; };
const onGrey = paint(64, 64, (x, y) => (x > 15 && x < 48 && y > 15 && y < 48 ? [200, 40, 30, 255] : [128, 128, 128, 255]));
/** Thư mục cài giả: đủ tệp để qua kiểm tra; python thật sự chạy là node với kịch bản `js`. */
function setup(name, js, available = true) {
  const dir = path.join(root, name), home = path.join(dir, 'home');
  for (const f of [pythonOf(home), path.join(home, 'code/triposg/inference_utils.py'), ...['transformer/diffusion_pytorch_model', 'vae/diffusion_pytorch_model', 'image_encoder_dinov2/model'].map(x => path.join(home, `weights16/${x}.safetensors`))]) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); }
  const worker = available === 'real' ? new BlenderWorker({ dir: path.join(dir, 'b'), blobs: path.join(dir, 'data', 'blobs') }) : { available: () => available, kill() {} };
  workers.push(worker);
  const svc = new StudioService({ dir: path.join(dir, 'data'), worker }), seen = [], calls = [];
  const job = new Image3D({ svc, dir: path.join(dir, 'run'), getHome: () => home, emit: s => seen.push(s), spawnImpl: (exe, args, opt) => { calls.push({ exe, args, opt }); return spawn(process.execPath, ['-e', js, ...args.slice(1)], opt); } });
  return { svc, job, seen, calls, home, blob: svc.putImage(onGrey) };
}

test('chỉ nhận thư mục đã cài đủ', () => {
  const { home } = setup('du', '');
  assert.equal(missing(home), '');
  assert.equal(missing(''), 'venv');
  assert.equal(missing('tuong/doi'), 'venv');
  fs.rmSync(path.join(home, 'weights16', 'vae'), { recursive: true });
  assert.equal(missing(home), 'weights16');
});

test('tách nền trước khi dựng; nền không trơn thì báo, không dựng cả cái nền', () => {
  const a = cutout(onGrey);
  assert.equal(a.data[3], 0);
  assert.equal(a.data[(32 * 64 + 32) * 4 + 3], 255);
  assert.equal(onGrey.data[3], 255, 'không sửa ảnh gốc');
  assert.equal(mainColor(a), '#c8281e');
  assert.throws(() => cutout(paint(64, 64, (x, y) => [(x * 97 + y * 31) % 256, (x * 13 + y * 151) % 256, (x * 57) % 256, 255])), /nền/);
  assert.throws(() => cutout(paint(64, 64, () => [90, 90, 90, 255])), /giống màu/);
  assert.equal(cutout(a).data[(32 * 64 + 32) * 4 + 3], 255, 'ảnh nền trong suốt giữ nguyên');
});

test('lỗi của TripoSG thành câu người dùng hiểu; mỗi lúc một ảnh; dừng được', async () => {
  assert.match(explain('torch.OutOfMemoryError: CUDA out of memory'), /đóng game/i);
  assert.match(explain('OSError: The paging file is too small'), /bộ nhớ/);
  const bad = setup('loi', "process.stderr.write('RuntimeError: CUDA out of memory\\n'); process.exit(1)");
  await assert.rejects(bad.job.run({ blob: bad.blob }), /đóng game/i);
  assert.equal(bad.job.state().job, null);
  const long = setup('lau', "console.log('@@{\"step\":\"tao\",\"at\":3,\"of\":30}'); console.log('@@hong'); setInterval(() => {}, 1000)");
  const p = long.job.run({ blob: long.blob }), stopped = assert.rejects(p, /Đã dừng/);
  for (let i = 0; i < 100 && long.job.state().job?.at !== 3; i++) await new Promise(r => setTimeout(r, 50));
  assert.deepEqual([long.job.state().job.step, long.job.state().job.at, long.job.state().job.of], ['tao', 3, 30]);
  await assert.rejects(long.job.run({ blob: long.blob }), /ảnh khác/);
  long.job.stop();
  await stopped;
  assert.equal(long.svc.list().length, 0);
  const { args, opt } = long.calls[0];
  assert.equal(args[0], '-I');
  assert.ok(!Object.keys(opt.env).some(k => /TOKEN|SECRET|API_KEY/i.test(k)));
  await assert.rejects(setup('thieu-blender', '', false).job.run({ blob: long.blob }), /Blender/);
});

test('lưới dày từ ảnh thành asset gọn, đứng trên sàn, đúng cỡ (Blender thật)', { skip: !findBlender(), timeout: 180_000 }, async () => {
  const x = setup('that', "const fs=require('fs');const a=process.argv;fs.copyFileSync(" + JSON.stringify(path.join(root, 'day.glb')) + ", a[a.indexOf('--out')+1]);", 'real');
  const s = x.svc.create({ kind: 'model', name: 'n', type: 'prop' });
  x.svc.apply(s.id, [{ op: 'add_part', id: 'a', src: { kind: 'sphere', r: 1, segments: 96, rings: 64 }, t: [4, 5, 6], s: [1, .5, 2] }]);
  fs.writeFileSync(path.join(root, 'day.glb'), (await x.svc.build(s.id, 'glb'))[0].data);
  const r = await x.job.run({ blob: x.blob, name: 'Trứng', type: 'prop', style: 'lowpoly', size: 3, faces: 2000 }), doc = x.svc.session(r.id).doc, c = await x.svc.worker.request('check', { doc });
  assert.equal(doc.name, 'Trứng');
  assert.equal(doc.parts.length, 1);
  assert.ok(c.tris <= 2050 && c.tris > 1500, `${c.tris} tam giác`);
  assert.ok(Math.abs(Math.max(...c.size) - 3) < .02, `${c.size}`);
  assert.ok(Math.abs(c.min[2]) < .001);
  assert.equal(x.job.state().job, null);
});

const real = process.env.GPS_TRIPOSG_DIR || '';
test('TripoSG thật dựng được khối từ ảnh', { skip: !findBlender() || !real || !!missing(real), timeout: 600_000 }, async t => {
  const x = setup('triposg', '', 'real'), seen = [];
  const job = new Image3D({ svc: x.svc, dir: path.join(root, 'tsg'), getHome: () => real, emit: s => s.job && seen.push(s.job.step) });
  const src = process.env.GPS_TRIPOSG_IMAGE ? x.svc.addImage(fs.readFileSync(process.env.GPS_TRIPOSG_IMAGE)).blob : x.blob;
  const r = await job.run({ blob: src, name: 'Từ ảnh', type: 'prop', style: 'lowpoly', size: 1, faces: 5000 }), doc = x.svc.session(r.id).doc, c = await x.svc.worker.request('check', { doc });
  t.diagnostic(JSON.stringify({ tris: c.tris, size: c.size, steps: [...new Set(seen)] }));
  assert.ok(c.tris > 500 && c.tris <= 5200);
  if (process.env.GPS_TRIPOSG_OUT) { fs.writeFileSync(process.env.GPS_TRIPOSG_OUT + '.glb', (await x.svc.build(r.id, 'glb'))[0].data); fs.writeFileSync(process.env.GPS_TRIPOSG_OUT + '.png', await x.svc.thumbOf(doc, 640)); }
});

test('dọn rác lúc mở app không xoá thư mục tạm đang dùng', async () => {
  const { svc } = setup('don', ''), old = path.join(svc.dir, 'tmp', 'cu');
  fs.mkdirSync(old, { recursive: true });
  await svc._tmp(async dir => { fs.writeFileSync(path.join(dir, 'a'), '1'); svc.sweep(); assert.ok(fs.existsSync(path.join(dir, 'a'))); });
  assert.ok(!fs.existsSync(old));
});
