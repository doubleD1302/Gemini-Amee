// Vẽ 2D trong Studio: ghép lớp, nét cọ, vùng chọn. Kết quả vẽ tay được gửi về tiến trình chính dưới dạng một lệnh "paste".
import { cutPose } from './anim';
import type { ImageDoc } from './types';

export interface Rect { x: number; y: number; w: number; h: number }
export interface Selection { rect: Rect; mask: HTMLCanvasElement | null; path: [number, number][] | null }
export interface Stroke { size: number; color: string; opacity: number; soft: number; erase: boolean; pixel: boolean; mirror: boolean }
const BLEND: Record<string, GlobalCompositeOperation> = { normal: 'source-over', multiply: 'multiply', screen: 'screen', add: 'lighter' };

export function make(w: number, h: number) { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; }
export const ctx2 = (c: HTMLCanvasElement) => c.getContext('2d', { willReadFrequently: true })!;
export function clone(c: HTMLCanvasElement | undefined, w: number, h: number) { const n = make(w, h); if (c) ctx2(n).drawImage(c, 0, 0); return n; }
export const clampRect = (r: Rect, w: number, h: number): Rect | null => { const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y)), x2 = Math.min(w, Math.ceil(r.x + r.w)), y2 = Math.min(h, Math.ceil(r.y + r.h)); return x2 > x && y2 > y ? { x, y, w: x2 - x, h: y2 - y } : null; };
export const union = (a: Rect | null, b: Rect | null): Rect | null => { if (!a || !b) return a || b; const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
export const intersect = (a: Rect, b: Rect): Rect | null => { const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y), w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y; return w > 0 && h > 0 ? { x, y, w, h } : null; };

