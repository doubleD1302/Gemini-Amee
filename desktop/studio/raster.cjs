'use strict';
/** Vẽ và lọc trên ảnh RGBA (thuần JS): hình khối, nét, đổ màu, chỉnh màu, bảng màu, nền trong suốt, texture lặp. */
const I = require('./images.cjs');

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rgba = (c, a = 1) => { const s = String(c); return [...I.hex(s), Math.round((s.length === 9 ? parseInt(s.slice(7, 9), 16) / 255 : 1) * a * 255)]; };

/* ---------- đường nét ---------- */
/** Đường dẫn kiểu SVG (M L H V C S Q T A? Z, hoa/thường) ⇒ danh sách đa giác. Không hỗ trợ A (cung). */
function flattenPath(d) {
  const tok = String(d).match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) || [];
  if (tok.length > 20_000) throw new Error('Đường dẫn quá dài.');
  const polys = [];
  let cur = null, x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, cmd = '', last = '', i = 0;
  const n = () => { const v = Number(tok[i++]); if (!Number.isFinite(v)) throw new Error('Đường dẫn sai cú pháp.'); return v; };
  const line = (px, py) => { if (!cur) { cur = { pts: [[x, y]], closed: false }; polys.push(cur); } cur.pts.push([px, py]); x = px; y = py; };
  const curve = (x1, y1, x2, y2, ex, ey) => {
    const ox = x, oy = y, steps = clamp(Math.ceil((Math.hypot(x1 - ox, y1 - oy) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(ex - x2, ey - y2)) / 4), 6, 48);
    for (let k = 1; k <= steps; k++) { const t = k / steps, u = 1 - t; line(u * u * u * ox + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex, u * u * u * oy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey); }
    cx = x2; cy = y2;
  };
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++]; else if (!cmd) throw new Error('Đường dẫn sai cú pháp.'); else if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l';
    const rel = cmd === cmd.toLowerCase(), bx = rel ? x : 0, by = rel ? y : 0, C = cmd.toUpperCase();
    if (C === 'M') { x = bx + n(); y = by + n(); sx = x; sy = y; cur = null; }
    else if (C === 'L') line(bx + n(), by + n());
    else if (C === 'H') line(bx + n(), y);
    else if (C === 'V') line(x, by + n());
    else if (C === 'C') curve(bx + n(), by + n(), bx + n(), by + n(), bx + n(), by + n());
    else if (C === 'S') { const p = 'CS'.includes(last) ? [2 * x - cx, 2 * y - cy] : [x, y]; curve(...p, bx + n(), by + n(), bx + n(), by + n()); }
    else if (C === 'Q' || C === 'T') {
      const qx = C === 'Q' ? bx + n() : 'QT'.includes(last) ? 2 * x - cx : x, qy = C === 'Q' ? by + n() : 'QT'.includes(last) ? 2 * y - cy : y, ex = bx + n(), ey = by + n();
      curve(x + (qx - x) * 2 / 3, y + (qy - y) * 2 / 3, ex + (qx - ex) * 2 / 3, ey + (qy - ey) * 2 / 3, ex, ey); cx = qx; cy = qy;
    } else if (C === 'Z') { if (cur) cur.closed = true; x = sx; y = sy; cur = null; }
    else throw new Error(`Đường dẫn không hỗ trợ lệnh "${cmd}".`);
    last = C;
  }
  return polys;
}
const circlePts = (cx, cy, rx, ry, n = clamp(Math.ceil(Math.max(rx, ry) * 2), 16, 180)) => Array.from({ length: n }, (_, k) => [cx + rx * Math.cos(2 * Math.PI * k / n), cy + ry * Math.sin(2 * Math.PI * k / n)]);
function roundRect(x, y, w, h, r) {
  r = clamp(r, 0, Math.min(w, h) / 2);
  if (!r) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const out = [], k = clamp(Math.ceil(r), 4, 24);
  for (const [cx, cy, a] of [[x + w - r, y + r, -90], [x + w - r, y + h - r, 0], [x + r, y + h - r, 90], [x + r, y + r, 180]]) for (let i = 0; i <= k; i++) { const t = (a + 90 * i / k) * Math.PI / 180; out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); }
  return out;
}
/** Nét có độ dày ⇒ các đa giác (mỗi đoạn một hình chữ nhật, mối nối tròn), tô theo quy tắc nonzero. */
function strokePolys(pts, width, closed) {
  const out = [], r = width / 2, list = closed ? [...pts, pts[0]] : pts;
  for (let i = 0; i < list.length; i++) {
    out.push(circlePts(list[i][0], list[i][1], r, r, clamp(Math.ceil(r * 3), 8, 48)));
    if (!i) continue;
    const [ax, ay] = list[i - 1], [bx, by] = list[i], l = Math.hypot(bx - ax, by - ay);
    if (l < 1e-6) continue;
    const nx = -(by - ay) / l * r, ny = (bx - ax) / l * r;
    out.push([[ax - nx, ay - ny], [bx - nx, by - ny], [bx + nx, by + ny], [ax + nx, ay + ny]]);
  }
  return out;
}

