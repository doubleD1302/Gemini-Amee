import type { Spectrum } from './audio';

export type MusicLevel = 'low' | 'high' | 'max';
type Ctx = CanvasRenderingContext2D;
const tau = Math.PI * 2;
const noise = (i: number) => (Math.sin(i * 23.743 + 2.13) * 7317.13 % 1 + 1) % 1;
const dust = Array.from({length: 310}, (_, i) => ({
  x: noise(i + 1), y: noise(i + 373), depth: noise(i + 732), speed: noise(i + 1169),
}));

function gradient(c: Ctx, width: number, max: boolean) {
  const g = c.createLinearGradient(0, 0, width, 0);
  const colors = max ? ['#e9fb65', '#68ffbf', '#58e8ff', '#709dff', '#e29aff']
    : ['#c1f969', '#77f5a6', '#8af8e6', '#45d9e8', '#87beff'];
  colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
  return g;
}

// A cached, feathered cone of light. Draw small cropped regions instead of
// repeatedly blurring the complete window at the display's native resolution.
function glow(color: string) {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 256;
  const g = sprite.getContext('2d')!;
  const brush = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  brush.addColorStop(0, color);
  brush.addColorStop(.32, color + '85');
  brush.addColorStop(.68, color + '24');
  brush.addColorStop(1, color + '00');
  g.fillStyle = brush;
  g.fillRect(0, 0, 256, 256);
  return sprite;
}

function stars(c: Ctx, w: number, h: number, s: Spectrum, max: boolean) {
  const { phase, high, pulse } = s;
  for (let i = 0; i < (max ? 310 : 115); i++) {
    const p = dust[i];
    const life = (p.y + phase * (.009 + p.speed * .022)) % 1;
    const nearEdge = Math.pow(Math.abs(2 * p.x - 1), 2.5);
    const y = h - life * h * (.10 + nearEdge * .96 + (max ? .16 * p.depth : 0));
    const x = p.x * w + Math.sin(phase * .29 + p.speed * tau) * (8 + p.depth * 19);
    const energy = s.bands[(i * 7) % 48];
    const a = Math.sin(life * Math.PI) * (.28 + .52 * energy + .2 * high);
    c.globalAlpha = a * (.3 + .7 * nearEdge);
    const r = .6 + p.depth ** 3 * (1.4 + high + pulse);
    if (max && i % 13 === 0) {
      const d = r * (1.6 + energy + 1.4 * pulse);
      c.beginPath();
      c.moveTo(x, y - d * 1.6);
      c.lineTo(x + .38 * r, y - .38 * r);
      c.lineTo(x + d, y);
      c.lineTo(x + .38 * r, y + .38 * r);
      c.lineTo(x, y + d * 1.6);
      c.lineTo(x - .38 * r, y + .38 * r);
      c.lineTo(x - d, y);
      c.lineTo(x - .38 * r, y - .38 * r);
      c.fill();
    } else c.fillRect(x, y, r, r);
  }
}

function ribbons(c: Ctx, w: number, h: number, s: Spectrum, max: boolean, top: boolean) {
  const { bass, mid, high, phase, pulse, bands } = s;
  const amplitude = Math.min(h * .19, w * .135, 180) * (top ? .12 : 1)
    * (.47 + .48 * bass + pulse * .23) * (max ? 1 : .62);
  const lines = top ? 10 : max ? 24 : 12;
  const steps = Math.ceil(w / 7);
  c.save();
  c.translate(0, top ? 44 : h);
  if (!top) c.scale(1, -1);
  for (let j = 0; j < lines; j++) {
    const depth = (j % (lines / 2)) / (lines / 2 - 1);
    const front = j < lines / 2;
    const a = phase * (front ? .56 : -.4) + (top ? 2.7 : 0) + 1.42 * depth;
    c.beginPath();
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const x = t * w;
      const u = t * tau;
      const spread = Math.abs(2 * t - 1);
      const edge = .12 + .88 * spread ** 2;
      const band = (1 - spread) * 47;
      const idx = Math.min(46, Math.floor(band));
      const frequency = bands[idx] + (bands[idx + 1] - bands[idx]) * (band - idx);
      const wave = Math.sin(u * 2.32 + a) * .37 + Math.sin(u * 5.6 - a * .69 + depth) * .14;
      const crest = .56 + wave + .15 * depth + frequency * .22 + mid * .11 * Math.sin(u * 3 - a);
      const y = 1 + edge * amplitude * (front ? 1 : .67) * crest;
      c.lineTo(x, y);
    }
    c.lineWidth = j === 0 ? 1.45 : .85;
    c.globalAlpha = (front ? .17 : .095) * (top ? .65 : 1) * (1 + high * .6);
    if (j % (lines / 2) === 0) c.globalAlpha *= 2.35;
    c.stroke();
    if (j % 4 === 0) {
      c.lineTo(w, 0); c.lineTo(0, 0); c.closePath();
      c.globalAlpha = top ? .014 : .022;
      c.fill();
    }
  }
  c.restore();
}

