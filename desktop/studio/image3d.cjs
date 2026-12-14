'use strict';
/**
 * Ảnh thành 3D bằng TripoSG chạy trên máy người dùng (card NVIDIA từ 8 GB, không gửi ảnh đi đâu). App không kèm và không tự tải:
 * người dùng chỉ thư mục đã cài một lần. Mỗi lúc một ảnh; kết quả là một asset 3D bình thường, một khối có ảnh phủ khi khớp được góc nhìn.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { blenderEnv, workerFile } = require('./blender.cjs');
const { killTree } = require('../process-end.cjs');
const I = require('./images.cjs');
const R = require('./raster.cjs');

const win = process.platform === 'win32', LIMIT_MS = 20 * 60_000;
const isFile = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const pythonOf = home => path.join(home, 'venv', ...(win ? ['Scripts', 'python.exe'] : ['bin', 'python']));
const WEIGHTS = [['transformer', 'diffusion_pytorch_model.safetensors'], ['vae', 'diffusion_pytorch_model.safetensors'], ['image_encoder_dinov2', 'model.safetensors']];

/** Thư mục cài đủ chưa; trả phần còn thiếu ('' = đủ). */
function missing(home) {
  if (!home || !path.isAbsolute(home)) return 'venv';
  if (!isFile(pythonOf(home))) return 'venv';
  if (!isFile(path.join(home, 'code', 'triposg', 'inference_utils.py'))) return 'code';
  return WEIGHTS.every(w => isFile(path.join(home, 'weights16', ...w))) ? '' : 'weights16';
}

/** Cắt nền: ảnh đã trong suốt thì giữ, ảnh nền trơn thì tách, còn lại báo rõ (nền còn sót sẽ thành một khối bao quanh vật). */
function cutout(src, clean = true) {
  const img = { ...src, data: Uint8ClampedArray.from(src.data) }, n = img.w * img.h;
  let clear = 0;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 8) clear++;
  const transparent = clear / n > .02;
  const { removed, background } = transparent ? {removed:0} : R.removeBackground(img, { tolerance: 40 });
  if (!transparent && removed < .05) throw new Error('Chưa tách được nền. Hãy dùng ảnh một vật trên nền trơn một màu, hoặc ảnh nền trong suốt.');
  if (removed > .98) throw new Error('Vật và nền quá giống màu nhau nên không tách được. Hãy đổi màu nền.');
  if (clean) require('./scan.cjs').removeShadow(img, src, background);
  if (!I.opaqueBox(img, 127)) throw new Error('Ảnh đang trống.');
  return img;
}
/** Màu trung bình của vật, để model không trắng toát. */
function mainColor(img) {
  const sum = [0, 0, 0]; let n = 0;
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] > 200) { for (let k = 0; k < 3; k++) sum[k] += img.data[i + k]; n++; }
  return '#' + sum.map(v => Math.round(n ? v / n : 160).toString(16).padStart(2, '0')).join('');
}
function explain(text) {
  if (/out of memory|paging file|MemoryError|not enough memory|bad allocation/i.test(text)) return 'Máy không đủ bộ nhớ trống. Hãy đóng game hoặc ứng dụng nặng rồi thử lại.';
  if (/Không thấy card NVIDIA|no kernel image/i.test(text)) return 'Không dùng được card NVIDIA. Hãy kiểm tra driver.';
  if (/Không dựng được hình/.test(text)) return 'Không dựng được hình từ ảnh này. Hãy thử ảnh rõ khối hơn.';
  return `TripoSG dừng giữa chừng: ${text.trim().split('\n').pop().slice(0, 200) || 'không rõ lý do'}`;
}

class Image3D {
  /** svc: StudioService · getHome(): thư mục TripoSG · emit(state) */
  constructor({ svc, dir, getHome, emit = () => {}, spawnImpl = spawn, limitMs = LIMIT_MS }) {
    Object.assign(this, { svc, dir, getHome, emit, spawnImpl, limitMs });
    this.job = null;
  }
  state() { const j = this.job; return { ready: !missing(this.getHome()), job: j && { step: j.step, at: j.at, of: j.of, started: j.started } }; }
  _tell(patch) { if (this.job) Object.assign(this.job, patch); this.emit(this.state()); }
  stop() { const j = this.job; if (!j) return; j.stopped = true; if (j.child) killTree(j.child); }