/** Độ phủ (0–1) của tập đa giác trên lưới điểm ảnh. rule: 'nonzero' | 'evenodd'. */
function coverage(w, h, polys, { aa = true, rule = 'nonzero' } = {}) {
  const cov = new Float32Array(w * h), SUB = aa ? 4 : 1, edges = [];
  for (const p of polys) for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    if (a[1] !== b[1]) edges.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1], 1] : [b[0], b[1], a[0], a[1], -1]);
  }
  if (!edges.length) return cov;
  edges.sort((p, q) => p[1] - q[1]);
  let maxY = -Infinity;
  for (const e of edges) maxY = Math.max(maxY, e[3]);
  let next = 0, active = [];
  for (let y = Math.max(0, Math.floor(edges[0][1])); y < Math.min(h, Math.ceil(maxY)); y++) for (let s = 0; s < SUB; s++) {
    const yy = y + (s + .5) / SUB;
    while (next < edges.length && edges[next][1] <= yy) active.push(edges[next++]);
    active = active.filter(e => e[3] > yy);
    const xs = active.map(e => [e[0] + (yy - e[1]) * (e[2] - e[0]) / (e[3] - e[1]), e[4]]).sort((p, q) => p[0] - q[0]);
    for (let i = 0, wind = 0; i < xs.length - 1; i++) {
      wind += xs[i][1];
      if (rule === 'nonzero' ? !wind : i % 2) continue;
      const a = clamp(xs[i][0], 0, w), b = clamp(xs[i + 1][0], 0, w);
      if (b <= a) continue;
      if (!aa) { for (let x = Math.ceil(a - .5); x < b - .5; x++) cov[y * w + x] = 1; continue; }
      const x0 = Math.floor(a), x1 = Math.min(w - 1, Math.floor(b));
      if (x0 === x1) cov[y * w + x0] += (b - a) / SUB;
      else { cov[y * w + x0] += (x0 + 1 - a) / SUB; for (let x = x0 + 1; x < x1; x++) cov[y * w + x] += 1 / SUB; cov[y * w + x1] += (b - x1) / SUB; }
    }
  }
  return cov;
}
/** Tô độ phủ bằng hàm màu (x, y) → [r,g,b,a]. mode 'erase' xoá bớt thay vì vẽ. */
function paint(img, cov, colorAt, erase = false) {
  const d = img.data;
  for (let i = 0; i < cov.length; i++) {
    if (cov[i] <= 0) continue;
    const c = colorAt(i % img.w, Math.floor(i / img.w)), sa = Math.min(1, cov[i]) * c[3] / 255, o = i * 4, da = d[o + 3] / 255;
    if (erase) { d[o + 3] = da * (1 - sa) * 255; continue; }
    const oa = sa + da * (1 - sa);
    if (oa <= 0) continue;
    for (let k = 0; k < 3; k++) d[o + k] = (c[k] * sa + d[o + k] * da * (1 - sa)) / oa;
    d[o + 3] = oa * 255;
  }
}
/** Màu tô: "#rrggbb[aa]" hoặc { type:'linear'|'radial', from:[x,y], to:[x,y], stops:[[0,"#.."],...] }. */
function filler(fill, alpha = 1) {
  if (typeof fill === 'string') { const c = rgba(fill, alpha); return () => c; }
  const st = fill.stops.map(([t, c]) => [t, rgba(c, alpha)]).sort((a, b) => a[0] - b[0]);
  const [x0, y0] = fill.from, [x1, y1] = fill.to, dx = x1 - x0, dy = y1 - y0, L = Math.max(1e-6, dx * dx + dy * dy), R = Math.sqrt(L);
  return (x, y) => {
    const t = fill.type === 'radial' ? Math.hypot(x + .5 - x0, y + .5 - y0) / R : ((x + .5 - x0) * dx + (y + .5 - y0) * dy) / L;
    if (t <= st[0][0]) return st[0][1];
    for (let i = 1; i < st.length; i++) if (t <= st[i][0]) { const k = (t - st[i - 1][0]) / Math.max(1e-6, st[i][0] - st[i - 1][0]); return st[i][1].map((v, j) => st[i - 1][1][j] + (v - st[i - 1][1][j]) * k); }
    return st[st.length - 1][1];
  };
}
/** Một hình: {shape:'rect'|'ellipse'|'polygon'|'line'|'path', …, fill?, stroke?, width?, opacity?, erase?} */
function drawShape(img, s, { aa = true } = {}) {
  let polys, open = null;
  if (s.shape === 'rect') polys = [roundRect(s.x, s.y, s.w, s.h, s.r || 0)];
  else if (s.shape === 'ellipse') polys = [circlePts(s.x, s.y, s.rx, s.ry ?? s.rx)];
  else if (s.shape === 'polygon') polys = [s.points];
  else if (s.shape === 'line') { polys = []; open = [{ pts: s.points, closed: false }]; }
  else if (s.shape === 'path') { open = flattenPath(s.d); polys = open.map(p => p.pts).filter(p => p.length > 2); }
  else throw new Error(`Không có hình "${s.shape}".`);
  const o = s.opacity ?? 1;
  if (s.fill && polys.length) paint(img, coverage(img.w, img.h, polys, { aa, rule: s.rule }), filler(s.fill, o), s.erase);
  if (s.stroke) paint(img, coverage(img.w, img.h, (open || polys.map(p => ({ pts: p, closed: true }))).flatMap(p => strokePolys(p.pts, Math.max(aa ? .1 : 1, s.width || 1), p.closed)), { aa }), filler(s.stroke, o), s.erase);
}

