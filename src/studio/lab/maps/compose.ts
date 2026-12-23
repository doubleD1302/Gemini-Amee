import {
  blocked,
  checkDesign,
  genres,
  ground,
  props,
  slots,
  themes,
  projections,
  styles,
  lights,
  anchors,
  routeFor,
  traceRoad,
  badMarkers,
  sideScroller,
  onRoad,
  roadOnly,
  routeStops,
  solidProps,
  suggestedTheme,
  type DesignMode,
  type Genre,
  type LockKey,
  type Prop,
  defaultProjection,
  type Layout,
  type Slot,
} from '../mapLayout';
import { paintTiles } from '../mapBrush';
import { generate } from './generate';
import { tr as translate } from '../UI';
import type { Sample, Skins } from './art';

export type Scene = { name: string; map: Layout; skins: Skins };
export const tileNames = (tr = translate) => [
  tr('Nền', 'Base'),
  tr('Tường', 'Wall'),
  tr('Nước', 'Water'),
  tr('Đường', 'Road'),
  tr('Cát', 'Sand'),
  tr('Cầu', 'Bridge'),
  tr('Cỏ', 'Grass'),
  tr('Đất', 'Soil'),
  tr('Cây', 'Tree'),
  tr('Đá', 'Rock'),
  tr('Nhà', 'House'),
  tr('Xuất phát', 'Start'),
  tr('Đích', 'Exit'),
  tr('Quái', 'Enemy'),
  tr('Rương', 'Chest'),
  tr('NPC', 'NPC'),
  tr('Pha lê', 'Crystal'),
  tr('Lúa mì', 'Wheat'),
  tr('Bí ngô', 'Pumpkin'),
  tr('Hàng rào', 'Fence'),
  tr('Cối xay', 'Windmill'),
  tr('Giếng', 'Well'),
  tr('Kiện rơm', 'Hay'),
  tr('Lửa trại', 'Campfire'),
  tr('Lều', 'Tent'),
  tr('Quặng', 'Ore'),
  tr('Nấm', 'Mushroom'),
  tr('Đuốc', 'Torch'),
  tr('Chìa khóa', 'Key'),
  tr('Tháp', 'Tower'),
  tr('Thùng gỗ', 'Crate'),
  tr('Thùng tròn', 'Barrel'),
  tr('Rào chắn', 'Barrier'),
  tr('Cứu thương', 'Medkit'),
  tr('Cờ hiệu', 'Banner'),
  tr('Máy tính', 'Terminal'),
  tr('Lò năng lượng', 'Reactor'),
  tr('Cổng dịch chuyển', 'Portal'),
  tr('Tia laser', 'Laser'),
  tr('Drone', 'Drone'),
  tr('Pin', 'Battery'),
  tr('Đèn đường', 'Street lamp'),
  tr('Ô tô', 'Car'),
  tr('Thuyền', 'Boat'),
  tr('Phao', 'Buoy'),
  tr('Cần cẩu', 'Crane'),
  tr('Biển chỉ', 'Sign'),
  tr('Xu', 'Coin'),
  tr('Gai', 'Spikes'),
  tr('Lò xo', 'Spring'),
  tr('Thang', 'Ladder'),
  tr('Cờ mốc', 'Checkpoint'),
  tr('Cửa', 'Door'),
];
export const packNames = (tr = translate) => [
  tr('Cơ bản', 'Basics'),
  tr('Nông trại', 'Farm'),
  tr('Sinh tồn', 'Survival'),
  tr('Chiến thuật', 'Tactics'),
  tr('Công nghệ', 'Tech'),
  tr('Đô thị & cảng', 'City & port'),
  tr('Đi cảnh', 'Platformer'),
];
export const genreNames = (tr = translate) => [
  tr('Phiêu lưu', 'Adventure'),
  tr('Hầm ngục', 'Dungeon'),
  tr('Quần đảo', 'Islands'),
  tr('Thị trấn', 'Town'),
  tr('Đấu trường', 'Arena'),
  tr('Thủ thành', 'Tower defense'),
  tr('Đường đua', 'Circuit'),
  tr('Đi cảnh', 'Platformer'),
  tr('Nông trại', 'Farm'),
  tr('Sinh tồn', 'Survival'),
  tr('Mê cung', 'Maze'),
  tr('MOBA', 'MOBA'),
  tr('Chiến thuật', 'Tactics'),
  tr('Đột nhập', 'Heist'),
  tr('Trạm vũ trụ', 'Space station'),
  tr('Bến cảng', 'Harbor'),
  tr('Đô thị', 'City'),
  tr('Chạy vượt ải', 'Runner'),
  tr('Leo tầng', 'Ascent'),
  tr('Hầm mỏ', 'Mine'),
  tr('Thành trì', 'Citadel'),
  tr('Đấu trùm', 'Boss fight'),
  tr('Hẻm núi', 'Canyon'),
  tr('Đền nổi', 'Floating shrines'),
  tr('Đảo trên mây', 'Sky islands'),
  tr('Thung lũng tu tiên', 'Cultivation valley'),
];

