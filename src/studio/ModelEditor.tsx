import { World } from './lab/World';
import { daylight } from './lab/terrain';
import { Motion } from './lab/MotionLab';
import { Sculpt, Surface } from './lab/ModelTools';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Box, Circle, Focus, Globe2, Grid3x3, Magnet, Move3d, MousePointer2, PenTool, Plus, Rotate3d, Scale3d, Slash, Square as SquareIcon } from 'lucide-react';
import { t } from '../i18n';
import { Chat } from './Chat';
import { EditorFrame, Menu, type Notify } from './EditorFrame';
import { Inspector } from './Inspector';
import { Parts, type Mark } from './Parts';
import type { EditKind, MeshEdit, ModelScene, Pose, ShadeMode, Tool } from './scene';
import { api, errText, type Catalog, type ModelDoc, type Op, type PartStats, type Snapshot, type SyncPart, type Vec3, type Which } from './types';
import { Weights } from './Weights';
import { Timeline } from './Timeline';
import { TexturePainter } from './TexturePainter';
import type { Act } from './useAsset';
import { Viewport } from './Viewport';

export interface EditorProps { onOpen:(id:string)=>void; snap: Snapshot; catalog: Catalog; act: Act; call: (f: (id: string) => Promise<Snapshot>) => Promise<Snapshot | null>; onBack: () => void; onError: (text: string) => void; notify: Notify; onCatalog: (c: Catalog) => void }
export const typing = (e: KeyboardEvent) => { const el = e.target as HTMLElement | null; return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) && !(el instanceof HTMLInputElement && /^(range|checkbox|color|button)$/.test(el.type)); };
const TOOLS: { id: Tool; key: string; label: string; icon: React.ReactNode }[] = [
  { id: 'select', key: 'Q', label: 'Chọn', icon: <MousePointer2 size={15} /> }, { id: 'move', key: 'W', label: 'Dời', icon: <Move3d size={15} /> },
  { id: 'rotate', key: 'E', label: 'Xoay', icon: <Rotate3d size={15} /> }, { id: 'scale', key: 'R', label: 'Co giãn', icon: <Scale3d size={15} /> }];
