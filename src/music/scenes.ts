import type { Spectrum } from './audio';

export const themes = {
  aurora: { name: 'Cực quang', colors: ['#d7ff6c', '#55ffc6', '#53ddff', '#b18aff'] },
  galaxy: { name: 'Ngân hà', colors: ['#7194ff', '#c695ff', '#ff9cda', '#907bff'] },
  tide: { name: 'Thủy triều', colors: ['#4488ff', '#4cd8ff', '#87fff0', '#30b4fb'] },
  sunset: { name: 'Hoàng hôn', colors: ['#9963ff', '#ff589d', '#ffac60', '#ff5065'] },
  blossom: { name: 'Hoa đào', colors: ['#ff819e', '#ffa5c1', '#fff0d6', '#ec83c8'] },
  neon: { name: 'Phố neon', colors: ['#48faff', '#6a8bff', '#eb65ff', '#ff4da0'] },
} as const;
export type Theme = keyof typeof themes;
export const themeIds = Object.keys(themes) as Theme[];
export type MusicLevel = 'low' | 'high' | 'max';
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export function context2d(canvas: HTMLCanvasElement | OffscreenCanvas) {
  // The two getContext overload sets lose literal type inference on a union.
  return canvas.getContext('2d') as Ctx | null;
}
export function makeCanvas(width: number, height: number) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}
type Colors = typeof themes[Theme]['colors'];
type View = 'hero' | 'tile' | 'field';
const tau = 2 * Math.PI;
const noise = (i: number) => (Math.sin(i * 23.743 + 2.13) * 7317.13 % 1 + 1) % 1;
const dust = Array.from({ length: 160 }, (_, i) => {
  const x = noise(i + 1), depth = noise(i + 332);
  return { x, y: noise(i + 173), depth, speed: noise(i + 569),
    edge: .08 + .92 * (2*x - 1)**4, size: depth ** 3 };
});

export function gradient(c: Ctx, w: number, colors: Colors) {
  const g = c.createLinearGradient(0, 0, w, 0);
  colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
  return g;
}

// Cache small falloffs. Stretching these is much cheaper than blurring each path.
const lights = new Map<string, ReturnType<typeof makeCanvas>>();
function glow(c: Ctx, color: string, x: number, y: number, rx: number, ry: number, alpha: number) {
  let image = lights.get(color);
  if (!image) {
    image = makeCanvas(128,128);
    const g = context2d(image)!;
    const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    fill.addColorStop(0, color);
    fill.addColorStop(.28, color + '82');
    fill.addColorStop(.65, color + '24');
    fill.addColorStop(1, color + '00');
    g.fillStyle = fill;
    g.fillRect(0, 0, 128, 128);
    lights.set(color, image);
  }
  c.globalAlpha = alpha;
  c.drawImage(image, x - rx, y - ry, 2 * rx, 2 * ry);
}

function dot(c: Ctx, x: number, y: number, r: number) {
  c.beginPath(); c.arc(x, y, r, 0, tau); c.fill();
}

type Scene = {
  c: Ctx; w: number; h: number; s: Spectrum; colors: Colors; ink: CanvasGradient;
  field: boolean; tile: boolean; max: boolean; low: boolean;
};

// The spatial component of the two travelling waves only changes on resize.
// Keep each view's basis separate so opening the preview never evicts the main scene.
const bases = new WeakMap<Ctx, Float64Array>();
function waveBasis(c: Ctx, steps: number, field: boolean) {
  const cached = bases.get(c);
  if (cached?.length === (steps + 1) * 5) return cached;
  const basis = new Float64Array((steps + 1) * 5);
  for (let k = 0; k <= steps; k++) {
    const t = k / steps, u = t * tau, i = k * 5;
    basis[i] = Math.sin(2.1 * u);
    basis[i + 1] = Math.cos(2.1 * u);
    basis[i + 2] = .4 * Math.sin(3.9 * u);
    basis[i + 3] = .4 * Math.cos(3.9 * u);
    basis[i + 4] = field ? .12 + (2*t - 1) ** 2 : .55 + .45 * Math.sin(Math.PI * t);
  }
  bases.set(c, basis);
  return basis;
}

