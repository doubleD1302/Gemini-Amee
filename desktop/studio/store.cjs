'use strict';
/**
 * Lưu trữ của Studio trong userData (NGOÀI dự án): tài liệu từng asset, lịch sử, ảnh thu nhỏ và kho dữ liệu nhị phân theo
 * nội dung (tên = sha256). Ghi nguyên tử; mọi thứ đọc lên đều được kiểm tra lại.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { sanitizeModel, blobsOf } = require('./document.cjs');
const { sanitizeImage, blobsOfImage } = require('./imagedoc.cjs');

const ASSET_RE = /^[0-9a-f]{16}$/;
const BLOB_RE = /^[0-9a-f]{64}$/;
const MAX_JSON = 60 * 1024 * 1024;
const MAX_BLOB = 80 * 1024 * 1024;
const KEEP_HISTORY = 60;

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, data);
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      // Windows: phần mềm quét virus / đồng bộ có thể giữ tệp trong chốc lát.
      if (i >= 5) { try { fs.unlinkSync(tmp); } catch { /* đã mất */ } throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (i + 1));
    }
  }
}
function sanitize(raw) {
  const doc = raw && raw.kind === 'image' ? sanitizeImage(raw) : sanitizeModel(raw);
  if (typeof raw.set === 'string' && raw.set.trim()) doc.set = raw.set.trim().slice(0, 80);   // tên bộ asset
  return doc;
}
const blobsIn = doc => (doc.kind === 'image' ? blobsOfImage(doc) : blobsOf(doc));

class StudioStore {
  constructor(dir) { this.dir = dir; this.blobDir = path.join(dir, 'blobs'); this._seen = new Map(); }
  /** Thư viện của một dự án: tên thư mục là băm đường dẫn, không lưu đường dẫn. */
  library(root) { return root ? crypto.createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('hex').slice(0, 16) : 'chung'; }
  _file(lib, id, ext) {
    if (!/^([0-9a-f]{16}|chung)$/.test(lib) || !ASSET_RE.test(String(id))) throw new Error('Mã asset không hợp lệ.');
    return path.join(this.dir, 'assets', lib, `${id}${ext}`);
  }

  /* ---------- dữ liệu nhị phân ---------- */
  putBlob(buf) {
    if (!Buffer.isBuffer(buf) || !buf.length || buf.length > MAX_BLOB) throw new Error('Dữ liệu rỗng hoặc quá lớn.');
    const id = crypto.createHash('sha256').update(buf).digest('hex');
    const file = path.join(this.blobDir, id);
    if (!fs.existsSync(file)) writeAtomic(file, buf);
    return id;
  }
  blobPath(id) { if (!BLOB_RE.test(String(id))) throw new Error('Mã dữ liệu không hợp lệ.'); return path.join(this.blobDir, id); }
  getBlob(id) { return fs.readFileSync(this.blobPath(id)); }
  hasBlob(id) { return BLOB_RE.test(String(id)) && fs.existsSync(path.join(this.blobDir, id)); }

