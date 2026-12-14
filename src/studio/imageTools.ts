import { ctx2, make, type Selection } from './canvas';

type Pt = [number, number];

/** So cả độ trong suốt. Những vùng cùng màu rời nhau đều được chọn. */
export function matching(data: Uint8ClampedArray, w: number, x: number, y: number, tolerance: number) {
  const mask = new Uint8ClampedArray(data.length), at = (y * w + x) * 4;
  let left = w, right = -1, top = data.length, bottom = -1;
  for (let i = 0; i < data.length; i += 4) {
    if (Math.abs(data[i] - data[at]) > tolerance || Math.abs(data[i+1] - data[at+1]) > tolerance ||
        Math.abs(data[i+2] - data[at+2]) > tolerance || Math.abs(data[i+3] - data[at+3]) > tolerance) continue;
    const u = i / 4 % w, v = Math.floor(i / 4 / w);
    left = Math.min(left, u); right = Math.max(right, u); top = Math.min(top, v); bottom = Math.max(bottom, v);
    mask[i] = 74; mask[i+1] = 202; mask[i+2] = 255; mask[i+3] = 255;
  }
  return { mask, rect: { x: left, y: top, w: right - left + 1, h: bottom - top + 1 } };
}

export function colorSelection(c: HTMLCanvasElement, x: number, y: number, tolerance: number): Selection {
  const { width: w, height: h } = c, mask = make(w, h);
  const m = matching(ctx2(c).getImageData(0, 0, w, h).data, w, x, y, tolerance);
  ctx2(mask).putImageData(new ImageData(m.mask, w, h), 0, 0);
  return { rect: m.rect, mask, path: null };
}

export function gradient(w: number, h: number, a: Pt, b: Pt, first: string, last: string, radial: boolean) {
  const limit = (p: Pt) => p.map(n => Math.min(8192, Math.max(-8192, n)));
  return { op: 'draw', shapes: [{ shape: 'rect', x: 0, y: 0, w, h, fill: {
    type: radial ? 'radial' : 'linear', from: limit(a), to: limit(b), stops: [[0, first], [1, last]]
  } }] };
}

export async function localFonts() {
  const query = (window as Window & { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts;
  if (query) {
    try {
      const families = [...new Set((await query.call(window)).map(f => f.family))].sort();
      if (families.length) return families;
    } catch { /* Quyền chỉ dùng trên một số bản Electron. */ }
  }
  const g = ctx2(make(1, 1)), sample = 'Amee iMW 123';
  return ['Arial', 'Calibri', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Impact', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Verdana', 'DejaVu Sans', 'Helvetica'].filter(f =>
    ['serif', 'monospace'].some(base => {
      g.font = '48px ' + base;
      const n = g.measureText(sample).width;
      g.font = '48px "' + f + '", ' + base;
      return g.measureText(sample).width !== n;
    }));
}

export function lettering(w: number, h: number, x: number, y: number, text: string, face: string, size: number, color: string) {
  const canvas = make(w, h), g = ctx2(canvas);
  g.font = size + 'px "' + face.replaceAll('"', '') + '"';
  g.textBaseline = 'top';
  g.fillStyle = color;
  text.split('\n').forEach((s, i) => g.fillText(s, x, y + i * size * 1.2));
  return canvas;
}

/** Lấy mẫu từ bản trước nét kéo để vùng chồng nhau không tự nhân bản. */
export class Stamp {
  private trace: HTMLCanvasElement;
  private prev: Pt;
  private delta: Pt;
  constructor(private base: HTMLCanvasElement, source: Pt, start: Pt, private size: number) {
    this.trace = make(base.width, base.height);
    this.prev = start;
    this.delta = [Math.round(start[0] - source[0]), Math.round(start[1] - source[1])];
  }
  to(p: Pt) {
    const g = ctx2(this.trace);
    g.lineWidth = this.size;
    g.lineCap = 'round';
    g.beginPath(); g.moveTo(...this.prev); g.lineTo(...p); g.stroke();
    this.prev = p;
    const out = make(this.base.width, this.base.height), h = ctx2(out);
    h.drawImage(this.trace, 0, 0);
    h.globalCompositeOperation = 'source-in';
    h.drawImage(this.base, ...this.delta);
    return out;
  }
}