const MODES: [ShadeMode, string][] = [['real', 'Vật liệu'], ['clay', 'Đất sét'], ['wire', 'Lưới'], ['normal', 'Hướng mặt']];
const VIEWS = [['free', 'Chéo'], ['front', 'Mặt trước'], ['right', 'Phải'], ['top', 'Trên']] as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function ModelEditor({ snap, catalog, act, call, onOpen, onBack, onError, notify }: EditorProps) {
  const [which, setWhich] = useState<Which>(snap.draft ? 'draft' : 'doc');
  const drafting = !!snap.draft;
  useEffect(() => { setWhich(drafting ? 'draft' : 'doc'); }, [drafting]);
  const readOnly = which === 'draft' && drafting;
  const doc = (readOnly ? snap.draft!.doc : snap.doc) as ModelDoc;
  const [rawSel, setSel] = useState<string[]>([]), [tool, setTool] = useState<Tool>('move'), [mode, setMode] = useState<ShadeMode>('real');
  const [grid, setGrid] = useState(true), [snapOn, setSnap] = useState(false), [space, setSpace] = useState<'local' | 'world'>('local');
  const [edit, setEdit] = useState<{ part: string; kind: EditKind } | null>(null), [mesh, setMesh] = useState<MeshEdit | null>(null);
  const [scene, setScene] = useState<ModelScene | null>(null), [stats, setStats] = useState<Record<string, { stats: PartStats; broken?: SyncPart['broken'] }>>({});
  const [pose, setPose] = useState<Pose | null>(null), [paint, setPaint] = useState<string | null>(null), [bottom, setBottom] = useState(false);
  const ask = useRef<(text: string) => void>(() => {});
  const selected = useMemo(() => rawSel.filter(id => doc.parts.some(p => p.id === id)), [rawSel, doc]);
  const [lab,openLab]=useState(''), closeLab=()=>openLab('');
  const target=selected.length===1?doc.parts.find(p=>p.id===selected[0]&&!p.locked&&!p.hidden):undefined;
  const [lod, setLod] = useState<{tris:number; png:string}[] | null>(null);
  const canLod = !readOnly && !doc.rig && !doc.clips.length && doc.parts.length > 0;
  const previewLod = () => {
    setLod([]);
    void api().previewLod(snap.id).then(setLod, e => { setLod(null); onError(errText(e)); });
  };
  const [external, setExternal] = useState(!!snap.blenderOpen), [busyCopy, setBusyCopy] = useState(false);
  const copy = async (action: 'open' | 'receive' | 'cancel') => {
    setBusyCopy(true);
    try { setExternal(await api().blenderCopy(snap.id, action)); }
    catch (e) { onError(errText(e)); }
    finally { setBusyCopy(false); }
  };
  const [weightMode, setWeightMode] = useState(false);
  const weightPart = !edit && !paint && !pose && !readOnly && selected.length === 1 && doc.rig && doc.parts.find(p => p.id === selected[0] && p.bone === 'auto' && !p.hidden && !p.locked);
  useEffect(() => { if (!weightPart) setWeightMode(false); }, [weightPart]);
  const editPart = edit && doc.parts.find(p => p.id === edit.part);
  useEffect(() => { if (edit && (!editPart || readOnly || editPart.locked)) { setEdit(null); setMesh(null); } }, [edit, editPart, readOnly]);
  useEffect(() => { if (paint && readOnly) setPaint(null); }, [paint, readOnly]);
  const endPaint = useCallback(() => setPaint(null), []);
  const look = useMemo(() => {
    const style=catalog.styles.find(s=>s.id===doc.style)?.look||{};
    if(doc.hour===undefined)return style;
    const sun=daylight(doc.hour);
    return {...style,sun:.12+sun,ambient:.25+.75*sun,background:sun<.3?'#171f3c':'#9ad3f9'};
  },[catalog,doc.style,doc.hour]);

  const startEdit = useCallback((kind?: EditKind) => {
    if (edit && !kind) { setEdit(null); setMesh(null); return; }
    const id = edit?.part || selected[0], p = doc.parts.find(x => x.id === id);
    if (!p || readOnly || p.locked) return;
    setPose(null); setPaint(null);
    setEdit({ part: id, kind: kind || 'face' });
  }, [edit, selected, doc, readOnly]);
  const ground = useCallback(() => {
    if (!scene || readOnly) return;
    const ids = selected.length ? selected : doc.parts.filter(p => !p.parent).map(p => p.id), z = scene.bounds(selected.length ? selected : undefined).min.z;
    if (!Number.isFinite(z) || Math.abs(z) < 1e-5) return;
    const inside = (id: string) => { for (let q = doc.parts.find(x => x.id === id)?.parent; q; q = doc.parts.find(x => x.id === q)?.parent) if (ids.includes(q)) return true; return false; };
    const ops = ids.filter(id => !inside(id) && !doc.parts.find(p => p.id === id)?.locked).map(id => ({ op: 'set_part', part: id, t: scene.offsetFor(id, [0, 0, -z]) }));
    if (ops.length) void act(ops, { label: t('Đặt xuống đất') });
  }, [scene, readOnly, selected, doc, act]);
  const addShape = (kind: string) => {
    const z: Record<string, number> = { box: 0.5, cylinder: 0.5, sphere: 0.5, ico: 0.5, torus: 0.1, voxels: 0.05 };
    const material = doc.parts.find(p => p.id === selected[0])?.material || Object.keys(doc.materials)[0] || null;
    const ops: Op[] = material ? [] : [{ op: 'set_material', id: 'vat-lieu-1', name: t('Vật liệu 1'), color: '#b9a88f' }];
    void act([...ops, { op: 'add_part', name: t(catalog.schema.sources[kind].label), t: [0, 0, z[kind] || 0], material: material || 'vat-lieu-1', src: { kind } }], { label: t('Thêm {name}', { name: t(catalog.schema.sources[kind].label) }) }).then(s => { if (s?.created?.length) setSel(s.created.filter(x => (s.doc as ModelDoc).parts.some(p => p.id === x))); });
  };
  const free = useMemo(() => selected.filter(id => !doc.parts.find(p => p.id === id)?.locked), [selected, doc]);
  const removeSel = useCallback(() => { if (free.length) void act(free.map(part => ({ op: 'remove_part', part })), { label: t('Xoá') }); }, [free, act]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e) || document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      let used = true;
      if (mod && k === 'z') void call(id => (e.shiftKey ? api().redo(id) : api().undo(id)));
      else if (mod && k === 'y') void call(id => api().redo(id));
      else if (mod && k === 'd') { if (free.length && !readOnly) void act(selected.map(part => ({ op: 'duplicate_part', part })), { label: t('Nhân đôi') }).then(s => { if (s?.created?.length) setSel(s.created); }); }
      else if (mod || e.altKey) used = false;
      else if (k === 'q') setTool('select'); else if (k === 'w') setTool('move'); else if (k === 'e') setTool('rotate'); else if (k === 'r') setTool('scale');
      else if (k === 'f') scene?.frame();
      else if (k === 'tab') startEdit();
      else if (k === 'escape') { if (paint) setPaint(null); else if (edit) { setEdit(null); setMesh(null); } else setSel([]); }
      else if (edit && (k === '1' || k === '2' || k === '3')) startEdit((['vert', 'edge', 'face'] as const)[Number(k) - 1]);
      else if (edit && k === 'a') scene?.selectAllEdit();
      else if (!edit && k === 'a') setSel(doc.parts.filter(p => !p.hidden).map(p => p.id));
      else if (!edit && !readOnly && (k === 'delete' || k === 'backspace')) removeSel();
      else if (!edit && !readOnly && k === 'h' && free.length) { const h = !doc.parts.find(p => p.id === free[0])?.hidden; void act(free.map(part => ({ op: 'set_part', part, hidden: h })), { label: h ? t('Ẩn') : t('Hiện') }); }
      else used = false;
      if (used) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [act, call, doc, edit, free, paint, readOnly, removeSel, scene, selected, startEdit]);

  const onMeshMove = (verts: number[], kind: 'move' | 'scale', v: Vec3) => {
    const p = editPart, m = p && scene?.data(p.id);
    if (!p || !m) return;
    const type = kind === 'move' ? 'move_verts' : 'scale_verts', f = kind === 'move' ? 'd' : 's', last = p.mods[p.mods.length - 1];
    // Kéo tiếp cùng một nhóm điểm: cộng vào thao tác cuối thay vì thêm thao tác mới.
    if (last && last.type === type && !last.off && same(last.verts, [...verts].sort((a, b) => a - b))) {
      const old = last[f] as Vec3, sum = old.map((x, i) => Math.round((kind === 'move' ? x + v[i] : x * v[i]) * 1e5) / 1e5);
      void act([{ op: 'set_mod', part: p.id, mod: last.id, values: { [f]: sum } }], { label: kind === 'move' ? t('Dời điểm') : t('Co giãn điểm') });
    } else void act([{ op: 'add_mod', part: p.id, mod: { type, verts, [f]: v, expect: { v: m.nv, f: m.nf } } }], { label: kind === 'move' ? t('Dời điểm') : t('Co giãn điểm') });
  };
  const marks = useMemo(() => {
    const m: Record<string, Mark> = {};
    if (readOnly) { for (const id of snap.draft!.changes.changed) m[id] = 'changed'; for (const id of snap.draft!.changes.added) m[id] = 'added'; }
    for (const [id, s] of Object.entries(stats)) if (s.broken) m[id] = 'broken';
    return m;
  }, [readOnly, snap.draft, stats]);
  const tris = Object.entries(stats).reduce((n, [id, s]) => n + (doc.parts.find(p => p.id === id && !p.hidden) ? s.stats.tris : 0), 0);
  const name = (id: string) => doc.parts.find(p => p.id === id)?.name || id;

  return (
    <EditorFrame workbench={<>
        <World onOpen={onOpen} blender={catalog.blender}/>
        {doc.hour!==undefined&&<label>☀ <input aria-label="Hour" type="range" min={0} max={23} value={doc.hour} disabled={readOnly} onChange={e=>void act([{op:'set_meta',hour:+e.target.value}],{label:'Hour',merge:'hour'})}/>{doc.hour}h</label>}
        <button className="st-tool" disabled={readOnly||!target||!scene||!!pose||!!paint||!!edit||weightMode} onClick={()=>{setTool('select');openLab('sculpt');}}>Sculpt</button>
        <button className="st-tool" disabled={readOnly||!target||!scene} onClick={()=>openLab('surface')}>Material · UV · Cloth</button>
        <button className="st-tool" disabled={readOnly||!doc.parts.length} onClick={()=>openLab('motion')}>Motion Lab</button>
      </>} snap={snap} exports={catalog.exports.model.filter(f => canLod || !f.endsWith('_lod'))} which={which} setWhich={setWhich} call={call} rename={n => void act([{ op: 'set_meta', name: n }], { label: t('Đổi tên') })} onBack={onBack} onError={onError} notify={notify}
      partName={name} onIssue={i => { if (i.part) { setSel([i.part]); scene?.select([i.part]); scene?.frame(); } }} askAi={text => ask.current(text)}
      tools={<>
        <div className="st-group">{TOOLS.map(x => <button key={x.id} type="button" className={`st-tool ${tool === x.id ? 'on' : ''}`} title={`${t(x.label)} (${x.key})`} aria-label={t(x.label)} aria-pressed={tool === x.id} disabled={readOnly} onClick={() => setTool(x.id)}>{x.icon}</button>)}</div>
        <Menu button={<><Plus size={15} />{t('Hình')}</>} className="wide" title={t('Thêm hình')} disabled={readOnly}>{close => <div className="st-shapes">{Object.entries(catalog.schema.sources).filter(([k]) => k !== 'mesh').map(([k, d]) => <button key={k} type="button" onClick={() => { close(); addShape(k); }}>{t(d.label)}</button>)}</div>}</Menu>
        <button type="button" className={`st-tool wide ${edit ? 'on' : ''}`} disabled={readOnly || (!edit && selected.length !== 1)} title={`${t('Sửa từng điểm, cạnh, mặt')} (Tab)`} onClick={() => startEdit()}><PenTool size={14} />{t('Sửa lưới')}</button>
        {canLod && <button className="st-tool" disabled={!!lod} title={t('Xem mức chi tiết')} onClick={previewLod}>LOD</button>}
        {catalog.blender && <button type="button" className="st-tool" disabled={busyCopy || readOnly || !doc.parts.length}
          title={t('Sửa lưới ở dáng gốc. Giữ tên bộ phận, lưu trong Blender rồi bấm nhận.')}
          onClick={() => void copy(external ? 'receive' : 'open')}>{external ? t('Nhận từ Blender') : t('Mở trong Blender')}</button>}
        {external && <button type="button" className="st-tool" disabled={busyCopy} onClick={() => void copy('cancel')}>{t('Bỏ liên kết')}</button>}
        {weightPart && <button className={`st-tool ${weightMode ? 'on' : ''}`} aria-pressed={weightMode} onClick={() => setWeightMode(!weightMode)}>{t('Cọ trọng số')}</button>}
        {edit && <div className="st-group">{([['vert', 'Điểm', <Circle key="v" size={9} />], ['edge', 'Cạnh', <Slash key="e" size={13} />], ['face', 'Mặt', <SquareIcon key="f" size={13} />]] as const).map(([k, l, icon], i) => <button key={k} type="button" className={`st-tool ${edit.kind === k ? 'on' : ''}`} title={`${t(l)} (${i + 1})`} aria-label={t(l)} onClick={() => startEdit(k)}>{icon}</button>)}</div>}
        <button type="button" className="st-tool" disabled={readOnly || !doc.parts.length} title={t('Đặt xuống đất')} aria-label={t('Đặt xuống đất')} onClick={ground}><ArrowDownToLine size={15} /></button>
      </>}
      chat={<Chat snap={snap} call={call} onError={onError} catalog={catalog} selection={selected.map(id => ({ id, name: name(id) }))} faces={edit && mesh?.kind === 'face' && mesh.faces.length ? { part: edit.part, faces: mesh.faces } : null} onClearSelection={() => { setSel([]); setEdit(null); setMesh(null); }} bind={f => { ask.current = f; }} shot={() => scene?.shot() || ''} />}
      right={<>
        <Parts doc={doc} selected={selected} onSelect={ids => { setSel(ids); if (edit && ids[0] !== edit.part) { setEdit(null); setMesh(null); } }} act={act} readOnly={readOnly} scene={scene} marks={marks} />
        <Inspector doc={doc} catalog={catalog} selected={selected} act={act} readOnly={readOnly} scene={scene} stats={stats} edit={edit ? mesh || { kind: edit.kind, verts: [], faces: [], edges: [] } : null} editPart={edit?.part || null} onFreeze={part => void call(id => api().freeze(id, part))} onSelect={setSel} onError={onError} onPaint={part => { setEdit(null); setMesh(null); setPose(null); setMode('real'); setPaint(part); }} />
      </>}
      bottom={bottom || doc.clips.length ? <Timeline key={snap.id} doc={doc} catalog={catalog} act={act} readOnly={readOnly} selected={selected} scene={scene} onPose={setPose} pose={pose} tool={tool} onSelect={setSel} onError={onError} /> : undefined}>
      <div className="st-stage">
        <Viewport id={snap.id} doc={doc} which={readOnly ? 'draft' : 'doc'} look={look} selected={paint || weightMode ? [] : selected} tool={readOnly || paint || weightMode ? 'select' : tool} mode={mode} grid={grid} snap={snapOn} space={space} edit={edit} pose={pose} onScene={setScene} onStats={setStats}
          events={{
            onPick: (id, add) => { if (paint) return; setSel(s => (!id ? (add ? s : []) : add ? (s.includes(id) ? s.filter(x => x !== id) : [...s, id]) : [id])); },
            onTransform: (list, kind) => {
              // Đang xem một khung hình của clip: kéo là đặt mốc, không đổi vị trí gốc.
              if (pose && timelineKey.current) { timelineKey.current(list, kind); return; }
              void act(list.map(x => ({ op: 'set_part', part: x.part, ...(kind === 'rotate' ? { r: x.r, ...(list.length > 1 ? { t: x.t } : {}) } : kind === 'scale' ? { s: x.s, ...(list.length > 1 ? { t: x.t } : {}) } : { t: x.t }) })), { label: kind === 'rotate' ? t('Xoay') : kind === 'scale' ? t('Co giãn') : t('Dời') });
            },
            onMeshEdit: setMesh, onMeshMove
          }} />
        {!readOnly&&target&&scene&&lab==='sculpt'&&<Sculpt scene={scene} part={target} act={act} close={closeLab}/>}
        {!readOnly&&target&&scene&&lab==='surface'&&<Surface scene={scene} part={target} act={act} close={closeLab}/>}
        {!readOnly&&lab==='motion'&&<Motion doc={doc} catalog={catalog} act={act} close={closeLab}/>}
        {lod && <div className="st-lod">
          <div className="st-row"><strong>{t('Xem mức chi tiết')}</strong><button className="st-btn" onClick={() => setLod(null)}>{t('Đóng')}</button></div>
          {!lod.length ? <p>{t('Blender đang dựng…')}</p> : <>
            <div className="st-lod-list">{lod.map(({tris,png},i) => <figure key={i}><img src={'data:image/png;base64,'+png} alt={'LOD '+i}/><figcaption>LOD {i} · {t('{n} tam giác', {n:tris})}</figcaption></figure>)}</div>
            <p className="st-hint">{t('Chọn mẫu LOD trong menu Xuất để lưu cả ba mức.')}</p>
          </>}
        </div>}
        {weightMode && weightPart && scene && doc.rig && <Weights part={weightPart.id} scene={scene} rig={doc.rig} act={act} refresh={stats} close={() => setWeightMode(false)} />}
        {paint && scene && <TexturePainter key={paint} id={snap.id} doc={doc} part={paint} scene={scene} act={act} pixel={!!look.pixel} onClose={endPaint} onError={onError} />}
        {!doc.parts.length && !readOnly && <div className="st-stage-empty"><Box size={22} /><p>{t('Mô tả model cho AI ở khung chat, hoặc bấm "+ Hình" để tự dựng.')}</p></div>}
        <div className="st-view-bar">
          <div className="st-seg">{MODES.map(([m, l]) => <button key={m} type="button" className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{t(l)}</button>)}</div>
          <div className="st-seg">{VIEWS.map(([v, l]) => <button key={v} type="button" onClick={() => scene?.view(v)}>{t(l)}</button>)}</div>
          <div className="st-group">
            <button type="button" className="st-tool" title={`${t('Vừa khung nhìn')} (F)`} aria-label={t('Vừa khung nhìn')} onClick={() => scene?.frame()}><Focus size={14} /></button>
            <button type="button" className={`st-tool ${grid ? 'on' : ''}`} title={t('Lưới nền')} aria-label={t('Lưới nền')} aria-pressed={grid} onClick={() => setGrid(!grid)}><Grid3x3 size={14} /></button>
            <button type="button" className={`st-tool ${snapOn ? 'on' : ''}`} title={t('Bắt lưới: 0,1 m và 15°')} aria-label={t('Bắt lưới: 0,1 m và 15°')} aria-pressed={snapOn} onClick={() => setSnap(!snapOn)}><Magnet size={14} /></button>
            <button type="button" className={`st-tool ${space === 'world' ? 'on' : ''}`} title={t('Trục theo thế giới hoặc theo bộ phận')} aria-label={t('Trục theo thế giới hoặc theo bộ phận')} aria-pressed={space === 'world'} onClick={() => setSpace(space === 'world' ? 'local' : 'world')}><Globe2 size={14} /></button>
          </div>
        </div>
        <div className="st-foot"><span>{t('{n} tam giác', { n: tris.toLocaleString() })} / {doc.budget.toLocaleString()}</span><span>{t('{n} bộ phận', { n: doc.parts.length })}</span>{!doc.clips.length && <button type="button" className="st-link" onClick={() => setBottom(!bottom)}>{bottom ? t('Ẩn dòng thời gian') : t('Hoạt hình')}</button>}</div>
      </div>
    </EditorFrame>
  );
}
/** Dòng thời gian đăng ký hàm nhận kết quả kéo khi đang xem một khung hình. */
export const timelineKey: { current: ((list: { part: string; t: Vec3; r: Vec3; s: Vec3 }[], tool: Tool) => void) | null } = { current: null };