function sparks(c: Ctx, w: number, h: number, { phase, pulse }: Spectrum) {
  const radius = Math.min(w * .16, h * .29);
  // Each spark travels continuously. Beats brighten it without resetting its path.
  for (const side of [-1, 1]) {
    const base = w * (.5 + .41 * side);
    c.beginPath();
    for (let i = 0; i < 28; i++) {
      const p = dust[i];
      const flight = (p.y + phase * (.14 + .08 * p.speed)) % 1;
      const a = p.x * Math.PI + .08;
      const length = radius * (.18 + .82 * p.depth) * flight;
      const x = base + Math.cos(a) * length;
      const y = h - 8 - Math.sin(a) * length;
      const tail = Math.sin(Math.PI * flight) * p.speed * 14;
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(a) * tail, y - Math.sin(a) * tail);
    }
    c.globalAlpha = .26 + .32 * pulse;
    c.lineWidth = 1.35;
    c.stroke();
  }
}

function spectrum(c: Ctx, w: number, h: number, s: Spectrum, max: boolean) {
  const n = Math.min(96, Math.floor(h / 9));
  const length = Math.min(36, w / 45) * (max ? 1 : .58);
  for (let i = 0; i < n; i++) {
    const t = i / n, y = h * (.10 + .81 * t);
    const band = Math.floor(Math.abs(t * 2 - 1) * 47);
    const a = s.bands[band];
    const r = 1.5 + a * a * (length + 10 * s.pulse) * (1 + .14 * Math.cos(i * .64 - s.phase));
    const rail = Math.min(r, 14);
    c.globalAlpha = Math.sin(t * Math.PI) * (.33 + .53 * a);
    c.fillRect(0, y, rail, 1.7);
    c.fillRect(w - r, y, r, 1.7);
    if (max && i % 3 === 0) {
      c.globalAlpha *= .72;
      c.fillRect(rail + 3, y, 1.6, 1.6);
      c.fillRect(w - r - 4, y, 1.6, 1.6);
    }
  }
}

export function createField(c: Ctx, w: number, h: number, level: MusicLevel) {
  const max = level === 'max';
  const paint = gradient(c, w, max);
  const left = glow('#a6ff60'), right = glow(max ? '#bf71ff' : '#5be7fc');
  const center = glow('#40e6dd'), ice = glow('#81bbff');
  return (s: Spectrum) => {
    c.clearRect(0, 0, w, h);
    if (!s.visibility) return;
    const power = .24 + .76 * Math.max(s.bass, s.mid, s.high);
    c.save();
    // Exclude the editable drawing, 3D camera and design swatches from the tint.
    const surface = document.querySelector('.studio .st-stage, .studio .draft-view, .studio .draft-3d, .studio .st-assets:not([hidden])');
    if (surface) {
      const r = surface.getBoundingClientRect();
      c.beginPath(); c.rect(0, 0, w, h); c.rect(r.x, r.y, r.width, r.height); c.clip('evenodd');
    }
    c.fillStyle = c.strokeStyle = paint;
    const subtle = level === 'low' || s.reduced;
    const amount = subtle ? .42 : max ? 1 : .72;
    const radius = Math.min(w * .39, h * .64) * (.87 + .27 * s.bass + s.pulse * .17);
    const lamp = (sprite: HTMLCanvasElement, x: number, y: number, rx: number, ry: number, alpha: number) => {
      c.globalAlpha = Math.min(1, amount * power * alpha);
      c.drawImage(sprite, x - rx, y - ry, rx * 2, ry * 2);
    };
    const swing = Math.sin(s.phase * .22);
    c.globalCompositeOperation = 'lighter';
    lamp(left, w * .07, h * 1.03, radius, radius * .78, .36);
    lamp(right, w * .95, h, radius * 1.12, radius * .76, .37);
    lamp(center, w * (.45 + swing * .17), h, w * .4, radius * .28, .25);
    lamp(left, 0, h * .06, radius, radius * .52, .22);
    lamp(ice, w, h * .03, radius, radius * .47, .27);
    if (!subtle) {
      lamp(center, w * .5, 0, w * .37, 58 + s.mid * 50, .18);
      lamp(center, -10, h * (.5 + .2 * swing), 64 + s.mid * 60, h * .41, .28);
      lamp(right, w + 15, h * (.5 - .2 * swing), 95 + s.high * 65, h * .34, .26);
      c.save();
      // Leave the input, its action buttons and the queue unobstructed.
      for (const el of document.querySelectorAll('.composer, .cli-composer, .st-composer, .concept-dock')) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        c.beginPath(); c.rect(0, 0, w, h); c.roundRect(r.x, r.y, r.width, r.height, 16); c.clip('evenodd');
      }
      ribbons(c, w, h, s, max, false);
      if (max) {
        ribbons(c, w, h, s, true, true);
        sparks(c, w, h, s);
      }
      stars(c, w, h, s, max);
      spectrum(c, w, h, s, max);
      c.restore();
    }
    c.globalAlpha = amount * (.35 + .5 * power);
    c.fillRect(0, 43, w, 1);
    c.fillRect(0, h - 1.5, w, 1.5);
    // Light moves from the centre towards both ends of the header.
    const flight = (s.phase * .092) % 1;
    for (const side of [-1, 1]) {
      const x = w * (.5 + side * flight * .5);
      lamp(side < 0 ? left : ice, x, 43, 105, 5 + 16 * s.pulse, Math.sin(flight * Math.PI) * .84);
      if (max) lamp(center, w - x, h - 2, 200, 16 + 36 * s.pulse, .61 * Math.sin(flight * Math.PI));
    }
    c.restore();
  };
}
