import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playback, type Playback } from './sprite';
import type { ImageDoc } from './types';

export interface Onion { enabled: boolean; depth: number; opacity: number; tint: boolean }

export function useSpritePlayback(doc: ImageDoc) {
  const [selected, setSelected] = useState(-1), [raw, setRaw] = useState(0);
  const [mode, setMode] = useState<Playback>('auto'), [speed, setSpeed] = useState(1);
  const [play, setPlay] = useState(false);
  const [onion, setOnion] = useState<Onion>({enabled:false,depth:1,opacity:30,tint:true});
  const clip = doc.tags[selected];
  const range = useMemo(() => clip || {name:'',from:0,to:doc.frames.length-1,loop:true}, [clip,doc.frames.length]);
  const frame = Math.max(range.from,Math.min(raw,range.to));
  const sequence = useMemo(() => playback(doc.frames,range,mode), [doc.frames,range,mode]);
  const current = useRef(frame);
  current.current = frame;
  const seek = useCallback((i: number) => {
    setPlay(false);
    if (i < range.from || i > range.to) setSelected(-1);
    setRaw(i);
  }, [range]);
  const select = (index: number, at = doc.tags[index]?.from ?? 0) => {
    setPlay(false); setSelected(index); setMode('auto'); setRaw(at);
  };
  const step = useCallback((delta: number) => {
    const n = range.to-range.from+1;
    seek(range.from + (frame-range.from+delta+n)%n);
  }, [frame,range,seek]);
  const toggle = useCallback(() => {
    if (range.to === range.from) return;
    if (!play && frame === range.to && (mode === 'once' || (mode === 'auto' && !range.loop))) setRaw(range.from);
    setPlay(!play);
  }, [range,play,frame,mode]);
  useEffect(() => {
    if (!play) return;
    if (range.to === range.from) { setPlay(false); return; }
    const offset = sequence.start(current.current), start = performance.now();
    let raf: number;
    const tick = (time: number) => {
      const i = sequence.at(offset + Math.max(0,time-start)*speed);
      if (i === null) { setRaw(range.to); setPlay(false); return; }
      if (i !== current.current) setRaw(i);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [play,sequence,speed,range]);
  return { frame, seek, select, selected:clip ? selected : -1, range, step, toggle, play, stop:()=>setPlay(false),
    mode, setMode, speed, setSpeed, duration:sequence.total, onion, setOnion };
}
export type Transport = ReturnType<typeof useSpritePlayback>;
