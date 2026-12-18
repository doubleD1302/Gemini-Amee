import { cutKey, type Joint } from '../anim';
import type { ImageDoc, Op } from '../types';
import type { Point } from './drawing';

// Sample by arc length, so the playback speed does not depend on the mouse.
export function samplePath(points: Point[], count: number): Point[] {
  const dist = [0];
  for (let i = 1; i < points.length; i++)
    dist.push(dist[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  if (count < 2 || !dist[dist.length - 1]) return [];
  let edge = 1;
  return Array.from({ length: count }, (_, i) => {
    const s = (i / (count - 1)) * dist[dist.length - 1];
    while (edge < dist.length - 1 && dist[edge] < s) edge++;
    const a = points[edge - 1],
      b = points[edge],
      k = (s - dist[edge - 1]) / (dist[edge] - dist[edge - 1] || 1);
    return [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])];
  });
}

export function clipName(doc: ImageDoc, base: string) {
  let name = base;
  for (let n = 2; doc.tags.some((t) => t.name === name); n++) name = base + ' ' + n;
  return name;
}

export function followPath(doc: ImageDoc, frame: string, points: Point[], count: number, fps: number): Op[] {
  const samples = samplePath(points, count);
  const from = doc.frames.length,
    last = doc.frames[from - 1].id;
  if (!samples.length) return [];
  const prefix = 'path-' + crypto.randomUUID().slice(0, 8) + '-';
  const frames = samples.map((_, i) => prefix + i);
  const ops: Op[] = frames.map((id, i) => ({
    op: 'add_frame',
    copy: frame,
    at: from + i,
    id,
    ms: Math.round((1000 * (i + 1)) / fps) - Math.round((1000 * i) / fps),
  }));
  const source = doc.frames.find((f) => f.id === frame)!;
  for (const layer of doc.layers) {
    if (!layer.joint && (!source.cels[layer.id] || layer.hidden || layer.groupHidden)) continue;
    const joint: Joint = layer.joint || { x: doc.w / 2, y: doc.h / 2, parent: null, keys: [] };
    const keys = joint.keys.slice(),
      base = cutKey(doc, joint, frame);
    if (!keys.some((k) => k.frame === last)) keys.push(cutKey(doc, joint, last));
    // Translate roots only. Children inherit the motion through their parents.
    samples.forEach(([x, y], i) =>
      keys.push({
        ...base,
        frame: frames[i],
        ease: 'linear',
        dx: base.dx + (joint.parent ? 0 : x - samples[0][0]),
        dy: base.dy + (joint.parent ? 0 : y - samples[0][1]),
      }),
    );
    ops.push({ op: 'set_joint', layer: layer.id, joint: { ...joint, keys } });
  }
  ops.push({
    op: 'set_tags',
    tags: [...doc.tags, { name: clipName(doc, 'Path'), from, to: from + count - 1, loop: false }],
  });
  return ops;
}

export function tween(doc: ImageDoc, frame: string, end: string, count: number, fps: number): Op[] {
  const name = 'temp-' + crypto.randomUUID();
  return [
    { op: 'save_pose', frame: end, name },
    { op: 'pose_clip', frame, pose: name, name: clipName(doc, 'Tween'), count, fps, ease: 'smooth' },
    { op: 'remove_pose', name },
  ];
}

export function outline(path: Point[]) {
  const pts = samplePath([...path, path[0]], Math.min(181, path.length + 1)).slice(0, -1);
  if (pts.length < 3) return [];
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2,
    bottom = Math.max(...ys);
  const scale = Math.max(Math.max(...xs) - Math.min(...xs), bottom - Math.min(...ys));
  if (!scale) return [];
  return pts.map(([x, y]) => [(x - cx) / scale, (bottom - y) / scale]);
}