  /* ---------- asset ---------- */
  list(lib) {
    let names = [];
    try { names = fs.readdirSync(path.join(this.dir, 'assets', lib)); } catch { return []; }
    const out = [];
    for (const n of names) {
      const m = /^([0-9a-f]{16})\.json$/.exec(n);
      if (!m) continue;
      try {
        const file = this._file(lib, m[1], '.json'), st = fs.statSync(file), thumb = this._file(lib, m[1], '.png'), shot = fs.existsSync(thumb) ? fs.statSync(thumb).mtimeMs : 0;
        // Chỉ đọc lại tệp đã đổi: danh sách được gửi sau mỗi lần lưu.
        const old = this._seen.get(file), mark = `${st.mtimeMs}:${st.size}`;
        if (old && old.mark === mark) { out.push({ ...old.row, thumb: shot }); continue; }
        const d = JSON.parse(fs.readFileSync(file, 'utf8'));
        const row = { id: m[1], name: String(d.name || '').slice(0, 80), kind: d.kind === 'image' ? 'image' : 'model', type: String(d.type || ''), style: String(d.style || ''), updated: st.mtimeMs, parts: Array.isArray(d.parts) ? d.parts.length : 0, thumb: shot, set: typeof d.set === 'string' ? d.set.slice(0, 80) : '' };
        if (d.kit && typeof d.kit.kind === 'string') row.kitKind = d.kit.kind;
        if ([1, 2].includes(d.mapStudio?.version)) row.mapStudio = true;
        this._seen.set(file, { mark, row });
        out.push(row);
      } catch { /* tệp hỏng: bỏ qua, không xoá */ }
    }
    return out.sort((a, b) => b.updated - a.updated);
  }
  load(lib, id) {
    const file = this._file(lib, id, '.json');
    if (!fs.existsSync(file)) throw new Error('Không tìm thấy asset.');
    if (fs.statSync(file).size > MAX_JSON) throw new Error('Tài liệu asset quá lớn.');
    return sanitize(JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  save(lib, doc) { writeAtomic(this._file(lib, doc.id, '.json'), JSON.stringify(doc)); }
  saveThumb(lib, id, png) { writeAtomic(this._file(lib, id, '.png'), png); }
  thumb(lib, id) { try { return fs.readFileSync(this._file(lib, id, '.png')); } catch { return null; } }

  /** Lịch sử và cuộc trò chuyện của asset. Hỏng thì coi như không có: tài liệu chính vẫn mở được. */
  saveExtra(lib, id, { undo = [], redo = [], chat = [], draft = null }) {
    writeAtomic(this._file(lib, id, '.extra.gz'), zlib.gzipSync(JSON.stringify({ undo: undo.slice(-KEEP_HISTORY), redo: redo.slice(-KEEP_HISTORY), chat: chat.slice(-200), draft })));
  }
  loadExtra(lib, id) {
    const empty = { undo: [], redo: [], chat: [], draft: null };
    try {
      const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(this._file(lib, id, '.extra.gz')), { maxOutputLength: 400 * 1024 * 1024 }));
      const steps = list => (Array.isArray(list) ? list : []).slice(-KEEP_HISTORY).filter(s => s && s.doc && s.doc.id === id).map(s => ({ label: String(s.label || '').slice(0, 120), by: s.by === 'agent' ? 'agent' : 'user', at: Number(s.at) || 0, doc: s.doc }));
      // Chỉ kiểm tra lại đầy đủ khi thật sự lùi về (service gọi sanitize), tránh mở asset chậm.
      return { undo: steps(raw.undo), redo: steps(raw.redo), chat: (Array.isArray(raw.chat) ? raw.chat : []).filter(m => m && typeof m.text === 'string').slice(-200).map(m => (m.status === 'running' ? { ...m, status: 'stopped', step: undefined } : m.status === 'queued' ? { ...m, status: 'dropped' } : m)), draft: this._draft(raw.draft, id) };
    } catch { return empty; }
  }
  /** Bản nháp chưa giữ: còn sau khi mở lại app, nhưng không bao giờ ở trạng thái đang chạy. */
  _draft(raw, id) {
    if (!raw || !raw.doc || !raw.base) return null;
    try {
      const doc = d => { const v = sanitize(d); if (v.id !== id) throw new Error('khác asset'); return v; };
      const text = (v, n) => String(v || '').slice(0, n), list = v => (Array.isArray(v) ? v : []);
      return { state: 'ready', by: text(raw.by, 80), scope: null, note: text(raw.note, 400), base: doc(raw.base), doc: doc(raw.doc), pick: Number.isInteger(raw.pick) ? raw.pick : -1,
        steps: list(raw.steps).slice(-200).map(s => ({ at: Number(s?.at) || 0, text: text(s?.text, 160), n: Number(s?.n) || 1 })),
        variants: list(raw.variants).slice(0, 8).map(v => ({ name: text(v.name, 60), doc: doc(v.doc), thumb: this.hasBlob(v.thumb) ? v.thumb : '' })) };
    } catch { return null; }
  }
  /** Bỏ asset vào thùng rác của Studio (giữ 30 ngày), không xoá ngay. */
  trash(lib, id) {
    const dir = path.join(this.dir, 'trash', `${Date.now()}-${lib}`);
    fs.mkdirSync(dir, { recursive: true });
    for (const ext of ['.json', '.png', '.extra.gz']) { const f = this._file(lib, id, ext); if (fs.existsSync(f)) fs.renameSync(f, path.join(dir, id + ext)); }
    return path.basename(dir);
  }
  restore(token, id) {
    const m = /^(\d+)-([0-9a-f]{16}|chung)$/.exec(String(token));
    if (!m || !ASSET_RE.test(String(id))) throw new Error('Không khôi phục được.');
    const dir = path.join(this.dir, 'trash', token);
    for (const ext of ['.json', '.png', '.extra.gz']) { const f = path.join(dir, id + ext); if (fs.existsSync(f)) fs.renameSync(f, this._file(m[2], id, ext)); }
    return m[2];
  }