export const styleNames = (tr = translate) => [
  tr('Tranh vẽ', 'Storybook'),
  tr('Đa giác', 'Low poly'),
  tr('Bản khắc', 'Engraving'),
  tr('Điện tử', 'Synthwave'),
  'Pixel',
];
export const lightNames = (tr = translate) => [
  tr('Ban ngày', 'Daylight'),
  tr('Hoàng hôn', 'Sunset'),
  tr('Ánh trăng', 'Moonlight'),
];

export function searchKey(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
}
const bilingual = (vi: string, en: string) => vi + ' ' + en;
export const genreKeywords = genreNames(bilingual).map((name, i) =>
  searchKey(name + ' ' + genres[i] + (genres[i] === 'valley' ? ' tien hiep xianxia tan thu' : '')),
);

export function requestsNewMap(brief: string) {
  const text = searchKey(brief);
  const request = text.replace(/^(hay|vui long|please|toi muon)\s+/, '');
  return (
    /^(tao|dung|thiet ke|lam) (moi (mot )?(map|ban do)|(mot )?(map|ban do) moi)\b/.test(request) ||
    /^(doi|chuyen) (the loai|map sang|ban do sang)\b/.test(request) ||
    /^(create|generate|build|make) (a )?new (map|level)\b|^change (the )?genre\b/.test(request)
  );
}
export const tileKeywords = tileNames(bilingual).map((name, i) => searchKey(name + ' ' + slots[i]));
export const packKeywords = ['dia hinh terrain', ...packNames(bilingual).map(searchKey)];
export const themeNames = (tr = translate) => [
  tr('Rừng xanh', 'Grove'),
  tr('Mùa thu', 'Autumn'),
  tr('Sa mạc', 'Dunes'),
  tr('Băng tuyết', 'Frost'),
  tr('Chạng vạng', 'Twilight'),
  tr('Núi lửa', 'Volcano'),
  tr('Mùa gặt', 'Harvest'),
  tr('Neon', 'Neon'),
  tr('Biển ngọc', 'Lagoon'),
  tr('Công nghiệp', 'Industrial'),
];
export const layouts = [
  [24, 16],
  [36, 24],
  [54, 36],
  [64, 24],
  [80, 48],
];

// Resolve semantic requests against the actual generated grid. Keep landmarks
// reachable and reserve the paths to objectives before adding solid scenery.
function decorate(map: Layout, requests: { tile: Prop; near: (typeof anchors)[number]; count: number }[]) {
  const { cols, rows, terrain, objects } = map;
  const side = sideScroller(map.genre);
  const route = side ? [objects.indexOf(4), objects.indexOf(5)] : routeFor(map);
  if (!route.length) return false;
  const reserved = new Set(route);
  for (const { tile, near, count } of requests) {
    const region = anchors.indexOf(near);
    const focus =
      side && near === 'midway'
        ? Math.floor(rows / 2) * cols + Math.floor(cols / 2)
        : region < 9
          ? Math.floor((((region % 3) + 0.5) * cols) / 3) +
            cols * Math.floor(((Math.floor(region / 3) + 0.5) * rows) / 3)
          : route[Math.round(((region - 9) * (route.length - 1)) / 2)];
    const distance = (i: number) =>
      ((i % cols) - (focus % cols)) ** 2 + (Math.floor(i / cols) - Math.floor(focus / cols)) ** 2;
    const solid = solidProps.includes(tile);
    if (side) {
      if (solid) return false;
      const ledges = terrain.flatMap((_, i) =>
        !objects[i] && !blocked(map, i) && [1, 5].includes(terrain[i + cols]) ? [i] : [],
      );
      if (ledges.length < count) return false;
      ledges.sort((a, b) => distance(a) - distance(b));
      for (const i of ledges.slice(0, count)) objects[i] = props.indexOf(tile);
      continue;
    }
    const placed: number[] = [];
    for (let n = 0; n < count; n++) {
      const parent = new Int32Array(objects.length).fill(-1);
      const queue = [route[0]];
      parent[route[0]] = route[0];
      let best = -1,
        score = Infinity;
      for (const i of queue) {
        if (
          !objects[i] &&
          (!solid || (!reserved.has(i) && ![3, 5].includes(terrain[i]))) &&
          !(tile === 'crystal' && map.genre === 'circuit' && [3, 5].includes(terrain[i]))
        ) {
          const crowded = placed.some(
            (j) =>
              Math.max(Math.abs((i % cols) - (j % cols)), Math.abs(Math.floor(i / cols) - Math.floor(j / cols))) < 2,
          );
          const cost = distance(i) + (crowded ? 10 : 0) + (tile === 'tree' && terrain[i] !== 6 ? 3 : 0);
          if (cost < score) {
            best = i;
            score = cost;
          }
        }
        for (const j of [i - 1, i + 1, i - cols, i + cols]) {
          if (parent[j] !== -1 || Math.abs((j % cols) - (i % cols)) > 1 || blocked(map, j)) continue;
          parent[j] = i;
          queue.push(j);
        }
      }
      if (best < 0) return false;
      placed.push(best);
      objects[best] = props.indexOf(tile);
      for (let i = best; !reserved.has(i); i = parent[i]) reserved.add(i);
    }
  }
  return true;
}

