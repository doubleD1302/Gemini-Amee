'use strict';
/**
 * Tệp Gemini tạo ra (ảnh/video/nhạc/tài liệu) mà extension gửi về qua bridge /v1/file.
 * - Loại tệp nhận diện bằng MAGIC BYTES (không tin tên/đuôi do trang web đặt); loại lạ bị từ chối.
 * - Lưu ở userData/received/<id>/<tên> (NGOÀI dự án; bất biến 5), ghi nguyên tử. id = 16 ký tự hex ngẫu nhiên.
 * - Giao diện chỉ nhận metadata { id, name, mime, size, kind }; byte chỉ đọc qua IPC received:read theo id đã kiểm tra.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_FILE_BYTES = 64 * 1024 * 1024;
const ID_RE = /^[0-9a-f]{16}$/;

const EXT_INFO = {
  png: ['image/png', 'image'], jpg: ['image/jpeg', 'image'], gif: ['image/gif', 'image'], webp: ['image/webp', 'image'],
  mp4: ['video/mp4', 'video'], mov: ['video/quicktime', 'video'], webm: ['video/webm', 'video'],
  mp3: ['audio/mpeg', 'audio'], m4a: ['audio/mp4', 'audio'], wav: ['audio/wav', 'audio'], ogg: ['audio/ogg', 'audio'], flac: ['audio/flac', 'audio'],
  pdf: ['application/pdf', 'file'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'file'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'file'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'file'],
  zip: ['application/zip', 'file'],
  txt: ['text/plain', 'file'], md: ['text/markdown', 'file'], csv: ['text/csv', 'file'], json: ['application/json', 'file']
};
const TEXT_EXTS = new Set(['txt', 'md', 'csv', 'json']);

function info(ext) { const i = EXT_INFO[ext]; return i ? { ext, mime: i[0], kind: i[1] } : null; }
function extOf(name) { const m = /\.([a-z0-9]{1,8})$/i.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; }

/** Nhận diện loại tệp từ nội dung. name chỉ dùng để phân biệt tệp văn bản thuần (txt/md/csv/json). null = không nhận. */
function sniff(buf, name = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  const at = (s, off = 0) => buf.length >= off + s.length && buf.subarray(off, off + s.length).toString('latin1') === s;
  if (buf[0] === 0x89 && at('PNG', 1)) return info('png');
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return info('jpg');
  if (at('GIF87a') || at('GIF89a')) return info('gif');
  if (at('RIFF') && at('WEBP', 8)) return info('webp');
  if (at('RIFF') && at('WAVE', 8)) return info('wav');
  if (at('ftyp', 4)) {
    const brand = buf.subarray(8, 12).toString('latin1');
    if (/^M4A |^M4B /.test(brand)) return info('m4a');
    if (brand === 'qt  ') return info('mov');
    return info('mp4');
  }
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return info('webm');
  if (at('ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && (buf[1] & 0x06) !== 0)) return info('mp3');
  if (at('OggS')) return info('ogg');
  if (at('fLaC')) return info('flac');
  if (at('%PDF-')) return info('pdf');
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    if (buf.includes('word/document.xml')) return info('docx');
    if (buf.includes('xl/workbook.xml')) return info('xlsx');
    if (buf.includes('ppt/presentation.xml')) return info('pptx');
    return info('zip');
  }
  const ext = extOf(name);
  if (TEXT_EXTS.has(ext) && !buf.includes(0)) {
    try { new TextDecoder('utf-8', { fatal: true }).decode(buf); return info(ext); } catch { return null; }
  }
  return null;
}

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
/** Tên an toàn để lưu: bỏ đường dẫn/ký tự cấm/điều khiển, ≤ 80 ký tự, đuôi theo loại THẬT. */
function cleanName(raw, ext) {
  let base = String(raw || '').split(/[\\/]/).pop() || '';
  base = base.replace(/[\x00-\x1f\x7f<>:"|?*]/g, '_').replace(/\s+/g, ' ').trim();
  base = base.replace(/\.[a-z0-9]{1,8}$/i, '').replace(/^[.\s]+|[.\s]+$/g, '');
  if (!base || RESERVED.test(base)) base = `gemini-${base || 'tep'}`;
  base = base.slice(0, 72).trim() || 'gemini';
  return `${base}.${ext}`;
}

class ReceivedStore {
  constructor(dir, opts = {}) {
    this.dir = path.resolve(dir);
    this.maxBytes = opts.maxBytes || MAX_FILE_BYTES;
  }

  /** Lưu tệp đã kiểm tra. Ném lỗi (err.status 413/415) khi quá lớn hoặc loại không hỗ trợ. */
  save({ name, data }) {
    if (!Buffer.isBuffer(data) || !data.length) throw Object.assign(new Error('Tệp rỗng.'), { status: 400 });
    if (data.length > this.maxBytes) throw Object.assign(new Error('Tệp quá lớn.'), { status: 413 });
    const type = sniff(data, name);
    if (!type) throw Object.assign(new Error('Loại tệp không được hỗ trợ.'), { status: 415 });
    const id = crypto.randomBytes(8).toString('hex');
    const fileName = cleanName(name, type.ext);
    const folder = path.join(this.dir, id);
    fs.mkdirSync(folder, { recursive: true });
    const target = path.join(folder, fileName);
    const tmp = path.join(folder, `.tmp-${process.pid}-${Date.now()}`);
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, target);
    return { id, name: fileName, mime: type.mime, size: data.length, kind: type.kind };
  }

  /** Đường dẫn + metadata theo id (null nếu id sai định dạng/không có/không nằm trong thư mục received). */
  get(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return null;
    const folder = path.join(this.dir, id);
    let entries;
    try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return null; }
    const file = entries.find(e => e.isFile() && !e.name.startsWith('.tmp-'));
    if (!file) return null;
    const full = path.join(folder, file.name);
    try {
      const real = fs.realpathSync(full);
      const root = fs.realpathSync(this.dir);
      if (path.relative(root, real).startsWith('..') || path.isAbsolute(path.relative(root, real))) return null;
      const st = fs.lstatSync(full);
      if (!st.isFile()) return null;
      const t = info(extOf(file.name));
      if (!t) return null;
      return { id, name: file.name, mime: t.mime, kind: t.kind, size: st.size, path: real };
    } catch { return null; }
  }

  read(id) {
    const meta = this.get(id);
    if (!meta) return null;
    return { id: meta.id, name: meta.name, mime: meta.mime, kind: meta.kind, size: meta.size, data: fs.readFileSync(meta.path) };
  }
}

module.exports = { ReceivedStore, sniff, cleanName, MAX_FILE_BYTES };
