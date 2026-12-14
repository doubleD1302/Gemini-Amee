'use strict';
/**
 * Theo dõi file mà một lượt CLI đã tạo/sửa/xoá và đếm số dòng thêm/bớt.
 *
 * CLI chỉ báo tên file (Codex, agy) và không báo gì khi sửa/xoá bằng lệnh shell, nên Amee tự ghi nhớ nội dung các file văn bản
 * lúc lượt bắt đầu rồi so với đĩa. Chỉ nằm trong bộ nhớ; không cần git; dùng đúng luật lọc của workspace (bỏ .env, khoá,
 * .gitignore, node_modules…). File bị lọc mà CLI tự báo thì chỉ hiện tên, không bao giờ đọc nếu tên thuộc loại riêng tư.
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { splitLines } = require('./diff.cjs');
const workspace = require('./workspace.cjs');

const MAX_FILES = 8000;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TOTAL_CHARS = 64 * 1024 * 1024;
const MAX_LISTED = 200;
const MAX_EDITS = 8000;
const BATCH = 24;
const keyOf = p => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));

/** Số dòng thêm/bớt ít nhất để biến `before` thành `after` (Myers, chỉ đếm). */
function countLines(before, after) {
  const a = splitLines(before), b = splitLines(after);
  let s = 0, ea = a.length, eb = b.length;
  while (s < ea && s < eb && a[s] === b[s]) s++;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const x = a.slice(s, ea), y = b.slice(s, eb);
  // Dòng chỉ có ở một bên chắc chắn là thêm/bớt: bỏ trước để phần còn lại nhỏ.
  const inX = new Set(x), inY = new Set(y);
  const p = x.filter(l => inY.has(l)), q = y.filter(l => inX.has(l));
  const common = lcsLength(p, q);
  return { added: y.length - common, removed: x.length - common };
}
function lcsLength(a, b) {
  const n = a.length, m = b.length;
  if (!n || !m) return 0;
  const max = Math.min(n + m, MAX_EDITS), off = max + 1;
  const v = new Int32Array(2 * max + 3);
  for (let d = 0; d <= max; d++) {
    for (let k = -d; k <= d; k += 2) {
      let i = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      while (i < n && i - k < m && i >= 0 && i - k >= 0 && a[i] === b[i - k]) i++;
      v[off + k] = i;
      if (i >= n && i - k >= m) return (n + m - d) / 2;
    }
  }
  return 0;   // khác quá nhiều (xáo trộn hàng nghìn dòng): coi như thay toàn bộ phần đó
}

/** Tên công cụ/loại thay đổi của từng CLI → 'add' | 'update' | 'delete' | 'rename'. */
function normalizeKind(kind) {
  const k = String(kind || '');
  if (/delete|remove/i.test(k)) return 'delete';
  if (/move|rename/i.test(k)) return 'rename';
  if (/^(add|added)$|create/i.test(k)) return 'add';
  return 'update';
}

function readText(p) {
  let stat;
  try { stat = fs.statSync(p); } catch (err) { return err.code === 'ENOENT' ? { missing: true } : {}; }
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES || workspace.isPrivate(path.basename(p))) return {};
  try { const buf = fs.readFileSync(p); return buf.includes(0) ? {} : { text: buf.toString('utf8') }; } catch { return {}; }
}

/** Nội dung đã đọc, dùng lại giữa các lượt và các phiên khi size + mtime không đổi. */
class FileCache {
  constructor() { this.map = new Map(); this.chars = 0; }
  get(key, stat) { const c = this.map.get(key); return c && c.size === stat.size && c.mtime === stat.mtimeMs ? c : null; }
  set(key, entry) {
    this.delete(key);
    const n = entry.text ? entry.text.length : 0;
    if (this.chars + n > MAX_TOTAL_CHARS) { entry = { ...entry, text: undefined }; } else this.chars += n;
    this.map.set(key, entry);
    return entry;
  }
  delete(key) { const c = this.map.get(key); if (c) { this.chars -= c.text ? c.text.length : 0; this.map.delete(key); } }
  clear() { this.map.clear(); this.chars = 0; }
}

