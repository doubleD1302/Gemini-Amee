'use strict';
/**
 * Ảnh RGBA thuần JS cho Studio: đọc/ghi PNG, thu phóng, dán, so khác biệt, và bảng nhiều ảnh có nhãn (để gửi AI đúng một tệp).
 * Ảnh trong bộ nhớ: { w, h, data: Uint8ClampedArray rgba }.
 */
const zlib = require('node:zlib');

const MAX_PIXELS = 64_000_000;
const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const create = (w, h, fill = [0, 0, 0, 0]) => {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w * h > MAX_PIXELS) throw new Error('Kích thước ảnh không hợp lệ.');
  const data = new Uint8ClampedArray(w * h * 4);
  if (fill[0] || fill[1] || fill[2] || fill[3]) for (let i = 0; i < data.length; i += 4) { data[i] = fill[0]; data[i + 1] = fill[1]; data[i + 2] = fill[2]; data[i + 3] = fill[3]; }
  return { w, h, data };
};
const hex = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));

/* ---------- PNG ---------- */
function chunk(type, body) {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0);
  out.write(type, 4, 'latin1');
  body.copy(out, 8);
  out.writeUInt32BE(zlib.crc32(out.subarray(4, body.length + 8)) >>> 0, body.length + 8);
  return out;
}
function encodePng(img, { level = 6 } = {}) {
  const { w, h, data } = img, src = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  let opaque = true;
  for (let i = 3; i < src.length; i += 4) if (src[i] !== 255) { opaque = false; break; }
  const bpp = opaque ? 3 : 4, stride = w * bpp;
  const raw = Buffer.alloc((stride + 1) * h);
  const row = Buffer.alloc(stride), prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    if (bpp === 4) src.copy(row, 0, y * w * 4, (y + 1) * w * 4);
    else for (let x = 0, s = y * w * 4, d = 0; x < w; x++, s += 4, d += 3) { row[d] = src[s]; row[d + 1] = src[s + 1]; row[d + 2] = src[s + 2]; }
    const at = y * (stride + 1);
    raw[at] = 4; // Paeth
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      raw[at + 1 + i] = row[i] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
    }
    row.copy(prev);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = bpp === 4 ? 6 : 2;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level })), chunk('IEND', Buffer.alloc(0))]);
}
function decodePng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(SIG)) throw new Error('Không phải ảnh PNG.');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), depth = buf[24], type = buf[25], interlace = buf[28];
  if (!w || !h || w * h > MAX_PIXELS) throw new Error('Ảnh quá lớn.');
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!ch || interlace || !([8, 16].includes(depth) || (depth < 8 && (type === 0 || type === 3)))) throw new Error('Loại PNG này chưa đọc được.');
  const idat = [];
  let pal = null, trns = null;
  for (let p = 8; p + 12 <= buf.length;) {
    const len = buf.readUInt32BE(p), t = buf.toString('latin1', p + 4, p + 8);
    const body = buf.subarray(p + 8, p + 8 + len);
    if (t === 'IDAT') idat.push(body); else if (t === 'PLTE') pal = body; else if (t === 'tRNS') trns = body; else if (t === 'IEND') break;
    p += len + 12;
  }
  const bits = ch * depth, stride = Math.ceil(w * bits / 8), bpp = Math.max(1, bits >> 3);
  const raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * h + 1024 });
  if (raw.length < (stride + 1) * h) throw new Error('Ảnh PNG bị cắt.');
  const img = create(w, h), out = img.data;
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride && f; i++) {
      const a = i >= bpp ? row[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      if (f === 1) row[i] += a; else if (f === 2) row[i] += b; else if (f === 3) row[i] += (a + b) >> 1;
      else { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); row[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
    }
    prev = row;
    if (type === 6 && depth === 8) { out.set(row, y * w * 4); continue; }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      let v;
      if (depth < 8) { const bit = x * depth; v = [(row[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1)]; if (type === 0) v[0] = v[0] * 255 / ((1 << depth) - 1); }
      else { const step = depth / 8, s = x * ch * step; v = []; for (let k = 0; k < ch; k++) v.push(row[s + k * step]); }
      if (type === 3) { const i = v[0] * 3; out[o] = pal[i]; out[o + 1] = pal[i + 1]; out[o + 2] = pal[i + 2]; out[o + 3] = trns && v[0] < trns.length ? trns[v[0]] : 255; }
      else if (ch <= 2) { out[o] = out[o + 1] = out[o + 2] = v[0]; out[o + 3] = ch === 2 ? v[1] : 255; }
      else { out[o] = v[0]; out[o + 1] = v[1]; out[o + 2] = v[2]; out[o + 3] = ch === 4 ? v[3] : 255; }
    }
  }
  return img;
}