/* ---------- điểm ảnh ---------- */
const at = (img, x, y) => (y * img.w + x) * 4;
/** Đổ màu vùng liền nhau cùng màu. */
function flood(img, x, y, color, tol = 0) {
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return 0;
  const d = img.data, s = at(img, x, y), from = [...d.slice(s, s + 4)], to = color ? rgba(color) : [0, 0, 0, 0], seen = new Uint8Array(img.w * img.h), todo = [y * img.w + x];
  const same = i => Math.abs(d[i + 3] - from[3]) <= tol && (from[3] === 0 && d[i + 3] === 0 || (Math.abs(d[i] - from[0]) <= tol && Math.abs(d[i + 1] - from[1]) <= tol && Math.abs(d[i + 2] - from[2]) <= tol));
  let n = 0;
  seen[todo[0]] = 1;
  while (todo.length) {
    const p = todo.pop(), px = p % img.w;
    d.set(to, p * 4); n++;
    for (const q of [px ? p - 1 : -1, px < img.w - 1 ? p + 1 : -1, p - img.w, p + img.w]) if (q >= 0 && q < seen.length && !seen[q] && same(q * 4)) { seen[q] = 1; todo.push(q); }
  }
  return n;
}
/** Xoá nền: lan từ mép vào, bỏ điểm gần màu nền; viền được làm mềm và khử ám màu nền. */
function removeBackground(img, { tolerance = 32, soft = true } = {}) {
  const d = img.data, { w, h } = img, border = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  // Màu nền = màu phổ biến nhất ở mép ảnh.
  const bins = new Map();
  for (const p of border) { if (d[p * 4 + 3] < 8) continue; const k = (d[p * 4] >> 4) << 8 | (d[p * 4 + 1] >> 4) << 4 | d[p * 4 + 2] >> 4; const b = bins.get(k) || [0, 0, 0, 0]; b[0] += d[p * 4]; b[1] += d[p * 4 + 1]; b[2] += d[p * 4 + 2]; b[3]++; bins.set(k, b); }
  const top = [...bins.values()].sort((a, b) => b[3] - a[3])[0];
  if (!top) return { removed: 0, background: null };
  const bg = [0, 1, 2].map(i => top[i] / top[3]);
  const dist = p => Math.hypot(d[p * 4] - bg[0], d[p * 4 + 1] - bg[1], d[p * 4 + 2] - bg[2]);
  const gone = new Uint8Array(w * h), todo = [];
  for (const p of border) if (!gone[p] && (d[p * 4 + 3] < 8 || dist(p) <= tolerance)) { gone[p] = 1; todo.push(p); }
  while (todo.length) { const p = todo.pop(), x = p % w; for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < gone.length && !gone[q] && (d[q * 4 + 3] < 8 || dist(q) <= tolerance)) { gone[q] = 1; todo.push(q); } }
  let removed = 0;
  for (let p = 0; p < gone.length; p++) {
    if (gone[p]) { d[p * 4 + 3] = 0; removed++; continue; }
    if (!soft) continue;
    const x = p % w;
    if (![x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w].some(q => q >= 0 && q < gone.length && gone[q])) continue;
    const a = clamp(dist(p) / Math.max(1, tolerance * 2.5), .15, 1);
    for (let k = 0; k < 3; k++) d[p * 4 + k] = clamp((d[p * 4 + k] - bg[k] * (1 - a)) / a, 0, 255);
    d[p * 4 + 3] *= a;
  }
  return { removed: removed / gone.length, background: '#' + bg.map(v => Math.round(v).toString(16).padStart(2, '0')).join('') };
}
function replaceColor(img, from, to, tol = 8) {
  const a = rgba(from), b = rgba(to), d = img.data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] && Math.abs(d[i] - a[0]) <= tol && Math.abs(d[i + 1] - a[1]) <= tol && Math.abs(d[i + 2] - a[2]) <= tol) { for (let k = 0; k < 3; k++) d[i + k] = clamp(b[k] + d[i + k] - a[k], 0, 255); n++; }
  return n;
}
/** hue −180..180 (độ), saturation/lightness/contrast −1..1 */
function adjust(img, { hue = 0, saturation = 0, lightness = 0, contrast = 0 }) {
  const d = img.data, c = contrast >= 0 ? 1 + contrast * 2 : 1 + contrast;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    let [r, g, b] = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), df = mx - mn;
    let l = (mx + mn) / 2, s = df ? df / (1 - Math.abs(2 * l - 1)) : 0, h = !df ? 0 : mx === r ? ((g - b) / df + 6) % 6 : mx === g ? (b - r) / df + 2 : (r - g) / df + 4;
    h = (h + hue / 60 + 12) % 6; s = clamp(saturation >= 0 ? s + (1 - s) * saturation * s : s * (1 + saturation), 0, 1);
    l = clamp(lightness >= 0 ? l + (1 - l) * lightness : l * (1 + lightness), 0, 1);
    const q = (1 - Math.abs(2 * l - 1)) * s, x = q * (1 - Math.abs(h % 2 - 1)), m = l - q / 2;
    [r, g, b] = [[q, x, 0], [x, q, 0], [0, q, x], [0, x, q], [x, 0, q], [q, 0, x]][Math.floor(h) % 6];
    [r, g, b].forEach((v, k) => { d[i + k] = ((v + m - .5) * c + .5) * 255; });
  }
}
function blur(img, radius) {
  const r = clamp(Math.round(radius), 1, 64), { w, h } = img;
  let src = Float32Array.from(img.data);
  for (let i = 0; i < src.length; i += 4) for (let k = 0; k < 3; k++) src[i + k] *= src[i + 3] / 255;
  for (let pass = 0; pass < 2; pass++) for (const [len, count, step, jump] of [[w, h, 4, w * 4], [h, w, w * 4, 4]]) {
    const dst = new Float32Array(src.length);
    for (let j = 0; j < count; j++) for (let k = 0; k < 4; k++) {
      const o = j * jump + k;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += src[o + clamp(i, 0, len - 1) * step];
      for (let i = 0; i < len; i++) { dst[o + i * step] = sum / (2 * r + 1); sum += src[o + Math.min(len - 1, i + r + 1) * step] - src[o + Math.max(0, i - r) * step]; }
    }
    src = dst;
  }
  for (let i = 0; i < src.length; i += 4) { const a = src[i + 3] / 255; for (let k = 0; k < 3; k++) img.data[i + k] = a > 0 ? src[i + k] / a : 0; img.data[i + 3] = src[i + 3]; }
}
/** Viền quanh hình (phần không trong suốt). */
function outline(img, color, size = 1, inside = false) {
  const { w, h } = img, src = img.data.slice(), c = rgba(color), on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] > 127;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (on(x, y) !== inside) continue;
    let hit = false;
    for (let j = -size; j <= size && !hit; j++) for (let i = -size; i <= size && !hit; i++) if (i * i + j * j <= size * size + .5 && on(x + i, y + j) !== inside) hit = true;
    if (hit) img.data.set(c, at(img, x, y));
  }
}
function transform(img, { dx = 0, dy = 0, flip = '', rotate = 0, scale = 1, nearest = true }) {
  if (!dx && !dy && !flip && !(rotate % 360) && scale === 1) return img;
  const { w, h } = img, out = I.create(w, h), a = -rotate * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a), S = nearest ? 1 : 3;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, al = 0;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const u = x + (i + .5) / S - w / 2 - dx, v = y + (j + .5) / S - h / 2 - dy;
      let sx = (u * cos - v * sin) / scale, sy = (u * sin + v * cos) / scale;
      if (flip.includes('x')) sx = -sx; if (flip.includes('y')) sy = -sy;
      const px = Math.floor(sx + w / 2 + 1e-9), py = Math.floor(sy + h / 2 + 1e-9);
      if (px < 0 || py < 0 || px >= w || py >= h) continue;
      const o = at(img, px, py), q = img.data[o + 3];
      r += img.data[o] * q; g += img.data[o + 1] * q; b += img.data[o + 2] * q; al += q;
    }
    if (al) { const o = at(out, x, y); out.data[o] = r / al; out.data[o + 1] = g / al; out.data[o + 2] = b / al; out.data[o + 3] = al / (S * S); }
  }
  return out;
}

