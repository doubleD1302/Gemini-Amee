import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errText, type Op, type Snapshot } from './types';

export interface ActOpts { label?: string; merge?: string }
export type Act = (ops: Op[], opts?: ActOpts) => Promise<Snapshot | null>;
interface Job { ops: Op[]; opts: ActOpts; done: ((s: Snapshot | null) => void)[] }

/** Giữ bản chụp của asset đang mở. Lệnh chạy lần lượt; khi kéo thanh trượt chỉ giá trị mới nhất được gửi. */
export function useAsset(id: string | null, onError: (text: string) => void) {
  const [snap, setSnap] = useState<Snapshot | null>(null), [failed, setFailed] = useState('');
  const queue = useRef<Job[]>([]), busy = useRef(false), live = useRef(id);
  live.current = id;
  useEffect(() => {
    setSnap(null);
    queue.current = [];
    if (!id) return;
    let on = true;
    api().open(id).then(s => { if (on) setSnap(s); }, e => { if (on) setFailed(errText(e)); });
    const off = api().onEvent(ev => { if (ev.type === 'asset' && (ev.payload as Snapshot).id === id) setSnap(ev.payload as Snapshot); });
    return () => { on = false; off(); };
  }, [id, onError]);
  const run = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    for (let j = queue.current.shift(); j; j = queue.current.shift()) {
      const at = live.current;
      let s: Snapshot | null = null;
      try { if (at) { s = await api().apply(at, j.ops, j.opts); if (live.current === at) setSnap(s); } } catch (e) { onError(errText(e)); }
      for (const f of j.done) f(s);
    }
    busy.current = false;
  }, [onError]);
  const act = useCallback<Act>((ops, opts = {}) => new Promise(resolve => {
    const last = queue.current[queue.current.length - 1];
    if (last && opts.merge && last.opts.merge === opts.merge) { last.ops = ops; last.done.push(resolve); }
    else queue.current.push({ ops, opts, done: [resolve] });
    void run();
  }), [run]);
  const call = useCallback(async (f: (id: string) => Promise<Snapshot>) => {
    const at = live.current;
    if (!at) return null;
    try { const s = await f(at); if (live.current === at) setSnap(s); return s; } catch (e) { onError(errText(e)); return null; }
  }, [onError]);
  return { snap, act, call, failed };
}
