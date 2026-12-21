import { adjacent, cols, passable, route } from './gameplay';

// On the 20 × 12 playfield, crossing one obstacle costs more than walking
// the entire map. Among equally small repairs, prefer the shorter route.
function obstaclesToClear(cells: number[]) {
  const start = cells.indexOf(3),
    exit = cells.indexOf(4);
  const cost = Array<number>(cells.length).fill(Infinity);
  const parent = Array<number>(cells.length).fill(-1);
  const pending = new Set([start]);
  cost[start] = 0;
  while (pending.size) {
    let current = -1;
    for (const i of pending) if (current < 0 || cost[i] < cost[current]) current = i;
    if (current === exit) break;
    pending.delete(current);
    for (const delta of [1, -1, cols, -cols]) {
      const i = adjacent(current, delta);
      if (i < 0) continue;
      const next = cost[current] + 1 + (passable(cells[i]) ? 0 : cells.length);
      if (next >= cost[i]) continue;
      cost[i] = next;
      parent[i] = current;
      pending.add(i);
    }
  }
  const result: number[] = [];
  for (let i = exit; i !== -1; i = parent[i]) if (!passable(cells[i])) result.push(i);
  return result;
}

export function levelGuide(cells: number[]) {
  const { path, reachable, error } = route(cells);
  const seen = new Set(reachable);
  const inaccessible = cells.flatMap((tile, i) => (tile >= 4 && seen.size && !seen.has(i) ? [i] : []));
  const clear = error === 'blocked' ? obstaclesToClear(cells) : [];
  return { path, inaccessible, clear };
}