/* ---------- bảng màu ---------- */
const toHex = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
/** Rút bảng màu n màu (cắt trung vị). */
function extractPalette(imgs, n = 16) {
  const px = [];
  for (const img of [].concat(imgs)) { const step = Math.max(1, Math.floor(img.w * img.h / 60_000)); for (let i = 0; i < img.data.length; i += 4 * step) if (img.data[i + 3] > 127) px.push([img.data[i], img.data[i + 1], img.data[i + 2]]); }
  if (!px.length) return [];
  let boxes = [px];
  const span = b => [0, 1, 2].map(k => { let lo = 255, hi = 0; for (const p of b) { if (p[k] < lo) lo = p[k]; if (p[k] > hi) hi = p[k]; } return hi - lo; });
  while (boxes.length < n) {
    const best = boxes.map((b, i) => ({ i, s: span(b), n: b.length })).filter(x => Math.max(...x.s) > 0).sort((a, b) => Math.max(...b.s) * Math.sqrt(b.n) - Math.max(...a.s) * Math.sqrt(a.n))[0];
    if (!best) break;
    const k = best.s.indexOf(Math.max(...best.s)), b = boxes[best.i].sort((p, q) => p[k] - q[k]);
    let mid = b.length >> 1;
    while (mid < b.length && b[mid][k] === b[mid - 1]?.[k]) mid++;
    if (mid >= b.length) { mid = b.length >> 1; while (mid > 1 && b[mid][k] === b[mid - 1][k]) mid--; }
    boxes.splice(best.i, 1, b.slice(0, mid), b.slice(mid));
    boxes = boxes.filter(x => x.length);
  }
  const avg = boxes.map(b => toHex(...[0, 1, 2].map(k => b.reduce((s, p) => s + p[k], 0) / b.length)));
  return [...new Set(avg)].sort((a, b) => { const l = c => { const [r, g, u] = I.hex(c); return r * .3 + g * .59 + u * .11; }; return l(a) - l(b); });
}
/** Ép ảnh về bảng màu. alphaCut: điểm mờ hơn ngưỡng thành trong suốt, còn lại đặc (pixel art). */
function applyPalette(img, palette, { dither = false, alphaCut = true } = {}) {
  const pal = palette.map(I.hex), d = img.data, { w, h } = img, memo = new Map();
  const near = (r, g, b) => { const key = (clamp(r, 0, 255) & 0xfe) << 16 | (clamp(g, 0, 255) & 0xfe) << 8 | (clamp(b, 0, 255) & 0xfe); let v = memo.get(key); if (v) return v; let best = Infinity; for (const p of pal) { const rm = (r + p[0]) / 2, q = (2 + rm / 256) * (r - p[0]) ** 2 + 4 * (g - p[1]) ** 2 + (2 + (255 - rm) / 256) * (b - p[2]) ** 2; if (q < best) { best = q; v = p; } } memo.set(key, v); return v; };
  const M = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (alphaCut) d[i + 3] = d[i + 3] > 127 ? 255 : 0;
    if (!d[i + 3]) { d[i] = d[i + 1] = d[i + 2] = 0; continue; }
    const t = dither ? (M[(y & 3) * 4 + (x & 3)] / 16 - .47) * 28 : 0, p = near(d[i] + t, d[i + 1] + t, d[i + 2] + t);
    d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2];
  }
}

