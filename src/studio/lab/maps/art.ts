import { ctx2, make } from '../../canvas';
import {
  atlasCols,
  atlasRows,
  terrainBase,
  propBase,
  unit,
  ground,
  props,
  slots,
  tileIndex,
  type Slot,
  type Layout,
  type Theme,
  type ArtStyle,
  type Light,
  type Genre,
} from '../mapLayout';
import { random } from '../terrain';
import { drawProp } from './propArt';
import { landmark, palette, surface } from './illustration';
import { horizon, lighting, spriteSize } from '../mapProjection';
import { paintedFloor, paintedProps, paintedTile, hasScenery, sourceSprite, type PaintKit } from '../mapPainting';

import { vectorImage } from '../mapVector';
import type { Prop } from '../mapLayout';
function spriteCanvas(img: { w: number; h: number; data: Uint8ClampedArray }) {
  const c = make(img.w, img.h);
  ctx2(c).putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0);
  return c;
}
export function mapSprite(m: Layout, role: Prop | 'hero') {
  const src = kit && sourceSprite(kit, m, role);
  return src ? spriteCanvas(src) : undefined;
}
let kit: PaintKit | undefined;
let pending: Promise<void> | undefined;
export function loadArt() {
  const read = async (name: string) => {
    const img = new Image();
    img.src = './map-art/' + name + '.png';
    await img.decode();
    const w = img.naturalWidth,
      h = img.naturalHeight;
    const g = ctx2(make(w, h));
    g.drawImage(img, 0, 0);
    return { w, h, data: g.getImageData(0, 0, w, h).data };
  };
  return (pending ??= Promise.all(['earth', 'garden', 'village', 'items'].map(read))
    .then(([earth, garden, village, items]) => {
      kit = { earth, garden, village, items };
    })
    .catch((error) => {
      pending = undefined;
      throw error;
    }));
}

