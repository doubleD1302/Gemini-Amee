import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { addEnglish, t } from '../i18n';
import type { BridgeConnection } from '../types';
import { useBrain } from './Brain';
import { BrainContext, ProjectControls } from './context';
import { ConceptQueue } from './Concepts';
import type { Notify } from './EditorFrame';
import { en } from './en';
import { Library, type LibraryPosition } from './Library';
import { GameProject, type GameWorkspace } from './lab/GameProject';
import { api, errText, type Catalog } from './types';
import { useAsset } from './useAsset';
import './studio.css';
import './workspace.css';
import './lab/asset-draft.css';

addEnglish(en);
const ImageEditor = lazy(() => import('./ImageEditor').then(m => ({default: m.ImageEditor})));
const ModelEditor = lazy(() => import('./ModelEditor').then(m => ({default: m.ModelEditor})));
const OPEN = 'gps.studio.open';
interface Toast { id: number; text: string; error?: boolean; actions?: { label: string; run: () => void }[] }
let seq = 0;

/** Không gian Studio: thư viện asset và trình sửa. Trạng thái nằm ở tiến trình chính nên rời đi rồi quay lại không mất gì. */
export default function Studio({ connection, ...workspace }: { connection: BridgeConnection } & GameWorkspace) {
  const position = useRef<LibraryPosition | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null), [openId, setOpenId] = useState<string | null>(() => { try { return localStorage.getItem(OPEN); } catch { return null; } });
  const [toasts, setToasts] = useState<Toast[]>([]), brain = useBrain(connection), timers = useRef(new Set<number>());
  const drop = useCallback((id: number) => setToasts(x => x.filter(y => y.id !== id)), []);
  const push = useCallback((x: Omit<Toast, 'id'>) => {
    const id = ++seq;
    setToasts(l => [...l.filter(y => y.text !== x.text), { ...x, id }].slice(-4));
    const h = window.setTimeout(() => { timers.current.delete(h); drop(id); }, x.actions ? 12_000 : x.error ? 9000 : 4500);
    timers.current.add(h);
  }, [drop]);
  useEffect(() => { const s = timers.current; return () => { for (const h of s) clearTimeout(h); }; }, []);
  const onError = useCallback((text: string) => push({ text, error: true }), [push]);
  const notify = useCallback<Notify>((text, actions) => push({ text, actions }), [push]);
  const open = useCallback((id: string | null) => { setOpenId(id); try { if (id) localStorage.setItem(OPEN, id); else localStorage.removeItem(OPEN); } catch { /* chỉ nhớ trong lần mở này */ } }, []);
  const gone = useCallback((text: string) => { open(null); onError(text); }, [open, onError]);

  useEffect(() => { api().catalog().then(setCatalog, e => onError(errText(e))); }, [onError]);
  useEffect(() => api().onEvent(ev => {
    if (ev.type === 'error') onError(errText((ev.payload as { message: string }).message));
    if (ev.type === 'project') { position.current = null; open(null); }
  }), [open, onError]);
  const ctx = useMemo(() => brain, [brain]);
  return (
    <BrainContext.Provider value={ctx}>
      <div className="studio">
        <ConceptQueue catalog={catalog} brain={brain} onOpen={open} onError={onError} />
        <GameProject id={openId} {...workspace} open={open} notify={notify} onError={onError}>
          {(folders, tools) => !catalog ? <div className="st-loading" aria-busy="true" /> : openId ?
            <ProjectControls.Provider value={{folders, tools}}>
              <Open key={openId} id={openId} catalog={catalog} onOpen={open} onBack={() => open(null)} onGone={gone} onError={onError} notify={notify} onCatalog={setCatalog}/>
            </ProjectControls.Provider> :
            <Library position={position} key={workspace.library.active?.root} folders={folders} tools={tools} catalog={catalog} onCatalog={setCatalog} onOpen={open} onError={onError} notify={notify} brain={brain} />}
        </GameProject>
        <div className="st-toasts" aria-live="polite">{toasts.map(x => <div key={x.id} className={`st-toast ${x.error ? 'error' : ''}`} role={x.error ? 'alert' : undefined}><span>{t(x.text)}</span>{x.actions?.map(a => <button key={a.label} type="button" onClick={() => { drop(x.id); a.run(); }}>{a.label}</button>)}<button type="button" className="st-icon" aria-label={t('Đóng')} onClick={() => drop(x.id)}><X size={12} /></button></div>)}</div>
      </div>
    </BrainContext.Provider>
  );
}

interface OpenProps { id: string; onOpen: (id:string) => void; catalog: Catalog; onBack: () => void; onGone: (text: string) => void; onError: (text: string) => void; notify: Notify; onCatalog: (c: Catalog) => void }
function Open({ id, onGone, ...p }: OpenProps) {
  const { snap, act, call, failed } = useAsset(id, p.onError);
  useEffect(() => { if (failed) onGone(failed); }, [failed, onGone]);
  if (!snap) return <div className="st-loading" aria-busy="true" />;
  return <Suspense fallback={<div className="st-loading" aria-busy="true" />}>{snap.doc.kind === 'model' ? <ModelEditor snap={snap} act={act} call={call} {...p} /> : <ImageEditor snap={snap} act={act} call={call} {...p} />}</Suspense>;
}
