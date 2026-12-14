import { cutKey, ease, type CutKey, type Joint } from '../anim';
import type { ImageDoc, Layer, PoseValue, SavedPose } from '../types';

export interface PoseOptions {
  mirror: boolean;
  mix: number;
  root?: string;
}

export function capturePose(doc: ImageDoc, frame: string): PoseValue[] {
  return doc.layers.flatMap((l) => {
    if (!l.joint) return [];
    const { angle, dx, dy } = cutKey(doc, l.joint, frame);
    return [{ layer: l.id, angle, dx, dy }];
  });
}

// A locked descendant must remain still too. Moving one of its ancestors
// changes its world pose even when the child's own keys stay unchanged.
export function editableJoints(doc: ImageDoc, root?: string) {
  const parents = new Map(doc.layers.map((l) => [l.id, l.joint?.parent]));
  const blocked = new Set<string>();
  for (const l of doc.layers)
    if (l.locked) {
      for (let p: string | null | undefined = l.id; p && !blocked.has(p); p = parents.get(p)) blocked.add(p);
    }
  return doc.layers.filter((l) => {
    if (!l.joint || blocked.has(l.id)) return false;
    if (!root) return true;
    for (let p: string | null | undefined = l.id; p; p = parents.get(p)) if (p === root) return true;
    return false;
  });
}

function sideKey(name: string) {
  const tokens = name
    .normalize('NFC')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[\s._-]+/);
  const side = tokens.findIndex((t) => ['l', 'left', 'trái', 'r', 'right', 'phải'].includes(t));
  if (side < 0) return;
  const [token] = tokens.splice(side, 1);
  return { base: tokens.join(' '), left: ['l', 'left', 'trái'].includes(token) };
}
export function mirrorPairs(layers: Layer[]) {
  const pairs = new Map<string, string>();
  const groups = new Map<string, { left: string[]; right: string[] }>();
  for (const l of layers) {
    if (!l.joint) continue;
    const key = sideKey(l.name);
    if (!key) continue;
    const group = groups.get(key.base) ?? { left: [], right: [] };
    group[key.left ? 'left' : 'right'].push(l.id);
    groups.set(key.base, group);
  }
  for (const { left, right } of groups.values()) {
    if (left.length !== 1 || right.length !== 1) continue;
    pairs.set(left[0], right[0]);
    pairs.set(right[0], left[0]);
  }
  return pairs;
}

function mixPose(a: PoseValue, b: PoseValue, k: number): PoseValue {
  const delta = b.angle - a.angle;
  // Keep the intended bend at exactly 180 degrees.
  let arc = delta % 360;
  if (arc > 180) arc -= 360;
  if (arc < -180) arc += 360;
  return { layer: a.layer, angle: a.angle + arc * k, dx: a.dx + (b.dx - a.dx) * k, dy: a.dy + (b.dy - a.dy) * k };
}

export function destination(doc: ImageDoc, base: PoseValue[], pose: SavedPose, opt: PoseOptions) {
  const target = new Map(pose.joints.map((v) => [v.layer, v]));
  const pairs = opt.mirror ? mirrorPairs(doc.layers) : new Map<string, string>();
  const allowed = new Set(editableJoints(doc, opt.root).map((l) => l.id));
  return base.map((a) => {
    const v = target.get(pairs.get(a.layer) ?? a.layer);
    if (!allowed.has(a.layer) || !v) return a;
    return mixPose(a, opt.mirror ? { ...v, angle: -v.angle, dx: -v.dx } : v, opt.mix);
  });
}

// The same samples drive the canvas, JSON agent commands and saved keys.
export function transition(
  doc: ImageDoc,
  frame: string,
  pose: SavedPose,
  opt: PoseOptions,
  count: number,
  curve: string,
  loop: boolean,
  start?: SavedPose,
) {
  const current = capturePose(doc, frame);
  const base = start ? destination(doc, current, start, { ...opt, mirror: false, mix: 1 }) : current;
  const end = destination(doc, base, pose, opt);
  return Array.from({ length: count }, (_, i) => {
    const peak = Math.floor(count / 2);
    const t = count === 1 ? 1 : loop ? (i <= peak ? i / peak : (count - i) / (count - peak)) : i / (count - 1);
    const weight = t === 1 ? 1 : ease(curve, t);
    return base.map((v, j) => mixPose(v, end[j], weight));
  });
}

// Pin the original interpolation on both sides of a changed frame. Inserting
// only adjacent boundary keys would re-time the old nonlinear easing curve.
export function isolateKey(doc: ImageDoc, layer: Layer, frame: string, value: PoseValue): Joint {
  const j = layer.joint!;
  const i = doc.frames.findIndex((f) => f.id === frame);
  const keys = new Map(j.keys.map((k) => [k.frame, k]));
  for (const direction of [-1, 1]) {
    for (let p = i + direction; p >= 0 && p < doc.frames.length; p += direction) {
      const id = doc.frames[p].id;
      if (keys.has(id)) break;
      keys.set(id, cutKey(doc, j, id));
    }
  }
  const { angle, dx, dy } = value;
  keys.set(frame, { ...cutKey(doc, j, frame), angle, dx, dy });
  return { ...j, keys: doc.frames.flatMap((f) => keys.get(f.id) ?? []) };
}

export function appendKeys(doc: ImageDoc, l: Layer, frames: string[], samples: PoseValue[][]): Joint {
  const joint = l.joint!,
    last = doc.frames.at(-1)!.id;
  const keys = joint.keys.slice();
  if (!keys.some((k) => k.frame === last)) keys.push(cutKey(doc, joint, last));
  samples.forEach((values, i) => {
    const { angle, dx, dy } = values.find((v) => v.layer === l.id)!;
    const key: CutKey = { frame: frames[i], angle, dx, dy, ease: 'linear' };
    keys.push(key);
  });
  return { ...joint, keys };
}