/* ---------- texture lặp ---------- */
/** Trộn mép để ảnh lặp không lộ đường nối: ảnh dời nửa ô che lên vùng mép cũ theo trọng số mềm. */
function makeSeamless(img, blend = .25) {
  const { w, h } = img, half = I.create(w, h), out = I.create(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = at(img, (x + (w >> 1)) % w, (y + (h >> 1)) % h), o = at(half, x, y); for (let k = 0; k < 4; k++) half.data[o + k] = img.data[s + k]; }
  const ramp = (v, n) => { const e = Math.min(v + .5, n - v - .5) / (n * clamp(blend, .05, .5)); const t = clamp(e, 0, 1); return t * t * (3 - 2 * t); };
  // Trọng số của ảnh gốc = 0 ở mép; ảnh dời (liền mạch ở mép) chiếm chỗ đó. Đường nối giữa ảnh dời nằm ở tâm, nơi ảnh gốc chiếm trọn.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = Math.min(ramp(x, w), ramp(y, h)), o = at(out, x, y); for (let k = 0; k < 4; k++) out.data[o + k] = img.data[o + k] * t + half.data[o + k] * (1 - t); }
  return out;
}
/** Độ lộ đường nối: chênh lệch qua mép so với chênh lệch giữa các điểm cạnh nhau trong ảnh. ≤ 1.6 là không thấy. */
function seamScore(img) {
  const { w, h, data: d } = img, diff = (a, b) => Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]) + Math.abs(d[a + 2] - d[b + 2]) + Math.abs(d[a + 3] - d[b + 3]);
  let edge = 0, inner = 0, n = 0;
  for (let y = 0; y < h; y++) { edge += diff(at(img, w - 1, y), at(img, 0, y)); for (let x = 1; x < w; x++) { inner += diff(at(img, x, y), at(img, x - 1, y)); n++; } }
  for (let x = 0; x < w; x++) { edge += diff(at(img, x, h - 1), at(img, x, 0)); for (let y = 1; y < h; y++) { inner += diff(at(img, x, y), at(img, x, y - 1)); n++; } }
  return (edge / (w + h) + 1) / (inner / Math.max(1, n) + 1);
}