function aurora({ c, w, h, s, ink, field, max, low }: Scene) {
  const steps = Math.ceil(w / 8);
  const basis = waveBasis(c, steps, field);
  const count = low ? 4 : max ? 10 : 7;
  const amp = h * (.18 + s.bass * .09 + .045 * s.pulse);
  c.strokeStyle = c.fillStyle = ink;
  for (let layer = 0; layer < 2; layer++) {
    const time = s.phase * (layer ? -.76 : .94);
    for (let j = 0; j < count; j++) {
      const d = j / count;
      const a = time + d*1.8 + layer*2, b = time*.55 + d*2.4;
      const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
      const base = h * (field ? .46 + d*.1 : .43 + d*.14);
      c.beginPath();
      for (let k = 0; k <= steps; k++) {
        const i = k*5, env = basis[i+4];
        const fold = basis[i]*ca + basis[i+1]*sa + basis[i+2]*cb - basis[i+3]*sb;
        c.lineTo(k*w/steps, field ? h - env*(base + amp*fold) : base + env*amp*fold);
      }
      c.globalAlpha = j === 0 ? .95 : .12 + .2 * (1 - d);
      c.lineWidth = j === 0 ? 1.65 : .85;
      c.stroke();
      if (!j) {
        c.globalAlpha = .12; c.lineWidth = 6; c.stroke();
        if (field) {
          c.lineTo(w, h); c.lineTo(0, h); c.closePath();
          c.globalAlpha = .07; c.fill();
        }
      }
    }
  }
}

function galaxy({ c, w, h, s, colors, field, max, low }: Scene) {
  const r = Math.min(h * .46, w * .22);
  const centers = field ? [w * .055, w * .945] : [w * .5];
  for (const x of centers) {
    c.save();
    c.translate(x, h * (field ? .76 : .5));
    c.rotate((x > w / 2 ? 1 : -1) * (.25 + .085 * Math.sin(s.phase * .38)));
    glow(c, colors[1], 0, 0, r * 2, r * .7, .44);
    for (let i = 0; i < (low ? 3 : max ? 7 : 5); i++) {
      const a = s.phase * (.82 - i * .072) + i * 2.31;
      const rx = r * (1.16 + .36 * i + .14 * s.pulse);
      const ry = r * (.35 + .072 * i + s.mid * .1);
      const color = colors[i % 4];
      c.strokeStyle = color;
      c.globalAlpha = .25 + .04 * (i % 3);
      c.lineWidth = 1;
      c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, tau); c.stroke();
      for (let j = 0; j < 5; j++) {
        c.globalAlpha = .76 - .14 * j;
        c.lineWidth = 2 - j * .3;
        c.beginPath(); c.ellipse(0, 0, rx, ry, 0, a - (j + 1) * .18, a - j * .18); c.stroke();
      }
      const px = Math.cos(a) * rx, py = Math.sin(a) * ry;
      const size = 1.4 + r * (.03 + .026 * s.high);
      glow(c, color, px, py, size*5, size*5, .85);
      c.fillStyle = '#fff'; c.globalAlpha = 1; dot(c, px, py, size);
    }
    c.restore();
  }
}

function tide({ c, w, h, s, colors, field, low, max }: Scene) {
  const steps = Math.ceil(w / 7);
  const count = low ? 2 : max ? 5 : 4;
  for (let j = 0; j < count; j++) {
    const a = s.phase * (.57 + .14 * j) + j * 1.84;
    const color = colors[[0, 3, 1, 2, 1][j]];
    const fill = c.createLinearGradient(0, h * .22, 0, h);
    fill.addColorStop(0, color + 'a0'); fill.addColorStop(1, color + '04');
    c.beginPath();
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, u = tau * t;
      const crest = Math.sin(u * 1.95 - a) + .33 * Math.cos(u * 4.2 - a * 1.4 + j);
      const env = field ? .14 + (2*t - 1) ** 2 : 1;
      const y = h - h * env * (.59 - .08 * j + crest * (.115 + .095 * s.bass));
      c.lineTo(t * w, y);
    }
    c.strokeStyle = j === count - 1 ? '#c4ffff' : color;
    c.lineWidth = 1.45; c.globalAlpha = .85; c.stroke();
    c.lineTo(w, h); c.lineTo(0, h); c.closePath();
    c.fillStyle = fill; c.globalAlpha = .82; c.fill();
  }
  for (let i = 0; i < (max ? 44 : 22); i++) {
    const p = dust[i];
    const life = (p.y + s.phase * (.07 + .043 * p.speed)) % 1;
    const x = w * p.x + Math.cos(3 * life + p.depth * tau) * h * .09;
    const y = h - life * h * (field ? .18 + (2*p.x - 1) ** 2 : 1);
    c.globalAlpha = Math.sin(life * Math.PI) * .7;
    c.strokeStyle = '#94fffb'; c.lineWidth = .9;
    c.beginPath(); c.arc(x, y, 1 + h * .035 * p.depth, 0, tau); c.stroke();
  }
}

