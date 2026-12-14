import type { Clip, ModelDoc, Track, Vec3 } from '../types';
import { sample } from '../anim';

export const target = (t: Track) => (t.bone ? 'bone/' + t.bone : 'part/' + t.part);
const channel = (t: Track) => target(t) + '/' + t.prop;
const height = (d: ModelDoc) => {
  if (!d.rig?.bones.length) return 0;
  const z = d.rig.bones.flatMap((b) => [b.head[2], b.tail[2]]);
  return Math.max(...z) - Math.min(...z);
};
export function retarget(src: ModelDoc, dst: ModelDoc, clip: Clip, map: Record<string, string>): Track[] {
  const scale = height(dst) / height(src);
  const ratio = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const used = new Set<string>();
  return clip.tracks.flatMap((t) => {
    const id = map[target(t)];
    if (!id || used.has(channel({ ...t, [t.bone ? 'bone' : 'part']: id }))) return [];
    const a = src.parts.find((p) => p.id === t.part),
      b = t.bone ? undefined : dst.parts.find((p) => p.id === id);
    if (!t.bone && (!a || !b || b.locked)) return [];
    const track: Track = {
      ...(t.bone ? { bone: id } : { part: id }),
      prop: t.prop,
      keys: t.keys.map((k) => ({
        ...k,
        v: k.v.map((v, i) => {
          const from = a?.[t.prop][i] ?? 0,
            to = b?.[t.prop][i] ?? 0;
          if (t.prop === 's') return from ? (v * to) / from : v;
          return to + (v - from) * (t.prop === 't' ? ratio : 1);
        }) as Vec3,
      })),
    };
    used.add(channel(track));
    return [track];
  });
}

export function blend(d: ModelDoc, a: Clip, b: Clip, mix: number) {
  const left = new Map(a.tracks.map((t) => [channel(t), t])),
    right = new Map(b.tracks.map((t) => [channel(t), t]));
  const steps = Math.min(600, a.length);
  return Array.from(new Set([...left.keys(), ...right.keys()]), (id) => {
    const l = left.get(id),
      r = right.get(id),
      t = (l || r)!;
    const rest = d.parts.find((p) => p.id === t.part)?.[t.prop] ?? (t.prop === 's' ? [1, 1, 1] : [0, 0, 0]);
    const keys = Array.from({ length: steps + 1 }, (_, i) => {
      const f = Math.round((i * a.length) / steps);
      const x = l ? sample(l.keys, f) : rest,
        y = r ? sample(r.keys, (b.length * f) / a.length) : rest;
      const v = x.map((n, j) => {
        const delta = y[j] - n;
        const shortest = t.prop === 'r' ? delta - 360 * Math.round(delta / 360) : delta;
        return n + shortest * mix;
      }) as Vec3;
      return { f, v, ease: 'linear' as const };
    });
    return { ...t, keys };
  });
}

export function centroid(frame: ImageData, rgb: number[], radius: number) {
  let x = 0,
    y = 0,
    n = 0;
  const { data, width } = frame;
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i] - rgb[0]) ** 2 + (data[i + 1] - rgb[1]) ** 2 + (data[i + 2] - rgb[2]) ** 2 > radius ** 2) continue;
    x += (i / 4) % width;
    y += Math.floor(i / 4 / width);
    n++;
  }
  return n >= 3 ? [x / n, y / n] : null;
}
