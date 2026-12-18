export type Point = [number, number];
export type Guide = 'none' | 'face' | 'body' | 'thirds';
export type Hint = 'off' | 'reflect' | 'finish';

const modeKey = (id: string) => 'gps.studio.creative.' + id;
export function rememberMode(id: string, on: boolean) {
  try {
    if (on) localStorage.setItem(modeKey(id), '1');
    else localStorage.removeItem(modeKey(id));
  } catch {
    /* The current editor can still switch modes. */
  }
}
export function creativeMode(id: string) {
  try {
    return localStorage.getItem(modeKey(id)) === '1';
  } catch {
    return false;
  }
}

// Filter small jitters more aggressively than long, deliberate strokes.
export function stabilize(previous: Point, p: Point, amount: number, scale: number): Point {
  if (!amount) return p;
  const dx = p[0] - previous[0],
    dy = p[1] - previous[1];
  const gain = 1 - (0.91 * amount) / 100 / (1 + (Math.hypot(dx, dy) * scale) / 18);
  return [previous[0] + dx * gain, previous[1] + dy * gain];
}

export function suggest(path: Point[], w: number, h: number, hint: Hint, pixel: boolean): Point[] {
  if (hint === 'off' || path.length < 3) return [];
  if (hint === 'reflect') {
    const left = path.every(([x]) => x <= w / 2),
      right = path.every(([x]) => x >= w / 2);
    if (!left && !right) return [];
    return path.map(([x, y]) => [pixel ? w - 1 - Math.floor(x) : w - x, y]);
  }
  const first = path[0],
    end = path[path.length - 1];
  const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const length = path.slice(1).reduce((v, p, i) => v + dist(path[i], p), 0);
  const gap = dist(end, first);
  if (gap < 1 || length < 4) return [];
  const extend = (a: Point, b: Point, d: number): Point => {
    const factor = d / Math.max(0.001, dist(a, b));
    return [a[0] + (a[0] - b[0]) * factor, a[1] + (a[1] - b[1]) * factor];
  };
  const look = Math.min(path.length - 1, Math.max(1, Math.round(path.length * 0.12)));
  if (gap > length * 0.44) {
    const [x, y] = extend(end, path[path.length - 1 - look], Math.min(length * 0.38, Math.min(w, h) * 0.18));
    return [end, [Math.max(0, Math.min(w - 1, x)), Math.max(0, Math.min(h - 1, y))]];
  }
  const a = extend(end, path[path.length - 1 - look], gap / 3),
    b = extend(first, path[look], gap / 3);
  return Array.from({ length: 25 }, (_, i) => {
    const t = i / 24,
      u = 1 - t;
    const axis = (j: number) => u ** 3 * end[j] + 3 * u * u * t * a[j] + 3 * u * t * t * b[j] + t ** 3 * first[j];
    return [axis(0), axis(1)];
  });
}

// Keep ink, highlight and shadow close to the user's hue.
export function shades(hex: string): string[] {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (target: number[], t: number) =>
    '#' +
    rgb
      .map((v, i) =>
        Math.round(v * (1 - t) + target[i] * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  return [mix([24, 19, 54], 0.5), mix([24, 19, 54], 0.25), hex, mix([255, 239, 202], 0.33), mix([255, 250, 245], 0.68)];
}

export function readAdvice(reply: string, w: number, h: number): { advice: string; stroke: Point[] } {
  const raw = reply.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
  try {
    const data = JSON.parse(raw),
      points = data?.stroke;
    const safe =
      Array.isArray(points) &&
      points.length >= 2 &&
      points.length <= 48 &&
      points.every(
        (pt) => Array.isArray(pt) && pt.length === 2 && pt.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
      );
    return {
      advice: typeof data?.advice === 'string' ? data.advice : raw,
      stroke: safe ? points.map(([x, y]: Point) => [x * (w - 1), y * (h - 1)] as Point) : [],
    };
  } catch {
    return { advice: raw, stroke: [] };
  }
}