  preview({blob, asset, frame, which, clean = true} = {}) {
    if (asset) {
      const doc = this.svc.docOf(asset, which);
      if (doc.kind !== 'image') throw new Error('Không tìm thấy ảnh.');
      blob = this.svc.putImage(require('./imagedoc.cjs').flatten(doc, frame, this.svc.io));
    }
    if (!this.svc.store.hasBlob(blob)) throw new Error('Không tìm thấy ảnh.');
    const image = cutout(this.svc.image(blob), clean !== false);
    return {blob, preview:this.svc.putImage(image)};
  }
  async run({ blob, name = '', type, style, size = 1, faces, seed = 1, clean = true } = {}) {
    if (this.job) throw new Error('Đang dựng một ảnh khác. Chờ xong hoặc bấm Dừng.');
    const home = this.getHome();
    if (missing(home)) throw new Error('Chưa cài TripoSG.');
    if (!this.svc.worker.available()) throw new Error('Cần Blender để dựng lưới.');
    if (!this.svc.store.hasBlob(blob)) throw new Error('Không tìm thấy ảnh.');
    const img = cutout(this.svc.image(blob), clean !== false), job = this.job = { step: 'nap', at: 0, of: 0, started: Date.now(), child: null, stopped: false };
    this._tell({});
    try {
      return await this.svc._tmp(async dir => {
        const png = path.join(dir, 'anh.png'), glb = path.join(dir, 'khoi.glb');
        fs.writeFileSync(png, I.encodePng(img));
        await this._python(job, home, ['--image', png, '--out', glb, '--seed', String(Math.max(0, Math.min(1e6, Math.trunc(Number(seed)) || 0)))]);
        if (job.stopped) throw new Error('Đã dừng.');
        this._tell({ step: 'gon' });
        const asset = await this.svc.importScan(glb, { name, type, style, faces, size: Math.max(.01, Math.min(100, Number(size) || 1)), image:img, clean:clean !== false, color: mainColor(img), keep: () => !job.stopped });
        return { id: asset.id, pose:asset.pose, ...job.metrics, total:(Date.now()-job.started)/1000 };
      });
    } finally { this.job = null; this.emit(this.state()); }
  }
  _python(job, home, args) {
    return new Promise((resolve, reject) => {
      const script = workerFile(this.dir, 'image3d.py');
      const child = job.child = this.spawnImpl(pythonOf(home), ['-I', script, '--home', home, ...args], { cwd: this.dir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...blenderEnv(), PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
      let rest = '', tail = '', late = false;
      const timer = setTimeout(() => { late = true; killTree(child); }, this.limitMs);
      const read = chunk => {
        const lines = (rest + chunk).split(/\r?\n/); rest = lines.pop();
        for (const l of lines) {
          if (!l.startsWith('@@')) { tail = (tail + l + '\n').slice(-4000); continue; }
          try { const m = JSON.parse(l.slice(2)); if (m.step === 'xong') job.metrics = { seconds: m.s, vram: m.vram, faces: m.faces }; if (['nap', 'tao', 'luoi'].includes(m.step)) this._tell({ step: m.step, at: Number(m.at) || 0, of: Number(m.of) || 0 }); } catch { /* dòng hỏng: bỏ */ }
        }
      };
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      child.stdout.on('data', read);
      child.stderr.on('data', d => { tail = (tail + d).slice(-4000); });
      child.on('error', e => { clearTimeout(timer); reject(new Error(explain(e.message))); });
      child.on('close', code => {
        clearTimeout(timer); job.child = null;
        if (job.stopped) reject(new Error('Đã dừng.')); else if (late) reject(new Error('Dựng quá lâu nên đã dừng. Hãy đóng ứng dụng nặng rồi thử lại.'));
        else if (code) reject(new Error(explain(tail + rest))); else resolve();
      });
    });
  }
}
module.exports = { Image3D, missing, cutout, mainColor, explain, pythonOf };
