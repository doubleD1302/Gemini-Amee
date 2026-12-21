import { random } from '../terrain';
import { props, defaultProjection, type Prop, type Layout, type Settings } from '../mapLayout';

type Point = [number, number];
export const initial: Settings = {
  genre: 'adventure',
  theme: 'grove',
  projection: 'top',
  style: 'storybook',
  light: 'day',
  seed: 57,
  density: 55,
  cols: 36,
  rows: 24,
};

export function generate(settings: Settings): Layout {
  const { cols: w, rows: h, genre, seed, density } = settings,
    rnd = random(seed),
    d = density / 100;
  const terrain = Array<number>(w * h).fill(0),
    objects = Array<number>(w * h).fill(0);
  const map = { ...settings, projection: settings.projection ?? defaultProjection(genre), terrain, objects };
  const roll = (n: number) => Math.floor(rnd() * n);
  const point = (x: number, y: number): Point => [Math.round(x * (w - 1)), Math.round(y * (h - 1))];
  const index = ([x, y]: Point) => y * w + x;
  const at = (x: number, y: number, prop: Prop) => {
    if (x >= 0 && x < w && y >= 0 && y < h) objects[y * w + x] = props.indexOf(prop);
  };
  const place = ([x, y]: Point, prop: Prop) => at(x, y, prop);
  const mx = Math.floor(w / 2),
    my = Math.floor(h / 2);
  const each = (fn: (x: number, y: number, i: number) => void) =>
    terrain.forEach((_, i) => fn(i % w, Math.floor(i / w), i));
  function area([cx, cy]: Point, rx: number, ry: number, tile: number, square = false) {
    for (let y = Math.max(0, cy - ry); y <= Math.min(h - 1, cy + ry); y++)
      for (let x = Math.max(0, cx - rx); x <= Math.min(w - 1, cx + rx); x++) {
        if (!square && ((x - cx) / (rx + 0.3)) ** 2 + ((y - cy) / (ry + 0.3)) ** 2 > 1) continue;
        const i = y * w + x;
        terrain[i] = tile;
        objects[i] = 0;
      }
  }
  function road(points: Point[], tile = 3, r = 0) {
    for (let n = 1; n < points.length; n++) {
      const [x, y] = points[n - 1],
        [a, b] = points[n];
      const count = Math.max(1, Math.abs(x - a), Math.abs(y - b));
      let prior = x;
      for (let k = 0; k <= count; k++) {
        const col = Math.round(x + ((a - x) * k) / count),
          row = Math.round(y + ((b - y) * k) / count);
        for (const u of [prior, col]) {
          if (tile === 3 && !r && [2, 5].includes(terrain[row * w + u])) area([u, row], 0, 0, 5);
          else area([u, row], r, r, tile, true);
        }
        prior = col;
      }
    }
  }
  const decor = () =>
    each((x, y, i) => {
      const v = terrain[i];
      if (objects[i] || ![0, 4, 6, 7].includes(v)) return;
      const edge = Math.min(x, w - 1 - x, y, h - 1 - y);
      if (rnd() < d * (edge === 0 ? 0.88 : edge === 1 ? 0.48 : v === 6 ? 0.46 : 0.13)) objects[i] = rnd() < 0.8 ? 1 : 2;
      else if (rnd() < d * 0.038) objects[i] = [6, 7, 9][roll(3)];
    });
  function meadows() {
    for (let k = 0; k < (w * h) / 42; k++) area([roll(w), roll(h)], 1 + roll(5), 1 + roll(3), rnd() < 0.7 ? 6 : 7);
  }
  let start = point(0.08, 0.76),
    end = point(0.91, 0.19);
  if (genre === 'citadel') {
    // A fortified keep, inner courtyard, four corner towers and a drawbridge.
    meadows();
    decor();
    start = [mx, h - 1];
    end = [mx, Math.floor(h * 0.3)];
    const rx = Math.floor(w * 0.37),
      ry = Math.floor(h * 0.35);
    area([mx, my], rx + 1, ry + 1, 2, true);
    area([mx, my], rx, ry, 1, true);
    area([mx, my], rx - 1, ry - 1, 0, true);
    area(end, Math.floor(rx * 0.4), Math.floor(ry * 0.3), 1, true);
    for (const s of [-1, 1]) {
      for (const t of [-1, 1]) {
        at(mx + s * rx, my + t * ry, 'tower');
        at(mx + s * (rx - 1), my + t * (ry - 1), 'torch');
      }
      const x = mx + s * (rx - 3);
      // Twin gardens flank the central avenue. Scale the courtyards with
      // the map, keeping room for the two patrol lanes on small grids.
      if (rx >= 8 && ry >= 5) {
        const garden = mx + s * Math.floor((rx - 3) / 2);
        const radius = Math.max(1, Math.floor((rx - 6) / 2));
        const bottom = my + Math.max(1, ry - 4);
        area([garden, my], radius, ry - 4, 6, true);
        area([garden, my], Math.max(0, radius - 1), Math.max(0, ry - 5), 2);
        at(garden, my, 'buoy');
        for (const u of [-radius, radius]) {
          at(garden + u, bottom, 'tree');
          at(garden + u, my - ry + 4, 'tree');
        }
        at(garden, bottom, 'well');
        at(mx + s, my + ry - 2, 'lamp');
        at(mx + s, end[1] + Math.floor(ry * 0.3) + 1, 'torch');
      }
      road([
        [x, my - ry + 2],
        [x, my + ry - 2],
        [mx, my + ry - 2],
      ]);
      for (let y = my - ry + 2; y < my + ry - 2; y += 3) {
        at(x + s, y, rnd() < d ? 'house' : 'tree');
        if (rnd() < d) at(x, y, 'enemy');
      }
      at(x, my - ry + 1, s === 1 ? 'chest' : 'key');
      at(mx + s, my + ry, 'banner');
      at(mx + s, end[1], 'tower');
    }
    road([start, end]);
    at(mx, my + ry, 'door');
    at(mx, my, 'crystal');
  } else if (genre === 'boss') {
    // Concentric lava channels with a ring path, radial crossings and a dais.
    terrain.fill(1);
    const phase = rnd() * Math.PI;
    each((x, y, i) => {
      const r = Math.hypot((x - mx) / (mx - 1), (y - my) / (my - 1));
      if (r <= 1) terrain[i] = r < 0.3 ? 4 : r < 0.54 ? 7 : r < 0.69 ? 2 : r < 0.88 ? 3 : 0;
    });
    start = [mx, h - 2];
    end = [mx, 1];
    for (let n = 0; n < 6; n++) {
      const a = phase + (n * Math.PI) / 3;
      const p: Point = [mx + Math.round((mx - 1) * 0.81 * Math.cos(a)), my + Math.round((my - 1) * 0.81 * Math.sin(a))];
      road([p, [mx, my]]);
      place(p, n % 2 === 0 ? 'torch' : rnd() < d ? 'enemy' : 'medkit');
    }
    road([start, end]);
    for (const s of [-1, 1]) {
      at(mx + s * 2, my, 'crystal');
      at(mx + s, 1, 'banner');
    }
    at(mx, my, 'enemy');
    at(mx, my - 2, 'portal');
  } else if (genre === 'canyon') {
    start = [1, my];
    end = [w - 2, my];
    terrain.fill(1);
    const bends = 3 + roll(3),
      path: Point[] = [start];
    for (let n = 1; n <= bends; n++) path.push(point(n / (bends + 1), (n % 2 ? 0.21 : 0.69) + rnd() * 0.09));
    path.push(end);
    road(path, 7, Math.max(2, Math.floor(h * 0.12)));
    road(path, 4, 1);
    each((x, y, i) => {
      if (terrain[i] === 7 && rnd() < d * 0.45) at(x, y, rnd() < 0.7 ? 'rock' : 'ore');
    });
    road(
      [
        [mx - 1, 0],
        [mx + 1, h - 1],
      ],
      2,
      1,
    );
    road(path);
    path.slice(1, -1).forEach((p, i) => place(p, i % 2 ? 'chest' : 'campfire'));
  } else if (genre === 'shrines') {
    terrain.fill(2);
    const center: Point = [mx, my];
    const ring = Array.from({ length: 6 }, (_, n) => {
      const a = (n * Math.PI) / 3;
      return point(0.5 + 0.38 * Math.cos(a), 0.5 + 0.4 * Math.sin(a));
    });
    start = ring[3];
    end = center;
    for (const p of [...ring, center]) {
      const size = p === center ? 0.15 : 0.095;
      const rx = Math.max(2, Math.floor(w * size)),
        ry = Math.max(2, Math.floor(h * size));
      area(p, rx + 1, ry, 4);
      area(p, rx, ry - 1, 0);
      if (rnd() < d) at(p[0] - 1, p[1] - 1, 'tree');
      at(p[0] + 1, p[1] - 1, 'tower');
    }
    road([...ring, ring[0]]);
    road([ring[0], center]);
    // Give each shrine a planted edge, a landing and an unbroken entrance.
    for (const [k, p] of [...ring, center].entries()) {
      const [cx, cy] = p;
      const r = Math.max(2, Math.floor(w * (p === center ? 0.15 : 0.095)));
      const depth = Math.max(2, Math.floor(h * (p === center ? 0.15 : 0.095)));
      for (let y = cy - depth; y <= cy + depth; y++)
        for (let x = cx - r; x <= cx + r; x++) {
          if (x < 0 || y < 0 || x >= w || y >= h || (x === cx && y === cy)) continue;
          const i = y * w + x;
          if (objects[i] || terrain[i] !== 0) continue;
          if (Math.abs(x - cx) + Math.abs(y - cy) >= r - 1 && rnd() < 0.23 + d * 0.46) {
            terrain[i] = 6;
            at(x, y, rnd() < 0.78 ? 'tree' : 'rock');
          }
        }
      const dock = cy + depth + 1;
      if (dock < h && terrain[dock * w + cx] === 2) at(cx, dock, k % 2 ? 'buoy' : 'boat');
      if (p === center) {
        for (const s of [-1, 1]) {
          at(cx + s, cy + 1, 'torch');
          if (terrain[cy * w + cx + s * 2] === 0) at(cx + s * 2, cy, 'tower');
        }
      }
    }
    ring.forEach((p, i) => place(p, i === 0 ? 'door' : i % 2 ? 'key' : 'crystal'));
    at(mx, my - 1, 'portal');
  } else if (genre === 'skyway') {
    // Short airborne platforms, with a coin arc over each gap.
    let x = 0,
      y = Math.floor(h * 0.64);
    start = [1, y - 1];
    while (x < w) {
      const right = Math.min(w - 1, x + 3 + roll(4));
      for (let col = x; col <= right; col++) {
        const depth = Math.min(3, col - x, right - col);
        for (let k = 0; k <= depth; k++) terrain[(y + k) * w + col] = 1;
      }
      if (right - x > 2) at(x + 2, y - 1, rnd() < d ? 'enemy' : 'checkpoint');
      end = [right, y - 1];
      x = right + 3;
      if (x < w) {
        at(right, y - 1, 'spring');
        at(right + 1, y - 3, 'coin');
        at(right + 2, y - 4, 'coin');
      }
      y = Math.max(5, Math.min(h - 4, y + roll(5) - 2));
    }
  } else if (genre === 'farm') {
    start = [1, my];
    end = [w - 2, my];
    area([mx, my], 1, h, 3, true);
    for (let y = 2; y < h - 2; y++) {
      if (Math.abs(y - my) <= 1) continue;
      for (let x = 2; x < w - 2; x++) {
        if (Math.abs(x - mx) <= 1) continue;
        const i = y * w + x;
        if ((x < mx ? x : w - 1 - x) % 7 === 0) {
          terrain[i] = 2;
          continue;
        }
        terrain[i] = 7;
        if (rnd() < 0.24 + d * 0.74) at(x, y, x < mx === y < my ? 'wheat' : 'pumpkin');
      }
    }
    for (let x = 1; x < w - 1; x++) if (Math.abs(x - mx) > 1) for (const y of [1, h - 2]) at(x, y, 'fence');
    for (const [x, y, prop] of [
      [4, 3, 'windmill'],
      [w - 5, 3, 'house'],
      [4, h - 4, 'hay'],
      [w - 5, h - 4, 'well'],
    ] as const) {
      area([x, y], 1, 1, 0, true);
      at(x, y, prop);
    }
    road([start, end]);
    at(mx + 1, my - 1, 'npc');
  } else if (genre === 'survival') {
    meadows();
    each((x, y, i) => {
      if (rnd() < 0.14 + d * 0.48) at(x, y, ['tree', 'tree', 'rock', 'ore', 'mushroom'][roll(5)] as Prop);
      if (terrain[i] === 7 && rnd() < 0.25) at(x, y, 'ore');
    });
    const shore = point(0.7, 0.3);
    for (let n = 0; n < 3; n++)
      area([shore[0] + roll(5) - 2, shore[1] + roll(4) - 2], Math.floor(w * 0.09), Math.floor(h * 0.13), 2);
    start = [2, h - 3];
    end = [w - 3, 2];
    const camp = point(0.39, 0.58);
    road([start, point(0.21, 0.57), camp, shore, end]);
    area(camp, 3, 2, 7);
    place(camp, 'campfire');
    at(camp[0] - 1, camp[1] - 1, 'tent');
    at(camp[0] + 1, camp[1] - 1, 'tent');
    at(camp[0] + 2, camp[1] + 1, 'chest');
  } else if (genre === 'maze') {
    // Depth-first carving creates connected corridors and real cul-de-sacs.
    terrain.fill(1);
    start = [1, 1];
    end = [w - 2 - (w % 2 === 0 ? 1 : 0), h - 2 - (h % 2 === 0 ? 1 : 0)];
    const stack: Point[] = [start];
    terrain[index(start)] = 7;
    while (stack.length) {
      const [x, y] = stack.at(-1)!;
      const around: Point[] = [
        [x + 2, y],
        [x - 2, y],
        [x, y - 2],
        [x, y + 2],
      ];
      const options = around.filter(
        (p) => p[0] > 0 && p[0] < w - 1 && p[1] > 0 && p[1] < h - 1 && terrain[index(p)] === 1,
      );
      if (!options.length) {
        if (rnd() < d * 0.26) at(x, y, rnd() < 0.55 ? 'torch' : 'coin');
        stack.pop();
        continue;
      }
      const next = options[roll(options.length)];
      terrain[index(next)] = terrain[index([(x + next[0]) / 2, (y + next[1]) / 2])] = 7;
      stack.push(next);
    }
    at(1, h - 2 - (h % 2 === 0 ? 1 : 0), 'key');
    at(end[0], 1, 'chest');
  } else if (genre === 'moba') {
    meadows();
    decor();
    road(
      [
        [mx - 2, 0],
        [mx + 2, h - 1],
      ],
      2,
    );
    start = [2, h - 3];
    end = [w - 3, 2];
    for (const lane of [
      [start, [2, 2], end],
      [start, [w - 3, h - 3], end],
      [start, end],
    ] as Point[][])
      road(lane);
    for (const p of [start, end]) area(p, 2, 2, 4);
    for (const [x, y] of [
      [3, 4],
      [mx - 3, 3],
      [w - 5, 3],
      [4, h - 4],
      [mx + 3, h - 4],
      [w - 4, h - 5],
      point(0.35, 0.51),
      point(0.65, 0.49),
    ]) {
      if (![2, 3, 5].includes(terrain[y * w + x])) at(x, y, 'tower');
    }
    at(1, h - 2, 'banner');
    at(w - 2, 1, 'banner');
    at(mx, my, 'crystal');
  } else if (genre === 'tactics') {
    start = [1, my];
    end = [w - 2, my];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < mx; x++) {
        const tile = x === mx - 1 ? 2 : rnd() < 0.1 + d * 0.18 ? 6 : 0;
        const v = rnd() < d * 0.23 ? props.indexOf(rnd() < 0.6 ? 'barricade' : 'crate') : 0;
        for (const a of [x, w - 1 - x]) {
          terrain[y * w + a] = tile;
          objects[y * w + a] = tile === 2 ? 0 : v;
        }
      }
    }
    for (const y of [3, my, h - 4])
      road([
        [1, y],
        [w - 2, y],
      ]);
    for (const x of [2, w - 3]) {
      road([
        [x, 2],
        [x, h - 3],
      ]);
      at(x, 2, 'banner');
      at(x, my + 1, 'medkit');
      for (const y of [4, h - 5]) at(x === 2 ? 3 : w - 4, y, 'tower');
    }
  } else if (genre === 'heist') {
    terrain.fill(1);
    start = [1, my];
    end = [w - 2, my];
    const span = Math.max(6, Math.floor(w / Math.max(3, Math.floor(w / 8))));
    for (let x = 1; x < w - 4; x += span) {
      const right = Math.min(x + span - 2, w - 2),
        cx = Math.floor((x + right) / 2);
      for (const [a, b] of [
        [1, my - 2],
        [my + 2, h - 2],
      ]) {
        for (let y = a; y <= b; y++)
          for (let u = x; u <= right; u++) {
            terrain[y * w + u] = 7;
            if (u !== cx && rnd() < d * 0.25) at(u, y, rnd() < 0.6 ? 'crate' : 'barrel');
          }
        at(x, a, 'terminal');
        at(right, b, rnd() < 0.5 ? 'key' : 'chest');
      }
      road(
        [
          [cx, 2],
          [cx, h - 3],
        ],
        4,
      );
      at(cx, my - 1, 'door');
      at(cx, my + 1, 'laser');
      at(cx, 2, 'drone');
    }
    road([start, end]);
  } else if (genre === 'station') {
    terrain.fill(1);
    const hub: Point = [mx, my],
      bays: Point[] = [];
    for (let k = 0; k < 6; k++) {
      const t = (k * Math.PI) / 3,
        p = point(0.5 + 0.37 * Math.cos(t), 0.5 + 0.37 * Math.sin(t));
      bays.push(p);
      road([p, hub], 3);
    }
    for (const p of bays) {
      area(p, Math.max(2, Math.floor(w * 0.085)), Math.max(2, Math.floor(h * 0.12)), 0);
      at(p[0] + 1, p[1] - 1, 'terminal');
      at(p[0], p[1] + 1, rnd() < d ? 'battery' : 'drone');
    }
    area(hub, Math.max(3, Math.floor(w * 0.13)), Math.max(2, Math.floor(h * 0.18)), 4);
    at(mx, my, 'portal');
    at(mx, my - 1, 'reactor');
    at(mx - 1, my + 1, 'battery');
    start = bays[3];
    end = bays[0];
  } else if (genre === 'harbor') {
    terrain.fill(2);
    const shore = Math.floor(h * 0.42);
    for (let y = 0; y < shore; y++) for (let x = 0; x < w; x++) terrain[y * w + x] = y === shore - 1 ? 4 : 0;
    for (let x = 2; x < w - 2; x += 5) {
      const last = h - 3 - roll(Math.max(2, Math.floor(h * 0.2)));
      road(
        [
          [x, shore - 1],
          [x, last],
        ],
        5,
      );
      at(x + 1, last - 1, 'boat');
      at(x - 1, last + 1, 'buoy');
      at(x - 1, shore - 1, 'crane');
      at(x, 1, 'house');
      at(x + 1, 1, rnd() < d ? 'crate' : 'barrel');
      at(x, shore, 'lamp');
    }
    start = [1, shore - 2];
    end = [w - 2, shore - 2];
    road([start, end]);
  } else if (genre === 'city') {
    terrain.fill(3);
    for (let y = 2; y < h - 3; y += 6)
      for (let x = 2; x < w - 3; x += 7) {
        const park = rnd() < 0.28;
        for (let v = y; v < Math.min(y + 4, h - 1); v++)
          for (let u = x; u < Math.min(x + 5, w - 1); u++) {
            terrain[v * w + u] = park ? 6 : 7;
            if ((v - y) % 2 === 0 && (u - x) % 2 === 0 && rnd() < 0.38 + d * 0.6) at(u, v, park ? 'tree' : 'house');
          }
        at(x, y, 'lamp');
        at(x + 1, y - 1, 'car');
        at(x - 1, y + 1, 'sign');
      }
    start = [0, 0];
    end = [w - 1, h - 1];
    at(1, 1, 'npc');
  } else if (genre === 'runner') {
    let x = 0,
      y = h - 4;
    terrain.fill(2, (h - 1) * w);
    start = [1, y - 1];
    while (x < w) {
      const stop = Math.min(x + 5 + roll(5), w);
      for (let col = x; col < stop; col++) {
        for (let row = y; row < h; row++) terrain[row * w + col] = 1;
        if ((col - x) % 2 === 0) at(col, y - 3, 'coin');
      }
      if (stop - x >= 4) at(x + 2, y - 1, rnd() < d ? 'spikes' : 'checkpoint');
      if (stop < w) at(stop - 1, y - 1, 'spring');
      end = [stop - 1, y - 1];
      x = stop + 1 + roll(2);
      y = Math.max(5, Math.min(h - 3, y + roll(3) - 1));
    }
  } else if (genre === 'ascent') {
    terrain.fill(1, (h - 2) * w);
    start = [1, h - 3];
    let left = true;
    for (let y = h - 5; y >= 2; y -= 3) {
      const gap = 2 + roll(2);
      const a = left ? gap : 1,
        b = left ? w - 2 : w - gap - 1;
      road(
        [
          [a, y],
          [b, y],
        ],
        5,
      );
      const ladder = left ? a : b;
      for (let v = y + 1; v < y + 3; v++) at(ladder, v, 'ladder');
      at(ladder, y, 'ladder');
      for (let x = a + 2; x < b - 1; x += 4) at(x, y - 1, rnd() < d * 0.35 ? 'enemy' : 'coin');
      end = [left ? b : a, y - 1];
      place(end, 'checkpoint');
      left = !left;
    }
  } else if (genre === 'mine') {
    terrain.fill(1);
    start = [2, 1];
    end = [w - 3, h - 2];
    const shaft = 2 + roll(Math.max(1, mx - 3));
    for (let y = 2; y < h - 1; y += 4) {
      road(
        [
          [1, y],
          [w - 2, y],
        ],
        7,
      );
      for (let x = 3; x < w - 2; x += 4) {
        area([x, y], 1, 1, 7);
        at(x, y - 1, rnd() < d ? 'ore' : 'torch');
        at(x + 1, y + 1, rnd() < 0.5 ? 'mushroom' : 'barrel');
      }
    }
    road([start, [shaft, 1], [shaft, h - 2], end]);
    for (let y = 2; y < h - 2; y += 4) at(shaft, y, 'lamp');
  } else if (genre === 'dungeon') {
    terrain.fill(1);
    const nx = Math.max(3, Math.floor(w / 9)),
      ny = Math.max(2, Math.floor(h / 8));
    const rooms: Point[] = [];
    for (let r = 0; r < ny; r++)
      for (let c = 0; c < nx; c++) {
        const x = Math.floor((((r % 2 ? nx - 1 - c : c) + 0.5) * w) / nx) + roll(3) - 1,
          y = Math.floor(((r + 0.5) * h) / ny) + roll(3) - 1;
        const p: Point = [x, y],
          last = rooms.at(-1);
        if (last) road([last, [x, last[1]], p]);
        area(p, 1 + roll(Math.max(1, Math.floor(w / nx / 2) - 1)), 1 + roll(2), 7, true);
        rooms.push(p);
        objects[index(p)] = [6, 7, 9, 8][roll(4)];
        if (rnd() < d) objects[index(p) + 1] = 6;
      }
    start = rooms[0];
    end = rooms.at(-1)!;
  } else if (genre === 'islands') {
    terrain.fill(2);
    const count = 4 + roll(w > 48 ? 4 : 2);
    const north = roll(2);
    const islands = Array.from({ length: count }, (_, k) =>
      point((k + 0.5) / count, ((k + north) % 2 ? 0.2 : 0.58) + rnd() * 0.2),
    );
    for (const p of islands) {
      const rx = Math.max(2, Math.floor((w / count) * (0.42 + 0.25 * rnd()))),
        ry = Math.max(2, Math.floor(h * (0.12 + 0.09 * rnd())));
      area(p, rx + 1, ry, 4);
      area(p, rx - 1, ry - 1, 0);
      area([p[0] + 1, p[1]], 1, 1, 6);
    }
    decor();
    road(islands);
    islands.forEach((p, i) => (objects[index(p)] = [6, 7, 8][i % 3]));
    start = islands[0];
    end = islands.at(-1)!;
  } else if (genre === 'arena') {
    const mid = Math.floor(h / 2);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < Math.ceil(w / 2); x++) {
        const barrier = x === 0 || !y || y === h - 1;
        const tile = barrier ? 1 : y === mid ? 3 : rnd() < d * 0.31 ? 1 : Math.abs(y - mid) <= 2 ? 4 : 0;
        for (const i of [y * w + x, y * w + w - 1 - x]) {
          terrain[i] = tile;
          if (tile === 1 && !barrier) objects[i] = 0;
        }
      }
    for (const y of [3, h - 4]) {
      road([
        [2, y],
        [w - 3, y],
      ]);
      for (const x of [3, w - 4]) objects[y * w + x] = 6;
    }
    for (const x of [2, w - 3])
      road([
        [x, 2],
        [x, h - 3],
      ]);
    start = [2, mid];
    end = [w - 3, mid];
    objects[mid * w + Math.floor(w / 2)] = 9;
  } else if (genre === 'defense') {
    meadows();
    decor();
    const lines = Math.max(3, Math.floor(h / 6)),
      lane: Point[] = [];
    for (let y = 0; y < lines; y++) {
      const row = Math.round(2 + ((h - 5) * y) / (lines - 1));
      const a = 2 + roll(3),
        b = w - 3 - roll(3);
      if (y) lane.push([lane.at(-1)![0], row]);
      lane.push([y % 2 ? b : a, row], [y % 2 ? a : b, row]);
    }
    road(lane);
    for (const p of lane.slice(1, -1)) if (rnd() < 0.42) objects[index(p)] = 6;
    start = lane[0];
    end = lane.at(-1)!;
  } else if (genre === 'circuit') {
    meadows();
    decor();
    const pts: Point[] = [];
    const phase = rnd() * 6;
    for (let i = 0; i <= 128; i++) {
      const t = (i / 128) * Math.PI * 2,
        radius = 1 + 0.13 * Math.cos(3 * t + phase);
      pts.push(point(0.5 + 0.36 * Math.cos(t) * radius, 0.5 + 0.33 * Math.sin(t) * radius));
    }
    road(pts, 3, Math.max(1, Math.floor(h / 14)));
    for (let i = 16; i < 120; i += 16) objects[index(pts[i])] = 9;
    start = pts[0];
    end = pts[122];
  } else if (genre === 'platform') {
    terrain.fill(0);
    let x = 0,
      y = h - 4;
    terrain.fill(2, (h - 1) * w);
    start = [1, y - 1];
    while (x < w) {
      const width = 4 + roll(4),
        right = Math.min(w - 1, x + width - 1);
      for (let a = x; a <= right; a++) for (let b = y; b < h; b++) terrain[b * w + a] = 1;
      const mid = Math.floor((x + right) / 2);
      if (mid > 2 && rnd() < d) objects[(y - 1) * w + mid] = 6;
      if (y > 6) {
        road(
          [
            [x, y - 4],
            [mid, y - 4],
          ],
          5,
        );
        objects[(y - 5) * w + mid] = rnd() < 0.5 ? 7 : 9;
      }
      end = [right, y - 1];
      x = right + 2 + roll(2);
      y = Math.max(5, Math.min(h - 3, y + roll(5) - 2));
    }
  } else {
    meadows();
    const town = genre === 'town';
    const river: Point[] = Array.from({ length: h }, (_, y) => [
      Math.round(w * (0.5 + (town ? 0 : 0.085 * Math.sin(seed + y * 0.34)))),
      y,
    ]);
    road(river, 2, 1);
    const places = [point(0.2, 0.27), point(0.36, 0.72), point(0.68, 0.38), point(0.8, 0.76)];
    if (town) {
      for (let x = 3; x < w - 2; x += 6) {
        if (Math.abs(x - w * 0.5) < 2) continue;
        road([
          [x, 1],
          [x, h - 2],
        ]);
        for (let y = 2; y < h - 2; y += 5)
          for (const u of [x - 1, x + 1]) {
            const i = y * w + u;
            if (terrain[i] !== 2 && rnd() < 0.4 + 0.6 * d) {
              area([u, y], 0, 1, 7, true);
              objects[i] = 3;
            }
          }
      }
      for (let y = 4; y < h - 1; y += 5)
        road([
          [1, y],
          [w - 2, y],
        ]);
    }
    decor();
    if (town) road([start, places[1], places[2], end]);
    else {
      // Cross the river perpendicular to the bank. Keep two clearings and
      // connect a smaller camp via a northern forest trail.
      const ford = my + roll(3) - 1;
      for (const p of places) area(p, 2, 1, 0);
      road([start, places[1], [places[1][0], ford], [places[2][0], ford], places[2], end]);
      const camp = point(0.31, 0.15);
      road([places[0], camp]);
      place(camp, 'campfire');
      at(camp[0], camp[1] - 1, 'tent');
      for (const x of [river[ford][0] - 3, river[ford][0] + 3]) at(x, ford, 'lamp');
    }
    road([places[0], [places[0][0], places[1][1]], places[1]]);
    road([places[2], [places[3][0], places[2][1]], places[3]]);
    if (town) road([places[0], [places[2][0], places[0][1]], places[2]]);
    places.forEach((p, k) => {
      objects[index(p)] = [7, 8, 6, 9][k];
      if (!town) {
        const site = [-w, -w - 1, -w + 1, 1, -1]
          .map((offset) => index(p) + offset)
          .find((i) => !objects[i] && [0, 4, 6, 7].includes(terrain[i]));
        if (site !== undefined) objects[site] = props.indexOf((['tower', 'house', 'windmill', 'well'] as const)[k]);
      }
    });
  }
  objects[index(start)] = 4;
  objects[index(end)] = 5;
  return map;
}