  /* ---------- gói chia sẻ ---------- */
  pack(doc) {
    const blobs = {};
    for (const b of blobsIn(doc)) if (this.hasBlob(b)) blobs[b] = this.getBlob(b).toString('base64');
    return zlib.gzipSync(JSON.stringify({ amee: 1, doc, blobs }));
  }
  unpack(buf) {
    const raw = JSON.parse(zlib.gunzipSync(buf, { maxOutputLength: 600 * 1024 * 1024 }));
    if (!raw || raw.amee !== 1) throw new Error('Không phải gói asset của Amee.');
    const id = crypto.randomBytes(8).toString('hex');
    for (const [k, v] of Object.entries(raw.blobs || {})) if (this.putBlob(Buffer.from(String(v), 'base64')) !== k) throw new Error('Gói asset bị hỏng.');
    const doc = sanitize({ ...raw.doc, id });
    for (const b of blobsIn(doc)) if (!this.hasBlob(b)) throw new Error('Gói asset thiếu dữ liệu.');
    return doc;
  }

  /** Dọn dữ liệu không asset nào còn dùng và thùng rác quá 30 ngày. Dữ liệu mới hơn 1 ngày luôn được giữ. */
  sweep(now = Date.now()) {
    const used = new Set();
    const scan = text => { for (const m of text.matchAll(/"([0-9a-f]{64})"/g)) used.add(m[1]); };
    const walk = dir => {
      let list = [];
      try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of list) {
        const f = path.join(dir, e.name);
        if (e.isDirectory()) walk(f);
        else if (e.isFile() && e.name.endsWith('.json')) scan(fs.readFileSync(f, 'utf8'));
        else if (e.isFile() && e.name.endsWith('.gz')) scan(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8'));
      }
    };
    const trash = path.join(this.dir, 'trash');
    try { for (const n of fs.readdirSync(trash)) if (/^\d+-/.test(n) && now - Number(n.split('-')[0]) > 30 * 86400_000) fs.rmSync(path.join(trash, n), { recursive: true, force: true }); } catch { /* chưa có */ }
    try { walk(path.join(this.dir, 'assets')); walk(trash); } catch { return 0; }   // đọc hỏng một tệp ⇒ không dọn gì
    let n = 0;
    try {
      for (const f of fs.readdirSync(this.blobDir)) {
        const p = path.join(this.blobDir, f);
        if (BLOB_RE.test(f) && !used.has(f) && now - fs.statSync(p).mtimeMs > 86400_000) { fs.unlinkSync(p); n++; }
      }
    } catch { /* chưa có kho */ }
    return n;
  }
}

module.exports = { StudioStore, writeAtomic, sanitize, blobsIn };
