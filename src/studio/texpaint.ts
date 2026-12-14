// Vẽ thẳng lên bề mặt model: mỗi chấm cọ là một quả cầu trong không gian, tô mọi điểm ảnh của ảnh phủ nằm trong quả cầu đó.
// Nhờ tính theo vị trí 3D nên nét vẽ liền qua đường nối UV. Không đụng WebGL hay DOM để kiểm thử được.
export type V3 = [number, number, number];
export interface Surface { /** 9 số mỗi tam giác, toạ độ thật */ pos: Float32Array; /** 6 số mỗi tam giác, gốc dưới-trái */ uv: Float32Array }
export interface Dab { p: V3; n: V3; r: number }
export interface Box { x0: number; y0: number; x1: number; y1: number }

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Một nét cọ trên ảnh phủ `w`×`h`. `cover` là độ phủ lớn nhất của nét tại từng điểm, nên chỗ chồng nhau không đậm lên. */
export class SurfaceStroke {
  readonly cover: Float32Array;
  box: Box | null = null;
  private tris: { c: V3; r: number; n: V3 }[] = [];
  constructor(private s: Surface, private w: number, private h: number, private soft: number) {
    this.cover = new Float32Array(w * h);
    for (let i = 0; i < s.pos.length; i += 9) {
      const a = this.at(i), b = this.at(i + 3), c = this.at(i + 6), m: V3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3], n = cross(sub(b, a), sub(c, a)), l = Math.hypot(...n) || 1;
      this.tris.push({ c: m, r: Math.max(...[a, b, c].map(q => Math.hypot(...sub(q, m)))), n: [n[0] / l, n[1] / l, n[2] / l] });
    }
  }
  private at(i: number): V3 { return [this.s.pos[i], this.s.pos[i + 1], this.s.pos[i + 2]]; }
  dab({ p, n, r }: Dab) {
    const { w, h, s } = this;
    this.tris.forEach((t, k) => {
      if (dot(t.n, n) < -.1 || Math.hypot(...sub(t.c, p)) > t.r + r) return;   // mặt quay đi hoặc ở xa
      const A = this.at(k * 9), B = this.at(k * 9 + 3), C = this.at(k * 9 + 6), u = (j: number) => s.uv[k * 6 + j * 2] * w, v = (j: number) => (1 - s.uv[k * 6 + j * 2 + 1]) * h;
      const ax = u(0), ay = v(0), bx = u(1), by = v(1), cx = u(2), cy = v(2), d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-9) return;
      // Tô lấn ra ngoài tam giác 1,5 điểm ảnh để không lộ kẽ ở đường nối.
      const x0 = Math.floor(Math.min(ax, bx, cx) - 1.5), x1 = Math.ceil(Math.max(ax, bx, cx) + 1.5), y0 = Math.floor(Math.min(ay, by, cy) - 1.5), y1 = Math.ceil(Math.max(ay, by, cy) + 1.5);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const px = x + .5, py = y + .5;
        let i = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d, j = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d, m = 1 - i - j;
        if (i < 0 || j < 0 || m < 0) {
          i = Math.max(0, i); j = Math.max(0, j); m = Math.max(0, m);
          const q = i + j + m; i /= q; j /= q; m /= q;
          if (Math.hypot(i * ax + j * bx + m * cx - px, i * ay + j * by + m * cy - py) > 1.5) continue;
        }
        const dist = Math.hypot(i * A[0] + j * B[0] + m * C[0] - p[0], i * A[1] + j * B[1] + m * C[1] - p[1], i * A[2] + j * B[2] + m * C[2] - p[2]) / r;
        if (dist >= 1) continue;
        const q = this.soft <= 0 ? 1 : Math.min(1, (1 - dist) / this.soft), a = q * q * (3 - 2 * q), X = ((x % w) + w) % w, Y = ((y % h) + h) % h, o = Y * w + X;
        if (a <= this.cover[o]) continue;
        this.cover[o] = a;
        const z = this.box;
        if (!z) this.box = { x0: X, y0: Y, x1: X + 1, y1: Y + 1 }; else { z.x0 = Math.min(z.x0, X); z.y0 = Math.min(z.y0, Y); z.x1 = Math.max(z.x1, X + 1); z.y1 = Math.max(z.y1, Y + 1); }
      }
    });
  }
  /** Ghép nét lên ảnh gốc (RGBA) trong khung `box`, ghi vào `out`. */
  blend(base: Uint8ClampedArray, out: Uint8ClampedArray, rgb: V3, opacity: number, box: Box) {
    for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) {
      const i = y * this.w + x, a = this.cover[i] * opacity, k = i * 4;
      for (let c = 0; c < 3; c++) out[k + c] = base[k + c] + (rgb[c] - base[k + c]) * a;
      out[k + 3] = 255;
    }
  }
}