/* ---------- thao tác ---------- */
/** Thu phóng. `nearest` cho pixel art; mặc định lấy trung bình vùng khi thu nhỏ, nội suy khi phóng to (alpha nhân trước). */
function resize(img, w, h, { nearest = false } = {}) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (w === img.w && h === img.h) return { w, h, data: img.data.slice() };
  const out = create(w, h), sx = img.w / w, sy = img.h / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    if (nearest) { const i = (Math.min(img.h - 1, Math.floor((y + .5) * sy)) * img.w + Math.min(img.w - 1, Math.floor((x + .5) * sx))) * 4; for (let k = 0; k < 4; k++) out.data[o + k] = img.data[i + k]; continue; }
    const cx = (x + .5) * sx - .5, cy = (y + .5) * sy - .5, rx = Math.max(1, sx / 2 + .5), ry = Math.max(1, sy / 2 + .5);
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let yy = Math.ceil(cy - ry); yy <= cy + ry; yy++) for (let xx = Math.ceil(cx - rx); xx <= cx + rx; xx++) {
      const wgt = Math.max(0, 1 - Math.abs(xx - cx) / rx) * Math.max(0, 1 - Math.abs(yy - cy) / ry);
      if (wgt <= 0) continue;
      const i = (Math.min(img.h - 1, Math.max(0, yy)) * img.w + Math.min(img.w - 1, Math.max(0, xx))) * 4, al = img.data[i + 3] * wgt;
      r += img.data[i] * al; g += img.data[i + 1] * al; b += img.data[i + 2] * al; a += al; n += wgt;
    }
    if (a > 0) { out.data[o] = r / a; out.data[o + 1] = g / a; out.data[o + 2] = b / a; out.data[o + 3] = a / n; }
  }
  return out;
}
/** Dán `src` lên `dst` tại (x, y) theo alpha. */
function blit(dst, src, x0, y0, opacity = 1) {
  for (let y = Math.max(0, -y0); y < src.h && y + y0 < dst.h; y++) for (let x = Math.max(0, -x0); x < src.w && x + x0 < dst.w; x++) {
    const s = (y * src.w + x) * 4, d = ((y + y0) * dst.w + x + x0) * 4;
    const sa = src.data[s + 3] / 255 * opacity;
    if (sa <= 0) continue;
    const da = dst.data[d + 3] / 255, oa = sa + da * (1 - sa);
    for (let k = 0; k < 3; k++) dst.data[d + k] = (src.data[s + k] * sa + dst.data[d + k] * da * (1 - sa)) / oa;
    dst.data[d + 3] = oa * 255;
  }
  return dst;
}
function crop(img, x, y, w, h) {
  const out = create(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const sx = x + i, sy = y + j;
    if (sx < 0 || sy < 0 || sx >= img.w || sy >= img.h) continue;
    const s = (sy * img.w + sx) * 4, d = (j * w + i) * 4;
    for (let k = 0; k < 4; k++) out.data[d + k] = img.data[s + k];
  }
  return out;
}
function rect(img, x, y, w, h, color) { const c = [...color, 255]; for (let j = Math.max(0, y); j < Math.min(img.h, y + h); j++) for (let i = Math.max(0, x); i < Math.min(img.w, x + w); i++) img.data.set(c, (j * img.w + i) * 4); }
/** Khung bao phần không trong suốt, null nếu trống. */
function opaqueBox(img, min = 8) {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.data[(y * img.w + x) * 4 + 3] > min) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/* ---------- chữ 5×7 ---------- */
const GLYPHS = {
  0: 'e9d5b2e', 1: '4c4444e', 2: 'e11248v', 3: 'v2421he', 4: '26aiv22', 5: 'vgu11he', 6: '68guhhe', 7: 'v124888', 8: 'ehhehhe', 9: 'ehhf12c',
  A: 'ehhvhhh', B: 'uhhuhhu', C: 'ehggghe', D: 'sihhhis', E: 'vgguggv', F: 'vgguggg', G: 'ehgnhhf', H: 'hhhvhhh', I: 'e44444e', J: '72222ic', K: 'hikokih', L: 'ggggggv', M: 'hrllhhh', N: 'hhpljhh', O: 'ehhhhhe', P: 'uhhuggg', Q: 'ehhhlid', R: 'uhhukih', S: 'fgge11u', T: 'v444444', U: 'hhhhhhe', V: 'hhhhha4', W: 'hhhllla', X: 'hha4ahh', Y: 'hhha444', Z: 'v1248gv',
  '-': '000v000', '.': '00000cc', ':': '0cc0cc0', '/': '01248g0', '%': 'op248j3', '(': '2488842', ')': '8422248', '+': '044v440', '#': 'aavavaa', _: '000000v', '=': '00v0v00', '>': '8421248', '<': '248g842', ',': '0000c48', '?': 'eh12404'
};
const V = c => { const i = '0123456789abcdefghijklmnopqrstuv'.indexOf(c.toLowerCase()); return i < 0 ? 10 : i; };
const plain = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toUpperCase();
const textWidth = (s, k = 2) => plain(s).length * 6 * k;
function drawText(img, s, x, y, color = [255, 255, 255], k = 2) {
  for (const ch of plain(s)) {
    const g = GLYPHS[ch];
    if (g) [...g].forEach((c, j) => { const b = V(c); for (let i = 0; i < 5; i++) if (b & (16 >> i)) rect(img, x + i * k, y + j * k, k, k, color); });
    x += 6 * k;
  }
}

