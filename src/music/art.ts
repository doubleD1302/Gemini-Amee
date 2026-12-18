import type { Spectrum } from './audio';

export const themes = {
  aurora: { name: 'Cực quang', colors: ['#6ed6ff', '#61fbc1', '#a6ffdc', '#938aff'] },
  galaxy: { name: 'Ngân hà', colors: ['#868aff', '#ceb3ff', '#ffc79a', '#ff816d'] },
  tide: { name: 'Thủy triều', colors: ['#549bff', '#65eaff', '#affff4', '#22b3cc'] },
  sunset: { name: 'Hoàng hôn', colors: ['#ff7961', '#ffb46c', '#ffe7a5', '#eb607b'] },
  blossom: { name: 'Hoa đào', colors: ['#eb79a4', '#ffb1ca', '#fff0d6', '#d292d9'] },
  neon: { name: 'Phố neon', colors: ['#24e7fc', '#89befc', '#dd8aff', '#ff4a8c'] },
  forest: { name: 'Đom đóm', colors: ['#1ccba6', '#bafb72', '#fff7a7', '#41efa6'] },
  snow: { name: 'Tuyết rơi', colors: ['#889eff', '#bde6ff', '#fff5cf', '#d9c5ff'] },
  reef: { name: 'Biển sâu', colors: ['#5f9bff', '#7affef', '#f2ceff', '#cd7bff'] },
  desert: { name: 'Sa mạc', colors: ['#e26b47', '#ffd188', '#fff0c5', '#f09379'] },
  dawn: { name: 'Bình minh', colors: ['#ff81a4', '#ffd39b', '#fff5ce', '#75dafe'] },
  circuit: { name: 'Mạch điện', colors: ['#32e8a1', '#54ffdf', '#dbff80', '#04c1ff'] },
  lantern: { name: 'Đèn trời', colors: ['#ff606c', '#ffc06b', '#fff2aa', '#f76c96'] },
  bamboo: { name: 'Trăng tre', colors: ['#43dbb4', '#9effd9', '#e1ffdd', '#6cc4ce'] },
  meteor: { name: 'Sao băng', colors: ['#587dfa', '#86ceff', '#f9f5ff', '#ff99de'] },
  crystal: { name: 'Pha lê', colors: ['#8b7aff', '#deb0ff', '#fcf5ff', '#4df4ff'] },
  mill: { name: 'Cối xay', colors: ['#63deef', '#fff09a', '#fffce2', '#ff8a72'] },
  racer: { name: 'Đường đua', colors: ['#ff419d', '#ff96de', '#fff4bc', '#50e8ff'] },
  mushroom: { name: 'Rừng nấm', colors: ['#18d9cf', '#7cffe5', '#fff6cb', '#ff76bc'] },
  fireworks: { name: 'Pháo hoa', colors: ['#ff5f99', '#ffc3a0', '#fff5c1', '#91beff'] },
} as const;
export type Theme = keyof typeof themes;
export const themeIds = Object.keys(themes) as Theme[];
export type MusicLevel = 'low' | 'high' | 'max';
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export function context2d(canvas: HTMLCanvasElement | OffscreenCanvas) {
  return canvas.getContext('2d') as Ctx | null;
}
export function makeCanvas(width: number, height: number) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export const tau = 2 * Math.PI;
export const noise = (i: number) => (Math.sin(i * 23.743 + 2.13) * 7317.13 % 1 + 1) % 1;
export const dust = Array.from({ length: 320 }, (_, i) => ({
  x: noise(i + 1), y: noise(i + 373), z: noise(i + 732), speed: noise(i + 1069),
}));

export type Scene = {
  c: Ctx; w: number; h: number; horizon: number; unit: number; theme: Theme;
  s: Spectrum; pan: number; tile: boolean; max: boolean; low: boolean;
};

export function gradient(c: Ctx, w: number, colors: readonly string[]) {
  return stops(c.createLinearGradient(0, 0, w, 0), colors);
}
export function vertical(c: Ctx, top: number, bottom: number, ...colors: string[]) {
  return stops(c.createLinearGradient(0, top, 0, bottom), colors);
}
function stops(g: CanvasGradient, colors: readonly string[]) {
  colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
  return g;
}

export function disc(c: Ctx, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fill();
}

// Cache each falloff once. In particular avoid shadowBlur on moving paths.
const lights = new Map<string, ReturnType<typeof makeCanvas>>();
export function glow(c: Ctx, color: string, x: number, y: number, rx: number, ry: number, alpha: number) {
  let image = lights.get(color);
  if (!image) {
    image = makeCanvas(192, 192);
    const g = context2d(image)!;
    const fill = g.createRadialGradient(96, 96, 0, 96, 96, 96);
    fill.addColorStop(0, color);
    fill.addColorStop(.22, color + '83');
    fill.addColorStop(.58, color + '24');
    fill.addColorStop(1, color + '00');
    g.fillStyle = fill;
    g.fillRect(0, 0, 192, 192);
    lights.set(color, image);
  }
  const opacity = c.globalAlpha;
  c.globalAlpha = Math.min(1,alpha*opacity);
  c.drawImage(image, x-rx, y-ry, 2*rx, 2*ry);
  c.globalAlpha = opacity;
}

// Keep only the current theme's scenery for each live canvas. The sky,
// silhouettes and foreground move at different speeds with the camera.
type Layers = { key: string; images: Map<string, ReturnType<typeof makeCanvas>> };
const layers = new WeakMap<Ctx, Layers>();
export function layer(scene: Scene, name: string, draw: (sc: Scene) => void, depth = 0) {
  const { c, w, h, theme, pan } = scene;
  const key = [theme, w, h, c.canvas.width].join('/');
  let cache = layers.get(c);
  if (cache?.key !== key) {
    cache = { key, images: new Map() };
    layers.set(c, cache);
  }
  let image = cache.images.get(name);
  const pad = depth ? Math.ceil(w * .035 * depth) : 0;
  if (!image) {
    const scale = c.canvas.width / w;
    image = makeCanvas(Math.ceil((w + 2*pad)*scale), Math.ceil(h*scale));
    const g = context2d(image)!;
    g.setTransform(image.width / (w + 2*pad), 0, 0, image.height/h, 0, 0);
    g.translate(pad, 0);
    draw({ ...scene, c: g });
    cache.images.set(name, image);
  }
  c.drawImage(image, -pad * (1 + pan), 0, w + pad*2, h);
}