/** Ghép các lớp của một khung hình lên `g`. `live` thay tạm ảnh của một lớp trong lúc đang vẽ. */
export function compose(g: CanvasRenderingContext2D, doc: ImageDoc, frame: number, get: (id: string) => HTMLCanvasElement | undefined, live?: { layer: string; canvas: HTMLCanvasElement } | null) {
  const f = doc.frames[frame];
  if (!f) return;
  const poses = cutPose(doc, f.id);
  for (const l of doc.layers) {
    if (l.hidden || l.groupHidden) continue;
    const img = live?.layer === l.id ? live.canvas : f.cels[l.id] ? get(f.cels[l.id]) : undefined;
    if (!img) continue;
    let visible = img;
    if (l.mask) {
      const mask = get(l.mask);
      if (!mask) continue;
      visible = clone(img, doc.w, doc.h);
      const h = ctx2(visible);
      h.globalCompositeOperation = 'destination-in';
      h.drawImage(mask, 0, 0);
    }
    g.globalAlpha = l.opacity;
    g.globalCompositeOperation = BLEND[l.blend] || 'source-over';
    const pose = poses.get(l.id);
    if (pose) {
      g.save();
      g.imageSmoothingEnabled = !doc.pixel;
      g.transform(pose.cos, pose.sin, -pose.sin, pose.cos, pose.x, pose.y);
      g.drawImage(visible, 0, 0);
      g.restore();
    } else g.drawImage(visible, 0, 0);
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

/** Các điểm nguyên trên đoạn thẳng (Bresenham): nét pixel không bị hở hay nhoè. */
export function line(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const out: [number, number][] = [], dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let e = dx + dy;
  for (;;) { out.push([x0, y0]); if (x0 === x1 && y0 === y1) return out; const d = 2 * e; if (d >= dy) { e += dy; x0 += sx; } if (d <= dx) { e += dx; y0 += sy; } }
}

/** Một nét cọ: vẽ dần lên lớp phủ rồi ghép một lần nên chỗ chồng nhau không đậm lên. */
export class StrokePainter {
  readonly over: HTMLCanvasElement; readonly out: HTMLCanvasElement;
  private box: Rect | null = null;
  private last: [number, number] | null = null;
  constructor(private base: HTMLCanvasElement, private s: Stroke, private sel: Selection | null) { this.over = make(base.width, base.height); this.out = clone(base, base.width, base.height); }
  to(x: number, y: number, render = true, pressure = 1) {
    const g = ctx2(this.over), { size, pixel, color, mirror, soft } = this.s, w = this.base.width, from = this.last || [x, y];
    const seg = (a: number[], b: number[]) => {
      g.fillStyle = g.strokeStyle = color;
      if (pixel) { const o = Math.floor(size / 2); for (const [px, py] of line(Math.floor(a[0]), Math.floor(a[1]), Math.floor(b[0]), Math.floor(b[1]))) g.fillRect(px - o, py - o, size, size); }
      else { g.lineCap = g.lineJoin = 'round'; g.lineWidth = Math.max(.5,size*(.25+.75*pressure)); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0] + (a[0] === b[0] && a[1] === b[1] ? .01 : 0), b[1]); g.stroke(); }
      const pad = size / 2 + (pixel ? 1 : soft * size * 1.5 + 2);
      this.box = union(this.box, { x: Math.min(a[0], b[0]) - pad, y: Math.min(a[1], b[1]) - pad, w: Math.abs(a[0] - b[0]) + pad * 2, h: Math.abs(a[1] - b[1]) + pad * 2 });
    };
    seg(from, [x, y]);
    if (mirror) { const m = (v: number) => (pixel ? w - 1 - Math.floor(v) : w - v); seg([m(from[0]), from[1]], [m(x), y]); }
    this.last = [x, y];
    if (render) this.render();
  }
  private render() {
    const { s } = this, g = ctx2(this.out);
    let top = this.over;
    if (!s.pixel && s.soft > 0) { top = make(this.over.width, this.over.height); const b = ctx2(top); b.filter = `blur(${(s.size * s.soft / 2).toFixed(2)}px)`; b.drawImage(this.over, 0, 0); }
    if (this.sel) top = clipTo(top, this.sel);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'copy';
    g.drawImage(this.base, 0, 0);
    g.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
    g.globalAlpha = s.opacity;
    g.drawImage(top, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }
  dirty() { const b = this.box && clampRect(this.box, this.base.width, this.base.height); return b && this.sel ? intersect(b, this.sel.rect) : b; }
}

/** Chỉ giữ phần của `c` nằm trong vùng chọn. */
export function clipTo(c: HTMLCanvasElement, sel: Selection) {
  const n = make(c.width, c.height), g = ctx2(n), r = sel.rect;
  g.drawImage(c, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
  if (sel.mask) { g.globalCompositeOperation = 'destination-in'; g.drawImage(sel.mask, 0, 0); g.globalCompositeOperation = 'source-over'; }
  return n;
}
/** Bỏ phần nằm trong vùng chọn. */
export function cut(c: HTMLCanvasElement, sel: Selection) {
  const n = clone(c, c.width, c.height), g = ctx2(n), r = sel.rect;
  if (sel.mask) { g.globalCompositeOperation = 'destination-out'; g.drawImage(sel.mask, 0, 0); g.globalCompositeOperation = 'source-over'; } else g.clearRect(r.x, r.y, r.w, r.h);
  return n;
}
/** Vùng chọn tự do từ một đường khép kín. */
export function lasso(path: [number, number][], w: number, h: number, pixel: boolean): Selection | null {
  if (path.length < 3) return null;
  const mask = make(w, h), g = ctx2(mask);
  g.beginPath(); path.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill();
  if (pixel) { const d = g.getImageData(0, 0, w, h); for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] > 127 ? 255 : 0; g.putImageData(d, 0, 0); }
  const xs = path.map(p => p[0]), ys = path.map(p => p[1]), rect = clampRect({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }, w, h);
  return rect && { rect, mask, path };
}
export function pickColor(c: HTMLCanvasElement, x: number, y: number) { const p = ctx2(c).getImageData(x, y, 1, 1).data; return p[3] ? `#${[p[0], p[1], p[2]].map(v => v.toString(16).padStart(2, '0')).join('')}` : null; }
export async function png(c: HTMLCanvasElement, r?: Rect): Promise<Uint8Array> {
  let src = c;
  if (r) { src = make(r.w, r.h); ctx2(src).drawImage(c, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h); }
  const b = await new Promise<Blob | null>(f => src.toBlob(f, 'image/png'));
  return new Uint8Array(await b!.arrayBuffer());
}
