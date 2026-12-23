import { random } from '../terrain';
import type { ArtStyle, Light, Prop } from '../mapLayout';

type Pen = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;
export function mix(a: string, b: string, t: number) {
  const channel = (i: number) => parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t;
  return '#' + [1, 3, 5].map((i) => Math.round(channel(i)).toString(16).padStart(2, '0')).join('');
}
const paper = [
  '#eddaa6',
  '#c2ad7d',
  '#ffeec3',
  '#605742',
  '#fff3c9',
  '#9e6749',
  '#77979a',
  '#bad1bf',
  '#564337',
  '#af936a',
  '#a5452a',
];
const electric = [
  '#17172f',
  '#272052',
  '#adf7d5',
  '#1ea699',
  '#46336a',
  '#ae4479',
  '#0c3254',
  '#4cffff',
  '#120f24',
  '#49347d',
  '#ff468e',
];

export function palette(source: string[], style: ArtStyle, light: Light) {
  return source.map((c, i) => {
    if (style === 'ink') c = mix(paper[i], c, 0.14);
    if (style === 'synth') c = mix(electric[i], c, i === 2 || i === 7 || i === 10 ? 0.28 : 0.12);
    if (light === 'sunset') return mix(c, [1, 3, 5, 6, 8].includes(i) ? '#77375b' : '#ffa253', 0.38);
    if (light === 'moon') return mix(c, [2, 7, 10].includes(i) ? '#7ebfff' : '#132150', 0.58);
    return c;
  });
}
function brushes(g: Pen) {
  function line(c: string, w: number, x: number, y: number, ...xy: number[]) {
    g.strokeStyle = c;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    for (let i = 0; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
    g.stroke();
  }
  function fill(c: Paint, ...xy: number[]) {
    g.fillStyle = c;
    g.beginPath();
    for (let i = 0; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
    g.closePath();
    g.fill();
  }
  function oval(c: Paint, x: number, y: number, rx: number, ry: number, angle = 0) {
    g.fillStyle = c;
    g.beginPath();
    g.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
    g.fill();
  }
  function fade(a: string, b: string, height = 24) {
    const paint = g.createLinearGradient(0, 0, 0, height);
    paint.addColorStop(0, a);
    paint.addColorStop(1, b);
    return paint;
  }
  function glow(x: number, y: number, r: number, c: string) {
    const paint = g.createRadialGradient(x, y, 0, x, y, r);
    paint.addColorStop(0, c);
    paint.addColorStop(1, c.slice(0, 7) + '00');
    oval(paint, x, y, r, r);
  }
  return { line, fill, oval, fade, glow };
}

// Build edge treatments in the local frame of each shore or wall. The same
// textures feed the square grid, the two projections and the 3D materials.
export function surface(
  g: Pen,
  p: string[],
  style: ArtStyle,
  t: number,
  mask: number,
  variant: number,
  side: boolean,
  valley = false,
) {
  const r = random(74591 + (variant + 1) * 2383 + mask * 149 + t * 37);
  const ink = style === 'ink',
    synth = style === 'synth',
    facets = style === 'facets';
  const [base, dark, light, leaf, dust, wood, water, wave, stone, rock, roof] = p;
  const { line, fill, oval, fade, glow } = brushes(g);
  const shadow = ink ? '#4d3326' : '#0e2138';
  const sand = mix(dust, light, 0.22);
  const ground = [
    base,
    mix(stone, rock, 0.38),
    water,
    dust,
    sand,
    wood,
    style === 'storybook' ? mix(dark, base, 0.34) : mix(dark, leaf, 0.24),
    mix(wood, base, 0.21),
  ][t];
  g.fillStyle = ground;
  g.fillRect(0, 0, 24, 24);
  if (t === 0 && side) return;
  if (t === 5) {
    if ((mask & 10) === 10) {
      g.translate(24, 0);
      g.rotate(Math.PI / 2);
    }
    g.fillStyle = shadow;
    g.fillRect(0, 0, 24, 24);
    for (let x = 0; x < 24; x += 4) {
      g.fillStyle = fade(mix(wood, dust, 0.42 + r() * 0.3), wood, 20);
      g.fillRect(x, 0, 3.6, 24);
      line('#fff4bc88', 0.7, x + 0.7, 2, x + 0.7, 21);
      for (const y of [4, 19]) oval(shadow, x + 2, y, 0.7, 0.7);
    }
    for (const y of [1, 22]) {
      line(shadow, 2.3, 0, y, 24, y);
      line(synth ? wave : dust, 1, 0, y - 0.5, 24, y - 0.5);
      if (valley && style === 'storybook') {
        line('#873829', 2.4, 0, y, 24, y);
        line('#ffaf64', 0.8, 0, y - 0.8, 24, y - 0.8);
        for (const x of [4, 20]) {
          oval(shadow, x, y, 1.9, 1.9);
          oval('#ffdb83', x, y - 0.3, 1.25, 1.25);
        }
      }
    }
    return;
  }
  if (synth) {
    const accent = t === 1 || t === 7 ? roof : t === 6 ? light : wave;
    line(accent + '38', 0.7, 0.5, 24, 0.5, 0.5, 24, 0.5);
    if (t === 1 || variant % 3 === 1) {
      line(accent + '42', 1, 0, 7, 6, 7, 11, 12, 11, 17);
      oval(accent, 11, 17, 1, 1);
      line(accent + '45', 1, 24, 20, 20, 20, 15, 15, 15, 0);
    }
    if (t === 1) for (let k = 0; k < 4; k++) line(roof + '70', 1.2, 3 + 3 * k, 4, 7 + 3 * k, 4, 11 + 3 * k, 8);
  } else if (facets) {
    const x = 4 + r() * 16,
      y = 4 + r() * 16;
    fill('#ffffff25', 0, 0, 24, 0, x, y);
    fill('#0d1f372c', 24, 0, 24, 24, x, y);
    fill('#0d1f3715', 24, 24, 0, 24, x, y);
  } else if (t === 1) {
    for (let y = 0; y < 24; y += 8) {
      for (let x = y === 8 ? -6 : 0; x < 24; x += 12) {
        const c = mix(stone, rock, 0.33 + r() * 0.44);
        fill(c, x, y + 2, x + 2, y, x + 10, y, x + 12, y + 3, x + 11, y + 7, x, y + 7);
        line('#fff7d84a', 0.9, x + 1, y + 2, x + 3, y + 1, x + 10, y + 1);
        line(shadow + '85', 1.2, x, y + 7, x + 11, y + 7, x + 12, y + 4);
        if (r() < 0.4) line(shadow + '86', 0.9, x + 5, y, x + 6, y + 2, x + 4, y + 4);
      }
    }
  } else {
    // Broad translucent daubs, then fine grain. Avoid a hard seam at tile boundaries.
    for (let k = 0; k < 26; k++) {
      const x = r() * 24,
        y = r() * 24;
      oval(k % 2 ? '#fff7af17' : shadow + '0f', x, y, 1 + r() * 3, 0.3 + r() * 1.4, r() - 0.5);
    }
    if (t === 0 || t === 6) {
      for (let k = 0; k < (t === 6 ? 6 : 2); k++) {
        const x = 1 + r() * 22,
          y = 2 + r() * 22;
        line(leaf + 'a0', 0.9, x - 1.5, y - 1, x, y, x + 1, y - 2);
        oval(light + 'bc', x - 0.8, y - 1.4, 0.65, 1.4, -0.45);
        if (r() < 0.16) {
          const petal = r() < 0.5 ? '#ffe699' : '#fff1fc';
          oval(petal, x + 1, y - 2, 1.2, 0.95);
          oval(petal, x + 3, y, 0.8, 0.65);
        }
      }
    }
    if (t === 3 || t === 4 || t === 7) {
      for (let k = 0; k < 4; k++) {
        const x = r() * 23,
          y = r() * 22;
        oval(shadow + '30', x + 0.5, y + 0.7, 1.5, 0.9);
        oval('#fff6d68c', x, y, 1.4, 0.8);
      }
    }
  }
  if (t === 2) {
    for (let i = 0; i < 4; i++) {
      const x = r() * 18,
        y = r() * 23;
      line(i === 1 ? '#ffffff8c' : wave + 'ae', 0.88, x, y, x + 2, y, x + 3, y - 0.9, x + 4 + r() * 3, y - 0.9);
    }
    if (valley && style === 'storybook' && (variant === 3 || variant === 7)) {
      for (const [x, y, radius] of [
        [10, 14, 4.4],
        [17, 10, 3.1],
        [7, 7, 2.3],
      ]) {
        oval('#163e5066', x + 0.8, y + 1.4, radius, radius * 0.72);
        oval(leaf, x, y, radius, radius * 0.76);
        oval(mix(light, leaf, 0.42), x - 0.4, y - 0.6, radius * 0.9, radius * 0.54);
      }
      for (let j = -2; j <= 2; j++) oval('#ffb2ca', 10 + j, 12, 1.1, 2.7, j * 0.63);
      oval('#fff4c5', 10, 12, 1.2, 1.2);
    }
  }
  if (ink) {
    for (let i = 0; i < 18; i++) oval(shadow + '50', r() * 24, r() * 24, 0.48, 0.45);
    if ([1, 6, 7].includes(t)) for (let k = -24; k < 24; k += 4) line(shadow + '65', 0.8, k, 24, k + 24, 0);
  }
  for (let edge = 0; edge < 4; edge++) {
    if (!(mask & (1 << edge))) continue;
    g.save();
    g.translate(12, 12);
    g.rotate((edge * Math.PI) / 2);
    g.translate(-12, -12);
    if (synth) {
      const c = t === 1 ? roof : t === 6 ? light : wave;
      g.fillStyle = fade(c + '73', c + '00', 6);
      g.fillRect(0, 0, 24, 6);
      line(c, 1.2, 0, 1, 24, 1);
    } else if (t === 2) {
      g.fillStyle = fade(wave, wave + '00', 10);
      g.fillRect(0, 0, 24, 10);
      const points = [0, 1.2, 5, 1 + r() * 1.7, 12, 1.2, 16, 1 + r() * 2, 24, 1.2];
      line('#fff7cfb8', 1.6, 0, 1.2, ...points);
      for (let k = 0; k < 6; k++) oval('#fffde8ad', r() * 24, 2 + r() * 3, 0.75, 0.55);
    } else if (t === 1) {
      const top = edge === 0;
      g.fillStyle = fade(top ? (side ? leaf : rock) : shadow + 'c0', shadow + '00', 6);
      g.fillRect(0, 0, 24, 6);
      line(top ? (side ? light : '#fff6cdad') : shadow + '98', top && side ? 4 : 1.6, 0, 0.8, 24, 0.8);
      if (top && side) for (let x = 1; x < 24; x += 2) fill(leaf, x - 2, 2, x + 1, 2, x, 3 + r() * 4);
    } else {
      const c = t === 3 ? wood : ink ? shadow : dark;
      const w = t === 3 ? 3 : 1.5;
      g.fillStyle = fade(c + '94', c + '00', w + 1);
      g.fillRect(0, 0, 24, w + 1);
      if (ink || t === 3) line(c, 0.8, 0, 0.5, 8, 0.9, 16, 0.5, 24, 0.5);
      if (!facets && (t === 6 || t === 3))
        for (let k = 0; k < 10; k++)
          oval((t === 6 ? base : wood) + '88', r() * 24, r() * 2, 1 + r(), 0.5 + r(), r() * 2);
    }
    g.restore();
  }
  if (synth && t === 2) glow(12, 12, 12, wave + '22');
}

export function landmark(g: Pen, p: string[], style: ArtStyle, key: Prop, variation: number) {
  const r = random(9169 + variation * 13337);
  const [base, dark, light, leaf, dust, wood, , wave, stone, rock, roof] = p;
  const { line, fill, oval, fade, glow } = brushes(g);
  const ink = style === 'ink',
    synth = style === 'synth';
  const outline = ink ? '#452f24' : '#152537';
  oval('#0f233748', 13, 19.4, 10, 3.8);
  oval('#0f142e68', 12, 19.2, 7, 2.4);
  if (key === 'tree') {
    line(outline, 4, 12, 21, 12, 8);
    line(wood, 2, 11.5, 21, 11.5, 9);
    if (synth || style === 'facets' || variation % 3 === 1) {
      if (synth) glow(12, 12, 12, wave + '90');
      for (let k = 0; k < 3; k++) {
        const x = 12 + (r() - 0.5) * 3,
          y = 7 - k * 3,
          w = 11 - k * 2;
        const c = [leaf, dark, light][k];
        fill(outline, x, y - 1, 12 - w, y + 9, 12, y + 12, 12 + w, y + 9);
        fill(c, x, y, 12 - w + 1, y + 8, 12, y + 11, 12 + w - 1, y + 8);
        fill('#ffffff49', x, y, 12 - w + 1, y + 8, 11, y + 10);
        fill(outline + '77', x, y, 13, y + 11, 12 + w - 1, y + 8);
        if (ink || synth) line(ink ? outline : wave, 1.1, 12 - w, y + 8, x, y, 12 + w, y + 8);
      }
    } else {
      const warm = variation % 4 === 3;
      const crown = warm ? mix(light, dust, 0.6) : light;
      for (const [x, y, size] of [
        [12, 12, 7],
        [6, 11, 5.6],
        [17, 11, 5.8],
        [12, 6, 6.3],
      ]) {
        const s = size * (0.82 + r() * 0.18);
        oval(outline, x, y + 1, s, s);
        oval(fade(crown, leaf, 15), x, y - 0.4, s, s - 0.15);
        for (let k = 0; k < 13; k++) {
          const a = r() * 6.28,
            d = s * r() * 0.8;
          oval((k % 3 ? crown : base) + 'a0', x + Math.sin(a) * d - 0.5, y + Math.cos(a) * d - 1, 1.7, 1.2, a);
        }
        oval('#fff5b591', x - 1.6, y - 2.8, 2.1, 0.9, -0.45);
      }
    }
  } else if (key === 'rock') {
    for (const [x, y, s] of [
      [10, 13, 8],
      [18, 17, 4],
      [4, 19, 2],
    ]) {
      const top = y - s * (0.75 + r() * 0.44);
      fill(outline, x - s, y, x - s / 2, top, x + s / 2, top + 1, x + s, y + 3, x, y + s, x - s, y + s / 2);
      fill(
        rock,
        x - s + 1,
        y,
        x - s / 2,
        top + 1,
        x + s / 2,
        top + 2,
        x + s - 1,
        y + 3,
        x,
        y + s - 1,
        x - s + 1,
        y + s / 2,
      );
      fill(stone, x + s / 2, top + 2, x + s - 1, y + 3, x, y + s - 1, x - 1, y);
      fill('#ffffff55', x - s + 1, y, x - s / 2, top + 1, x + s / 2, top + 2, x - 1, y);
      line(synth ? wave : '#fff2dc9c', 1.3, x - s + 1, y, x - s / 2, top + 1, x + s / 2, top + 2);
    }
  } else {
    const color = [roof, mix(roof, wood, 0.48), mix(dark, stone, 0.6)][variation % 3];
    fill(outline, 3, 8, 21, 8, 21, 21, 3, 21);
    fill(ink ? base : synth ? dark : '#ffe4af', 4, 10, 20, 10, 20, 20, 4, 20);
    fill('#41263a47', 4, 10, 20, 10, 20, 20, 16, 20, 16, 14, 4, 14);
    line(outline, 4, 17, 2, 17, 8);
    fill(outline, 0, 13, 9, 1, 15, 1, 24, 13);
    fill(color, 1, 12, 10, 2, 14, 2, 23, 12);
    fill('#3327426c', 10, 2, 14, 2, 23, 12, 16, 12);
    for (let k = 0; k < 3; k++) line('#ffc49988', 0.9, 9 - 2 * k, 4 + 3 * k, 14 + 2 * k, 4 + 3 * k);
    line(synth ? wave : '#fff4b3', 1.3, 1, 12, 10, 2, 14, 2);
    line(wood, 4, 13, 15, 13, 20);
    line(outline, 2.8, 13, 16, 13, 20);
    for (const x of [7, 18]) {
      line(outline, 3.7, x, 14, x, 18);
      line(synth ? wave : '#ffdc74', 2, x, 14.5, x, 17);
      glow(x, 16, 4, synth ? wave + 'ad' : '#ffc847b3');
    }
  }
  if (ink) for (let j = 0; j < 5; j++) line(outline + 'a8', 0.75, 14 + j, 16, 17 + j, 11);
}