/** Ghép nhiều ảnh thành một bảng có nhãn. cells: [{ img, label }] */
function contactSheet(cells, { cols = Math.ceil(Math.sqrt(cells.length)), cell = 384, title = '', background = [32, 33, 36] } = {}) {
  const bar = 22, top = title ? 26 : 0, rows = Math.ceil(cells.length / cols);
  const out = create(cols * cell, top + rows * (cell + bar), [...background, 255]);
  if (title) drawText(out, title.slice(0, Math.floor(out.w / 12) - 1), 8, 6, [200, 241, 105]);
  cells.forEach(({ img, label }, i) => {
    const x = (i % cols) * cell, y = top + Math.floor(i / cols) * (cell + bar);
    const k = Math.min((cell - 4) / img.w, cell / img.h), up = k >= 1, f = up && k / Math.floor(k) < 1.12 ? Math.floor(k) : k;
    const s = resize(img, img.w * f, img.h * f, { nearest: up }), sx = x + Math.floor((cell - s.w) / 2), sy = y + bar + Math.floor((cell - s.h) / 2);
    // Ô caro chỉ nằm trong khung ảnh: người xem (và người chấm) thấy đúng mép ảnh ở đâu.
    for (let j = 0; j < s.h; j += 16) for (let q = 0; q < s.w; q += 16) rect(out, sx + q, sy + j, Math.min(16, s.w - q), Math.min(16, s.h - j), ((q + j) / 16) % 2 ? [92, 94, 98] : [108, 110, 114]);
    blit(out, s, sx, sy);
    drawText(out, String(label || '').slice(0, Math.floor(cell / 12) - 1), x + 8, y + 5);
  });
  return out;
}

/** Khác biệt giữa hai ảnh cùng cỡ: tỉ lệ điểm đổi và khung bao vùng đổi. */
function compare(a, b, tol = 0) {
  if (a.w !== b.w || a.h !== b.h) throw new Error('Hai ảnh khác kích thước.');
  let n = 0, x0 = a.w, y0 = a.h, x1 = -1, y1 = -1;
  for (let i = 0; i < a.data.length; i += 4) {
    if (!a.data[i + 3] && !b.data[i + 3]) continue;
    if (Math.abs(a.data[i] - b.data[i]) <= tol && Math.abs(a.data[i + 1] - b.data[i + 1]) <= tol && Math.abs(a.data[i + 2] - b.data[i + 2]) <= tol && Math.abs(a.data[i + 3] - b.data[i + 3]) <= tol) continue;
    n++;
    const x = (i / 4) % a.w, y = Math.floor(i / 4 / a.w);
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y;
  }
  return { changed: n, ratio: n / (a.w * a.h), box: n ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : null };
}

/** Loại ảnh theo byte đầu tệp. */
function sniff(buf) {
  if (buf.length > 8 && buf.subarray(0, 8).equals(SIG)) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}

module.exports = { create, hex, encodePng, decodePng, resize, blit, crop, rect, opaqueBox, drawText, textWidth, contactSheet, compare, sniff, MAX_PIXELS };
