import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flag, Layers, Bone as BoneIcon, ChevronLeft, ChevronRight, Diamond, Pause, Play, Plus, Repeat, Spline, Trash2, TriangleAlert } from 'lucide-react';
import { t } from '../i18n';
import * as A from './anim';
import { Menu } from './EditorFrame';
import { Num, Vec } from './Fields';
import { timelineKey } from './ModelEditor';
import type { BoneDrag, ModelScene, Pose, Tool } from './scene';
import type { Catalog, Clip, Ease, Key, ModelDoc, Op, Track, Vec3 } from './types';
import type { Act } from './useAsset';

export interface TimelineProps { doc: ModelDoc; catalog: Catalog; act: Act; readOnly: boolean; selected: string[]; scene: ModelScene | null; onPose: (p: Pose | null) => void; pose: Pose | null; tool: Tool; onSelect: (ids: string[]) => void; onError: (text: string) => void }
type Prop = 't' | 'r' | 's';
interface Target { kind: 'bone' | 'part'; id: string }
interface Pick { row: string; f: number }
const EASE: Record<Ease, string> = { linear: 'Đều', smooth: 'Mềm hai đầu', in: 'Nhanh dần', out: 'Chậm dần', step: 'Nhảy bậc', bounce: 'Nảy', elastic: 'Đàn hồi' };
const PROP: Record<Prop, string> = { t: 'Vị trí', r: 'Góc xoay', s: 'Co giãn' };
const AXIS = ['#e07a7a', '#7fb973', '#7d9fe0'];
const rowOf = (x: { bone?: string; part?: string }) => (x.bone ? `b:${x.bone}` : `p:${x.part}`);
const hit = (tr: Track, row: string) => rowOf(tr) === row;
const ref = (x: Target) => (x.kind === 'bone' ? { bone: x.id } : { part: x.id });
const round = (v: Vec3) => v.map(x => Math.round(x * 1e4) / 1e4) as Vec3;

function Events({ clip, at, go, readOnly, save }: { clip: Clip; at: number; go: (f: number) => void; readOnly: boolean; save: (events: Clip['events']) => void }) {
  const [name, setName] = useState('');
  const edit = (i: number, patch: Partial<Clip['events'][number]>) => save(clip.events.map((e,j) => j === i ? { ...e, ...patch } : e));
  return <div className="st-events">
    <form className="st-row" onSubmit={e => {
      e.preventDefault();
      if (name.trim() && !readOnly) { save([...clip.events, { f: at, name: name.trim() }]); setName(''); }
    }}>
      <input className="st-text" placeholder={t('Tên sự kiện')} maxLength={80} disabled={readOnly} value={name} onChange={e => setName(e.target.value)} />
      <button type="submit" disabled={readOnly || !name.trim() || clip.events.length >= 100}>{t('Thêm ở khung {n}', { n: at })}</button>
    </form>
    {clip.events.map((event,i) => <div className="st-row" key={i + ':' + event.f + ':' + event.name}>
      <button type="button" title={t('Tới khung')} onClick={() => go(event.f)}>{event.f}</button>
      <input className="st-text" aria-label={t('Đổi tên sự kiện')} maxLength={80} disabled={readOnly} defaultValue={event.name}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        onBlur={e => { const name = e.target.value.trim(); if (name && name !== event.name) edit(i, { name }); else e.target.value = event.name; }} />
      <button type="button" disabled={readOnly || event.f === at} onClick={() => edit(i, { f: at })}>{t('Dời tới {n}', { n: at })}</button>
      <button type="button" disabled={readOnly} aria-label={t('Xoá sự kiện')} onClick={() => save(clip.events.filter((_, j) => j !== i))}><Trash2 size={13}/></button>
    </div>)}
  </div>;
}

