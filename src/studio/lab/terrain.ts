import type { Op, WorldMap } from '../types';

export function random(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
export const palettes = [
  ['#79ceee', '#ffe6b0', '#86acbd', '#486880', '#32645b', '#8bce66', '#3d3447', '#46bde1'],
  ['#fc9973', '#fff290', '#c66d66', '#894355', '#c08048', '#ffd259', '#663e46', '#30bac7'],
  ['#bc9feb', '#ffadcf', '#9780bd', '#594f96', '#6552a6', '#66eed3', '#36335a', '#6da7ff'],
];
export const daylight = (hour: number) => Math.max(0, Math.cos(((hour - 12) * Math.PI) / 12));
export const cols = 32,
  rows = 18;
export function terrain(seed: number) {
  const r = random(seed),
    cells = Array<number>(cols * rows).fill(0);
  let level = 12;
  for (let x = 0; x < cols; x++) {
    level = Math.min(16, Math.max(10, level + Math.floor(r() * 3) - 1));
    for (let y = level; y < rows; y++) cells[y * cols + x] = 1;
    for (let y = 14; y < level; y++) cells[y * cols + x] = 2;
    if (level <= 14 && r() < 0.22) cells[(level - 1) * cols + x] = 3;
    if ((x + seed) % 11 < 5) cells[(6 + Math.floor(x / 11)) * cols + x] = 4;
  }
  return cells;
}
export function mask(cells: number[], i: number) {
  const k = cells[i];
  return (
    Number(cells[i - cols] === k) +
    2 * Number(i % cols < cols - 1 && cells[i + 1] === k) +
    4 * Number(cells[i + cols] === k) +
    8 * Number(i % cols > 0 && cells[i - 1] === k)
  );
}
export function environment(w: WorldMap) {
  const ops: Op[] = [{ op: 'set_meta', hour: w.hour }],
    p = palettes[w.biome];
  for (const i of [4, 5, 6, 7])
    ops.push({ op: 'set_material', id: 'world' + i, color: p[i], name: ['Ground', 'Leaf', 'Bark', 'Water'][i - 4] });
  const box = (color: number, x: number, z: number, width: number, h: number, depth: number) =>
    ops.push({
      op: 'add_part',
      name: 'Tile ' + ops.length,
      material: 'world' + color,
      t: [x, 0, z],
      src: { kind: 'box', size: [width, depth, h] },
    });
  for (let i = 0; i < w.cells.length; i++) {
    const v = w.cells[i];
    if (!v) continue;
    const x = (i % cols) - cols / 2 + 0.5,
      z = rows - Math.floor(i / cols) - 0.5;
    if (v === 3) {
      box(6, x, z, 0.22, 1, 0.22);
      ops.push({
        op: 'add_part',
        name: 'Pine ' + i,
        material: 'world5',
        t: [x, 0, z + 1],
        src: { kind: 'cylinder', r: 0.85, r_top: 0, h: 2, sides: 7 },
      });
    } else {
      let n = 1;
      while ((i + n) % cols !== 0 && w.cells[i + n] === v) n++;
      box(v === 1 ? 4 : v === 2 ? 7 : 5, x + (n - 1) / 2, z, n, v === 4 ? 0.32 : 1, v === 2 ? 2.2 : 2);
      i += n - 1;
    }
  }
  return ops;
}