function sunset({ c, w, h, s, colors, field, low, max, tile }: Scene) {
  const horizon = h * (field ? .84 : .65);
  const cx = w * (field ? .075 : tile ? .5 : .32);
  const r = h * (field ? .29 : .32) * (1 + .09 * s.bass);
  const sy = horizon - r * .77;
  glow(c, '#ff7750', cx, sy, r*3, r*2, .65);
  const sun = c.createLinearGradient(0, sy-r, 0, sy+r);
  sun.addColorStop(0, '#fff493'); sun.addColorStop(.45, '#ff8a41'); sun.addColorStop(1, '#f62e91');
  c.save();
  c.beginPath(); c.arc(cx, sy, r, 0, tau); c.clip();
  c.fillStyle = sun; c.globalAlpha = .96;
  c.fillRect(cx-r, sy-r, r*2, r);
  for (let i = 0; i < 6; i++) c.fillRect(cx-r, sy + r*i/6, 2*r, r * (.15 - .016*i));
  c.restore();
  for (let layer = 0; layer < 2; layer++) {
    c.beginPath();
    for (let k = 0; k <= 68; k++) {
      const t = k / 68;
      const ridge = Math.abs(Math.sin(t*17 + s.phase * .14 + layer)) * .6 + dust[k].y * .4;
      const edge = field ? (t*2-1) ** 4 : Math.abs(t*2-1);
      c.lineTo(t*w, horizon - h * ridge * edge * (.52 - layer * .22 + .1*s.mid));
    }
    c.strokeStyle = colors[layer]; c.globalAlpha = .82; c.lineWidth = 1.4; c.stroke();
    c.lineTo(w,horizon); c.lineTo(0,horizon); c.closePath();
    c.globalAlpha = .65; c.fillStyle = layer ? '#28104e' : '#55278c'; c.fill();
  }
  c.strokeStyle = colors[1]; c.lineWidth = 1;
  const lanes = max ? 22 : 14;
  c.beginPath();
  for (let k = -lanes; k <= lanes; k++) {
    c.moveTo(w * (.5 + k / (lanes * 2)), horizon);
    c.lineTo(w * (.5 + k / lanes), h);
  }
  c.globalAlpha = .44; c.stroke();
  c.fillStyle = colors[1];
  c.globalAlpha = .95; c.fillRect(0,horizon,w,1.4);
  const n = low ? 4 : 7;
  for (let i = 0; i < n; i++) {
    const z = (i + (s.phase * .82 % 1)) / n;
    c.globalAlpha = .65 * Math.sin(z * Math.PI);
    c.fillRect(0, horizon + (h-horizon)*z*z, w, 1.25);
  }
}

// Notched petals rotate around their stem and turn edge-on as they fall.
const petal = new Path2D('M0 0 C-7 -4 -6 -13 -1.8 -12 L0 -9.8 L2 -12 C7 -12 6 -3 0 0Z');
function blossom({ c, w, h, s, colors, field, max, low }: Scene) {
  for (const side of [0, 1]) {
    c.save();
    c.translate(w * side, h * (field ? .9 : .78)); c.scale(side ? -1 : 1, 1);
    const length = Math.min(h * 1.44, w * .39);
    c.rotate(.04 * Math.sin(s.phase * .74 + side));
    c.globalAlpha = .78; c.lineWidth = Math.max(1.2,h*.018); c.strokeStyle = '#d377a4';
    c.beginPath(); c.moveTo(0,0); c.quadraticCurveTo(length*.3, -h*.51, length,-h*.38);
    c.moveTo(length*.25,-h*.25); c.quadraticCurveTo(length*.33,-h*.54,length*.54,-h*.65); c.stroke();
    for (let i = 0; i < (low ? 5 : 10); i++) {
      const t = i / 10, p = dust[i + side*13];
      // Anchor each cluster to the quadratic branch, including during its sway.
      const u = i < 7 ? .34 + t : .38 + (t-.7)*2.8;
      const v = 1-u;
      const x = length * (i < 7 ? .6*v*u + u*u : .25*v*v + .66*v*u + .54*u*u);
      const y = -h * (i < 7 ? 1.02*v*u + .38*u*u : .25*v*v + 1.08*v*u + .65*u*u);
      const scale = h * (.003 + .006 * p.y) + .12;
      const offset = h * .058 * (i%2 ? 1 : -1);
      c.beginPath(); c.moveTo(x,y); c.lineTo(x+h*.024,y+offset); c.stroke();
      c.save(); c.translate(x+h*.024,y+offset); c.rotate(t + .12 * Math.sin(s.phase+i)); c.scale(scale,scale);
      c.globalAlpha = .84; c.fillStyle = colors[i % 4];
      for (let n = 0; n < 5; n++) { c.rotate(tau/5); c.fill(petal); }
      c.fillStyle = '#ffde7e'; dot(c,0,0,2.6); c.restore();
    }
    c.restore();
  }
  for (let i = 0; i < (low ? 9 : max ? 46 : 26); i++) {
    const p = dust[i];
    const life = (p.y + s.phase * (.035 + p.speed * .06)) % 1;
    const a = s.phase * (.48 + p.depth * .56) + i;
    const scale = h * (.002 + .005 * p.speed) * (1 + .28*s.mid) + .16;
    const x = p.x*w + Math.sin(a)*h*.18;
    c.save(); c.translate(x, life*h);
    c.rotate(a); c.scale(scale*(.24 + .76*Math.abs(Math.cos(a*.74))),scale);
    c.globalAlpha = Math.sin(life*Math.PI)*.92;
    c.fillStyle = colors[i%4]; c.fill(petal); c.restore();
  }
}

