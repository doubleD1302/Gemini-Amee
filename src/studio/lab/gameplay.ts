// Game Kit's renderer and desktop service share these rules and units.
export const kinds = [
  'map',
  'hero',
  'skill',
  'item',
  'relic',
  'enemy',
  'npc',
  'quest',
  'shop',
  'effect',
  'hud',
  'sound',
] as const;
export type Kind = (typeof kinds)[number];
type Field = [string, number, number, number, string, string];
interface Recipe {
  title: [string, string];
  name: string;
  color: string;
  variants: [string, string][];
  fields: Field[];
  frames: number;
  ms: number;
  line?: string;
}
const power: Field = ['power', 1, 100, 30, 'Sức mạnh', 'Power'];
const hp: Field = ['hp', 1, 500, 100, 'Máu', 'HP'];
const price: Field = ['price', 1, 100, 4, 'Giá mua', 'Price'];
const reward: Field = ['gold', 1, 200, 10, 'Vàng thưởng', 'Gold reward'];
const rarity: Field = ['rarity', 1, 5, 3, 'Độ hiếm', 'Rarity'];
export const recipes: Record<Kind, Recipe> = {
  map: {
    title: ['Bản đồ', 'Level'],
    name: 'Starfall Vale',
    color: '#67ba91',
    variants: [
      ['Rừng', 'Grove'],
      ['Sa mạc', 'Dunes'],
      ['Đêm tím', 'Dusk'],
    ],
    frames: 1,
    ms: 100,
    fields: [['seed', 1, 999, 31, 'Hạt giống', 'Seed']],
  },
  hero: {
    title: ['Nhân vật', 'Hero'],
    name: 'Lumi',
    color: '#68dfef',
    variants: [
      ['Mèo', 'Cat'],
      ['Cáo', 'Fox'],
      ['Thỏ', 'Rabbit'],
    ],
    frames: 6,
    ms: 140,
    fields: [hp, ['mana', 1, 200, 60, 'Năng lượng', 'Mana'], ['regen', 0, 20, 4, 'Hồi mỗi lượt', 'Regen per turn']],
  },
  skill: {
    title: ['Kỹ năng', 'Skill'],
    name: 'Star Bloom',
    color: '#77dcff',
    variants: [
      ['Sóng sao', 'Star pulse'],
      ['Hồi phục', 'Restore'],
      ['Kết giới', 'Barrier'],
    ],
    frames: 12,
    ms: 60,
    fields: [
      power,
      ['cost', 0, 100, 12, 'Tốn năng lượng', 'Mana cost'],
      ['cooldown', 0, 10, 2, 'Hồi chiêu (lượt)', 'Cooldown (turns)'],
      ['radius', 1, 6, 2, 'Bán kính (ô)', 'Radius (tiles)'],
    ],
  },
  item: {
    title: ['Vật phẩm', 'Item'],
    name: 'Dewdrop',
    color: '#ff7496',
    variants: [
      ['Bình máu', 'Life potion'],
      ['Bình năng lượng', 'Mana potion'],
      ['Ngọc vàng', 'Gold gem'],
    ],
    frames: 1,
    ms: 100,
    fields: [power, ['stack', 1, 99, 5, 'Chồng tối đa', 'Stack limit'], rarity],
  },
  relic: {
    title: ['Vũ khí phép', 'Magic weapon'],
    name: 'Orbit',
    color: '#cca4ff',
    variants: [
      ['Cầu sao', 'Star orb'],
      ['Nguyệt ấn', 'Moon sigil'],
      ['Pha lê', 'Crystal'],
    ],
    frames: 6,
    ms: 120,
    fields: [['bonus', 1, 40, 8, 'Cộng sức mạnh phép', 'Spell bonus'], rarity],
  },
  enemy: {
    title: ['Quái & boss', 'Enemies & bosses'],
    name: 'Mochi',
    color: '#fb8676',
    variants: [
      ['Thạch', 'Slime'],
      ['U linh', 'Wisp'],
      ['Vua thạch', 'Slime king'],
    ],
    frames: 6,
    ms: 110,
    fields: [['hp', 1, 500, 36, 'Máu', 'HP'], ['drain', 1, 50, 7, 'Máu mất khi chạm', 'Contact cost'], reward],
  },
  npc: {
    title: ['NPC & thoại', 'NPC & dialogue'],
    name: 'Keeper',
    color: '#f7be73',
    variants: [
      ['Cú', 'Owl'],
      ['Mèo', 'Cat'],
      ['Thỏ', 'Rabbit'],
    ],
    frames: 6,
    ms: 150,
    fields: [['gift', 0, 100, 5, 'Vàng tặng một lần', 'One-time gold gift']],
    line: 'Chào bạn! Hãy ghé cửa hàng bên con suối.',
  },
  quest: {
    title: ['Nhiệm vụ', 'Quest'],
    name: 'Little Wonders',
    color: '#ffd369',
    variants: [
      ['Nhặt đồ', 'Collect'],
      ['Gặp NPC', 'Meet NPCs'],
      ['Dẹp quái', 'Clear monsters'],
    ],
    frames: 1,
    ms: 100,
    fields: [['target', 1, 20, 2, 'Mục tiêu', 'Goal'], reward],
    line: 'Nhặt các vật phẩm rồi đi tới cổng vàng.',
  },
  shop: {
    title: ['Cửa hàng', 'Shop'],
    name: 'Cloud Market',
    color: '#fcac6b',
    variants: [
      ['Hồi máu', 'Health'],
      ['Năng lượng', 'Mana'],
    ],
    frames: 1,
    ms: 100,
    fields: [price, power, ['stock', 1, 30, 3, 'Tồn kho', 'Stock']],
  },
  effect: {
    title: ['Hiệu ứng', 'Effects'],
    name: 'Comet',
    color: '#a69dff',
    variants: [
      ['Tia sao', 'Sparks'],
      ['Cổng dịch chuyển', 'Portal'],
      ['Hào quang', 'Aura'],
    ],
    frames: 16,
    ms: 65,
    fields: [
      ['count', 4, 48, 18, 'Số hạt', 'Particles'],
      ['speed', 1, 4, 1, 'Số vòng', 'Cycles'],
    ],
  },
  hud: {
    title: ['Giao diện', 'Interface'],
    name: 'Vitality',
    color: '#71e2be',
    variants: [
      ['Thanh trạng thái', 'Status bar'],
      ['Nút', 'Button'],
    ],
    frames: 4,
    ms: 160,
    fields: [['segments', 1, 12, 6, 'Số đoạn', 'Segments']],
  },
  sound: {
    title: ['Âm thanh', 'Sound'],
    name: 'Shimmer',
    color: '#77cfff',
    variants: [
      ['Chuông', 'Chime'],
      ['Nhặt đồ', 'Pickup'],
      ['Dịch chuyển', 'Warp'],
    ],
    frames: 1,
    ms: 100,
    fields: [
      ['hz', 80, 1200, 520, 'Cao độ (Hz)', 'Pitch (Hz)'],
      ['duration', 80, 2000, 450, 'Độ dài (ms)', 'Length (ms)'],
      ['volume', 1, 100, 35, 'Âm lượng (%)', 'Volume (%)'],
    ],
  },
};
export const cols = 20,
  rows = 12;