/* ---------- nhiễu lặp được ---------- */
function tileNoise(w, h, { cells = 4, octaves = 4, seed = 1 } = {}) {
  const rnd = (x, y, o) => { let n = (x * 374761393 + y * 668265263 + (seed + o * 101) * 2147483647) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
  const out = new Float32Array(w * h);
  let amp = 1, sum = 0;
  for (let o = 0, c = cells; o < octaves; o++, c *= 2) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = x / w * c, fy = y / h * c, ix = Math.floor(fx), iy = Math.floor(fy), s = t => t * t * (3 - 2 * t), u = s(fx - ix), v = s(fy - iy), q = (a, b) => rnd(a % c, b % c, o);
      out[y * w + x] += amp * ((q(ix, iy) * (1 - u) + q(ix + 1, iy) * u) * (1 - v) + (q(ix, iy + 1) * (1 - u) + q(ix + 1, iy + 1) * u) * v);
    }
    sum += amp; amp /= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

/**
 * Bộ 16 ô nối mép giữa hai loại đất a và b (cả hai đã lặp được, cùng cỡ). Ô số i có bốn góc: i = trên-trái×8 + trên-phải×4 +
 * dưới-trái×2 + dưới-phải×1, 1 = a. Ranh giới trên mỗi cạnh chỉ phụ thuộc hai góc của cạnh đó và nhiễu lặp nên hai ô cạnh nhau luôn khớp.
 */
function autotile(a, b, { rough = .35, rim = null, rimWidth = 1, seed = 1 } = {}) {
  const { w, h } = a, out = { w: w * 4, h: h * 4, data: new Uint8ClampedArray(w * h * 64) }, n = tileNoise(w, h, { cells: 3, octaves: 2, seed }), band = rimWidth / Math.min(w, h);
  for (let i = 0; i < 16; i++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + .5) / w, v = (y + .5) / h, c = [i >> 3 & 1, i >> 2 & 1, i >> 1 & 1, i & 1], same = c.every(q => q === c[0]);
    const f = (c[0] * (1 - u) + c[1] * u) * (1 - v) + (c[2] * (1 - u) + c[3] * u) * v + (n[y * w + x] - .5) * rough - .5, k = (y * w + x) * 4;
    out.data.set(rim && !same && f >= 0 && f < band ? rim : (f >= 0 ? a : b).data.subarray(k, k + 4), (((i >> 2) * h + y) * out.w + (i % 4) * w + x) * 4);
  }
  return out;
}
/** Bản đồ thử ghép từ bộ ô trên: nhìn là thấy ngay chỗ không khớp. */
function tileMap(set, w, h, cols = 8, rows = 6, seed = 7) {
  const out = { w: w * cols, h: h * rows, data: new Uint8ClampedArray(w * h * cols * rows * 4) }, n = tileNoise(cols + 1, rows + 1, { cells: 4, octaves: 2, seed }), at = (x, y) => (n[y * (cols + 1) + x] > .5 ? 1 : 0);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = at(c, r) * 8 + at(c + 1, r) * 4 + at(c, r + 1) * 2 + at(c + 1, r + 1), sx = (i % 4) * w, sy = (i >> 2) * h;
    for (let y = 0; y < h; y++) { const s = ((sy + y) * set.w + sx) * 4; out.data.set(set.data.subarray(s, s + w * 4), ((r * h + y) * out.w + c * w) * 4); }
  }
  return out;
}
/** Kéo giãn khung 9 mảnh tới cỡ mới: góc giữ nguyên, cạnh và giữa giãn. */
function nineSlice(img, n, w, h) {
  w = Math.max(w, n.l + n.r + 1); h = Math.max(h, n.t + n.b + 1);
  const out = { w, h, data: new Uint8ClampedArray(w * h * 4) }, map = (p, size, full, a, b) => (p < a ? p : p >= size - b ? full - (size - p) : a + Math.min(full - a - b - 1, Math.floor((p - a) * (full - a - b) / (size - a - b))));
  for (let y = 0; y < h; y++) { const sy = map(y, h, img.h, n.t, n.b); for (let x = 0; x < w; x++) { const s = (sy * img.w + map(x, w, img.w, n.l, n.r)) * 4; out.data.set(img.data.subarray(s, s + 4), (y * w + x) * 4); } }
  return out;
}

const BLENDS = { normal: (s) => s, multiply: (s, d) => s * d / 255, screen: (s, d) => 255 - (255 - s) * (255 - d) / 255, add: (s, d) => Math.min(255, s + d) };
/** Chồng lớp theo đúng công thức của canvas (globalCompositeOperation) để xuất ra giống lúc xem. */
function composite(dst, src, blend = 'normal', opacity = 1) {
  const f = BLENDS[blend] || BLENDS.normal, d = dst.data, s = src.data;
  for (let i = 0; i < d.length; i += 4) {
    const sa = s[i + 3] / 255 * opacity;
    if (!sa) continue;
    const da = d[i + 3] / 255, oa = sa + da * (1 - sa);
    for (let k = 0; k < 3; k++) { const c = (1 - da) * s[i + k] + da * f(s[i + k], d[i + k]); d[i + k] = (sa * c + (1 - sa) * da * d[i + k]) / oa; }
    d[i + 3] = oa * 255;
  }
}

module.exports = { rgba, flattenPath, coverage, drawShape, flood, removeBackground, replaceColor, adjust, blur, outline, transform, extractPalette, applyPalette, makeSeamless, seamScore, tileNoise, autotile, tileMap, nineSlice, composite, BLENDS, toHex, clamp };
