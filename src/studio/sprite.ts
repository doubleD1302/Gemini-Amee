import { cutKey } from './anim';
import type { Frame, ImageDoc, Op } from './types';

export type Segment = ImageDoc['tags'][number];
export type Playback = 'auto' | 'once' | 'loop' | 'pingpong';
export const MAX_FRAMES = 240;
export const frameMs = (i: number, fps: number) => Math.round((i + 1) * 1000 / fps) - Math.round(i * 1000 / fps);

export function playback(frames: Frame[], range: Segment, mode: Playback) {
  const order = Array.from({length:range.to-range.from+1}, (_,i) => range.from+i);
  if (mode === 'pingpong') order.push(...order.slice(1,-1).reverse());
  const loop = mode === 'auto' ? range.loop : mode !== 'once';
  const starts: number[] = [];
  let total = 0;
  for (const i of order) { starts.push(total); total += frames[i].ms; }
  return {
    total,
    start: (frame: number) => starts[order.indexOf(frame)] ?? 0,
    at(elapsed: number) {
      if (!loop && elapsed >= total) return null;
      const time = elapsed % total;
      const next = starts.findIndex(ms => ms > time);
      return order[next < 0 ? order.length-1 : next-1];
    }
  };
}

// Copy the pose as well as the cels. Pin the outgoing pose before appending a new clip
// so its keys cannot change the interpolation at the end of the preceding animation.
export function copyFrames(doc: ImageDoc, index: number, at: number, count: number, fps?: number): Op[] {
  const source = doc.frames[index], last = doc.frames.at(-1)!;
  const prefix = 'f-' + crypto.randomUUID().slice(0,8);
  const ids = Array.from({length:count}, (_,i) => prefix + '-' + i);
  const ops: Op[] = ids.map((id,i) => ({
    op:'add_frame', copy:source.id, id, at:at+i, ms:fps ? frameMs(i,fps) : source.ms
  }));
  for (const layer of doc.layers) {
    const j = layer.joint;
    if (!j) continue;
    const keys = [...j.keys], pose = cutKey(doc,j,source.id);
    if (at === doc.frames.length && !keys.some(k => k.frame === last.id)) keys.push(cutKey(doc,j,last.id));
    for (const id of new Set([ids[0],ids[count-1]])) keys.push({...pose,frame:id});
    ops.push({op:'set_joint',layer:layer.id,joint:{...j,keys}});
  }
  return ops;
}
