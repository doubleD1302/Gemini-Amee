// Shared with the desktop renderer and the Tiled exporter. Keep slot order stable.
export const genres = [
  'adventure',
  'dungeon',
  'islands',
  'town',
  'arena',
  'defense',
  'circuit',
  'platform',
  'farm',
  'survival',
  'maze',
  'moba',
  'tactics',
  'heist',
  'station',
  'harbor',
  'city',
  'runner',
  'ascent',
  'mine',
  'citadel',
  'boss',
  'canyon',
  'shrines',
  'skyway',
] as const;
export const themes = [
  'grove',
  'autumn',
  'dunes',
  'frost',
  'twilight',
  'volcano',
  'harvest',
  'neon',
  'lagoon',
  'steel',
] as const;
export const projections = ['top', 'iso', 'side', 'oblique'] as const;
export const styles = ['storybook', 'facets', 'ink', 'synth', 'pixel'] as const;
export const lights = ['day', 'sunset', 'moon'] as const;
export type ArtStyle = (typeof styles)[number];
export type Light = (typeof lights)[number];
export type DesignMode = 'new' | 'edit' | 'restyle';
export const lockKeys = ['genre', 'projection', 'theme', 'style', 'light'] as const;
export type LockKey = (typeof lockKeys)[number];
export const anchors = [
  'nw',
  'north',
  'ne',
  'west',
  'center',
  'east',
  'sw',
  'south',
  'se',
  'start',
  'midway',
  'exit',
] as const;
export type Projection = (typeof projections)[number];
export const ground = ['ground', 'wall', 'water', 'road', 'sand', 'bridge', 'grass', 'soil'] as const;
export const objectPacks = [
  ['tree', 'rock', 'house', 'start', 'exit', 'enemy', 'chest', 'npc', 'crystal'],
  ['wheat', 'pumpkin', 'fence', 'windmill', 'well', 'hay'],
  ['campfire', 'tent', 'ore', 'mushroom', 'torch', 'key'],
  ['tower', 'crate', 'barrel', 'barricade', 'medkit', 'banner'],
  ['terminal', 'reactor', 'portal', 'laser', 'drone', 'battery'],
  ['lamp', 'car', 'boat', 'buoy', 'crane', 'sign'],
  ['coin', 'spikes', 'spring', 'ladder', 'checkpoint', 'door'],
] as const;
export const props = ['empty', ...objectPacks.flat()] as const;
export type Prop = (typeof props)[number];
export const solidProps: Prop[] = [
  'tree',
  'rock',
  'house',
  'fence',
  'windmill',
  'well',
  'hay',
  'tent',
  'ore',
  'tower',
  'crate',
  'barrel',
  'barricade',
  'terminal',
  'reactor',
  'car',
  'crane',
];
const solids = new Set(solidProps.map((p) => props.indexOf(p)));
export const slots = [...ground, ...props.slice(1)];
export const unit = 24;
// The first 22 rows retain every existing ID. Styled maps append eight
// variations of open terrain and eight versions each of tree, rock and house.
export const atlasCols = 8,
  baseRows = 22,
  terrainBase = baseRows * atlasCols,
  propBase = terrainBase + 8 * atlasCols,
  atlasRows = baseRows + 8 + 3;
export const rowsForVersion = (version: number, style?: ArtStyle) =>
  version === 1 ? 18 : style ? atlasRows : baseRows;
export const terrainKind = (id: number) => (id < 128 || (id >= terrainBase && id < propBase) ? id % atlasCols : -1);
export type Genre = (typeof genres)[number];
export type Theme = (typeof themes)[number];
export const sideScroller = (genre: Genre) => ['platform', 'runner', 'ascent', 'skyway'].includes(genre);
export const defaultProjection = (genre: Genre): Projection =>
  sideScroller(genre)
    ? 'side'
    : ['citadel', 'canyon'].includes(genre)
      ? 'oblique'
      : ['tactics', 'moba', 'farm', 'city', 'harbor', 'shrines'].includes(genre)
        ? 'iso'
        : 'top';
export const suggestedTheme: Partial<Record<Genre, Theme>> = {
  citadel: 'autumn',
  boss: 'volcano',
  canyon: 'dunes',
  shrines: 'lagoon',
  skyway: 'twilight',
  farm: 'harvest',
  survival: 'grove',
  maze: 'twilight',
  moba: 'grove',
  tactics: 'dunes',
  heist: 'steel',
  station: 'neon',
  harbor: 'lagoon',
  city: 'steel',
  runner: 'neon',
  ascent: 'frost',
  mine: 'volcano',
};
export type Slot = (typeof slots)[number];
export type Layer = 'terrain' | 'objects';
export interface Settings {
  cols: number;
  rows: number;
  genre: Genre;
  theme: Theme;
  seed: number;
  density: number;
  projection: Projection;
  style?: ArtStyle;
  light?: Light;
}
export interface Layout extends Settings {
  terrain: number[];
  objects: number[];
}
export interface StoredMap extends Layout {
  version: 1 | 2;
  atlas: string;
  skins: Partial<Record<Slot, string>>;
}

