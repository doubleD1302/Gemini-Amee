import {
  blocked,
  genres,
  ground,
  props,
  slots,
  themes,
  projections,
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
];

export function searchKey(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
}
const bilingual = (vi: string, en: string) => vi + ' ' + en;
export const genreKeywords = genreNames(bilingual).map((name, i) => searchKey(name + ' ' + genres[i]));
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

// Never execute model output. Only apply bounded, named operations to a local copy.
export function composePlan(raw: string, base: Scene, mode: 'new' | 'edit', samples: Sample[]) {
  const invalid = (): never => {
    throw Error(
      translate(
        'AI trả về bố cục không hợp lệ. Hãy thử lại với mô tả cụ thể hơn.',
        'Invalid AI layout. Try a more specific brief.',
      ),
    );
  };
  let plan;
  try {
    plan = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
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
    (mode === 'new' && !plan.paint.length && !plan.genre && !plan.bindings?.length) ||
    !Array.isArray(plan.bindings ?? []) ||
    (plan.bindings?.length || 0) > slots.length
  )
    return invalid();
  const { cols, rows } = base.map;
  const theme = plan.theme ?? base.map.theme,
    genre = mode === 'new' ? (plan.genre ?? base.map.genre) : base.map.genre;
  const projection =
    plan.projection ?? (mode === 'new' && genre !== base.map.genre ? defaultProjection(genre) : base.map.projection);
  if (!themes.includes(theme) || !genres.includes(genre) || !projections.includes(projection)) return invalid();
  const map =
    mode === 'new'
      ? generate({
          cols,
          rows,
          genre,
          projection,
          theme,
          seed: number(plan.seed ?? base.map.seed, 1, 999),
          density: number(plan.density ?? base.map.density, 0, 100),
        })
      : { ...base.map, theme, projection };
  for (const op of plan.paint) {
    if (!op || !['dot', 'box', 'line'].includes(op.shape) || typeof op.tile !== 'string') return invalid();
    const layer = ground.includes(op.tile) ? 'terrain' : 'objects';
    const tile = layer === 'terrain' ? ground.indexOf(op.tile) : props.indexOf(op.tile);
    if (tile < 0) return invalid();
    const pos = (x: number, y: number) => number(y, 0, rows - 1) * cols + number(x, 0, cols - 1);
    const from = pos(op.x, op.y),
      to = op.shape === 'dot' ? from : pos(op.x2, op.y2);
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
  const skins = { ...base.skins };
  const assigned = new Set<Slot>();
  for (const binding of plan.bindings ?? []) {
    if (!binding || !slots.includes(binding.tile) || assigned.has(binding.tile)) return invalid();
    assigned.add(binding.tile);
    skins[binding.tile as Slot] = samples[number(binding.sample, 1, samples.length) - 1];
  }
  if (
    mode === 'edit' &&
    !plan.paint.length &&
    !plan.bindings?.length &&
    theme === base.map.theme &&
    projection === base.map.projection
  )
    return invalid();
  const name =
    mode === 'new' && typeof plan.name === 'string' && plan.name.trim() ? plan.name.trim().slice(0, 80) : base.name;
  const summary = typeof plan.summary === 'string' ? plan.summary.slice(0, 300) : '';
  return { scene: { map, skins, name }, summary };
}

export function badMarkers(map: Layout) {
  return [4, 5].some((v) => {
    const i = map.objects.indexOf(v);
    return i < 0 || blocked(map, i);
  });
}