function neon({ c, w, h, s, colors, ink, field, max, low }: Scene) {
  const pitch = Math.max(3, w / (max ? 104 : low ? 38 : 72));
  const n = Math.ceil(w/pitch);
  const base = h * (field ? .99 : .76);
  c.fillStyle = ink;
  for (let i = 0; i < n; i++) {
    const t = i/n, x = t*w;
    const band = s.bands[Math.floor(Math.abs(2*t-1)*44)];
    const wave = .5 + .5 * Math.sin(t*24 + s.phase*1.68 + dust[i].x*2);
    const edge = field ? .07 + .93 * (2*t-1) ** 2 : .93;
    const height = h * edge * (.08 + wave * .205 + .19 * dust[i].speed + .32 * band + .1 * s.bass);
    c.globalAlpha = .8; c.fillRect(x, base-height, pitch*.68, height);
    c.globalAlpha = .98; c.fillRect(x, base-height-3, pitch*.68, 1.5);
    if (!field) { c.globalAlpha = .2; c.fillRect(x,base+2,pitch*.68,height*.32); }
  }
  c.strokeStyle = colors[2]; c.lineWidth = 1.6; c.globalAlpha = .95;
  c.beginPath();
  for (let i = 0; i <= n; i++) {
    const t = i/n, edge = field ? .14 + (2*t-1)**2 : 1;
    c.lineTo(t*w, base-h*edge*(.2+.08*Math.sin(t*26-s.phase*1.7)+.09*s.pulse));
  }
  c.stroke();
}

const render = { aurora, galaxy, tide, sunset, blossom, neon };

// Keep movement visible beside long conversations. Stay close to the edges
// and ease each particle out before wrapping its position.
function edges(c: Ctx, w: number, h: number, s: Spectrum, theme: Theme, max: boolean) {
  const palette = themes[theme].colors;
  const reach = Math.min(w * .085, max ? 110 : 68);
  const count = max ? 52 : 30;
  for (let i = 0; i < count; i++) {
    const p = dust[i];
    const life = (p.y + s.phase * (.027 + .047*p.speed)) % 1;
    const a = p.depth * tau + s.phase * .8;
    const inward = 5 + reach * (.54 + .4 * Math.sin(a)) * p.x;
    const right = i % 2;
    const x = right ? w - inward : inward;
    const down = theme === 'blossom' || theme === 'galaxy';
    const y = 44 + (h-44) * (down ? life : 1-life);
    const alpha = Math.sin(life*Math.PI) * (.16 + .45*p.depth);
    const color = palette[i%4];
    c.strokeStyle = c.fillStyle = color;
    c.globalAlpha = alpha;
    if (theme === 'blossom') {
      c.save(); c.translate(x,y); c.rotate(a);
      const scale = .4 + p.speed*.5;
      c.scale(scale*Math.cos(a*.72),scale); c.fill(petal); c.restore();
    } else if (theme === 'tide') {
      const r = 2 + 4*p.depth;
      c.lineWidth = 1; c.beginPath(); c.arc(x,y,r,0,tau); c.stroke();
      dot(c,x-r*.32,y-r*.4,r*.22);
    } else if (theme === 'neon') {
      const length = 2 + s.bands[i%48]*reach*.55;
      c.fillRect(right ? w-length : 0, y, length, 2);
      c.fillRect(right ? w-length-4 : length+2,y,2,2);
    } else if (theme === 'galaxy' && i%3 === 0) {
      const tail = 18 + p.speed*32;
      const dx = right ? 1 : -1;
      const tx = right ? w - reach*life : reach*life;
      const trail = c.createLinearGradient(tx,y,tx,y-tail);
      trail.addColorStop(0,'#fff'); trail.addColorStop(1,color+'00');
      c.strokeStyle = trail; c.lineWidth = 1.3;
      c.beginPath(); c.moveTo(tx,y); c.lineTo(tx+dx*tail*reach/h,y-tail); c.stroke();
      dot(c,tx,y,1.8);
    } else {
      const radius = .8 + 1.4*p.depth;
      dot(c,x,y,radius);
      glow(c,color,x,y,radius*6,radius*6,alpha*.66);
    }
  }
}

