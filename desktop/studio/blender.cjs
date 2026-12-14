'use strict';
/**
 * Giữ một Blender chạy ngầm (worker.py) cho Studio. Yêu cầu chạy tuần tự; Chỉ thử lại một lần khi tiến trình thoát bất ngờ.
 * Tài liệu và dữ liệu gốc nằm ở phía Amee. Không dùng shell, không chạy mã Python nhận từ ngoài.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const { killTree } = require('../process-end.cjs');

const {stage} = require('./blender-output.cjs');
class WorkerExit extends Error {}
const REPLAY = new Set(['sync','bounds','check','rays','render','bake','freeze','import','export']);
const READY_MS = 60_000;
const IDLE_MS = 10 * 60_000;
const MIN_VERSION = 402;
const isFile = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };

/** Blender đã cài: GPS_BLENDER_EXE, đường dẫn người dùng chọn, thư mục cài chuẩn (bản mới nhất), Steam, PATH. */
function findBlender(env = process.env, chosen = '') {
  for (const p of [env.GPS_BLENDER_EXE, chosen]) if (p && isFile(p)) return p;
  if (process.platform === 'win32') {
    const found = [];
    for (const base of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')]) {
      if (!base) continue;
      const root = path.join(base, 'Blender Foundation');
      let names = [];
      try { names = fs.readdirSync(root); } catch { /* chưa cài ở đây */ }
      for (const n of names) {
        const m = /^Blender (\d+)\.(\d+)/.exec(n), exe = path.join(root, n, 'blender.exe');
        if (m && Number(m[1]) * 100 + Number(m[2]) >= MIN_VERSION && isFile(exe)) found.push({ exe, v: Number(m[1]) * 100 + Number(m[2]) });
      }
      const steam = path.join(base, 'Steam', 'steamapps', 'common', 'Blender', 'blender.exe');
      if (isFile(steam)) found.push({ exe: steam, v: 0 });
    }
    if (found.length) return found.sort((a, b) => b.v - a.v)[0].exe;
  } else if (isFile('/Applications/Blender.app/Contents/MacOS/Blender')) return '/Applications/Blender.app/Contents/MacOS/Blender';
  const name = process.platform === 'win32' ? 'blender.exe' : 'blender';
  for (const d of String(env.PATH || env.Path || '').split(path.delimiter)) if (d && isFile(path.join(d, name))) return path.join(d, name);
  return '';
}
/** Môi trường tối thiểu: không đưa khoá/token của người dùng vào tiến trình Blender. */
function blenderEnv(env = process.env) {
  const keep = ['SystemRoot', 'SYSTEMROOT', 'windir', 'SystemDrive', 'TEMP', 'TMP', 'TMPDIR', 'USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'COMSPEC', 'DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'LANG'];
  const out = {};
  for (const k of keep) if (env[k] !== undefined) out[k] = env[k];
  out.PATH = process.platform === 'win32' ? `${env.SystemRoot || 'C:\\Windows'}\\System32;${env.SystemRoot || 'C:\\Windows'}` : '/usr/bin:/bin';
  out.PYTHONDONTWRITEBYTECODE = '1';
  return out;
}
/** worker.py trong app.asar Blender không đọc được ⇒ chép ra thư mục dữ liệu, luôn khớp phiên bản app. */
function workerFile(dir, name = 'worker.py') {
  const source = fs.readFileSync(path.join(__dirname, name));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  let same = false;
  try { same = fs.readFileSync(file).equals(source); } catch { /* chưa có */ }
  if (!same) fs.writeFileSync(file, source);
  return file;
}
/** Chỉ ASCII trên đường ống: Python trên Windows có thể đọc stdin bằng bảng mã khác. */
const ascii = o => JSON.stringify(o).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

