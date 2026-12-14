import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { t } from '../i18n';
import { ModelScene, type EditKind, type MeshEdit, type Pose, type SceneEvents, type ShadeMode, type Tool } from './scene';
import { api, errText, type Look, type ModelDoc, type PartStats, type SyncPart, type Which } from './types';

export interface ViewportProps {
  id: string; doc: ModelDoc; which: Which; look: Look; selected: string[]; tool: Tool; mode: ShadeMode; grid: boolean; snap: boolean; space: 'local' | 'world';
  edit: { part: string; kind: EditKind } | null; pose: Pose | null; events: SceneEvents; onScene: (s: ModelScene | null) => void; onStats: (m: Record<string, { stats: PartStats; broken?: SyncPart['broken'] }>) => void; hidden?: boolean;
}
export function Viewport(p: ViewportProps) {
  const host = useRef<HTMLDivElement>(null), scene = useRef<ModelScene | null>(null), latest = useRef(p);
  const want = useRef(false), running = useRef(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  latest.current = p;

  useEffect(() => {
    const ev: SceneEvents = { onPick: (...a) => latest.current.events.onPick(...a), onTransform: (...a) => latest.current.events.onTransform(...a), onMeshEdit: (s: MeshEdit) => latest.current.events.onMeshEdit(s), onMeshMove: (...a) => latest.current.events.onMeshMove(...a) };
    let s: ModelScene;
    try { s = new ModelScene(host.current!, ev, b => api().blob(b)); } catch { setError(t('Máy này không bật được đồ hoạ 3D (WebGL).')); return; }
    scene.current = s;
    latest.current.onScene(s);
    return () => { latest.current.onScene(null); scene.current = null; s.dispose(); };
  }, []);

  const pump = async () => {
    if (running.current) return;
    running.current = true;
    const slow = setTimeout(() => setBusy(true), 350);
    while (want.current && scene.current) {
      want.current = false;
      const { id, which, doc, edit } = latest.current, sc = scene.current;
      try {
        const before = edit ? sc.data(edit.part) : null;
        const r = await api().sync(id, sc.keys(), which);
        if (scene.current !== sc) break;
        for (const x of r.parts) if (x.mesh) sc.addMesh(x.key, x.mesh);
        if (latest.current.id !== id || latest.current.which !== which) { want.current = true; continue; }
        sc.setDoc(latest.current.doc, new Map(r.parts.map(x => [x.id, x.key])));
        if (edit) { const now = sc.data(edit.part); sc.afterSync(!!before && !!now && before.nv === now.nv && before.nf === now.nf); }
        sc.prune(new Set(r.parts.map(x => x.key)));
        latest.current.onStats(Object.fromEntries(r.parts.map(x => [x.id, { stats: x.stats, broken: x.broken }])));
        setError('');
        if (latest.current.doc !== doc) want.current = true;
      } catch (e) { setError(errText(e)); sc.resetEdit(); }
    }
    clearTimeout(slow);
    setBusy(false);
    running.current = false;
  };
  useEffect(() => { scene.current?.setDoc(p.doc); want.current = true; void pump(); }, [p.doc, p.id, p.which]);
  const look = JSON.stringify(p.look);
  useEffect(() => { scene.current?.setLook(JSON.parse(look) as Look); }, [look]);
  useEffect(() => { scene.current?.setMode(p.mode); }, [p.mode]);
  useEffect(() => { scene.current?.setGrid(p.grid); }, [p.grid]);
  useEffect(() => { scene.current?.setSnap(p.snap); }, [p.snap]);
  useEffect(() => { scene.current?.setSpace(p.space); }, [p.space]);
  useEffect(() => { scene.current?.setEdit(p.edit); }, [p.edit]);
  useEffect(() => { scene.current?.setTool(p.tool); }, [p.tool]);
  useEffect(() => { scene.current?.select(p.selected); }, [p.selected]);
  useEffect(() => { scene.current?.setPose(p.pose); }, [p.pose]);
  useEffect(() => { scene.current?.setVisible(!p.hidden); }, [p.hidden]);
  return (
    <div className="st-viewport" ref={host} style={p.look.background ? { background: p.look.background } : undefined}>
      {busy && <div className="st-busy"><Loader2 size={13} className="spin" /> {t('Blender đang dựng…')}</div>}
      {error && <div className="st-view-error" role="alert">{error}</div>}
    </div>
  );
}
