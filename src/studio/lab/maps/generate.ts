import { random } from '../terrain';
import { props, defaultProjection, traceRoad, type Prop, type Layout, type Settings } from '../mapLayout';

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
  const map: Layout = {
    ...settings,
    landscape: 2,
    projection: settings.projection ?? defaultProjection(genre),
    terrain,
    objects,
  };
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
      traceRoad(x, y, a, b, (col, row) => {
        const bridge = tile === 3 && !r && [2, 5].includes(terrain[row * w + col]);
        area([col, row], r, r, bridge ? 5 : tile, true);
      });
    }
  }
  // A low-frequency field keeps trees in stands, with clearings between them.
  // Keep its phase independent of the number of decorations.
  const woodland = (x: number, y: number) =>
    Math.sin(x * 0.39 + y * 0.25 + seed) +
    Math.cos(y * 0.58 - x * 0.23 - seed * 2.3) +
    0.56 * Math.sin(x * 0.83 + y * 0.72 + seed * 0.7);
  const decor = () =>
    each((x, y, i) => {
      const v = terrain[i];
      if (objects[i] || ![0, 4, 6, 7].includes(v)) return;
      const edge = Math.min(x, w - 1 - x, y, h - 1 - y);
      const cover = (v === 6 ? 0.59 : v === 4 ? 0.07 : 0.16) + Math.max(0, 2 - edge) * 0.24;
      if (rnd() < d * Math.max(0, cover + woodland(x, y) * 0.18)) at(x, y, v === 4 || rnd() < 0.17 ? 'rock' : 'tree');
    });
  function meadows() {
    each((x, y, i) => {
      const cover = woodland(x, y);
      terrain[i] = cover > 0.48 ? 6 : cover < -1.94 ? 7 : 0;
    });
  }
  // Branching footpaths follow smooth arcs between landmarks. Only the
  // centreline crosses the stream so bridges always have a single deck.
  function trail(points: Point[]) {
    const line: Point[] = [points[0]];
    for (let n = 1; n < points.length; n++) {
      const [x, y] = points[n - 1],
        [u, v] = points[n];
      const length = Math.max(1, Math.hypot(u - x, v - y));
      const bend = (rnd() - 0.5) * Math.min(length * 0.5, 5);
      for (let k = 1; k <= length; k++) {
        const t = k / length,
          offset = (Math.sin(t * Math.PI) * bend) / length;
        const col = Math.max(0, Math.min(w - 1, Math.round(x + (u - x) * t - (v - y) * offset)));
        const row = Math.max(0, Math.min(h - 1, Math.round(y + (v - y) * t + (u - x) * offset)));
        line.push([col, row]);
      }
      line.push([u, v]);
    }
    // Keep the curved guide on dry land. Detour around a river bend instead
    // of converting its shoreline into a diagonal staircase of bridge tiles.
    const dry = (i: number) => terrain[i] !== 2 && terrain[i] !== 5;
    let last = index(line[0]);
    terrain[last] = 3;
    for (const p of line) {
      const target = index(p);
      if (target === last || !dry(target)) continue;
      const parent = new Map<number, number>([[last, last]]);
      const queue = [last];
      for (const i of queue) {
        if (parent.has(target)) break;
        for (const j of [i - w, i + w, i + 1, i - 1]) {
          if (j < 0 || j >= terrain.length || Math.abs((j % w) - (i % w)) > 1 || !dry(j) || parent.has(j)) continue;
          parent.set(j, i);
          queue.push(j);
        }
      }
      if (!parent.has(target)) continue;
      for (let i = target; i !== last; i = parent.get(i)!) terrain[i] = 3;
      last = target;
    }
  }
  function riverside() {
    meadows();
    const phase = rnd() * Math.PI * 2 + seed;
    const centers = Array.from({ length: h }, (_, y) => {
      const s = y / h;
      return w * (0.5 + 0.075 * Math.sin(phase + 7 * s) + 0.035 * Math.sin(phase * 2 + 14 * s));
    });
    each((x, y, i) => {
      const dist = Math.abs(x - centers[y]);
      const radius = Math.max(1.1, w * (0.045 + 0.015 * Math.sin(phase + y * 0.43)));
      if (dist <= radius) terrain[i] = 2;
      else if (dist <= radius + 0.85 && woodland(x, y) > -0.5) terrain[i] = 4;
    });
    return centers;
  }
  let start = point(0.08, 0.76),
    end = point(0.91, 0.19);
  if (genre === 'valley' || genre === 'adventure' || genre === 'town') {
    const valley = genre === 'valley',
      town = genre === 'town';
    const river = riverside();
    const village = point(0.21 + rnd() * 0.05, 0.66 + rnd() * 0.1);
    const hill = point(0.76 + rnd() * 0.05, 0.21 + rnd() * 0.09);
    const grove = point(0.14 + rnd() * 0.12, 0.18 + rnd() * 0.1);
    const shore = point(0.76 + rnd() * 0.09, 0.71 + rnd() * 0.09);
    const ford = Math.round(h * (0.44 + rnd() * 0.16));
    const banks = (y: number): [Point, Point] => {
      let a = Math.round(river[y]),
        b = a;
      while (terrain[y * w + a] === 2) a--;
      while (terrain[y * w + b] === 2) b++;
      return [
        [a, y],
        [b, y],
      ];
    };
    start = point(0.08, 0.81);
    end = valley ? hill : point(0.92, 0.15);
    const pond = point(town ? 0.9 : 0.78, town ? 0.5 : 0.88);
    area(pond, Math.floor(w * 0.1), Math.max(1, Math.floor(h * 0.08)), 2);
    area([pond[0] - 2, pond[1] - 1], Math.floor(w * 0.065), Math.floor(h * 0.07), 2);
    const wide = Math.max(2, Math.round(w * 0.102));
    const deep = Math.max(1, Math.round(h * 0.092));
    area(village, wide, deep, 0);
    area(hill, wide, deep, 0);
    area(grove, 2, 1, 0);
    area(shore, 1, 1, 0);
    const [west, east] = banks(ford);
    if (valley) {
      area(hill, Math.min(3, wide), 2, 4);
      area(hill, 1, 1, 3);
    }
    trail([start, village, west]);
    road([west, east]);
    trail([east, point(0.69, 0.43), hill, end]);
    trail([village, point(0.12, 0.46), grove]);
    trail([east, shore, point(0.91, 0.57), hill]);
    if (town || valley) {
      const [a, b] = banks(Math.round(h * (town ? 0.74 : 0.21)));
      trail([town ? village : grove, a]);
      road([a, b]);
      trail([b, town ? shore : hill]);
    }
    if (town) {
      // Build frontage on either side of two neighbourhood streets.
      for (const [cx, cy] of [grove, village, hill, shore]) {
        const r = Math.max(2, Math.floor(w * 0.12));
        for (let u = cx - r; u <= cx + r; u++) {
          if (![2, 5].includes(terrain[cy * w + u])) terrain[cy * w + u] = 3;
        }
        for (let x = cx - r; x <= cx + r; x += 3) {
          for (const dir of [-1, 1]) {
            const y = cy + dir * 2,
              i = y * w + x;
            if (y < 0 || y >= h || [2, 3, 5].includes(terrain[i]) || rnd() > 0.54 + d * 0.46) continue;
            terrain[i] = 7;
            at(x, y, 'house');
            if (![2, 5].includes(terrain[i - dir * w])) terrain[i - dir * w] = 3;
          }
        }
      }
    }
    // Scatter solid props around each site, leaving its paths unobstructed.
    const near = ([cx, cy]: Point, key: Prop, dx: number, dy: number) => {
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, -1],
        [0, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const x = cx + dx + u,
          y = cy + dy + v,
          i = y * w + x;
        if (x < 0 || x >= w || y < 0 || y >= h || objects[i] || [2, 3, 5].includes(terrain[i])) continue;
        at(x, y, key);
        return;
      }
    };
    for (const s of [-1, 1]) {
      if (!town) near(village, 'house', s * Math.min(wide, 3), -2);
      near(hill, valley ? 'tower' : 'tree', (valley && w >= 32 ? 3 : 2) * s, -1);
      near(hill, valley ? 'lamp' : 'banner', 2 * s, 1);
      if (valley) near(hill, 'tree', 3 * s, -2);
    }
    near(village, 'well', -1, 2);
    near(village, 'sign', -3, 0);
    near(grove, town ? 'windmill' : valley ? 'house' : 'tent', -1, -1);
    near(shore, town ? 'crane' : 'rock', 1, -1);
    if (valley) {
      near(hill, 'house', -1, -Math.min(3, hill[1] - 1));
      near(grove, 'crystal', 1, -1);
      near(village, 'tree', 0, -2);
      for (const bank of [west, east]) near(bank, 'lamp', 0, -1);
    }
    place(village, 'npc');
    place(grove, town ? 'npc' : valley ? 'key' : 'campfire');
    place(shore, 'chest');
    place(west, 'sign');
    if (!valley) place(hill, town ? 'npc' : 'enemy');
    if (!town && !valley) {
      near(grove, 'chest', -1, 0);
      near(shore, 'crystal', -1, 0);
      near(hill, 'tower', 1, -2);
    }
    const sites = objects.flatMap((v, i) => (v ? [i] : []));
    sites.push(index(start), index(end));
    terrain.forEach((tile, i) => {
      if (tile === 5) sites.push(i);
    });
    decor();
    // The outer forest frames the clearings. Leave enough space for the
    // crowns in front of a building or an objective in both projections.
    each((x, y, i) => {
      if (objects[i] || ![0, 6].includes(terrain[i])) return;
      const edge = Math.min(x, w - x - 1, y, h - y - 1);
      if (edge < 2 && rnd() < Math.min(1, d * 3) * (edge ? 0.27 : 0.58)) at(x, y, rnd() < 0.84 ? 'tree' : 'rock');
      else if (terrain[i] === 6 && rnd() < 0.07 * d) at(x, y, 'mushroom');
    });
    for (const i of sites)
      for (let y = -1; y <= 2; y++)
        for (let x = -1; x <= 2; x++) {
          const j = i + x + y * w;
          if (Math.abs((j % w) - (i % w)) > 2 || j < 0 || j >= objects.length) continue;
          if (objects[j] === 1 || objects[j] === 2) objects[j] = 0;
        }
  } else if (genre === 'citadel') {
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
        const cover = Math.sin(0.75 * x + seed) + Math.cos(0.93 * y - seed);
        const tile = barrier ? 1 : y === mid ? 3 : cover > 1.8 - 0.98 * d ? 1 : Math.abs(y - mid) <= 2 ? 4 : 0;
        for (const i of [y * w + x, y * w + w - 1 - x]) {
          terrain[i] = tile;
          if (!barrier && tile === 0 && x === 4 && Math.abs(y - mid) === 2) objects[i] = props.indexOf('medkit');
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
  }
  objects[index(start)] = 4;
  objects[index(end)] = 5;
  return map;
}