export const tiles: [string, string][] = [
  ['Lối đi', 'Path'],
  ['Đá', 'Rock'],
  ['Nước', 'Water'],
  ['Xuất phát', 'Start'],
  ['Đích', 'Exit'],
  ['Vật phẩm', 'Item'],
  ['Quái', 'Enemy'],
  ['NPC', 'NPC'],
  ['Cửa hàng', 'Shop'],
  ['Bảo vật', 'Relic'],
];
export type Kit = {
  kind: Kind;
  variant: number;
  color: string;
  stats: Record<string, number>;
  text?: string;
  cells?: number[];
  links?: Partial<Record<Kind, string>>;
};
export type Team = Partial<Record<Kind, Kit>>;
export type KitAsset = { id: string; name: string; kit: Kit; revision: string };
export function level(seed: number) {
  let n = seed;
  const rnd = () => (n = (Math.imul(1664525, n) + 1013904223) >>> 0) / 4294967296;
  const cells = Array.from({ length: cols * rows }, (_, i) => {
    const x = i % cols,
      y = Math.floor(i / cols);
    if (!x || x === cols - 1 || !y || y === rows - 1) return 1;
    if ([2, 6, 9].includes(y) || [2, 10, 17].includes(x)) return 0;
    return rnd() < 0.26 ? (rnd() < 0.4 ? 2 : 1) : 0;
  }) as number[];
  for (const [x, y, t] of [
    [2, 9, 3],
    [17, 2, 4],
    [4, 9, 5],
    [10, 6, 5],
    [15, 2, 5],
    [9, 9, 6],
    [17, 5, 6],
    [2, 6, 7],
    [10, 2, 8],
    [6, 9, 9],
  ])
    cells[x + y * cols] = t;
  return cells;
}
export function preset(kind: Kind): Kit {
  const r = recipes[kind];
  const stats = Object.fromEntries(r.fields.map(([key, , , value]) => [key, value]));
  return {
    kind,
    variant: 0,
    color: r.color,
    stats,
    ...(r.line ? { text: r.line } : {}),
    ...(kind === 'map' ? { cells: level(stats.seed), links: {} } : {}),
  };
}
export function validateKit(input: Kit): Kit {
  if (!input || !kinds.includes(input.kind)) throw Error('Game Kit · kind');
  const { kind, color, variant, stats } = input,
    r = recipes[kind],
    out = preset(kind);
  if (typeof color !== 'string' || !/^#[a-f0-9]{6}$/i.test(color) || !Number.isInteger(variant) || !r.variants[variant])
    throw Error('Game Kit · color / variant');
  out.color = color;
  out.variant = variant;
  for (const [key, min, max] of r.fields) {
    const n = stats?.[key];
    if (!Number.isInteger(n) || n < min || n > max) throw Error('Game Kit · ' + key + ' (' + min + '–' + max + ')');
    out.stats[key] = n;
  }
  if (r.line) {
    if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 280)
      throw Error('Game Kit · text (1–280)');
    out.text = input.text.trim();
  }
  if (kind === 'map') {
    const cells = input.cells;
    if (
      !Array.isArray(cells) ||
      cells.length !== cols * rows ||
      Array.from(cells).some((c) => !Number.isInteger(c) || !tiles[c])
    )
      throw Error('Game Kit · tiles');
    out.cells = cells.slice();
    for (const [slot, id] of Object.entries(input.links || {})) {
      if (!kinds.includes(slot as Kind) || slot === 'map' || typeof id !== 'string' || !/^[a-f0-9]{16}$/.test(id))
        throw Error('Game Kit · links');
      out.links![slot as Kind] = id;
    }
  }
  return out;
}
export const passable = (tile: number) => tile >= 0 && tile !== 1 && tile !== 2;
export function adjacent(i: number, delta: number) {
  const j = i + delta;
  return j >= 0 &&
    j < cols * rows &&
    Math.abs((j % cols) - (i % cols)) + Math.abs(Math.floor(j / cols) - Math.floor(i / cols)) === 1
    ? j
    : -1;
}
export function route(cells: number[]) {
  const start = cells.indexOf(3),
    exit = cells.indexOf(4);
  if (start < 0 || exit < 0 || cells.lastIndexOf(3) !== start || cells.lastIndexOf(4) !== exit)
    return { error: 'points', path: [], reachable: [] };
  const queue = [start],
    parent = new Map([[start, -1]]);
  for (const i of queue)
    for (const d of [1, -1, cols, -cols]) {
      const j = adjacent(i, d);
      if (j < 0 || !passable(cells[j]) || parent.has(j)) continue;
      parent.set(j, i);
      queue.push(j);
    }
  const path: number[] = [];
  if (parent.has(exit)) for (let i = exit; i !== -1; i = parent.get(i)!) path.push(i);
  return { error: path.length ? '' : 'blocked', path: path.reverse(), reachable: queue };
}
export function checkLevel(map: Kit, team: Team) {
  const cells = map.cells!,
    r = route(cells),
    quest = team.quest;
  const problems: string[] = [];
  if (r.error) problems.push(r.error);
  if (quest) {
    const count = r.reachable.filter((i) => cells[i] === [5, 7, 6][quest.variant]).length;
    if (count < quest.stats.target) problems.push('goal');
    if (quest.variant === 2 && (team.skill?.variant || 0) !== 0) problems.push('spell');
  }
  const h = (team.hero || preset('hero')).stats,
    s = (team.skill || preset('skill')).stats;
  if (h.mana < s.cost) problems.push('mana');
  return problems;
}
export function startLevel(map: Kit, team: Team) {
  const hero = (team.hero || preset('hero')).stats,
    enemy = (team.enemy || preset('enemy')).stats;
  return {
    at: map.cells!.indexOf(3),
    cells: map.cells!.slice(),
    turns: 0,
    hp: hero.hp,
    mana: hero.mana,
    gold: 0,
    barrier: 0,
    cooldown: 0,
    bonus: 0,
    stock: (team.shop || preset('shop')).stats.stock,
    monsters: map.cells!.map((t) => (t === 6 ? enemy.hp : 0)),
    counts: [0, 0, 0],
    done: false,
    won: false,
    message: '',
  };
}
export type Run = ReturnType<typeof startLevel>;
export function play(previous: Run, team: Team, action: number | 'cast' | 'wait'): Run {
  const s = structuredClone(previous);
  if (s.won || s.hp <= 0) return s;
  const get = (k: Kind) => team[k] || preset(k);
  const hero = get('hero').stats,
    skill = get('skill'),
    enemy = get('enemy').stats,
    shop = get('shop'),
    npc = get('npc'),
    item = get('item'),
    quest = team.quest;
  s.message = '';
  if (action === 'cast') {
    if (s.cooldown || s.mana < skill.stats.cost) return { ...s, message: s.cooldown ? 'cooldown' : 'mana' };
    s.mana -= skill.stats.cost;
    s.cooldown = skill.stats.cooldown;
    const force = skill.stats.power + s.bonus;
    if (skill.variant === 1) s.hp = Math.min(hero.hp, s.hp + force);
    else if (skill.variant === 2) s.barrier = force;
    else
      s.monsters.forEach((hp, i) => {
        if (
          hp <= 0 ||
          Math.hypot((i % cols) - (s.at % cols), Math.floor(i / cols) - Math.floor(s.at / cols)) > skill.stats.radius
        )
          return;
        s.monsters[i] = Math.max(0, hp - force);
        if (!s.monsters[i]) {
          s.cells[i] = 0;
          s.gold += enemy.gold;
          s.counts[2]++;
        }
      });
    s.message = 'cast';
  } else {
    if (action !== 'wait') {
      const next = adjacent(s.at, action),
        t = s.cells[next];
      if (next < 0 || !passable(t)) return previous;
      s.at = next;
      if (t === 5) {
        if (item.variant === 0) s.hp = Math.min(hero.hp, s.hp + item.stats.power);
        else if (item.variant === 1) s.mana = Math.min(hero.mana, s.mana + item.stats.power);
        else s.gold += item.stats.power;
        s.counts[0]++;
        s.cells[next] = 0;
        s.message = 'item';
      } else if (t === 6) {
        s.hp = Math.max(0, s.hp - Math.max(0, enemy.drain - s.barrier));
        s.barrier = Math.max(0, s.barrier - enemy.drain);
        s.message = 'contact';
      } else if (t === 7) {
        s.counts[1]++;
        s.gold += npc.stats.gift;
        s.cells[next] = 0;
        s.message = 'talk';
      } else if (t === 8) {
        if (s.stock && s.gold >= shop.stats.price) {
          s.stock--;
          s.gold -= shop.stats.price;
          if (shop.variant === 0) s.hp = Math.min(hero.hp, s.hp + shop.stats.power);
          else s.mana = Math.min(hero.mana, s.mana + shop.stats.power);
          s.message = 'bought';
        } else s.message = 'shop';
      } else if (t === 9) {
        s.bonus = get('relic').stats.bonus;
        s.cells[next] = 0;
        s.message = 'relic';
      }
    }
    s.cooldown = Math.max(0, s.cooldown - 1);
    s.mana = Math.min(hero.mana, s.mana + hero.regen);
  }
  if (quest && !s.done && s.counts[quest.variant] >= quest.stats.target) {
    s.gold += quest.stats.gold;
    s.done = true;
  }
  s.turns++;
  if (s.cells[s.at] === 4) {
    s.won = !quest || s.done;
    if (!s.won) s.message = 'quest';
  }
  return s;
}
export function tone(k: Kit) {
  const { hz, duration, volume } = k.stats,
    rate = 22050;
  const samples = new Float32Array(Math.round((rate * duration) / 1000));
  let angle = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / samples.length;
    angle += (Math.PI * 2 * hz * (k.variant === 1 ? (t < 0.42 ? 1 : 1.5) : k.variant === 2 ? 2 - 1.65 * t : 1)) / rate;
    samples[i] =
      ((0.8 * Math.sin(angle) + 0.2 * Math.sin(angle * 2.01)) * Math.min(1, t * 40) * (1 - t) ** 2 * volume) / 100;
  }
  return { rate, samples };
}