export function checkMap(data: StoredMap): StoredMap {
  const fail = () => {
    throw Error('Map Studio · Invalid map data');
  };
  const integer = (v: number, a: number, b: number) => Number.isInteger(v) && v >= a && v <= b;
  const { version, atlas, cols, rows, genre, theme, seed, density, terrain, objects } = data;
  const projection = version === 1 ? (genre === 'platform' ? 'side' : 'top') : data.projection;
  const { style, light } = data;
  if (
    (version !== 1 && version !== 2) ||
    !projections.includes(projection) ||
    (style !== undefined && !styles.includes(style)) ||
    (light !== undefined && (!style || !lights.includes(light))) ||
    (version === 1 && (genres.indexOf(genre) >= 8 || themes.indexOf(theme) >= 6)) ||
    typeof atlas !== 'string' ||
    !/^[a-f0-9]{64}$/.test(atlas) ||
    !integer(cols, 20, 80) ||
    !integer(rows, 14, 48) ||
    !integer(seed, 1, 999) ||
    !integer(density, 0, 100) ||
    !genres.includes(genre) ||
    !themes.includes(theme)
  )
    fail();
  const valid = (values: number[], length: number) =>
    Array.isArray(values) &&
    values.length === cols * rows &&
    Array.from(values).every((v) => integer(v, 0, length - 1));
  if (!valid(terrain, ground.length) || !valid(objects, version === 1 ? 10 : props.length)) fail();
  for (const marker of [4, 5])
    if (objects.indexOf(marker) < 0 || objects.indexOf(marker) !== objects.lastIndexOf(marker)) fail();
  const skins: StoredMap['skins'] = {};
  for (const key of version === 1 ? slots.slice(0, 17) : slots) {
    const name = data.skins?.[key];
    if (typeof name === 'string' && name.trim()) skins[key] = name.trim().slice(0, 80);
  }
  return {
    version,
    projection,
    ...(version === 2 && style ? { style, ...(light && { light }) } : {}),
    atlas,
    cols,
    rows,
    genre,
    theme,
    seed,
    density,
    terrain: terrain.slice(),
    objects: objects.slice(),
    skins,
  };
}

// A terrain column has 16 edge variants (north, east, south, west).
export function tileIndex(m: Layout, i: number, layer: Layer) {
  const variant = () => Math.imul(i ^ (m.seed * 193), 0x9e3779b1) >>> 29;
  if (layer === 'objects') {
    const p = m.objects[i];
    if (m.style && p >= 1 && p <= 3) return propBase + (p - 1) * atlasCols + variant();
    return p ? 127 + p : -1;
  }
  const { cols: w, terrain: a } = m,
    v = a[i];
  const borders =
    Number(i >= w && a[i - w] !== v) +
    2 * Number(i % w < w - 1 && a[i + 1] !== v) +
    4 * Number(i + w < a.length && a[i + w] !== v) +
    8 * Number(i % w > 0 && a[i - 1] !== v);
  return m.style && !borders ? terrainBase + variant() * atlasCols + v : borders * atlasCols + v;
}
export function blocked(m: Layout, i: number) {
  const tile = m.terrain[i];
  return tile === 1 || tile === 2 || (sideScroller(m.genre) && tile === 5) || solids.has(m.objects[i]);
}
export function badMarkers(map: Layout) {
  return [4, 5].some((v) => {
    const i = map.objects.indexOf(v);
    return i < 0 || blocked(map, i) || (sideScroller(map.genre) && ![1, 5].includes(map.terrain[i + map.cols]));
  });
}
export const roadOnly = (genre: Genre) => genre === 'circuit' || genre === 'defense';
export const onRoad = (m: Layout, i: number) => m.terrain[i] === 3 || m.terrain[i] === 5;

// Both the editor and exported route use four-way travel. Defense units and
// racers stay on the road. Crystals on a circuit mark clockwise checkpoints.
export function routeStops(m: Layout) {
  const { cols: w, objects, genre } = m;
  const start = objects.indexOf(4),
    end = objects.indexOf(5);
  const stops: number[] = [];
  if (genre === 'circuit') {
    const angle = (i: number) => Math.atan2(Math.floor(i / w) - (m.rows - 1) / 2, (i % w) - (w - 1) / 2);
    const turn = (i: number) => (angle(i) - angle(start) + 2 * Math.PI) % (2 * Math.PI);
    objects.forEach((v, i) => {
      if (v === 9 && onRoad(m, i)) stops.push(i);
    });
    if (stops.length > 64) return [];
    stops.sort((a, b) => turn(a) - turn(b));
  }
  stops.push(end);
  return stops;
}
export function routeFor(m: Layout): number[] {
  const { cols: w, objects, genre } = m;
  const start = objects.indexOf(4),
    end = objects.indexOf(5);
  const open = (i: number) => (!roadOnly(genre) || onRoad(m, i)) && !blocked(m, i);
  if (sideScroller(genre) || start < 0 || end < 0 || !open(start) || !open(end)) return [];
  const stops = routeStops(m);
  if (!stops.length) return [];
  const path = [start];
  const parent = new Int32Array(objects.length);
  for (const target of stops) {
    const from = path.at(-1)!;
    const queue = [from];
    parent.fill(-1);
    parent[from] = from;
    for (const i of queue) {
      if (i === target) break;
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (j < 0 || j >= objects.length || Math.abs((i % w) - (j % w)) > 1 || parent[j] !== -1 || !open(j)) continue;
        parent[j] = i;
        queue.push(j);
      }
    }
    if (parent[target] === -1) return [];
    const leg = [];
    for (let i = target; i !== from; i = parent[i]) leg.push(i);
    path.push(...leg.reverse());
  }
  return path;
}