// Never execute model output. Only apply bounded, named operations to a local copy.
export function composePlan(
  raw: string,
  base: Scene,
  mode: DesignMode,
  samples: Sample[],
  locks: LockKey[] = [],
  targetGenre?: Genre,
  cli = false,
) {
  const invalid = (): never => {
    throw Error(
      translate(
        'AI trả về bố cục không hợp lệ. Hãy thử lại với mô tả cụ thể hơn.',
        'Invalid AI layout. Try a more specific brief.',
      ),
    );
  };
  let plan;
  if (raw.length > 64000) return invalid();
  try {
    plan = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    if (mode === 'restyle' && plan && plan.paint === undefined) plan.paint = [];
  } catch {
    return invalid();
  }
  const number = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : invalid();
  if (
    !plan ||
    typeof plan !== 'object' ||
    !Array.isArray(plan.paint) ||
    plan.paint.length > 160 ||
    !Array.isArray(plan.landmarks ?? []) ||
    (plan.landmarks?.length || 0) > 12 ||
    (mode === 'restyle' && (plan.paint.length || plan.landmarks?.length)) ||
    (mode === 'new' &&
      !plan.paint.length &&
      !plan.genre &&
      !targetGenre &&
      !plan.bindings?.length &&
      !plan.landmarks?.length) ||
    !Array.isArray(plan.bindings ?? []) ||
    (plan.bindings?.length || 0) > slots.length
  )
    return invalid();
  const size =
    mode === 'new' && plan.size !== undefined
      ? (layouts.find(([w, h]) => plan.size === w + 'x' + h) ?? invalid())
      : [base.map.cols, base.map.rows];
  const [cols, rows] = size;
  const pick = <K extends LockKey>(key: K, fallback: Layout[K]): Layout[K] =>
    locks.includes(key) ? base.map[key] : (plan[key] ?? fallback);
  const genre = mode === 'new' ? (targetGenre ?? pick('genre', base.map.genre)) : base.map.genre;
  const changed = genre !== base.map.genre;
  const theme = pick('theme', changed ? suggestedTheme[genre] : base.map.theme);
  const projection = pick('projection', changed ? defaultProjection(genre) : base.map.projection);
  const style = pick('style', base.map.style ?? 'pixel') ?? 'pixel';
  const light = pick('light', base.map.light ?? 'day') ?? 'day';
  if (
    !themes.includes(theme) ||
    !genres.includes(genre) ||
    !projections.includes(projection) ||
    !styles.includes(style) ||
    !lights.includes(light)
  )
    return invalid();
  const settings = {
    cols,
    rows,
    genre,
    projection,
    theme,
    style,
    light,
    seed: number(plan.seed ?? base.map.seed, 1, 999),
    density: number(plan.density ?? base.map.density, 0, 100),
  };
  if (cli && mode === 'new' && (!plan.layout || !plan.design || !plan.paint.length))
    throw Error(
      translate(
        'CLI chưa gửi đủ bố cục và bộ asset. Hãy tạo lại bản nháp.',
        'CLI returned an incomplete layout or asset kit. Regenerate the proposal.',
      ),
    );
  const fresh = () => {
    if (!plan.layout) return generate(settings);
    const { fill, start, exit } = plan.layout;
    if (!ground.includes(fill)) return invalid();
    const terrain = Array<number>(cols * rows).fill(ground.indexOf(fill));
    const objects = Array<number>(cols * rows).fill(0);
    const index = (p: number[]) =>
      Array.isArray(p) && p.length === 2 ? number(p[1], 0, rows - 1) * cols + number(p[0], 0, cols - 1) : invalid();
    const from = index(start),
      to = index(exit);
    if (from === to) return invalid();
    objects[from] = 4;
    objects[to] = 5;
    return { ...settings, terrain, objects, landscape: 2 as const };
  };
  const map: Layout =
    mode === 'new' ? fresh() : { ...base.map, theme, projection, style, light, objects: base.map.objects.slice() };
  if (plan.design !== undefined) {
    const design = checkDesign(plan.design);
    if (
      cli &&
      mode === 'new' &&
      (!design.assets.some((a) => a.role === 'hero') || !design.assets.some((a) => a.role !== 'hero'))
    )
      return invalid();
    if (mode === 'edit' && base.map.design)
      design.assets = checkDesign({
        ...design,
        assets: [
          ...base.map.design.assets.filter((a) => !design.assets.some((b) => a.role === b.role)),
          ...design.assets,
        ],
      }).assets;
    map.design = design;
  }
  for (const op of plan.paint) {
    if (!op || !['dot', 'box', 'line', 'ellipse', 'trail', 'scatter'].includes(op.shape) || typeof op.tile !== 'string')
      return invalid();
    const layer = ground.includes(op.tile) ? 'terrain' : 'objects';
    const tile = layer === 'terrain' ? ground.indexOf(op.tile) : props.indexOf(op.tile);
    if (tile < 0) return invalid();
    const pos = (x: number, y: number) => number(y, 0, rows - 1) * cols + number(x, 0, cols - 1);
    // A trail travels through its waypoints on the four-way gameplay grid.
    // The model need not know the exact position of a generated river.
    if (op.shape === 'trail') {
      if (op.tile !== 'road' || !Array.isArray(op.points) || op.points.length < 2 || op.points.length > 16)
        return invalid();
      const terrain = (map.terrain = map.terrain.slice());
      const pave = (x: number, y: number) => {
        const i = y * cols + x;
        terrain[i] = [2, 5].includes(terrain[i]) ? 5 : 3;
        if (solidProps.includes(props[map.objects[i]])) map.objects[i] = 0;
      };
      let last = -1;
      for (const pair of op.points) {
        if (!Array.isArray(pair) || pair.length !== 2) return invalid();
        const next = pos(pair[0], pair[1]);
        if (last >= 0) traceRoad(last % cols, Math.floor(last / cols), pair[0], pair[1], pave);
        last = next;
      }
      continue;
    }
    const from = pos(op.x, op.y),
      to = op.shape === 'dot' ? from : pos(op.x2, op.y2);
    if (op.shape === 'scatter') {
      if (layer !== 'objects' || tile < 1 || [4, 5].includes(tile)) return invalid();
      const chance = number(op.chance, 1, 100);
      for (let y = Math.min(op.y, op.y2); y <= Math.max(op.y, op.y2); y++)
        for (let x = Math.min(op.x, op.x2); x <= Math.max(op.x, op.x2); x++) {
          const i = y * cols + x;
          let hash = Math.imul(i + map.seed * 971, 0x9e3779b1);
          hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
          if (!map.objects[i] && [0, 4, 6, 7].includes(map.terrain[i]) && (hash >>> 0) % 100 < chance)
            map.objects[i] = tile;
        }
      continue;
    }
    if (op.shape === 'ellipse') {
      if (layer !== 'terrain') return invalid();
      const terrain = (map.terrain = map.terrain.slice());
      const rx = (Math.abs(op.x2 - op.x) + 1) / 2,
        ry = (Math.abs(op.y2 - op.y) + 1) / 2;
      const cx = (op.x2 + op.x) / 2,
        cy = (op.y2 + op.y) / 2;
      for (let y = Math.min(op.y, op.y2); y <= Math.max(op.y, op.y2); y++)
        for (let x = Math.min(op.x, op.x2); x <= Math.max(op.x, op.x2); x++)
          if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) terrain[y * cols + x] = tile;
      continue;
    }
    const markers = layer === 'terrain' ? [] : [4, 5];
    if (
      markers.includes(tile) &&
      (op.shape !== 'dot' || (markers.includes(map.objects[to]) && map.objects[to] !== tile))
    )
      return invalid();
    map[layer] = paintTiles(map[layer], cols, from, to, {
      tool: op.shape === 'box' ? 'box' : 'line',
      tile,
      radius: 0,
      markers,
    });
  }
  if (plan.landmarks?.length) {
    const requests = plan.landmarks.map((item: { tile: Prop; near: string; count?: number }) => {
      if (
        !item ||
        !anchors.some((a) => a === item.near) ||
        props.indexOf(item.tile) < 1 ||
        ['start', 'exit', 'boat', 'buoy'].includes(item.tile)
      )
        return invalid();
      return { ...item, count: number(item.count ?? 1, 1, 5) };
    });
    if (!decorate(map, requests))
      throw Error(
        translate(
          'Không đủ ô trống có đường tới để đặt vật thể. Hãy giảm số lượng hoặc đổi vùng.',
          'Too few reachable cells for landmarks. Try fewer objects or another region.',
        ),
      );
  }
  if (
    cli &&
    mode === 'new' &&
    !map.design?.assets.some((a) => a.role !== 'hero' && map.objects.includes(props.indexOf(a.role)))
  )
    return invalid();
  const skins = { ...base.skins };
  const assigned = new Set<Slot>();
  for (const binding of plan.bindings ?? []) {
    if (!binding || !slots.includes(binding.tile) || assigned.has(binding.tile)) return invalid();
    assigned.add(binding.tile);
    skins[binding.tile as Slot] = samples[number(binding.sample, 1, samples.length) - 1];
  }
  if (
    mode !== 'new' &&
    JSON.stringify(map.design) === JSON.stringify(base.map.design) &&
    slots.every((slot) => skins[slot] === base.skins[slot]) &&
    map.terrain.every((t, i) => t === base.map.terrain[i] && map.objects[i] === base.map.objects[i]) &&
    theme === base.map.theme &&
    style === (base.map.style ?? 'pixel') &&
    light === (base.map.light ?? 'day') &&
    projection === base.map.projection
  )
    return invalid();
  const name =
    mode === 'new' && typeof plan.name === 'string' && plan.name.trim() ? plan.name.trim().slice(0, 80) : base.name;
  const summary = typeof plan.summary === 'string' ? plan.summary.slice(0, 300) : '';
  return { scene: { map, skins, name }, summary };
}