/** Dòng thời gian: phát động tác, đặt mốc bằng cách kéo trong khung nhìn, dời mốc, chỉnh đường cong, thêm xương và động tác mẫu. */
export function Timeline({ doc, catalog, act, readOnly, selected, scene, onPose, pose, tool, onSelect, onError }: TimelineProps) {
  const [clipId, setClip] = useState(doc.clips[0]?.id || ''), [frame, setFrame] = useState(0), [live, setLive] = useState(false), [play, setPlay] = useState(false);
  const [onion, setOnion] = useState(false);
  const [bones, setBones] = useState(true), [bone, setBone] = useState(''), [pick, setPick] = useState<Pick | null>(null), [curve, setCurve] = useState<Prop | null>(null), [drag, setDrag] = useState<{ row: string; from: number; to: number } | null>(null);
  const clip = doc.clips.find(c => c.id === clipId) || doc.clips[0] || null, rig = doc.rig, len = clip?.length || 1, at = Math.min(frame, len);
  useEffect(() => {
    if (!scene || !clip || !live || play || !onion) return;
    const [before, after] = A.neighborFrames(clip, at);
    scene.setNeighbors(A.poseAt(doc, clip, before), A.poseAt(doc, clip, after));
    return () => scene.setNeighbors(null, null);
  }, [scene, clip, doc, len, at, live, play, onion]);
  const over = useRef<Record<string, A.TRS> | null>(null), track = useRef<HTMLDivElement>(null);
  const target: Target | null = bone && rig?.bones.some(b => b.id === bone) ? { kind: 'bone', id: bone } : selected.length === 1 ? { kind: 'part', id: selected[0] } : null;
  const report = useMemo(() => (clip ? A.checkMotion(doc, clip) : null), [doc, clip]);

  /* ---------- tư thế ---------- */
  const show = useCallback((f: number, extra: Record<string, A.TRS> | null = null) => {
    if (!clip) return;
    const v = A.values(clip, f);
    for (const [id, x] of Object.entries(extra || {})) v.bones[id] = { ...v.bones[id], ...x };
    const mats = rig ? A.boneMatrices(rig.bones, v.bones) : null;
    onPose({ bones: mats, parts: A.partMatrices(doc, v, mats) });
    scene?.setBones(bones && !!rig, mats && rig ? A.boneEnds(rig.bones, mats) : null, bone);
  }, [clip, doc, rig, onPose, scene, bones, bone]);
  useEffect(() => { if (live && clip && !play) show(at); }, [live, clip, play, at, show]);
  useEffect(() => { if (!live || !clip) { onPose(null); scene?.setBones(bones && !!rig, null, bone); } }, [live, clip, onPose, scene, bones, bone, rig]);
  useEffect(() => () => { onPose(null); scene?.setBones(false); }, [onPose, scene]);
  useEffect(() => { if (!pose && live && !play && clip) show(at); }, [pose]);   // trình sửa khác vừa bỏ tư thế
  useEffect(() => {
    if (!play || !clip) return;
    let raf = 0, start = performance.now() - at / clip.fps * 1000, last = -1;
    const step = (now: number) => {
      const f = (now - start) / 1000 * clip.fps;
      if (f >= clip.length && !clip.loop) { setFrame(clip.length); setPlay(false); return; }
      if (f >= clip.length) start += Math.floor(f / clip.length) * clip.length / clip.fps * 1000;
      const g = f % clip.length;
      show(g);
      if (Math.round(g) !== last) { last = Math.round(g); setFrame(last); }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [play, clip, show]);   // `at` chỉ dùng lúc bắt đầu

  /* ---------- sửa mốc ---------- */
  const value = (x: Target, prop: Prop, f: number): Vec3 => {
    const tr = clip?.tracks.find(q => hit(q, rowOf(ref(x))) && q.prop === prop);
    if (tr) return A.sample(tr.keys, f);
    if (x.kind === 'bone') return prop === 's' ? [1, 1, 1] : [0, 0, 0];
    return doc.parts.find(p => p.id === x.id)![prop];
  };
  /** Đặt mốc ở khung đang xem; đường mới bắt đầu giữa chừng thì ghi thêm giá trị cũ ở khung 0. */
  const keyOps = (list: { x: Target; prop: Prop; v: Vec3 }[]): Op[] => list.flatMap(({ x, prop, v }) => {
    const keys = clip!.tracks.find(q => hit(q, rowOf(ref(x))) && q.prop === prop)?.keys, one = { op: 'set_key', clip: clip!.id, ...ref(x), prop }, put = (f: number) => ({ ...one, f, v: round(v), ease: keys?.find(k => k.f === f)?.ease || 'smooth' });
    // Vòng lặp: khung đầu và khung cuối là một, sửa một bên thì bên kia đổi theo.
    const twin = clip!.loop && (at === 0 || at === len) ? keys?.find(k => k.f === len - at) : undefined;
    return [...(!keys && at > 0 ? [{ ...one, f: 0, v: value(x, prop, 0) }] : []), put(at), ...(twin ? [put(twin.f)] : [])];
  });
  const set = (list: { x: Target; prop: Prop; v: Vec3 }[], merge = '') => { if (clip && !readOnly && list.length) void act(keyOps(list), { label: t('Đặt mốc'), merge: merge && `${merge}-${clip.id}-${at}` }); };
  const setTracks = (tracks: Track[], label: string, merge = '') => { if (clip && !readOnly) void act([{ op: 'set_clip', id: clip.id, tracks }], { label, merge }); };

  useEffect(() => {
    timelineKey.current = live && clip && !readOnly ? (list, kind) => {
      const prop: Prop = kind === 'rotate' ? 'r' : kind === 'scale' ? 's' : 't', free = list.filter(x => !doc.parts.find(p => p.id === x.part)?.bone);
      if (free.length < list.length) { onError(t('Bộ phận này đi theo xương. Hãy chọn xương trong khung nhìn rồi xoay.')); show(at); }
      set(free.map(x => { const id: Target = { kind: 'part', id: x.part }; return { x: id, prop, v: prop === 'r' ? A.euler(A.trs([0, 0, 0], x.r, [1, 1, 1]), value(id, 'r', at)) : x[prop] }; }));
    } : null;
    return () => { timelineKey.current = null; };
  });
  useEffect(() => {
    if (!scene) return;
    scene.onBone = id => { setBone(b => (b === id ? '' : id)); onSelect([]); if (clip) setLive(true); };
    scene.onBoneDrag = (d: BoneDrag) => {
      if (!clip || !rig || readOnly) return;
      const v = A.values(clip, at).bones, mats = A.boneMatrices(rig.bones, v), b = rig.bones.find(x => x.id === d.bone)!, up = b.parent ? mats[b.parent] : A.identity();
      let out: { x: Target; prop: Prop; v: Vec3 }[];
      if (d.turn) out = [{ x: { kind: 'bone', id: b.id }, prop: 'r', v: A.euler(A.mul(A.invert(up), A.mul(d.turn, mats[b.id])), v[b.id]?.r || [0, 0, 0]) }];
      else if (b.parent) out = Object.entries(A.solveIK(rig.bones, v, b.parent, b.id, d.to!, /arm|f-[lr]$/.test(b.id) ? [0, 1, 0] : [0, -1, 0])).map(([id, r]) => ({ x: { kind: 'bone', id }, prop: 'r', v: r }));
      else out = [{ x: { kind: 'bone', id: b.id }, prop: 't', v: A.sub(d.to!, b.head) }];
      over.current = Object.fromEntries(out.map(o => [o.x.id, { [o.prop]: o.v }]));
      show(at, over.current);
      if (d.end) { over.current = null; set(out); }
    };
    return () => { scene.onBone = null; scene.onBoneDrag = null; };
  });
  useEffect(() => { if (selected.length) setBone(''); }, [selected]);
  useEffect(() => { if (rig && !rig.bones.some(b => b.id === bone)) setBone(''); }, [rig, bone]);

  /* ---------- hàng ---------- */
  const rows = useMemo(() => {
    if (!clip) return [];
    const m = new Map<string, { row: string; x: Target; name: string; frames: number[] }>();
    for (const tr of clip.tracks) {
      const row = rowOf(tr), x: Target = tr.bone ? { kind: 'bone', id: tr.bone } : { kind: 'part', id: tr.part! };
      const r = m.get(row) || { row, x, name: tr.bone || doc.parts.find(p => p.id === tr.part)?.name || tr.part!, frames: [] };
      r.frames = [...new Set([...r.frames, ...tr.keys.map(k => k.f)])].sort((a, b) => a - b);
      m.set(row, r);
    }
    return [...m.values()];
  }, [clip, doc.parts]);
  const tRow = target ? rowOf(ref(target)) : '';
  const shown = target && clip && !rows.some(r => r.row === tRow) ? [{ row: tRow, x: target, name: target.kind === 'bone' ? target.id : doc.parts.find(p => p.id === target.id)?.name || target.id, frames: [] }, ...rows] : rows;
  const frameAt = (e: { clientX: number }) => { const r = track.current!.getBoundingClientRect(); return Math.max(0, Math.min(len, Math.round((e.clientX - r.left) / r.width * len))); };
  const go = (f: number) => { setPlay(false); setLive(true); setFrame(Math.max(0, Math.min(len, f))); };
  const scrub = (e: React.PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); go(frameAt(e)); };
  const choose = (x: Target) => { setPick(null); if (x.kind === 'bone') { onSelect([]); setBone(x.id); setBones(true); } else { setBone(''); onSelect([x.id]); } };
  const moveKeys = (row: string, from: number, to: number) => {
    if (!clip || from === to) return;
    setTracks(clip.tracks.map(tr => (hit(tr, row) && tr.keys.some(k => k.f === from) ? { ...tr, keys: tr.keys.filter(k => k.f !== to).map(k => (k.f === from ? { ...k, f: to } : k)) } : tr)), t('Dời mốc'));
    setPick({ row, f: to }); setFrame(to);
  };
  const picked = pick && pick.row === tRow && clip ? clip.tracks.filter(tr => hit(tr, pick.row)).flatMap(tr => tr.keys.filter(k => k.f === pick.f)) : [];
  const removePick = () => { if (!clip || !pick) return; setTracks(clip.tracks.map(tr => (hit(tr, pick.row) ? { ...tr, keys: tr.keys.filter(k => k.f !== pick.f) } : tr)).filter(tr => tr.keys.length), t('Xoá mốc')); setPick(null); };
  const setEase = (ease: Ease) => { if (clip && pick) setTracks(clip.tracks.map(tr => (hit(tr, pick.row) ? { ...tr, keys: tr.keys.map(k => (k.f === pick.f ? { ...k, ease } : k)) } : tr)), t('Đổi kiểu chuyển')); };
  const meta = (v: Partial<Clip>, label: string, merge = '') => { if (clip) void act([{ op: 'set_clip', id: clip.id, ...v }], { label, merge: merge && `${merge}-${clip.id}` }); };
  const problem = (i: { code: string }) => (i.code === 'loop' ? t('Khung cuối không khớp khung đầu nên vòng lặp bị giật.') : i.code === 'slip' ? t('Chân trượt trên mặt đất.') : i.code === 'sink' ? t('Chân lún xuống dưới mặt đất.') : i.code === 'pop' ? t('Có khung bị giật: khung {n}.', { n: report?.pop?.f ?? 0 }) : t('Bộ xương nằm dưới mặt đất ở tư thế gốc.'));

  /* ---------- thêm ---------- */
  const height = () => { const b = scene?.bounds(), z = b && !b.isEmpty() ? b.max.z : 0; return z > .05 ? Math.round(z * 100) / 100 : 1.8; };
  const after = (s: unknown, id?: string) => { if (!s) return; const list = ((s as { doc: ModelDoc }).doc).clips, c = id ? list.find(x => x.id === id) : list[list.length - 1]; if (c) { setClip(c.id); setFrame(0); setPick(null); setLive(true); setPlay(true); } };
  const free = catalog.motions.filter(m => m.rigs.includes('')), fit = catalog.motions.filter(m => rig && m.rigs.includes(rig.template));
  const addMotion = (id: string, part?: string) => void act([{ op: 'add_motion', motion: id, ...(part ? { part } : {}) }], { label: t('Thêm động tác') }).then(s => after(s, part ? undefined : id));
  const addEmpty = () => void act([{ op: 'set_clip', name: t('Động tác {n}', { n: doc.clips.length + 1 }), fps: 24, length: 24, loop: true, tracks: [] }], { label: t('Thêm động tác') }).then(s => { after(s); setPlay(false); });
  const menu = (
    <Menu className="wide" up title={t('Thêm động tác hoặc xương')} disabled={readOnly} button={<><Plus size={14} />{t('Động tác')}</>}>{close => <div className="st-motion-menu">
      {rig && fit.length > 0 && <><b>{t('Động tác mẫu')}</b><div>{fit.map(m => <button key={m.id} type="button" onClick={() => { close(); addMotion(m.id); }}>{t(m.name)}</button>)}</div></>}
      <b>{t('Cho một bộ phận')}</b>
      {selected.length === 1 ? <div>{free.map(m => <button key={m.id} type="button" onClick={() => { close(); addMotion(m.id, selected[0]); }}>{t(m.name)}</button>)}</div> : <p className="st-hint">{t('Chọn một bộ phận trước.')}</p>}
      <b>{rig ? t('Thay bộ xương') : t('Gắn bộ xương mẫu')}</b>
      <div>{catalog.rigs.map(r => <button key={r.id} type="button" className={rig?.template === r.id ? 'on' : ''} title={t(r.hint)} onClick={() => { close(); void act([{ op: 'use_rig', template: r.id, height: height() }], { label: t('Gắn bộ xương mẫu') }); setBones(true); }}>{t(r.name)}</button>)}{rig && <button type="button" onClick={() => { close(); void act([{ op: 'set_rig', rig: null }], { label: t('Bỏ xương') }); }}>{t('Bỏ xương')}</button>}</div>
      <b>{t('Tự làm')}</b>
      <div><button type="button" onClick={() => { close(); addEmpty(); }}>{t('Động tác trống')}</button></div>
    </div>}</Menu>
  );
  if (!clip) return <div className="st-time"><div className="st-frames-bar">{menu}<span className="st-hint">{rig ? t('Chọn một động tác mẫu, hoặc nhờ AI làm ở khung chat.') : t('Gắn bộ xương cho nhân vật, hoặc chọn một bộ phận rồi thêm động tác.')}</span></div></div>;

  const props: Prop[] = target?.kind === 'bone' ? (rig!.bones.find(b => b.id === target.id)?.parent ? ['r', 's'] : ['t', 'r', 's']) : ['t', 'r', 's'];
  const bound = target?.kind === 'part' && !!doc.parts.find(p => p.id === target.id)?.bone, ticks = Math.max(1, Math.ceil(len / 12));
  return (
    <div className="st-time" onKeyDown={e => { if ((e.key === 'Delete' || e.key === 'Backspace') && picked.length && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); e.stopPropagation(); removePick(); } }}>
      <div className="st-frames-bar">
        <button type="button" className="st-tool" title={play ? t('Dừng phát') : t('Phát')} aria-label={play ? t('Dừng phát') : t('Phát')} onClick={() => { if (!play) { setLive(true); if (at >= len) setFrame(0); } setPlay(!play); }}>{play ? <Pause size={14} /> : <Play size={14} />}</button>
        <button type="button" className="st-icon" title={t('Khung trước')} aria-label={t('Khung trước')} onClick={() => go(at - 1)}><ChevronLeft size={14} /></button>
        <span className="st-num-text">{live ? `${at}/${len}` : '–'}</span>
        <button type="button" className="st-icon" title={t('Khung sau')} aria-label={t('Khung sau')} onClick={() => go(at + 1)}><ChevronRight size={14} /></button>
        <div className="st-seg"><button type="button" className={live ? '' : 'on'} title={t('Sửa dáng đứng ban đầu, không đặt mốc')} onClick={() => { setPlay(false); setLive(false); }}>{t('Dáng gốc')}</button><button type="button" className={live ? 'on' : ''} title={t('Kéo bộ phận hoặc xương là đặt mốc ở khung đang xem')} onClick={() => setLive(true)}>{t('Động tác')}</button></div>
        <select className="st-clip" value={clip.id} aria-label={t('Động tác')} onChange={e => { setClip(e.target.value); setFrame(0); setPick(null); }}>{doc.clips.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        {menu}
        <Menu up title={t('Sự kiện')} button={<Flag size={14} />}>
          {() => <Events key={clip.id} clip={clip} at={at} go={go} readOnly={readOnly} save={events => meta({ events }, t('Sự kiện'))} />}
        </Menu>
        <button type="button" className={`st-tool ${onion ? 'on' : ''}`} aria-label={t('Chồng khung 3D')} title={t('Chồng khung 3D')} aria-pressed={onion} onClick={() => { setOnion(!onion); go(at); }}><Layers size={14} /></button>
        <i className="st-gap" />
        <Num label={t('khung/giây')} int min={1} max={120} value={clip.fps} disabled={readOnly} onChange={(v, m) => meta({ fps: v }, t('Đổi tốc độ'), m)} />
        <Num label={t('dài')} int min={1} max={2000} value={clip.length} disabled={readOnly} onChange={(v, m) => meta({ length: v }, t('Đổi độ dài'), m)} />
        <button type="button" className={`st-tool ${clip.loop ? 'on' : ''}`} disabled={readOnly} aria-pressed={clip.loop} title={t('Lặp lại')} aria-label={t('Lặp lại')} onClick={() => meta({ loop: !clip.loop }, t('Lặp lại'))}><Repeat size={14} /></button>
        {rig && <button type="button" className={`st-tool ${bones ? 'on' : ''}`} aria-pressed={bones} title={t('Hiện xương')} aria-label={t('Hiện xương')} onClick={() => { setBones(!bones); setBone(''); }}><BoneIcon size={14} /></button>}
        <button type="button" className={`st-tool ${curve ? 'on' : ''}`} aria-pressed={!!curve} title={t('Đường cong')} aria-label={t('Đường cong')} onClick={() => setCurve(curve ? null : 'r')}><Spline size={14} /></button>
        <button type="button" className="st-tool" disabled={readOnly} title={t('Xoá động tác')} aria-label={t('Xoá động tác')} onClick={() => { void act([{ op: 'remove_clip', id: clip.id }], { label: t('Xoá động tác') }); setClip(''); setFrame(0); setPlay(false); }}><Trash2 size={14} /></button>
      </div>
      <div className="st-time-body">
        <div className="st-time-rows">
          <div className="st-time-row head"><span>{t('{n} đường', { n: rows.length })}</span>
            <div className="st-time-track ruler" ref={track} onPointerDown={scrub} onPointerMove={e => { if (e.buttons & 1) go(frameAt(e)); }}>
              {Array.from({ length: Math.floor(len / ticks) + 1 }, (_, i) => <i key={i} style={{ left: `${i * ticks / len * 100}%` }}>{i * ticks}</i>)}
              {clip.events.map((e, i) => <b key={i} onPointerDown={ev => { ev.stopPropagation(); go(e.f); }} style={{ left: `${e.f / len * 100}%` }} title={`${e.name} · ${e.f}`} />)}
              {live && <u style={{ left: `${at / len * 100}%` }} />}
            </div></div>
          {curve && tRow ? <Curves clip={clip} row={tRow} prop={curve} at={at} readOnly={readOnly} onGo={go} onChange={(keys, m) => setTracks(clip.tracks.map(tr => (hit(tr, tRow) && tr.prop === curve ? { ...tr, keys } : tr)), t('Chỉnh đường cong'), m)} />
            : shown.map(r => <div key={r.row} className={`st-time-row ${r.row === tRow ? 'on' : ''}`}>
              <button type="button" className="nm" onClick={() => choose(r.x)} title={r.name}>{r.x.kind === 'bone' && <BoneIcon size={11} />}{r.name}</button>
              <div className="st-time-track" onPointerDown={e => { if (e.target === e.currentTarget) { choose(r.x); go(frameAt(e)); } }}>
                {live && <u style={{ left: `${at / len * 100}%` }} />}
                {r.frames.map(f => { const moved = drag?.row === r.row && drag.from === f ? drag.to : f; return (
                  <button key={f} type="button" className={`st-key ${pick?.row === r.row && pick.f === f ? 'on' : ''}`} style={{ left: `${moved / len * 100}%` }} aria-label={t('Mốc ở khung {n}', { n: f })} title={String(moved)}
                    onPointerDown={e => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); choose(r.x); setPick({ row: r.row, f }); go(f); if (!readOnly) setDrag({ row: r.row, from: f, to: f }); }}
                    onPointerMove={e => { if (drag && e.buttons & 1) setDrag({ ...drag, to: frameAt(e) }); }}
                    onPointerUp={() => { if (drag) moveKeys(drag.row, drag.from, drag.to); setDrag(null); }} />); })}
              </div></div>)}
        </div>
        <div className="st-time-side">
          {report?.issues.map(i => <p key={i.code} className="st-hint warn"><TriangleAlert size={13} /> {problem(i)}</p>)}
          {!target ? <p className="st-hint">{rig ? t('Bấm một xương trong khung nhìn hoặc một hàng để xem giá trị.') : t('Chọn một bộ phận để đặt mốc.')}</p> : bound && !rows.some(r => r.row === tRow) ? <p className="st-hint">{t('Bộ phận này đi theo xương. Hãy chọn xương trong khung nhìn rồi xoay.')}</p> : <>
            {props.map(p => { const has = clip.tracks.find(q => hit(q, tRow) && q.prop === p), on = has?.keys.some(k => k.f === at), v = value(target, p, at); return (
              <div className="st-time-val" key={p}><button type="button" className={`st-link ${curve === p ? 'on' : ''}`} title={t('Đường cong')} onClick={() => setCurve(curve === p ? null : p)}>{t(PROP[p])}</button>
                <Vec value={p === 'r' ? v.map(x => Math.round(x * 10) / 10) : round(v)} step={p === 'r' ? 1 : .01} disabled={readOnly || !live} onChange={(x, m) => set([{ x: target, prop: p, v: x as Vec3 }], m && `${m}-${p}`)} />
                <button type="button" className={`st-icon ${on ? 'key' : ''}`} disabled={readOnly || !live} title={on ? t('Xoá mốc') : t('Đặt mốc')} aria-label={on ? t('Xoá mốc') : t('Đặt mốc')} onClick={() => (on ? void act([{ op: 'remove_key', clip: clip.id, ...ref(target), prop: p, f: at }], { label: t('Xoá mốc') }) : set([{ x: target, prop: p, v }]))}><Diamond size={12} fill={on ? 'currentColor' : 'none'} /></button></div>); })}
            {!live && <p className="st-hint">{t('Bấm "Động tác" để đặt mốc.')}</p>}
          </>}
          {picked.length > 0 && <div className="st-time-val"><span>{t('Kiểu chuyển')}</span><select value={picked[0].ease} disabled={readOnly} onChange={e => setEase(e.target.value as Ease)}>{catalog.eases.map(e => <option key={e} value={e}>{t(EASE[e])}</option>)}</select><button type="button" className="st-icon" disabled={readOnly} title={t('Xoá mốc')} aria-label={t('Xoá mốc')} onClick={removePick}><Trash2 size={12} /></button></div>}
          {tool === 'move' && target?.kind === 'bone' && live && <p className="st-hint">{t('Kéo đầu xương: xương cha tự gập theo.')}</p>}
        </div>
      </div>
    </div>
  );
}