class BlenderWorker {
  constructor({ dir, blobs, getExe = () => findBlender(), spawnImpl = spawn, idleMs = IDLE_MS, readyMs = READY_MS, onLog = () => {} }) {
    Object.assign(this, { dir, blobs, getExe, spawnImpl, idleMs, readyMs, onLog });
    this.child = null;
    this.version = '';
    this._seq = 0;
    this._stops = 0;
    this._queue = Promise.resolve();
    this._wait = null;
    this._idle = null;
  }
  available() { return !!this.getExe(); }
  async _start() {
    if (this.child) return;
    const exe = this.getExe();
    if (!exe) throw new Error('Chưa tìm thấy Blender (cần bản 4.2 trở lên). Cài từ blender.org rồi mở lại Studio.');
    fs.mkdirSync(this.blobs, { recursive: true });
    const child = this.spawnImpl(exe, ['-b', '--factory-startup', '--disable-autoexec', '--python-exit-code', '3', '--python', workerFile(this.dir), '--', this.blobs], { cwd: this.dir, env: blenderEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child = child;
    const dec = new StringDecoder('utf8');
    let chunks = [], err = '';
    const settle = (fn, v) => { const w = this._wait; this._wait = null; clearTimeout(w.timer); w[fn](v); };
    const gone = error => {
      if (this.child === child) this.child = null;
      if (this._wait && this._wait.child === child) settle('reject', error);
    };
    const onLine = line => {
      const k = line.indexOf('@@{');
      if (k < 0) { if (line.trim()) this.onLog(line.trim().slice(0, 500)); return; }
      let m;
      try { m = JSON.parse(line.slice(k + 2)); } catch { return; }
      const w = this._wait;
      if (!w || w.child !== child || (m.ready ? w.id !== 0 : m.id !== w.id)) return;
      if (m.ready) { this.version = m.version; settle('resolve', m); } else if (m.ok) settle('resolve', m); else settle('reject', new Error(m.error || 'Blender báo lỗi.'));
    };
    // Lưới lớn về thành nhiều mảnh: gom mảnh rồi mới nối, tránh cộng chuỗi lặp lại.
    child.stdout.on('data', d => {
      const parts = dec.write(d).split('\n');
      for (let i = 0; i < parts.length - 1; i++) { chunks.push(parts[i]); const line = chunks.join(''); chunks = []; onLine(line); }
      chunks.push(parts[parts.length - 1]);
    });
    child.stderr.on('data', d => { err = (err + d).slice(-2000); });
    child.stdin.on('error', () => {});
    child.on('error', e => gone(new Error(`Không mở được Blender: ${e.message}`)));
    child.on('exit', (code, signal) => {
      if (this.child !== child) return;
      gone(new WorkerExit('Blender đã dừng.'));
      this.onLog('Blender exit ' + (signal || code) + ' ' + err.trim().slice(-500));
    });
    await this._await(0, this.readyMs, 'Blender khởi động quá lâu');
  }
  _await(id, ms, why) {
    return new Promise((resolve, reject) => {
      const child = this.child;
      if (!child) { reject(new Error('Blender đã dừng.')); return; }
      const timer = setTimeout(() => { this._fail = `${why} (quá ${Math.round(ms / 1000)} giây). Lần sau Blender sẽ được mở lại.`; this.kill(this._fail); }, ms);
      this._wait = { id, child, timer, resolve, reject };
    });
  }
  /** Gửi một lệnh cho worker. Các lệnh xếp hàng, không chạy chồng nhau. */
  request(op, data = {}, { timeoutMs = 120_000 } = {}) {
    const run = async () => {
      clearTimeout(this._idle);
      const stops = this._stops;
      try {
        for (let attempt = 0; ; attempt++) {
          if (stops !== this._stops) throw new Error('Đã dừng Blender.');
          const files = stage(op, data);
          try {
            await this._start();
            if (stops !== this._stops) throw new Error('Đã dừng Blender.');
            if (!this.child) throw new WorkerExit('Blender đã dừng.');
            // Không dùng lại danh sách lưới có thể đã thay đổi trong lúc khởi động lại.
            if (attempt && op === 'sync') files.data.have = [];
            const id = ++this._seq, line = ascii({ ...files.data, op, id }) + '\n';
            const wait = this._await(id, timeoutMs, 'Blender xử lý quá lâu');
            this.child.stdin.write(line);
            return files.publish(await wait);
          } catch (e) {
            if (!(e instanceof WorkerExit) || stops !== this._stops || !REPLAY.has(op)) throw e;
            if (attempt) throw new Error('Blender đã dừng bất ngờ hai lần. Hãy đóng bớt ứng dụng nặng rồi thử lại.');
          } finally { files.cleanup(); }
        }
      } finally {
        clearTimeout(this._idle);
        this._idle = setTimeout(() => this.kill(), this.idleMs);
        this._idle.unref?.();
      }
    };
    const p = this._queue.then(run);
    this._queue = p.catch(() => {});
    return p;
  }
  kill(why = 'Đã dừng Blender.') {
    clearTimeout(this._idle);
    this._stops++;
    const c = this.child, w = this._wait;
    this.child = null;
    this._wait = null;
    if (c) killTree(c);
    if (w) { clearTimeout(w.timer); w.reject(new Error(why)); }
  }
}

module.exports = { BlenderWorker, findBlender, blenderEnv, workerFile, ascii, MIN_VERSION };