export { badMarkers };

// A separate, reviewable repair. Prefer walking farther over destroying scenery.
// Four-way search uses two queues because carving one cell costs exactly one.
export function repairRoute(original: Layout): Layout | undefined {
  const map = { ...original, objects: original.objects.slice(), terrain: original.terrain.slice() };
  const { objects, terrain, genre, cols } = map;
  if (sideScroller(genre)) {
    for (const flag of [4, 5]) {
      const i = objects.indexOf(flag);
      if (i < 0 || i + cols >= terrain.length || [4, 5].includes(objects[i + cols])) return;
      if (blocked(map, i)) terrain[i] = 0;
      if (![1, 5].includes(terrain[i + cols])) terrain[i + cols] = 5;
    }
    return !badMarkers(map) ? map : undefined;
  }
  const needsWork = (i: number) => blocked(map, i) || (roadOnly(genre) && !onRoad(map, i));
  let from = objects.indexOf(4);
  for (const target of routeStops(map)) {
    const parent = new Int32Array(objects.length).fill(-1);
    parent[from] = from;
    let frontier = [from];
    while (frontier.length && parent[target] < 0) {
      const next: number[] = [];
      for (const i of frontier) {
        for (const j of [i - 1, i + 1, i - cols, i + cols]) {
          if (parent[j] !== -1 || Math.abs((j % cols) - (i % cols)) > 1) continue;
          if (genre === 'circuit' && objects[j] === 9 && !onRoad(map, j)) continue;
          parent[j] = i;
          (needsWork(j) ? next : frontier).push(j);
        }
      }
      frontier = next;
    }
    if (parent[target] < 0) return;
    for (let i = target; ; i = parent[i]) {
      if (needsWork(i)) {
        if (!onRoad(map, i)) terrain[i] = terrain[i] === 2 ? 5 : 3;
        if (solidProps.includes(props[objects[i]])) objects[i] = 0;
      }
      if (i === from) break;
    }
    from = target;
  }
  return routeFor(map).length ? map : undefined;
}
