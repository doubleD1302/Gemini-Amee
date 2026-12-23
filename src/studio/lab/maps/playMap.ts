import { blocked, props, roadOnly, routeStops, onRoad, sideScroller, type Layout } from '../mapLayout';
import { move, spawn } from './walk';

const loot = new Set(['key', 'crystal', 'coin', 'chest', 'battery', 'medkit', 'ore', 'pumpkin', 'mushroom']);
export function playable(m: Layout) {
  const side = sideScroller(m.genre),
    road = roadOnly(m.genre);
  const start = spawn(m),
    player = { ...start, yaw: 0 };
  const stops = routeStops(m);
  const prizes = m.objects.flatMap((id, i) => (loot.has(props[id]) ? [i] : []));
  const taken = new Set<number>();
  const origin = m.objects.indexOf(4);
  let checkpoint = origin,
    step = 0,
    hearts = 3,
    velocity = 0,
    grounded = side,
    won = false,
    immune = 0;
  const at = (x: number, z: number) => Math.floor(z) * m.cols + Math.floor(x);
  const playableMap = road ? { ...m, terrain: m.terrain.map((t, i) => (onRoad(m, i) ? t : 1)) } : m;
  let path: number[] = [];
  const route = (target: number) => {
    path = [];
    if (side || target < 0 || target >= m.objects.length || blocked(playableMap, target)) return;
    const from = at(player.x, player.z);
    const parent = new Int32Array(m.objects.length).fill(-1);
    parent[from] = from;
    const queue = [from];
    for (const i of queue) {
      if (i === target) break;
      for (const j of [i - 1, i + 1, i - m.cols, i + m.cols]) {
        if (
          j < 0 ||
          j >= parent.length ||
          parent[j] !== -1 ||
          Math.abs((j % m.cols) - (i % m.cols)) > 1 ||
          blocked(playableMap, j)
        )
          continue;
        parent[j] = i;
        queue.push(j);
      }
    }
    if (parent[target] === -1) return;
    for (let i = target; i !== from; i = parent[i]) path.push(i);
    path.push(from);
  };
  const respawn = () => {
    player.x = (checkpoint % m.cols) + 0.5;
    player.z = Math.floor(checkpoint / m.cols) + 0.5;
    velocity = 0;
    grounded = side;
    path = [];
    immune = 1.2;
  };
  const hit = () => {
    if (--hearts > 0) respawn();
    else hearts = 0;
  };
  function tick(dt: number, dx: number, dy: number, jump: boolean) {
    if (won || !hearts) return;
    immune = Math.max(0, immune - dt);
    if (side) {
      if (jump && grounded) {
        velocity = -14.8;
        grounded = false;
      }
      const next = Math.min(m.cols - 0.23, Math.max(0.23, player.x + dx * dt * 6));
      const ix = at(next + 0.21 * Math.sign(dx), player.z + 0.32);
      if (m.terrain[ix] !== 1) player.x = next;
      const feet = player.z + 0.5;
      velocity = Math.min(18, velocity + dt * 26);
      const z = player.z + velocity * dt;
      grounded = false;
      if (velocity >= 0) {
        const level = Math.floor(z + 0.5);
        const supported = [-0.19, 0.19].some((off) => [1, 5].includes(m.terrain[at(player.x + off, level)]));
        if (supported && feet <= level + 0.001) {
          player.z = level - 0.5;
          velocity = 0;
          grounded = true;
        } else player.z = z;
      } else {
        const ceiling = at(player.x, z - 0.46);
        if (m.terrain[ceiling] === 1) {
          velocity = 0;
        } else player.z = Math.max(0.5, z);
      }
      if (player.z >= m.rows || m.terrain[at(player.x, player.z)] === 2) {
        hit();
        return;
      }
    } else {
      if (dx || dy) {
        path = [];
        // Invert the display basis so pressing right always moves right on screen.
        if (m.projection === 'iso') [dx, dy] = [dx + 2 * dy, 2 * dy - dx];
        else if (m.projection === 'oblique') [dx, dy] = [dx + (dy * 2) / 3, (dy * 4) / 3];
      }
      let speed = dt * 5;
      if (path.length) {
        const cell = path[path.length - 1];
        dx = (cell % m.cols) + 0.5 - player.x;
        dy = Math.floor(cell / m.cols) + 0.5 - player.z;
        const distance = Math.hypot(dx, dy);
        if (distance <= speed) {
          speed = distance;
          path.pop();
        }
      }
      const length = Math.hypot(dx, dy);
      if (length) move(playableMap, player, (-speed * dy) / length, (speed * dx) / length);
    }
    const i = at(player.x, player.z),
      key = props[m.objects[i]];
    if (loot.has(key) && !taken.has(i)) {
      taken.add(i);
      if (key === 'medkit') hearts = Math.min(3, hearts + 1);
    }
    if (key === 'checkpoint') checkpoint = i;
    if (side && key === 'spring' && grounded) {
      velocity = -17;
      grounded = false;
    }
    if (!immune && ['spikes', 'enemy', 'laser'].includes(key)) {
      if (--hearts > 0) immune = 1.2;
      return;
    }
    if (i === stops[step] && (!side || grounded)) {
      step++;
      if (step === stops.length) won = true;
      else checkpoint = i;
    }
  }
  return {
    player,
    prizes,
    taken,
    route,
    tick,
    side,
    status: () => ({
      hearts,
      won,
      immune,
      step,
      goal: stops[step] ?? stops[stops.length - 1],
      total: stops.length,
      grounded,
    }),
  };
}