/** Đường cong ba trục của một giá trị; kéo chấm lên xuống để đổi giá trị. */
function Curves({ clip, row, prop, at, readOnly, onChange, onGo }: { clip: Clip; row: string; prop: Prop; at: number; readOnly: boolean; onChange: (keys: Key[], merge: string) => void; onGo: (f: number) => void }) {
  const tr = clip.tracks.find(q => hit(q, row) && q.prop === prop), box = useRef<SVGSVGElement>(null), hold = useRef<{ f: number; i: number; lo: number; hi: number; g: string } | null>(null);
  if (!tr) return <p className="st-hint pad">{t('Giá trị này chưa có mốc nào.')}</p>;
  const pts = Array.from({ length: 121 }, (_, i) => { const f = i * clip.length / 120; return { f, v: A.sample(tr.keys, f) }; }), all = [...pts, ...tr.keys].flatMap(p => p.v), a = Math.min(...all), b = Math.max(...all), pad = Math.max(prop === 'r' ? 5 : .05, (b - a) * .12);
  const lo = hold.current?.lo ?? a - pad, hi = hold.current?.hi ?? b + pad, X = (f: number) => f / clip.length * 1000, Y = (v: number) => 150 - (v - lo) / (hi - lo) * 150;
  const move = (e: React.PointerEvent) => {
    const h = hold.current;
    if (!h || !(e.buttons & 1)) return;
    const r = box.current!.getBoundingClientRect(), v = Math.round((h.lo + (1 - (e.clientY - r.top) / r.height) * (h.hi - h.lo)) * 1e3) / 1e3;
    onChange(tr.keys.map(k => (k.f === h.f ? { ...k, v: k.v.map((x, i) => (i === h.i ? v : x)) as Vec3 } : k)), h.g);
  };
  return (
    <div className="st-time-row curve"><span>{t(PROP[prop])}<em>{Math.round(hi * 100) / 100}</em><em>{Math.round(lo * 100) / 100}</em></span>
      <div className="st-time-track"><svg ref={box} viewBox="0 0 1000 150" preserveAspectRatio="none" onPointerMove={move} onPointerUp={() => { hold.current = null; }}>
        {lo < 0 && hi > 0 && <line x1="0" x2="1000" y1={Y(0)} y2={Y(0)} className="zero" />}
        <line x1={X(at)} x2={X(at)} y1="0" y2="150" className="now" />
        {AXIS.map((c, i) => <polyline key={c} points={pts.map(p => `${X(p.f)},${Y(p.v[i])}`).join(' ')} stroke={c} />)}
      </svg>
        {AXIS.map((c, i) => tr.keys.map(k => <i key={`${i}-${k.f}`} className="dot" style={{ left: `${k.f / clip.length * 100}%`, top: `${Y(k.v[i]) / 1.5}%`, background: c }} title={`${'XYZ'[i]} ${k.v[i]}`}
          onPointerDown={e => { e.preventDefault(); onGo(k.f); if (readOnly) return; hold.current = { f: k.f, i, lo, hi, g: `curve-${Date.now()}` }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={move} onPointerUp={() => { hold.current = null; }} />))}
      </div></div>
  );
}