export type Sample = { name: string; image: HTMLCanvasElement };
export type Skins = Partial<Record<Slot, Sample>>;
export const colors: Record<Theme, string[]> = {
  harvest: [
    '#a1c668',
    '#73934d',
    '#d6ed72',
    '#30845b',
    '#f6d099',
    '#96523b',
    '#3984a6',
    '#75d5d3',
    '#66584f',
    '#ab9366',
    '#d75333',
  ],
  neon: [
    '#252752',
    '#3c3272',
    '#8ffaec',
    '#15758c',
    '#515084',
    '#2b244d',
    '#22457b',
    '#42deff',
    '#1d1b38',
    '#393668',
    '#ff5284',
  ],
  lagoon: [
    '#9cc974',
    '#569461',
    '#ffed8d',
    '#209875',
    '#ffd698',
    '#9c6543',
    '#2595af',
    '#72e5cd',
    '#476578',
    '#90a3ac',
    '#d85651',
  ],
  steel: [
    '#818f94',
    '#576f77',
    '#b2e1cd',
    '#2b7372',
    '#4c556d',
    '#5b6178',
    '#365c92',
    '#76baca',
    '#252e47',
    '#596681',
    '#db5946',
  ],
  grove: [
    '#7fb26b',
    '#477f59',
    '#b5d973',
    '#246859',
    '#eecd89',
    '#a6734c',
    '#408eb0',
    '#64c5ce',
    '#4a5967',
    '#92a294',
    '#ca5741',
  ],
  autumn: [
    '#c9a85f',
    '#907049',
    '#f4b849',
    '#954438',
    '#f7d190',
    '#b57553',
    '#467c92',
    '#6cb1a6',
    '#5b4e54',
    '#b39574',
    '#c53d36',
  ],
  dunes: [
    '#d9a55e',
    '#af7746',
    '#99b457',
    '#3b7660',
    '#f4d38b',
    '#b3754d',
    '#178fa4',
    '#60c9c3',
    '#965449',
    '#c37853',
    '#278488',
  ],
  frost: [
    '#c4e1ee',
    '#83b6d4',
    '#7fbec8',
    '#386783',
    '#e8eafa',
    '#928baa',
    '#4168a2',
    '#67b6dc',
    '#50618a',
    '#7d9bb3',
    '#a34558',
  ],
  twilight: [
    '#645a97',
    '#444278',
    '#dd89cb',
    '#804589',
    '#d2a1ad',
    '#814977',
    '#283e82',
    '#5d91c4',
    '#322b57',
    '#696795',
    '#398e9d',
  ],
  volcano: [
    '#725359',
    '#493642',
    '#da7952',
    '#813344',
    '#bc855a',
    '#74433f',
    '#d43c25',
    '#ff9a3c',
    '#372c42',
    '#644658',
    '#b83f46',
  ],
};
export function stamp(g: CanvasRenderingContext2D, atlas: HTMLCanvasElement, id: number, x: number, y: number) {
  if (id >= 0)
    g.drawImage(atlas, (id % atlasCols) * unit, Math.floor(id / atlasCols) * unit, unit, unit, x, y, unit, unit);
}
export function extract(atlas: CanvasImageSource, id: number) {
  const c = make(unit, unit);
  ctx2(c).drawImage(atlas, (id % atlasCols) * unit, Math.floor(id / atlasCols) * unit, unit, unit, 0, 0, unit, unit);
  return c;
}
export function sampleIndex(key: Slot) {
  const i = slots.indexOf(key);
  return i < ground.length ? i : i - ground.length + 128;
}
export function makeAtlas(
  theme: Theme,
  skins: Skins,
  side: boolean,
  style: ArtStyle = 'pixel',
  time: Light = 'day',
  genre?: Genre,
  design?: Layout['design'],
) {
  const atlas = make(atlasCols * unit, atlasRows * unit),
    g = ctx2(atlas);
  g.imageSmoothingEnabled = false;
  const basePalette = colors[theme].slice();
  if (design) [0, 1, 3, 6, 4, 10].forEach((slot, i) => (basePalette[slot] = design.palette[i]));
  const p = palette(basePalette, style, time);
  const [base, dark, light, leaf, dust, wood, water, wave, stone, rock, roof] = p;
  const ink = '#242639',
    sun = '#ffefa1',
    white = '#fff8db';
  const rect = (x: number, y: number, w: number, h: number, c: string) => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  };
  const oval = (x: number, y: number, w: number, h: number, c: string) => {
    for (let i = -h; i <= h; i++) {
      const n = Math.round(w * Math.sqrt(1 - (i / h) ** 2));
      rect(x - n, y + i, 2 * n + 1, 1, c);
    }
  };
  const diamond = (x: number, y: number, w: number, h: number, c: string) => {
    for (let i = -h; i <= h; i++) {
      const n = Math.round(w * (1 - Math.abs(i) / h));
      rect(x - n, y + i, 2 * n + 1, 1, c);
    }
  };
  function tile(id: number, key: Slot, draw: () => void) {
    g.save();
    g.translate((id % atlasCols) * unit, Math.floor(id / atlasCols) * unit);
    g.beginPath();
    g.rect(0, 0, unit, unit);
    g.clip();
    const skin = skins[key];
    if (skin) g.drawImage(skin.image, 0, 0, unit, unit);
    else draw();
    g.restore();
  }
  for (let row = 0; row < 24; row++)
    ground.forEach((key, t) => {
      const mask = row < 16 ? row : 0;
      const variant = row < 16 ? 0 : row - 16;
      tile(row < 16 ? mask * 8 + t : terrainBase + variant * 8 + t, key, () => {
        if (style !== 'pixel')
          return surface(g, p, style, t, mask, variant, side, genre === 'valley' && theme !== 'volcano');
        const r = random(81227 + t * 457 + mask * 779 + variant * 391);
        const background = side && t === 0 ? '#89c4df' : [base, stone, water, dust, '#e7c884', wood, dark, wood][t];
        rect(0, 0, 24, 24, background);
        const edges = (s: number, c: string) => {
          if (mask & 1) rect(0, 0, 24, s, c);
          if (mask & 2) rect(24 - s, 0, s, 24, c);
          if (mask & 4) rect(0, 24 - s, 24, s, c);
          if (mask & 8) rect(0, 0, s, 24, c);
        };
        if (t === 0 && side) {
          rect(
            0,
            0,
            24,
            24,
            theme === 'neon' || theme === 'twilight' ? '#544087' : theme === 'volcano' ? '#cc6553' : '#8bcde1',
          );
        } else if ((theme === 'neon' || theme === 'steel') && [0, 1, 3, 7].includes(t)) {
          rect(1, 1, 22, 22, t === 1 ? rock : t === 7 ? dark : background);
          if (t !== 3) {
            rect(0, 0, 24, 1, ink);
            rect(0, 0, 1, 24, ink);
            rect(1, 1, 22, 1, '#ffffff30');
            rect(3, 3, 2, 2, stone);
            rect(19, 19, 2, 2, stone);
          }
          if (t === 1) {
            rect(3, 7, 18, 10, stone);
            for (let y = 8; y < 17; y += 3) rect(5, y, 14, 1, ink);
          }
          edges(2, theme === 'neon' ? (t === 1 ? roof : wave) : t === 3 ? '#f6d68e' : '#202b4338');
        } else if (t === 1) {
          for (let y = 0; y < 24; y += 8)
            for (let x = y === 8 ? -6 : 0; x < 24; x += 12) {
              rect(x, y, 11, 6, rock);
              rect(x + 1, y, 9, 1, '#ffffff33');
              rect(x, y + 5, 11, 2, '#0f162632');
              rect(x + 1 + Math.floor(r() * 6), y + 2, 3, 1, '#1018282a');
            }
          edges(2, '#151b303d');
          if (mask & 1) {
            rect(0, 0, 24, side ? 5 : 2, side ? dark : rock);
            rect(0, 0, 24, side ? 3 : 1, side ? light : '#ffffff48');
          }
        } else if (t === 5) {
          const vertical = (mask & 10) === 10;
          if (vertical) {
            g.translate(24, 0);
            g.rotate(Math.PI / 2);
          }
          rect(0, 0, 24, 24, ink);
          for (let x = 0; x < 24; x += 6) {
            rect(x, 1, 5, 22, wood);
            rect(x, 1, 2, 22, dust);
            rect(x + 3, 4, 1, 1, ink);
            rect(x + 3, 19, 1, 1, ink);
          }
          for (const y of [1, 20]) rect(0, y, 24, 2, '#523c42');
        } else if (t === 2) {
          edges(4, wave);
          edges(2, '#fff2caad');
          for (let i = 0; i < 4; i++) {
            const x = 3 + Math.floor(r() * 14),
              y = 4 + Math.floor(r() * 16);
            rect(x, y, 4, 1, wave);
            rect(x - 2, y + 1, 2, 1, wave);
          }
        } else {
          if (t === 3 || t === 4) {
            edges(2, wood);
            edges(1, '#f6d484');
          }
          const tufts = t === 6 ? 12 : t === 0 ? 3 : 0;
          for (let i = 0; i < tufts; i++) {
            const x = Math.floor(r() * 22),
              y = 2 + Math.floor(r() * 22);
            rect(x, y - 1, 1, 2, t === 6 ? base : dark);
            rect(x + 2, y - 2, 1, 3, light);
          }
          for (let i = 0; i < 6; i++)
            rect(
              Math.floor(r() * 23),
              Math.floor(r() * 24),
              1 + Math.floor(r() * 3),
              1,
              i % 2 ? '#ffffff32' : '#422e3e2b',
            );
          if (t === 6 && mask % 3 === 0) {
            rect(8, 7, 3, 2, '#ffd697');
            rect(17, 16, 2, 2, '#ffe5c5');
          }
        }
      });
    });
  function sprite(i: number, id: number, variant: number) {
    const key = props[i];
    if (key === 'empty') return;
    const custom = design?.assets.find((a) => a.role === key);
    if (custom && !skins[key]) {
      const image = spriteCanvas(vectorImage(custom));
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(image, (id % atlasCols) * unit, Math.floor(id / atlasCols) * unit, unit, unit);
      g.imageSmoothingEnabled = false;
      return;
    }
    if (style === 'storybook' && kit && !skins[key]) {
      const pixels = paintedTile(kit, key, variant, genre, theme, time);
      if (pixels) {
        g.putImageData(new ImageData(pixels, unit, unit), (id % atlasCols) * unit, Math.floor(id / atlasCols) * unit);
        return;
      }
    }
    tile(id, key, () => {
      if (i <= 3 && style !== 'pixel') return landmark(g, p, style, key, variant);
      if (i <= 3 && variant % 2) {
        g.translate(24, 0);
        g.scale(-1, 1);
      }
      oval(12, 20, 10, 3, '#14233954');
      if (i >= 10) drawProp(g, key, p);
      else if (i === 1) {
        rect(10, 11, 5, 11, ink);
        rect(11, 11, 2, 10, wood);
        for (const [x, y, s] of [
          [12, 10, 9],
          [6, 12, 5],
          [17, 12, 5],
          [12, 7, 6],
        ]) {
          oval(x, y, s, 6, '#1f4143');
          oval(x, y - 1, s, 5, leaf);
          oval(x - 1, y - 3, s - 1, 3, light);
        }
        rect(4, 8, 3, 2, '#ffffff55');
        rect(11, 2, 4, 1, sun);
      } else if (i === 2) {
        oval(11, 15, 9, 6, ink);
        oval(11, 13, 8, 6, stone);
        oval(9, 10, 6, 4, rock);
        rect(6, 7, 6, 2, '#ffffff69');
        rect(16, 15, 5, 4, rock);
      } else if (i === 3) {
        rect(3, 8, 18, 14, ink);
        rect(4, 10, 16, 10, '#ffe1a4');
        rect(5, 13, 4, 4, wood);
        rect(6, 13, 2, 3, sun);
        rect(12, 12, 6, 9, wood);
        rect(13, 14, 4, 7, ink);
        rect(16, 16, 1, 1, sun);
        rect(15, 2, 4, 7, ink);
        rect(15, 2, 3, 6, stone);
        for (let y = 0; y < 10; y++) {
          rect(9 - y, 1 + y, 6 + 2 * y, 2, ink);
          rect(10 - y, 1 + y, 4 + 2 * y, 1, roof);
          rect(10 - y, 1 + y, 2, 1, '#ffb46d');
        }
        rect(2, 10, 20, 1, '#ffb46d');
      } else if (i === 4 || i === 5) {
        const color = i === 4 ? '#48efdd' : '#ffc743';
        oval(12, 18, 10, 4, ink);
        oval(12, 17, 9, 3, color);
        oval(12, 17, 6, 2, stone);
        rect(8, 1, 3, 17, ink);
        rect(9, 2, 1, 15, white);
        for (let y = 0; y < 9; y++) rect(11, 2 + y, 10 - Math.abs(y - 4), 1, color);
        rect(11, 2, 6, 1, white);
        rect(14, 5, 2, 3, ink);
      } else if (i === 6 || i === 8) {
        const color = i === 6 ? '#fd6770' : '#56d0da';
        oval(12, 14, 9, 7, ink);
        oval(12, 13, 8, 6, color);
        if (i === 6) {
          diamond(6, 7, 2, 4, ink);
          diamond(18, 7, 2, 4, ink);
        } else {
          rect(2, 8, 20, 3, ink);
          rect(6, 4, 12, 5, dust);
          rect(4, 8, 16, 2, wood);
        }
        for (const x of [8, 15]) {
          rect(x, 12, 2, 4, ink);
          rect(x, 12, 1, 1, white);
        }
        rect(10, 17, 4, 1, ink);
      } else if (i === 7) {
        rect(3, 8, 18, 13, ink);
        rect(4, 9, 16, 10, roof);
        rect(4, 10, 16, 3, '#f69749');
        rect(3, 13, 18, 2, ink);
        for (const x of [5, 17]) rect(x, 9, 2, 10, sun);
        rect(10, 13, 4, 4, '#ffce46');
      } else {
        diamond(12, 11, 7, 10, ink);
        diamond(12, 10, 6, 9, '#a269f0');
        diamond(11, 8, 4, 6, '#f697ff');
        diamond(10, 7, 2, 3, white);
      }
    });
    // Re-ink pack sprites without altering any imported sample pixels.
    if (i > 3 && i !== 4 && i !== 5 && !skins[key] && (style === 'ink' || style === 'synth')) {
      const x = (id % atlasCols) * unit,
        y = Math.floor(id / atlasCols) * unit;
      const image = g.getImageData(x, y, unit, unit),
        data = image.data;
      for (let j = 0; j < data.length; j += 4) {
        if (!data[j + 3]) continue;
        const brightness = (data[j] * 0.3 + data[j + 1] * 0.58 + data[j + 2] * 0.12) / 255;
        const c =
          style === 'ink'
            ? [53 + 204 * brightness, 29 + 204 * brightness, 22 + 158 * brightness]
            : brightness < 0.41
              ? [28, 18, 60]
              : data[j] > data[j + 2]
                ? [255, 103 * brightness, 182]
                : [85, 248 * brightness, 255];
        data[j] = c[0];
        data[j + 1] = c[1];
        data[j + 2] = c[2];
      }
      g.putImageData(image, x, y);
    }
  }
  props.forEach((_, i) => sprite(i, 127 + i, 0));
  for (let i = 0; i < 24; i++) sprite(1 + Math.floor(i / 8), propBase + i, i % 8);
  return atlas;
}
let skyCache: { key: string; image: HTMLCanvasElement } | undefined;
export function skyImage(m: Layout) {
  const key = [m.cols, m.rows, m.seed, m.theme, m.style, m.light].join('-');
  if (skyCache?.key === key) return skyCache.image;
  const { w, h, data } = horizon(m);
  const image = make(w, h);
  ctx2(image).putImageData(new ImageData(data, w, h), 0, 0);
  skyCache = { key, image };
  return image;
}
export function drawMap(
  g: CanvasRenderingContext2D,
  m: Layout,
  atlas: HTMLCanvasElement,
  showObjects = true,
  skins: Skins = {},
  illuminate = true,
  surface = terrainCanvas(m, skins, atlas, false),
) {
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  g.imageSmoothingEnabled = false;
  const sky = m.projection === 'side' && !skins.ground;
  if (sky) g.drawImage(skyImage(m), 0, 0);
  for (let i = 0; i < m.terrain.length; i++) {
    const x = (i % m.cols) * unit,
      y = Math.floor(i / m.cols) * unit;
    if (!sky || m.terrain[i]) stamp(g, atlas, tileIndex(m, i, 'terrain'), x, y);
  }
  if (surface) g.drawImage(surface, 0, 0, m.cols * unit, m.rows * unit);
  const painted = showObjects && objectCanvas(m, skins, atlas, false);
  if (painted) g.drawImage(painted, 0, 0);
  else if (showObjects) {
    for (let i = 0; i < m.objects.length; i++) {
      const id = tileIndex(m, i, 'objects');
      if (id < 0) continue;
      const size = spriteSize(m, skins, id);
      const x = (i % m.cols) * unit + Math.round((unit - size) / 2);
      const y = Math.floor(i / m.cols) * unit + unit - size;
      g.imageSmoothingEnabled = size !== unit;
      g.drawImage(atlas, (id % atlasCols) * unit, Math.floor(id / atlasCols) * unit, unit, unit, x, y, size, size);
    }
    g.imageSmoothingEnabled = false;
  }
  if (illuminate) drawLighting(g, lightCanvas(m, skins, false, showObjects));
}
export function terrainCanvas(
  m: Layout,
  skins: Skins,
  atlas: HTMLCanvasElement,
  projected: boolean,
  drawBridges = true,
  scale = 1,
) {
  if (!m.landscape || m.style !== 'storybook' || m.projection === 'side') return;
  const pixels = ctx2(atlas).getImageData(0, 0, atlas.width, atlas.height).data;
  const surface = paintedFloor(m, skins, pixels, projected, kit, drawBridges, scale);
  if (!surface) return;
  const c = make(surface.w, surface.h);
  ctx2(c).putImageData(new ImageData(surface.data, surface.w, surface.h), 0, 0);
  return c;
}
export function objectCanvas(m: Layout, skins: Skins, atlas: HTMLCanvasElement, projected: boolean, scale = 1) {
  if (!hasScenery(m)) return;
  const pixels = ctx2(atlas).getImageData(0, 0, atlas.width, atlas.height).data;
  const layer = paintedProps(m, skins, pixels, projected, kit, scale);
  if (!layer) return;
  const c = make(layer.w, layer.h);
  ctx2(c).putImageData(new ImageData(layer.data, layer.w, layer.h), 0, 0);
  return c;
}
export function lightCanvas(m: Layout, skins: Skins, projected: boolean, showObjects: boolean) {
  const field = lighting(m, skins, projected, showObjects);
  if (!field) return;
  const c = make(field.w, field.h);
  ctx2(c).putImageData(new ImageData(field.data, field.w, field.h), 0, 0);
  return c;
}
export function drawLighting(g: CanvasRenderingContext2D, c?: HTMLCanvasElement) {
  if (!c) return;
  g.save();
  g.globalCompositeOperation = 'source-atop';
  g.drawImage(c, 0, 0);
  g.restore();
}
export function png(c: HTMLCanvasElement) {
  return new Promise<Uint8Array>((resolve, reject) =>
    c.toBlob((b) => {
      if (!b) return reject(Error('PNG'));
      b.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
    }, 'image/png'),
  );
}
export async function bitmap(bytes: Uint8Array) {
  const img = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
  const c = make(img.width, img.height);
  ctx2(c).drawImage(img, 0, 0);
  img.close();
  return c;
}