/** Chụp các thư mục: Map(khoá → {path, size, mtime, text?}). `skip(key)` ⇒ không ghi nhận file đó. */
async function capture(roots, cache, skip = () => false, stopped = () => false) {
  const out = new Map();
  let complete = true;
  for (const root of roots) {
    let batch = [];
    const flush = async () => {
      const list = batch; batch = [];
      await Promise.all(list.map(async p => {
        const key = keyOf(p);
        try {
          const stat = await fsp.stat(p);
          if (skip(key)) return;
          let e = cache.get(key, stat);
          if (!e) {
            let text;
            if (stat.size <= MAX_FILE_BYTES) { const buf = await fsp.readFile(p); if (!buf.includes(0)) text = buf.toString('utf8'); }
            if (skip(key)) return;
            e = cache.set(key, { path: p, size: stat.size, mtime: stat.mtimeMs, text });
          }
          out.set(key, e);
        } catch { /* file vừa biến mất hoặc đang bị khoá */ }
      }));
    };
    try {
      const base = await fsp.realpath(root);
      for await (const entry of workspace.projectEntries(base, '', Infinity, undefined, true)) {
        if (stopped()) return { files: out, complete: false };
        if (entry.directory) continue;
        if (out.size + batch.length >= MAX_FILES) { complete = false; break; }
        batch.push(path.join(base, entry.path));
        if (batch.length >= BATCH) await flush();
      }
    } catch { complete = false; }
    await flush();
  }
  return { files: out, complete };
}

