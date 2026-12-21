import type { Prop } from '../mapLayout';

// Original pixel sprites. Each drawing uses the same 24 px footprint as imported art.
export function drawProp(g: CanvasRenderingContext2D, key: Prop, palette: string[]) {
  const [, , , green, , wood, sea, water, , stone, roof] = palette;
  const ink = '#202037',
    cream = '#fff1c1',
    white = '#f8fbff',
    yellow = '#ffcb48',
    amber = '#de772c',
    red = '#e34b57',
    ruby = '#922e4d',
    brown = '#814431',
    tan = '#df9d56',
    blue = '#3478bf',
    aqua = '#5dfaf3',
    steel = '#8292ad',
    silver = '#c9d9ee',
    slate = '#45506c',
    mint = '#68dc83',
    violet = '#935be3';
  const r = (x: number, y: number, w: number, h: number, c: string) => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  };
  const box = (x: number, y: number, w: number, h: number, c: string, b = ink) => {
    r(x, y, w, h, b);
    r(x + 1, y + 1, w - 2, h - 2, c);
  };
  const oval = (x: number, y: number, w: number, h: number, c: string) => {
    for (let k = -h; k <= h; k++) {
      const dx = Math.round(w * Math.sqrt(1 - (k * k) / (h * h)));
      r(x - dx, y + k, dx * 2 + 1, 1, c);
    }
  };
  const line = (x: number, y: number, u: number, v: number, c: string, b = 1) => {
    const len = Math.max(Math.abs(u - x), Math.abs(v - y), 1);
    for (let i = 0; i <= len; i++) r(Math.round(x + ((u - x) * i) / len), Math.round(y + ((v - y) * i) / len), b, b, c);
  };
  const flame = (x: number, y: number) => {
    oval(x, y, 5, 4, ruby);
    oval(x, y - 1, 4, 4, '#ff652c');
    line(x, y - 2, x + 2, y - 8, '#ff7932', 2);
    oval(x, y, 2, 3, yellow);
    r(x - 1, y, 2, 3, cream);
  };
  const post = (x: number, y: number, h: number) => {
    box(x, y, 4, h, brown);
    r(x + 1, y + 1, 1, h - 2, tan);
  };
  switch (key) {
    case 'wheat':
      for (const [x, y] of [
        [6, 8],
        [12, 4],
        [18, 7],
      ]) {
        line(12, 21, x, y, brown, 2);
        line(12, 20, x, y, yellow);
        for (let k = 0; k < 3; k++) {
          line(x - 3, y + 2 * k, x, y + 3 + 2 * k, amber, 2);
          line(x + 3, y + 2 * k, x, y + 3 + 2 * k, yellow, 2);
        }
        r(x, y - 2, 2, 4, cream);
      }
      r(8, 16, 9, 3, brown);
      r(8, 16, 7, 1, cream);
      break;
    case 'pumpkin':
      oval(12, 14, 10, 7, brown);
      oval(12, 13, 9, 6, '#ff8329');
      oval(12, 13, 5, 6, '#d35222');
      oval(12, 13, 3, 6, '#ffac2d');
      r(6, 10, 2, 4, yellow);
      line(11, 7, 14, 3, green, 3);
      oval(8, 5, 3, 1, mint);
      break;
    case 'fence':
    case 'ladder':
      for (let i = key === 'ladder' ? 4 : 8; i <= 18; i += key === 'ladder' ? 4 : 7)
        box(key === 'ladder' ? 5 : 0, i, key === 'ladder' ? 14 : 24, 4, tan, brown);
      for (const x of [3, 17]) {
        post(x, 3, 19);
        r(x + 1, 4, 2, 2, cream);
      }
      break;
    case 'windmill':
      box(6, 9, 13, 13, cream);
      r(11, 16, 4, 6, brown);
      for (let i = 0; i < 7; i++) r(11 - i, 4 + i, 3 + 2 * i, 1, roof);
      for (let i = 0; i < 4; i++) {
        g.save();
        g.translate(12, 10);
        g.rotate((i * Math.PI) / 2);
        line(0, 0, 7, 7, brown, 2);
        line(2, 3, 6, 7, ink, 3);
        line(2, 3, 6, 7, white, 2);
        g.restore();
      }
      box(10, 8, 5, 5, yellow);
      break;
    case 'well':
      box(4, 13, 16, 8, stone);
      oval(12, 14, 8, 3, slate);
      oval(12, 14, 5, 2, sea);
      r(9, 14, 5, 1, aqua);
      post(4, 6, 9);
      post(16, 6, 9);
      for (let i = 0; i < 6; i++) r(8 - i, 2 + i, 8 + i * 2, 1, roof);
      r(2, 8, 20, 2, brown);
      r(12, 9, 1, 4, tan);
      break;
    case 'hay':
      for (const [x, y] of [
        [2, 12],
        [12, 12],
        [7, 4],
      ]) {
        box(x, y, 10, 9, amber, brown);
        r(x + 1, y + 1, 8, 4, yellow);
        r(x + 2, y + 1, 6, 1, cream);
        for (const k of [2, 7]) r(x + k, y, 1, 8, brown);
      }
      break;
    case 'campfire':
      for (let i = 0; i < 8; i++)
        oval(12 + Math.round(9 * Math.cos(i * 0.785)), 18 + Math.round(3 * Math.sin(i * 0.785)), 2, 1, steel);
      line(6, 16, 16, 20, brown, 2);
      line(6, 20, 16, 16, tan, 2);
      flame(12, 12);
      break;
    case 'tent':
      for (let y = 0; y < 16; y++) {
        const a = Math.floor(y * 0.58);
        r(11 - a, 5 + y, 3 + 2 * a, 1, ink);
        r(12 - a, 5 + y, 1 + a, 1, tan);
        r(13, 5 + y, a, 1, green);
        if (y > 6) r(12 - Math.floor((y - 6) / 3), 5 + y, 1 + 2 * Math.floor((y - 6) / 3), 1, ink);
      }
      line(10, 2, 17, 14, cream);
      line(14, 2, 5, 18, cream);
      break;
    case 'ore':
      for (const [x, y] of [
        [7, 15],
        [16, 14],
        [12, 9],
      ]) {
        oval(x, y, 5, 5, ink);
        oval(x, y, 4, 4, slate);
        r(x - 2, y - 3, 4, 5, aqua);
        r(x, y - 3, 3, 4, blue);
        r(x - 1, y - 2, 1, 2, white);
      }
      break;
    case 'mushroom':
      box(9, 12, 7, 10, cream);
      oval(12, 11, 9, 5, ruby);
      oval(12, 9, 8, 5, red);
      r(4, 10, 17, 3, red);
      for (const [x, y] of [
        [7, 8],
        [12, 5],
        [15, 10],
      ])
        r(x, y, 3, 3, white);
      break;
    case 'torch':
    case 'lamp':
      box(9, 9, 6, 13, key === 'lamp' ? slate : wood);
      r(10, 11, 1, 10, tan);
      if (key === 'torch') flame(12, 10);
      else {
        box(7, 4, 10, 9, yellow);
        r(9, 5, 5, 6, cream);
        r(5, 3, 14, 2, ink);
        r(10, 1, 4, 3, ink);
        r(7, 20, 10, 2, ink);
      }
      break;
    case 'key':
      line(16, 7, 4, 19, brown, 4);
      line(16, 7, 4, 19, yellow, 2);
      for (const x of [4, 8]) line(x, 21 - x + 3, x + 2, 23 - x + 3, yellow, 2);
      oval(16, 7, 6, 6, brown);
      oval(16, 7, 5, 5, yellow);
      oval(16, 7, 2, 2, ink);
      r(13, 3, 5, 1, cream);
      break;
    case 'tower':
      box(6, 7, 12, 15, steel);
      r(13, 10, 4, 11, slate);
      box(3, 5, 18, 6, silver);
      for (const x of [3, 10, 17]) box(x, 2, 4, 6, steel);
      r(10, 13, 4, 6, ink);
      r(11, 13, 2, 4, roof);
      r(4, 20, 16, 2, ink);
      break;
    case 'crate':
      box(3, 4, 18, 18, brown);
      box(5, 6, 14, 14, wood, amber);
      line(5, 6, 17, 18, tan, 2);
      line(17, 6, 5, 18, tan, 2);
      r(4, 5, 16, 1, cream);
      break;
    case 'barrel':
      box(5, 5, 14, 16, brown);
      r(7, 6, 3, 13, tan);
      r(12, 6, 2, 13, wood);
      oval(12, 5, 7, 3, ink);
      oval(12, 5, 5, 2, tan);
      for (const y of [9, 16]) {
        r(4, y, 16, 3, ink);
        r(5, y, 14, 2, steel);
      }
      break;
    case 'barricade':
      post(4, 10, 12);
      post(16, 10, 12);
      box(1, 6, 22, 10, yellow);
      for (const x of [2, 8, 14]) line(x, 12, x + 4, 7, ink, 3);
      r(3, 4, 4, 3, red);
      r(17, 4, 4, 3, red);
      break;
    case 'medkit':
      box(8, 4, 8, 7, slate);
      box(3, 7, 18, 14, white);
      r(4, 17, 16, 3, silver);
      r(10, 9, 4, 10, red);
      r(7, 12, 10, 4, red);
      break;
    case 'banner':
    case 'checkpoint':
      post(4, 3, 19);
      oval(6, 3, 2, 2, yellow);
      box(7, 4, 15, 11, roof);
      if (key === 'banner') {
        r(13, 6, 3, 7, yellow);
        r(11, 8, 7, 3, yellow);
      } else
        for (let k = 0; k < 12; k++)
          r(8 + 3 * (k % 4), 5 + 3 * Math.floor(k / 4), 3, 3, (k + Math.floor(k / 4)) % 2 ? ink : white);
      break;
    case 'terminal':
      box(4, 13, 16, 9, slate);
      box(3, 3, 18, 13, steel);
      box(5, 5, 14, 9, '#193459');
      r(7, 7, 6, 1, aqua);
      r(7, 10, 9, 1, mint);
      r(6, 17, 9, 2, silver);
      r(16, 17, 2, 2, aqua);
      break;
    case 'reactor':
      box(5, 4, 14, 17, slate);
      box(7, 5, 10, 15, blue);
      r(9, 5, 6, 14, aqua);
      r(11, 6, 2, 13, white);
      for (const y of [2, 17]) {
        box(3, y, 18, 5, steel);
        r(7, y + 1, 5, 2, yellow);
      }
      break;
    case 'portal':
      oval(12, 12, 9, 11, ink);
      oval(12, 12, 8, 10, violet);
      oval(12, 12, 6, 9, aqua);
      oval(12, 12, 5, 7, '#43348e');
      r(5, 6, 3, 3, white);
      r(15, 17, 3, 3, white);
      r(11, 9, 2, 5, white);
      r(10, 10, 4, 2, white);
      break;
    case 'laser':
      r(3, 10, 18, 6, ruby);
      r(4, 11, 16, 4, red);
      r(4, 13, 16, 1, white);
      for (const x of [1, 17]) {
        box(x, 6, 6, 14, slate);
        r(x + 1, 8, 4, 2, red);
        r(x + 1, 16, 4, 2, yellow);
      }
      break;
    case 'drone':
      for (const x of [1, 15]) {
        r(x, 5, 8, 2, ink);
        box(x + 2, 7, 4, 6, steel);
      }
      box(4, 10, 16, 8, silver);
      box(8, 11, 8, 6, red);
      r(10, 12, 2, 2, white);
      break;
    case 'battery':
      box(9, 2, 6, 4, slate);
      box(6, 5, 12, 17, steel);
      r(8, 7, 8, 13, ink);
      for (let y = 9; y <= 18; y += 4) r(9, y, 6, 3, mint);
      break;
    case 'car':
      box(5, 2, 14, 20, roof);
      box(6, 7, 12, 10, ink);
      r(8, 8, 8, 3, water);
      r(8, 14, 8, 2, sea);
      for (const x of [6, 15]) {
        r(x, 3, 3, 2, cream);
        r(x, 19, 3, 2, red);
        r(x === 6 ? 3 : 19, 9, 2, 4, ink);
      }
      break;
    case 'boat':
      for (let i = 0; i < 5; i++) r(1 + i, 16 + i, 22 - i * 2, 1, i === 0 ? cream : brown);
      r(11, 2, 2, 14, ink);
      for (let y = 0; y < 10; y++) {
        r(10 - Math.floor(y * 0.75), 5 + y, 1 + Math.floor(y * 0.75), 1, white);
        r(13, 4 + y, 1 + Math.floor(y * 0.6), 1, roof);
      }
      break;
    case 'buoy':
      oval(12, 18, 10, 3, water);
      oval(12, 17, 7, 3, white);
      box(9, 5, 6, 13, red);
      r(9, 10, 6, 3, white);
      oval(12, 5, 3, 2, yellow);
      break;
    case 'crane':
      box(3, 3, 6, 19, yellow);
      r(1, 20, 11, 2, ink);
      box(1, 3, 22, 5, amber);
      r(2, 4, 19, 1, yellow);
      for (let y = 9; y < 19; y += 4) r(4, y, 4, 2, brown);
      r(18, 7, 1, 7, ink);
      box(15, 14, 7, 6, tan);
      break;
    case 'sign':
      post(10, 5, 17);
      box(3, 5, 16, 9, tan);
      line(18, 5, 22, 9, brown);
      line(18, 13, 22, 9, brown);
      r(6, 8, 9, 2, brown);
      break;
    case 'coin':
      oval(12, 12, 8, 10, brown);
      oval(12, 11, 7, 9, yellow);
      oval(12, 11, 5, 7, amber);
      r(11, 6, 3, 11, yellow);
      r(7, 5, 3, 3, cream);
      break;
    case 'spikes':
      r(0, 20, 24, 4, slate);
      for (let x = 4; x < 24; x += 8)
        for (let y = 0; y < 14; y++) {
          const n = Math.floor(y / 4);
          r(x - n, 6 + y, 2 * n + 1, 1, ink);
          r(x - n, 7 + y, n + 1, 1, silver);
        }
      break;
    case 'spring':
      box(3, 18, 18, 5, steel);
      box(3, 6, 18, 5, red);
      r(4, 7, 16, 1, cream);
      for (let y = 10; y < 18; y += 4) line(6, y + 3, 15, y, silver, 2);
      break;
    case 'door':
      box(4, 2, 16, 21, stone);
      box(6, 4, 12, 19, brown);
      r(8, 5, 3, 17, wood);
      r(7, 7, 10, 2, steel);
      r(7, 18, 10, 2, steel);
      r(14, 13, 2, 3, yellow);
      break;
  }
}