// Use the same art for the selector, welcome screen and window edges.
export function drawScene(c: Ctx, w: number, height: number, s: Spectrum, theme: Theme, level: MusicLevel, view: View) {
  const field = view === 'field', tile = view === 'tile';
  const low = !tile && (level === 'low' || s.reduced);
  const max = !tile && !low && level === 'max';
  const colors = themes[theme].colors;
  const ink = gradient(c,w,colors);
  const h = field ? Math.min(height * .26, w * .19, 230) * (low ? .39 : max ? 1 : .72) : height;
  const power = .45 + s.bass * .32 + s.mid * .17 + s.high * .06;
  c.save();
  if (field) {
    const size = Math.min(w*.33, height*.61);
    for (const side of [0,1]) {
      glow(c, colors[side*3], side*w, height*.97, size, size*.97, .46 * power);
      glow(c, colors[1+side], side*w, 0, size*.87, size*.66, .32 * power);
      if (!low) glow(c, colors[side*3], side*w, height*(.52 + .25*Math.sin(s.phase*.49+side*3)),
        88+58*s.mid, height*.46, power*.27);
    }
    c.globalAlpha = .75; c.fillStyle = ink;
    c.fillRect(0,43,w,1.4); c.fillRect(0,height-1.5,w,1.5);
    glow(c,colors[2],w*(.5+.39*Math.sin(s.phase*.52)),44,w*.17,14+s.pulse*9,.55*power);
    if (!low) edges(c,w,height,s,theme,max);
    c.translate(0,height-h);
  } else {
    for (let i = 0; i < 3; i++) glow(c,colors[i === 2 ? 3 : i],w*(.19+.31*i+.07*Math.sin(s.phase*.6+i)),h*.51,
      w*.38, h*.8, (.19+.18*power)*(i===1 ? .8 : 1));
  }
  c.fillStyle = ink;
  for (let i = 0; i < (tile ? 20 : low ? 26 : max ? 150 : 88); i++) {
    const p = dust[i];
    const life = (p.y + s.phase * (.019 + p.speed * .043)) % 1;
    const y = field ? h - height * p.edge * life : h * (1-life);
    const x = w * p.x + Math.sin(i+s.phase*.47) * h*.085;
    const r = .45 + p.size * (tile ? .72 : 1.3 + s.high*.6);
    c.globalAlpha = Math.sin(life * Math.PI) * (.42 + p.speed * .48);
    c.fillRect(x-r/2, y-r/2, r, r);
    if (theme === 'galaxy' && i % 7 === 0) {
      c.fillRect(x-3*r,y-.45,6*r,.9); c.fillRect(x-.45,y-4*r,.9,8*r);
    }
  }
  render[theme]({c,w,h,s,colors,ink,field,tile,max,low});
  if (view === 'hero') {
    const r = Math.min(h*.22, w*.088);
    c.translate(w/2,h/2);
    glow(c, colors[1], 0, 0, r*2.2,r*2.2,.42);
    c.fillStyle = '#13131fee'; c.globalAlpha = 1; dot(c,0,0,r);
    const ring = c.createLinearGradient(-r,0,r,0);
    ring.addColorStop(0,colors[0]); ring.addColorStop(1,colors[2]);
    c.strokeStyle = ring; c.lineWidth = 1.6; c.stroke();
    c.beginPath();
    for (let i = 0; i < 72; i++) {
      const a = tau * i / 72 + s.phase*.11;
      const d = 1.19 + .36*s.bands[Math.floor(i*48/72)] + .06*Math.cos(a*6-s.phase);
      const x = r*Math.cos(a), y = r*Math.sin(a);
      c.moveTo(x*1.11,y*1.11); c.lineTo(x*d,y*d);
    }
    c.globalAlpha = .88; c.lineWidth = 1.25; c.stroke();
  }
  c.restore();
}