class ChangeTracker {
  /**
   * @param {{roots:string[], cache?:FileCache, owner?:string, edits?:Map<string,{owner:string,at:number}>}} o
   * edits: file do các phiên CLI báo sửa (dùng chung), để không tính nhầm file của phiên khác chạy cùng lúc.
   */
  constructor({ roots, cache = new FileCache(), owner = '', edits = new Map() }) {
    this.roots = roots.map(r => { try { return fs.realpathSync(r); } catch { return path.resolve(r); } });
    this.cache = cache; this.owner = owner; this.edits = edits;
    this.startedAt = Date.now();
    this.now = new Map();      // nội dung mới nhất của file CLI đã báo sửa: {text?, missing?}
    this.steps = new Map();    // khoá → {path, kind, added, removed}
    this.base = null;
    this.stopped = false;
    this.ready = capture(this.roots, cache, key => this.now.has(key), () => this.stopped).then(r => { this.base = r; return r; });
  }
  stop() { this.stopped = true; }
  /** Một bước sửa file vừa xong. Trả {kind, added?, removed?}; không rõ số dòng thì không có added/removed. */
  step(file, kind, hint = {}) {
    const p = path.resolve(this.roots[0] || '.', file), key = keyOf(p);
    let before = this.now.get(key);
    if (!before && this.base) {
      const e = this.base.files.get(key);
      if (e) before = e.text === undefined ? {} : { text: e.text };
      else if (this.base.complete && this._listed(p)) before = { missing: true };
    }
    const after = readText(p);
    this.now.set(key, after);
    this.edits.set(key, { owner: this.owner, at: Date.now() });
    let k = normalizeKind(kind);
    if (after.missing && k !== 'rename') k = 'delete';
    else if (before && before.missing && k === 'update') k = 'add';
    else if (before && !before.missing && k === 'add') k = 'update';
    const from = before && (before.missing ? '' : before.text), to = after.missing ? '' : after.text;
    let count = {};
    if (typeof from === 'string' && typeof to === 'string') count = countLines(from, to);
    else if (k === 'add' && typeof to === 'string') count = { added: splitLines(to).length, removed: 0 };
    // Không đổi gì ⇒ bản "trước" có thể đã đọc muộn: thà không ghi số còn hơn ghi sai.
    if (count.added === 0 && count.removed === 0 && to !== '') count = {};
    if (count.added === undefined && Number.isInteger(hint.added) && Number.isInteger(hint.removed)) count = { added: hint.added, removed: hint.removed };
    const total = this.steps.get(key), plus = (a, b) => (total ? (total[a] === undefined || b === undefined ? undefined : total[a] + b) : b);
    this.steps.set(key, { path: p, kind: total && total.kind === 'add' && k === 'update' ? 'add' : k, added: plus('added', count.added), removed: plus('removed', count.removed) });
    return { kind: k, ...count };
  }
  /** File mà bản chụp đáng lẽ phải có (không bị lọc) ⇒ vắng mặt nghĩa là chưa tồn tại. */
  _listed(p) {
    const root = this.roots.find(r => keyOf(p).startsWith(keyOf(r) + path.sep));
    return !!root && workspace.isListable(root, path.relative(root, p).split(path.sep).join('/'));
  }
  /**
   * Thay đổi ròng của cả lượt. `viaShell` = CLI không báo file này qua công cụ sửa file (lệnh shell hoặc chương trình khác).
   * @returns {Promise<{files:Array<{path:string,kind:string,added?:number,removed?:number,from?:string,viaShell?:boolean}>, total:number}>}
   */
  async finish() {
    const before = await this.ready;
    const after = await capture(this.roots, this.cache, () => false, () => this.stopped);
    if (this.stopped) return { files: [], total: 0 };
    const out = [], seen = new Set();
    const mine = key => this.steps.has(key);
    const others = key => { const e = this.edits.get(key); return !!e && e.owner !== this.owner && e.at >= this.startedAt; };
    const push = (key, f) => { seen.add(key); out.push({ ...f, ...(mine(key) ? {} : { viaShell: true }) }); };
    for (const [key, e] of after.files) {
      const b = before.files.get(key);
      if (b === e || (b && b.text !== undefined && b.text === e.text)) { seen.add(key); continue; }
      if (!mine(key) && others(key)) continue;
      if (b) {
        if (b.text === undefined || e.text === undefined) { if (b.size !== e.size || b.mtime !== e.mtime) push(key, { path: e.path, kind: 'update', ...this._stepCount(key) }); else seen.add(key); }
        else push(key, { path: e.path, kind: 'update', ...countLines(b.text, e.text) });
      } else if (mine(key)) {
        const s = this.steps.get(key);
        push(key, { path: e.path, kind: s.kind === 'rename' ? 'rename' : s.kind === 'update' ? 'update' : 'add', ...(s.kind !== 'update' && e.text !== undefined ? { added: splitLines(e.text).length, removed: 0 } : this._stepCount(key)) });
      } else if (before.complete) push(key, { path: e.path, kind: 'add', ...(e.text === undefined ? {} : { added: splitLines(e.text).length, removed: 0 }), text: e.text });
    }
    for (const [key, b] of before.files) {
      if (after.files.has(key) || (!mine(key) && others(key)) || fs.existsSync(b.path)) continue;
      push(key, { path: b.path, kind: 'delete', ...(b.text === undefined ? {} : { added: 0, removed: splitLines(b.text).length }), text: b.text });
      this.cache.delete(key);
    }
    // File CLI báo sửa nhưng nằm ngoài bản chụp (thư mục bị .gitignore, ngoài dự án, ảnh…).
    for (const [key, s] of this.steps) {
      if (seen.has(key)) continue;
      const exists = fs.existsSync(s.path);
      if (!exists && s.kind === 'add') continue;
      if (!exists && !before.files.has(key) && this.base.complete && this._listed(s.path)) continue;   // tạo rồi xoá trong cùng lượt
      push(key, { path: s.path, kind: s.kind, ...this._stepCount(key) });
    }
    // Xoá + tạo cùng nội dung = đổi tên/di chuyển.
    for (const gone of out.filter(f => f.kind === 'delete' && f.text)) {
      const to = out.find(f => f.kind === 'add' && !f.from && f.text === gone.text);
      if (!to) continue;
      Object.assign(to, { kind: 'rename', from: gone.path, added: 0, removed: 0 });
      out.splice(out.indexOf(gone), 1);
    }
    for (const f of out) delete f.text;
    out.sort((x, y) => x.path.localeCompare(y.path, 'en'));
    return { files: out.slice(0, MAX_LISTED), total: out.length };
  }
  _stepCount(key) { const s = this.steps.get(key); return s && s.added !== undefined && s.removed !== undefined ? { added: s.added, removed: s.removed } : {}; }
}

module.exports = { ChangeTracker, FileCache, countLines, normalizeKind };
