import { blocked, routeFor, type Layout } from '../mapLayout';

export type Walker = { x: number; z: number; yaw: number; pitch: number };
export function spawn(m: Layout): Walker {
  const i = m.objects.indexOf(4),
    next = routeFor(m)[1] ?? m.objects.indexOf(5);
  const col = i % m.cols,
    row = Math.floor(i / m.cols);
  return {
    x: col + 0.5,
    z: row + 0.5,
    yaw: Math.atan2((next % m.cols) - col, row - Math.floor(next / m.cols)),
    pitch: 0,
  };
}
export function solid(m: Layout, x: number, z: number) {
  return x < 0 || z < 0 || x >= m.cols || z >= m.rows || blocked(m, Math.floor(z) * m.cols + Math.floor(x));
}
// Axis separation lets the player slide along walls. Substeps keep a fast
// key repeat or a delayed frame from skipping a one-tile obstacle.
export function move(m: Layout, p: Walker, forward: number, right: number) {
  const c = Math.cos(p.yaw),
    s = Math.sin(p.yaw);
  const steps = Math.max(1, Math.ceil(Math.hypot(forward, right) / 0.12));
  const dx = (s * forward + c * right) / steps,
    dz = (s * right - c * forward) / steps;
  const clear = (x: number, z: number) =>
    !solid(m, x - 0.19, z - 0.19) &&
    !solid(m, x + 0.19, z - 0.19) &&
    !solid(m, x - 0.19, z + 0.19) &&
    !solid(m, x + 0.19, z + 0.19);
  for (let n = 0; n < steps; n++) {
    if (clear(p.x + dx, p.z)) p.x += dx;
    if (clear(p.x, p.z + dz)) p.z += dz;
  }
}
