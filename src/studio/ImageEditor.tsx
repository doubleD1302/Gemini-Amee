import { PoseLibrary } from './lab/PoseLibrary';
import { DrawingRail, Guides, InkBar, Mode } from './creative/DrawingTools';
import { useTablet } from './creative/Tablet';
import { Handoff } from './creative/Handoff';
import { CreativePanel } from './creative/CreativePanel';
import { creativeMode, rememberMode, stabilize, suggest, type Guide, type Hint } from './creative/drawing';
import { World } from './lab/World';
import { VFX } from './lab/VFX';
import { Game } from './lab/Game';
import { Director } from './lab/Director';
import { Rig } from './lab/Rig';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bone, Blend, Type, Stamp as StampIcon, Wand, Brush, Circle, Eraser, FlipHorizontal2, Focus, Grid3x3, Lasso, LayoutGrid, Minus, Move, PaintBucket, Pipette, Square, SquareDashed } from 'lucide-react';
import { t } from '../i18n';
import { Chat } from './Chat';
import { clampRect, clipTo, clone, compose, ctx2, cut, lasso, make, pickColor, png, StrokePainter, union, type Rect, type Selection } from './canvas';
import { colorSelection, gradient, lettering, localFonts, Stamp } from './imageTools';
import { useSpritePlayback } from './useSpritePlayback';
import { cutKey, cutPose, jointHandle, type Joint } from './anim';
import { EditorFrame } from './EditorFrame';
import { Color, Slider } from './Fields';
import { Frames } from './Frames';
import { ImagePanels } from './ImagePanels';
import { readImageFile } from './Inspector';
import type { EditorProps } from './ModelEditor';
import { typing } from './EditorFrame';
import { api, errText, type ImageDoc, type Op, type Which } from './types';

type Tool = 'pose' | 'wand' | 'gradient' | 'text' | 'stamp' | 'brush' | 'erase' | 'fill' | 'pick' | 'rect' | 'lasso' | 'move' | 'line' | 'box' | 'oval';
type Pt = [number, number];
const TOOLS: { id: Tool; key: string; label: string; icon: React.ReactNode }[] = [
  { id: 'pose', key: 'K', label: 'Tạo tư thế', icon: <Bone size={15} /> },
  { id: 'brush', key: 'B', label: 'Cọ', icon: <Brush size={15} /> }, { id: 'erase', key: 'E', label: 'Tẩy', icon: <Eraser size={15} /> },
  { id: 'fill', key: 'G', label: 'Đổ màu', icon: <PaintBucket size={15} /> }, { id: 'pick', key: 'I', label: 'Lấy màu', icon: <Pipette size={15} /> },
  { id: 'line', key: 'L', label: 'Đường thẳng', icon: <Minus size={15} /> }, { id: 'box', key: 'U', label: 'Hình chữ nhật', icon: <Square size={14} /> }, { id: 'oval', key: 'O', label: 'Hình bầu dục', icon: <Circle size={14} /> },
  { id: 'gradient', key: 'D', label: 'Chuyển màu', icon: <Blend size={15} /> },
  { id: 'text', key: 'T', label: 'Chữ', icon: <Type size={15} /> },
  { id: 'stamp', key: 'S', label: 'Đóng dấu', icon: <StampIcon size={15} /> },
  { id: 'wand', key: 'W', label: 'Chọn theo màu', icon: <Wand size={15} /> },
  { id: 'rect', key: 'M', label: 'Chọn vùng', icon: <SquareDashed size={15} /> }, { id: 'lasso', key: 'Q', label: 'Chọn tự do', icon: <Lasso size={15} /> }, { id: 'move', key: 'V', label: 'Dời', icon: <Move size={15} /> }];
interface Live { layer: string; frame: string; canvas: HTMLCanvasElement; was: string }
interface View { z: number; x: number; y: number }
interface Drag { kind: string; start: Pt; px: Pt; painter?: StrokePainter; stamp?: Stamp; base?: HTMLCanvasElement; view?: View; points?: Pt[] }

/** Ảnh của từng cel, giải mã một lần theo mã nội dung. */
function useCels(doc: ImageDoc, onError: (s: string) => void) {
  const map = useRef(new Map<string, HTMLCanvasElement>()), wait = useRef(new Set<string>()), [tick, bump] = useState(0);
  useEffect(() => {
    const need = new Set(doc.frames.flatMap(f => Object.values(f.cels)));
    for (const l of doc.layers) if (l.mask) need.add(l.mask);
    for (const id of need) {
      if (map.current.has(id) || wait.current.has(id)) continue;
      wait.current.add(id);
      api().blob(id).then(async b => {
        if (!b) throw new Error(t('Thiếu dữ liệu ảnh.'));
        const bmp = await createImageBitmap(new Blob([b as unknown as BlobPart], { type: 'image/png' })), c = make(bmp.width, bmp.height);
        ctx2(c).drawImage(bmp, 0, 0);
        map.current.set(id, c);
        bump(n => n + 1);
      }).catch(e => onError(errText(e))).finally(() => wait.current.delete(id));
    }
    for (const id of [...map.current.keys()]) if (!need.has(id) && map.current.size > 250) map.current.delete(id);
  }, [doc, onError]);
  return useCallback((id: string) => map.current.get(id), [tick]);
}

export function ImageEditor(props: EditorProps) {
  const { snap, catalog, act, call, onBack, onError, notify, onOpen } = props;
  const [handoff,setHandoff]=useState<{id:string;last?:string}|null>(null);
  const guest=handoff?.id===snap.id;
  const [creative,setCreative]=useState(()=>creativeMode(snap.id));
  const [smooth,setSmooth]=useState(58), [paper,setPaper]=useState(true);
  const [guide,setGuide]=useState<Guide>('none'), [hint,setHint]=useState<Hint>('off');
  const [ghost,setGhost]=useState<Pt[]>([]);
  const [route,setRoute]=useState<Pt[]|null>(null);
  const [tracing,trace]=useState(false);
  const [lab,openLab]=useState('');
  const launch=(name:string)=>{transport.stop();openLab(name);};
  const [which, setWhich] = useState<Which>(snap.draft ? 'draft' : 'doc'), drafting = !!snap.draft;
  useEffect(() => { setWhich(drafting ? 'draft' : 'doc'); }, [drafting]);
  const readOnly = which === 'draft' && drafting, doc = (readOnly ? snap.draft!.doc : snap.doc) as ImageDoc, get = useCels(doc, onError);
  const [tool, setTool] = useState<Tool>(doc.layers.at(-1)?.joint ? 'pose' : 'brush'), [color, setColor] = useState(creative?'#242539':doc.palette[0]?.slice(0, 7) || '#e8e8e8'), [size, setSize] = useState(doc.pixel ? 1 : Math.max(2, Math.round(doc.w / (creative?96:40))));
  const [opacity, setOpacity] = useState(1), [soft, setSoft] = useState(0), [mirror, setMirror] = useState(false), [tolerance, setTolerance] = useState(doc.pixel ? 0 : 24);
  const [endColor, setEndColor] = useState('#335fe5'), [radial, setRadial] = useState(false);
  const [caption, setCaption] = useState(''), [face, setFace] = useState('Arial'), [fonts, setFonts] = useState<string[]>([]), [fontSize, setFontSize] = useState(Math.min(48, Math.max(8, Math.round(doc.h / 5))));
  const [source, setSource] = useState<Pt | null>(null);
  useEffect(() => { if (tool === 'text' && !fonts.length) void localFonts().then(list => {
    if (!list.length) list = ['Arial'];
    setFonts(list); setFace(f => list.includes(f) ? f : list[0]);
  }); }, [tool, fonts.length]);
  const [rawLayer, setLayer] = useState(''), [sel, setSel] = useState<Selection | null>(null), [view, setView] = useState<View>({ z: 1, x: 0, y: 0 });
  const [tiled, setTiled] = useState(false), [grid, setGrid] = useState(true);
  const switchMode=()=>{
    trace(false);
    rememberMode(snap.id,!creative); setCreative(!creative); setTiled(false);
    if(!creative) {setTool('brush'); setOpacity(1); setSoft(0); if(color==='#e8e8e8') setColor('#242539');}
  };
  const transport = useSpritePlayback(doc), {frame, play, onion, range, step, toggle:togglePlay} = transport;
  const [showBox,setShowBox] = useState(false), [showRig,setShowRig] = useState(false);
  const [shape, setShape] = useState<{ a: Pt; b: Pt } | null>(null), [path, setPath] = useState<Pt[] | null>(null), [cur, setCur] = useState<Pt | null>(null), [space, setSpace] = useState(false);
  const layer = doc.layers.find(l => l.id === rawLayer) || doc.layers[doc.layers.length - 1], F = doc.frames[frame];
  const editable = !readOnly && !layer.hidden && !layer.groupHidden && !layer.locked;
  useEffect(()=>{setGhost([]);},[creative,layer.id,F.id,sel,hint,mirror,play,which,doc.w,doc.h]);
  useEffect(()=>{if(tool!=='brush')setGhost([]);},[tool]);
  const [pivot,setPivot] = useState<Joint | null>(null);
  const holding = useRef<{x:number;y:number;pointer:number;move:ReturnType<typeof jointHandle>['move']} | null>(null);
  const canDrag = !!layer.joint && editable && !play && !space && tool !== 'rect';
  useEffect(() => { holding.current=null; setPivot(null); }, [doc,layer.id,F.id,canDrag]);
  const pin = canDrag && layer.joint ? jointHandle(doc,pivot || layer.joint,F.id) : null;
  const previewDoc = useMemo(() => pivot ? {...doc,layers:doc.layers.map(l=>l===layer?{...l,joint:pivot}:l)} : doc,[doc,pivot,layer]);
  const rig = useMemo(() => {
    if (!showRig || play || space || tool === 'rect') return [];
    const poses = cutPose(previewDoc,F.id);
    return previewDoc.layers.flatMap(l => {
      const pose = poses.get(l.id), j = l.joint;
      if (!j || !pose || l.hidden || l.groupHidden) return [];
      return [{id:l.id,name:l.name,parent:j.parent,x:pose.x+pose.cos*j.x-pose.sin*j.y,y:pose.y+pose.sin*j.x+pose.cos*j.y}];
    });
  }, [showRig,play,space,tool,previewDoc,F.id]);
  const activeClip = range.name || doc.tags.find(tag=>frame>=tag.from && frame<=tag.to)?.name;
  const host = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), live = useRef<Live | null>(null), ask = useRef<(s: string) => void>(() => {}), drag = useRef<Drag | null>(null);
  // Vùng chọn chỉ thuộc cửa sổ hiện tại. Khi có nét vẽ mới, hoàn tác nét vẽ trước.
  type Step = { at: number; before: Selection | null; after: Selection | null };
  const [picks, setPicks] = useState<{ past: Step[]; future: Step[] }>({past:[],future:[]});
  const mark = snap.history.at(-1)?.at ?? 0, prev = picks.past.at(-1), next = picks.future.at(-1);
  const selectionUndo = prev && prev.at === mark && prev.after === sel ? () => {
    setSel(prev.before);
    setPicks({past:picks.past.slice(0,-1), future:[...picks.future,prev]});
  } : undefined;
  const selectionRedo = next && next.at === mark && next.before === sel ? () => {
    setSel(next.after);
    setPicks({past:[...picks.past,next], future:picks.future.slice(0,-1)});
  } : undefined;
  useEffect(() => { setSel(null); setPicks({past:[],future:[]}); }, [doc.w, doc.h, snap.id]);
  useEffect(() => { setSource(null); }, [layer.id, F.id, doc.w, doc.h]);

  const fit = useCallback(() => {
    const r = host.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    const k = tiled ? 3 : 1, raw = Math.min((r.width - 80) / (doc.w * k), (r.height - 110) / (doc.h * k)), z = Math.max(.02, raw >= 1 && doc.pixel ? Math.floor(raw) : Math.min(raw, 8));
    const center = (v:number,start:number) => doc.pixel && z>=1 ? Math.round(start+v)-start : v;
    setView({ z, x: center((r.width - doc.w * z) / 2,r.left), y: center((r.height - doc.h * z) / 2,r.top) });
  }, [doc.w, doc.h, doc.pixel, tiled]);
  useEffect(() => { const el = host.current; if (!el) return; const ro = new ResizeObserver(() => fit()); ro.observe(el); return () => ro.disconnect(); }, [fit]);

  // Nét vừa vẽ ở lại trên màn hình cho tới khi bản mới của lớp về.
  if (live.current && !drag.current) { const l = live.current, now = doc.frames.find(f => f.id === l.frame)?.cels[l.layer] || ''; if (now !== l.was && (!now || get(now))) live.current = null; }
  const paint = useCallback(() => {
    const c = cv.current;
    if (!c) return;
    const k = tiled ? 3 : 1;
    if (c.width !== doc.w * k || c.height !== doc.h * k) { c.width = doc.w * k; c.height = doc.h * k; }
    const g = c.getContext('2d')!;
    if (!tiled && play) {
      g.clearRect(0,0,c.width,c.height);
      compose(g,doc,frame,get);
      return;
    }
    const one = make(doc.w, doc.h), h = ctx2(one);
    if (onion.enabled && !play) {
      const ghost = make(doc.w,doc.h), ctx = ctx2(ghost);
      for (let distance = onion.depth; distance > 0; distance--) for (const direction of [-1,1]) {
        const i = frame + direction * distance;
        if (i < range.from || i > range.to) continue;
        ctx.clearRect(0,0,doc.w,doc.h);
        compose(ctx,doc,i,get);
        if (onion.tint) {
          ctx.globalCompositeOperation = 'source-atop';
          ctx.fillStyle = direction < 0 ? '#ff6588bb' : '#42d8ffbb';
          ctx.fillRect(0,0,doc.w,doc.h);
          ctx.globalCompositeOperation = 'source-over';
        }
        h.globalAlpha = onion.opacity / (100 * distance);
        h.drawImage(ghost,0,0);
      }
      h.globalAlpha = 1;
    }
    const l = live.current, now = make(doc.w, doc.h);
    compose(ctx2(now), previewDoc, frame, get, l && l.frame === F.id ? l : null);
    h.drawImage(now, 0, 0);
    if (sel?.mask && !sel.path && tool === 'wand') { h.globalAlpha = .32; h.drawImage(sel.mask, 0, 0); h.globalAlpha = 1; }
    g.clearRect(0, 0, c.width, c.height);
    for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) g.drawImage(one, x * doc.w, y * doc.h);
  }, [doc, previewDoc, frame, F, get, tiled, onion, range, play, sel, tool]);
  useEffect(paint, [paint]);

  function poseDrag(d: Drag, p: Pt): Joint | null {
    const j = layer.joint;
    if (!j || !canDrag) return null;
    const key = cutKey(doc,j,F.id);
    const {cos,sin} = cutPose(doc,F.id).get(j.parent || '') || {cos:1,sin:0};
    const x = p[0]-d.start[0], y = p[1]-d.start[1];
    if (d.kind === 'rotate') {
      const center = jointHandle(doc,j,F.id);
      const angle = (v:Pt) => Math.atan2(v[1]-center.y,v[0]-center.x);
      const delta = (angle(p)-angle(d.start))*180/Math.PI;
      key.angle = Math.round(Math.max(-3600,Math.min(3600,key.angle+(delta+540)%360-180)));
    } else {
      const clamp = (v:number) => Math.round(Math.max(-8192,Math.min(8192,v)));
      key.dx = clamp(key.dx+cos*x+sin*y);
      key.dy = clamp(key.dy-sin*x+cos*y);
    }
    return {...j,keys:[...j.keys.filter(k=>k.frame!==F.id),key]};
  }

  /** Ghi phần đã đổi của một lớp thành một bước hoàn tác. */
  const commit = useCallback(async (canvas: HTMLCanvasElement, r: Rect | null, label: string) => {
    const drop = () => { live.current = null; paint(); };
    if (!r) { drop(); return false; }
    live.current = { layer: layer.id, frame: F.id, canvas, was: F.cels[layer.id] || '' };
    try {
      const b = await api().putImage(await png(canvas, r));
      if (!await act([{ op: 'paste', layer: layer.id, frame: F.id, blob: b.blob, x: r.x, y: r.y, region: r, replace: true }], { label })) {drop();return false;}
      return true;
    } catch (e) { drop(); onError(errText(e));return false; }
  }, [layer.id, F, act, onError, paint]);
  const pad = useTablet({
    id:snap.id, enabled:creative,canvas:cv,paint,
    target:JSON.stringify([F.id,layer.id,doc.w,doc.h,sel?.rect]),
    ready:editable && !play && !drafting && !tracing,
    input:async data=>{
      if(drag.current || holding.current || document.querySelector('dialog[open]'))return false;
      if(data.kind!=='stroke'){
        if(data.kind==='undo'?!snap.undo:!snap.redo)return false;
        const result=await call(id=>data.kind==='undo'?api().undo(id):api().redo(id));
        if(result)live.current=null;
        return !!result;
      }
      const id=F.cels[layer.id], l=live.current;
      const src=l?.layer===layer.id && l.frame===F.id?l.canvas:id?get(id):undefined;
      if(id&&!src)return false;
      const stroke=new StrokePainter(clone(src,doc.w,doc.h),{size:data.size,color:data.color,opacity:1,soft:0,erase:data.erase,pixel:doc.pixel,mirror},sel);
      data.points.forEach(([x,y,p],i)=>stroke.to(Math.min(doc.w-.001,x*doc.w),Math.min(doc.h-.001,y*doc.h),i===data.points.length-1,p));
      setGhost([]);
      const saved=commit(stroke.out,stroke.dirty(),data.erase?t('Tẩy'):t('Vẽ'));
      paint();
      return !!await saved;
    }
  });
  /** Thao tác trên lớp đang chọn, trong vùng chọn nếu có. */
  const pixelOp = useCallback(async (op: Op, label: string, all = false) => {
    const extra: Record<string, unknown> = {};
    if (sel) { extra.region = sel.rect; if (sel.mask) extra.mask = (await api().putImage(await png(sel.mask))).blob; }
    return act([{ layer: layer.id, frame: all ? 'all' : F.id, ...extra, ...op }], { label });
  }, [act, sel, layer.id, F.id]);
  const maskBlob = useCallback(async () => (sel?.mask ? (await api().putImage(await png(sel.mask))).blob : null), [sel]);

  const overlay = async (c: HTMLCanvasElement, label: string) => {
    try {
      const { blob } = await api().putImage(await png(c));
      await pixelOp({ op: 'paste', blob }, label);
    } catch (e) { onError(errText(e)); }
    finally { live.current = null; paint(); }
  };
  const toDoc = (e: { clientX: number; clientY: number }): Pt => { const r = host.current!.getBoundingClientRect(); return [(e.clientX - r.left - view.x) / view.z, (e.clientY - r.top - view.y) / view.z]; };
  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.st-view-bar, .st-foot')) return;
    if (!e.isPrimary || drag.current) return;
    if (ghost.length) setGhost([]);
    (document.activeElement as HTMLElement | null)?.blur?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toDoc(e), px: Pt = [e.clientX, e.clientY], x = Math.floor(p[0]), y = Math.floor(p[1]), inside = x >= 0 && y >= 0 && x < doc.w && y < doc.h;
    if (e.button === 1 || space) { e.preventDefault(); drag.current = { kind: 'pan', start: p, px, view }; return; }
    if (e.button !== 0 || play) return;
    if (creative && tracing) {
      if(inside) { drag.current={kind:'route',start:p,px,points:[p]}; setRoute([p]); }
      return;
    }
    if (tool === 'wand') {
      if (inside) {
        const c = make(doc.w, doc.h);
        compose(ctx2(c), doc, frame, get);
        const after = colorSelection(c, x, y, tolerance);
        const limit = Math.max(1, Math.min(16, Math.floor(8_000_000 / (doc.w * doc.h))));
        setPicks({past:[...picks.past, {at:mark, before:sel, after}].slice(-limit), future:[]});
        setSel(after);
      }
      return;
    }
    if (tool === 'stamp' && (e.altKey || !source)) { if (inside) setSource([x + .5, y + .5]); return; }
    if (tool === 'pick' || e.altKey) { if (!inside) return; const c = make(doc.w, doc.h); compose(ctx2(c), doc, frame, get); const v = pickColor(c, x, y); if (v) setColor(v); if (tool === 'pick') setTool('brush'); return; }
    if (tool === 'rect') { setSel(null); drag.current = { kind: 'rect', start: p, px }; return; }
    if (tool === 'lasso') { setSel(null); setPath([p]); drag.current = { kind: 'lasso', start: p, px }; return; }
    if (!editable) { if (!readOnly) onError(layer.locked ? t('Lớp đang khoá.') : t('Lớp này đang ẩn. Hiện lớp lên rồi vẽ.')); return; }
    if (tool === 'pose') {
      if (!layer.joint) { onError(t('Gắn xương vào lớp trước khi tạo tư thế.')); return; }
      drag.current = {kind:e.shiftKey ? 'rotate' : 'pose', start:p, px};
      return;
    }
    if (tool === 'fill') { if (inside) void pixelOp({ op: 'flood', x, y, color, tolerance }, t('Đổ màu')); return; }
    if (tool === 'text') {
      if (inside && caption.trim()) void overlay(lettering(doc.w, doc.h, x, y, caption, face, fontSize, color), t('Chữ'));
      else if (!caption.trim()) document.querySelector<HTMLTextAreaElement>('textarea.st-letter')?.focus();
      return;
    }
    if (tool === 'gradient' || tool === 'line' || tool === 'box' || tool === 'oval') { drag.current = { kind: 'shape', start: p, px }; setShape({ a: p, b: p }); return; }
    const id = F.cels[layer.id], src = live.current?.layer === layer.id && live.current.frame === F.id ? live.current.canvas : id ? get(id) : undefined;
    if (id && !src) return;   // ảnh của lớp còn đang tải
    const base = clone(src, doc.w, doc.h);
    if (tool === 'stamp' && source) {
      if (!inside) return;
      const start: Pt = [x + .5, y + .5], stamp = new Stamp(base, source, start, size);
      drag.current = { kind: 'stamp', start, px, stamp, base };
      previewStamp(drag.current, start);
      return;
    }
    if (tool === 'move') { drag.current = { kind: 'move', start: p, px, base }; return; }
    const painter = new StrokePainter(base, { size, color, opacity, soft, erase: tool === 'erase', pixel: doc.pixel, mirror }, sel);
    drag.current = { kind: 'paint', start: p, px, painter, points:creative ? [p] : undefined };
    painter.to(p[0], p[1]);
    live.current = { layer: layer.id, frame: F.id, canvas: painter.out, was: id || '' };
    paint();
  };
  const previewStamp = (d: Drag, p: Pt) => {
    const top = d.stamp!.to(p), canvas = clone(d.base, doc.w, doc.h);
    ctx2(canvas).drawImage(sel ? clipTo(top, sel) : top, 0, 0);
    live.current = { layer: layer.id, frame: F.id, canvas, was: F.cels[layer.id] || '' };
    paint();
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current, p = toDoc(e);
    setCur(p);
    if (!d) return;
    if (d.kind==='route') {
      const point:Pt=[Math.max(0,Math.min(doc.w,p[0])),Math.max(0,Math.min(doc.h,p[1]))];
      d.points!.push(point); setRoute(d.points!.slice());
    }
    else if (d.kind === 'pan') setView({ ...d.view!, x: d.view!.x + e.clientX - d.px[0], y: d.view!.y + e.clientY - d.px[1] });
    else if (d.kind === 'pose' || d.kind === 'rotate') setPivot(poseDrag(d,p));
    else if (d.kind === 'stamp') previewStamp(d, p);
    else if (d.kind === 'paint') {
      const all = e.nativeEvent.getCoalescedEvents?.() || [];
      const points=all.length?all:[e.nativeEvent];
      for (const [index,q] of points.entries()) {
        const point=toDoc(q);
        const v=d.points && !doc.pixel ? stabilize(d.points[d.points.length-1],point,smooth,view.z) : point;
        d.points?.push(v);
        d.painter!.to(v[0],v[1],index===points.length-1);
      }
      paint();
    }
    else if (d.kind === 'shape') setShape({ a: d.start, b: e.shiftKey ? square(d.start, p) : p });
    else if (d.kind === 'lasso') setPath(x => [...(x || []), p]);
    else if (d.kind === 'rect') setSel(rectSel(d.start, p, doc));
    else if (d.kind === 'move') { live.current = { layer: layer.id, frame: F.id, canvas: moved(d.base!, sel, Math.round(p[0] - d.start[0]), Math.round(p[1] - d.start[1])), was: F.cels[layer.id] || '' }; paint(); }
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current, p = toDoc(e);
    drag.current = null;
    if (!d) return;
    if (d.kind==='route') {
      trace(false);
      const end:Pt=[Math.max(0,Math.min(doc.w,p[0])),Math.max(0,Math.min(doc.h,p[1]))];
      setRoute(d.points!.length===1 && end[0]===d.start[0] && end[1]===d.start[1]?null:[...d.points!,end]);
      return;
    }
    if (d.kind === 'pose' || d.kind === 'rotate') {
      const joint = poseDrag(d,p);
      setPivot(null);
      if (joint) void act([{op:'set_joint',layer:layer.id,joint}],{label:t('Tạo tư thế')});
    }
    else if (d.kind === 'paint') {
      if(d.points) {
        d.painter!.to(...p);
        d.points.push(p);
        if (tool==='brush' && !mirror && !sel) setGhost(suggest(d.points,doc.w,doc.h,hint,doc.pixel));
      }
      void commit(d.painter!.out, d.painter!.dirty(), tool === 'erase' ? t('Tẩy') : t('Vẽ'));
    }
    else if (d.kind === 'stamp') void overlay(d.stamp!.to(p), t('Đóng dấu'));
    else if (d.kind === 'shape' && tool === 'gradient') {
      const end = e.shiftKey ? square(d.start, p) : p;
      setShape(null);
      if (Math.hypot(end[0]-d.start[0], end[1]-d.start[1]) > .1) void pixelOp(gradient(doc.w, doc.h, d.start, end, color, endColor, radial), t('Chuyển màu'));
    }
    else if (d.kind === 'lasso') { setSel(path ? lasso(path, doc.w, doc.h, doc.pixel) : null); setPath(null); }
    else if (d.kind === 'shape') { const b = e.shiftKey ? square(d.start, p) : p; setShape(null); void pixelOp({ op: 'draw', shapes: [shapeOf(tool, d.start, b, color, size, opacity, doc.pixel)] }, t('Vẽ hình')); }
    else if (d.kind === 'move') {
      const dx = Math.round(p[0] - d.start[0]), dy = Math.round(p[1] - d.start[1]);
      if (!dx && !dy) { live.current = null; paint(); return; }
      const r = sel ? sel.rect : { x: 0, y: 0, w: doc.w, h: doc.h };
      void commit(moved(d.base!, sel, dx, dy), clampRect(union(r, { ...r, x: r.x + dx, y: r.y + dy })!, doc.w, doc.h), t('Dời'));
      if (sel) setSel(shifted(sel, dx, dy, doc));
    }
  };
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const f = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
      setView(v => { const z = Math.min(64, Math.max(.02, v.z * Math.exp(-e.deltaY * .0015))); return { z, x: cx - (cx - v.x) * z / v.z, y: cy - (cy - v.y) * z / v.z }; });
    };
    el.addEventListener('wheel', f, { passive: false });
    return () => el.removeEventListener('wheel', f);
  }, []);

  const acceptGhost=useCallback(()=>{
    if(!ghost.length || !editable || play) return;
    const id=F.cels[layer.id], l=live.current;
    const base=l && l.frame===F.id && l.layer===layer.id ? l.canvas : id ? get(id) : undefined;
    if(id && !base) return;
    const stroke=new StrokePainter(clone(base,doc.w,doc.h),{size,color,opacity,soft,erase:false,pixel:doc.pixel,mirror:false},null);
    ghost.forEach(([x,y],i)=>stroke.to(x,y,i===ghost.length-1));
    setGhost([]);
    void commit(stroke.out,stroke.dirty(),t('Gợi ý nét vẽ'));
  },[ghost,editable,play,F,layer.id,get,doc,size,color,opacity,soft,commit]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e) || drag.current || holding.current || document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      if(creative && readOnly && mod && (k==='z'||k==='y')) {e.preventDefault();return;}
      let used = true;
      if (ghost.length && (k==='tab' || k==='escape') && !e.shiftKey && !mod && !e.altKey &&
          (e.target===document.body || e.target===host.current)) {
        if(k==='tab') acceptGhost(); else setGhost([]);
      } else if (mod && k === 'z' && !e.shiftKey) {
        setGhost([]);
        if (selectionUndo) selectionUndo(); else void call(id => api().undo(id));
      } else if (mod && (k === 'y' || k === 'z')) {
        if (selectionRedo) selectionRedo(); else void call(id => api().redo(id));
      }
      else if (mod && k === 'a') setSel({ rect: { x: 0, y: 0, w: doc.w, h: doc.h }, mask: null, path: null });
      else if (mod && k === 'd') setSel(null);
      else if (mod || e.altKey) used = false;
      else if (k === ' ') setSpace(true);
      else if (k === 'escape') {setSel(null);trace(false);setRoute(null);setGhost([]);}
      else if (k === 'delete' || k === 'backspace') { if (editable && !play) void pixelOp({ op: 'clear' }, t('Xoá')); }
      else if (k === '[') setSize(s => Math.max(1, s - (s > 20 ? 4 : 1)));
      else if (k === ']') setSize(s => Math.min(256, s + (s >= 20 ? 4 : 1)));
      else if (k === 'f') fit();
      else if (k === 'enter') togglePlay();
      else if (k === ',' || k === 'arrowleft') step(-1);
      else if (k === '.' || k === 'arrowright') step(1);
      else { const x = TOOLS.find(y => y.key.toLowerCase() === k); if (x && !(creative && ['gradient','text','stamp','wand'].includes(x.id))) setTool(x.id); else used = false; }
      if (used) { e.preventDefault(); e.stopPropagation(); }
    };
    const off = (e: KeyboardEvent) => { if (e.key === ' ') setSpace(false); };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', off);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('keyup', off); };
  }, [call, doc, editable, fit, play, step, togglePlay, pixelOp, selectionUndo, selectionRedo,creative,ghost,acceptGhost,readOnly]);

  const addImage = useCallback(async (f: File) => {
    try {
      const r = await api().putImage(await readImageFile(f)), k = Math.min(1, doc.w / r.w, doc.h / r.h), w = Math.max(1, Math.round(r.w * k)), h = Math.max(1, Math.round(r.h * k)), id = `anh-${Date.now().toString(36)}`;
      const s = await act([{ op: 'add_layer', id, name: f.name.replace(/\.\w+$/, '').slice(0, 60) || t('Ảnh') }, { op: 'paste', layer: id, frame: F.id, blob: r.blob, x: Math.round((doc.w - w) / 2), y: Math.round((doc.h - h) / 2), w, h }], { label: t('Thêm ảnh') });
      if (s) setLayer(id);
    } catch (e) { onError(errText(e)); }
  }, [act, doc, F.id, onError]);
  useEffect(() => {
    const f = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null, x = [...(e.clipboardData?.files || [])].find(y => y.type.startsWith('image/'));
      if (guest || readOnly || !x || (el && /^(INPUT|TEXTAREA)$/.test(el.tagName))) return;
      e.preventDefault();
      void addImage(x);
    };
    window.addEventListener('paste', f);
    return () => window.removeEventListener('paste', f);
  }, [addImage, readOnly,guest]);
  const shot = useCallback(() => { const c = make(doc.w, doc.h); compose(ctx2(c), doc, frame, get); return c.toDataURL('image/png'); }, [doc, frame, get]);
  const snapshot=async(index:number)=>{
    if (Object.values(doc.frames[index].cels).some(id=>!get(id)) || doc.layers.some(l=>l.mask && !get(l.mask))) throw new Error(t('Thiếu dữ liệu ảnh.'));
    const c=make(doc.w,doc.h);
    compose(ctx2(c),doc,index,get);
    return (await api().putImage(await png(c))).blob;
  };
  const bind = useCallback((f: (s: string) => void) => { ask.current = f; }, []);
  const g = doc.grid, brush = tool === 'brush' || tool === 'erase', drawn = tool === 'line' || tool === 'box' || tool === 'oval';
  const cells = useMemo(() => { if (!grid || !g) return ''; const d: string[] = []; for (let x = g.w; x < doc.w; x += g.w) d.push(`M${x} 0V${doc.h}`); for (let y = g.h; y < doc.h; y += g.h) d.push(`M0 ${y}H${doc.w}`); return d.join(''); }, [grid, g, doc.w, doc.h]);
  const o = doc.pixel ? Math.floor(size / 2) : 0, top = doc.pixel ? 32 : 256, ants = (path || sel?.path)?.map(p => p.join(',')).join(' '), box = shape && norm(shape.a, shape.b);
  const toggle = (on: boolean, set: (v: boolean) => void, label: string, icon: React.ReactNode) => <button type="button" className={`st-tool ${on ? 'on' : ''}`} title={label} aria-label={label} aria-pressed={on} onClick={() => set(!on)}>{icon}</button>;
  return (
    <EditorFrame snap={snap} selectionUndo={selectionUndo} selectionRedo={selectionRedo} exports={catalog.exports.image} which={which} setWhich={setWhich} call={call} rename={n => void act([{ op: 'set_meta', name: n }], { label: t('Đổi tên') })} onBack={onBack} onError={onError} notify={notify}
      partName={id => doc.layers.find(l => l.id === id)?.name || id} onIssue={() => {}} askAi={s => ask.current(s)}
      creative={creative ? {
        guest,rail:<DrawingRail tools={TOOLS} tool={tool} choose={v=>{trace(false);setTool(v);}} mirror={mirror} reflect={()=>setMirror(!mirror)} add={guest?undefined:addImage} blocked={readOnly}/>,
        panel:<CreativePanel key={guest?'guest':'owner'} {...props} pad={pad} guest={guest} previous={handoff?.last} {...{doc,layer,transport,sel,setLayer,snapshot,color,setColor,launch,route,setRoute,tracing,trace}}
          clear={()=>setSel(null)} mask={maskBlob} pose={()=>setTool('pose')}
          offer={points=>{if(!drag.current){setTool('brush');setGhost(points);(document.activeElement as HTMLElement|null)?.blur?.();}}}/>,
      }:undefined}
      tools={creative ? <>{pad.status&&<span className="co-usb-badge">{pad.status.online?'USB ON':'USB...'}</span>}<Handoff id={snap.id} guest={guest} blocked={drafting} change={on=>{transport.stop();trace(false);setRoute(null);setGhost([]);setTool('brush');setHandoff(on?{id:snap.id,last:snap.chat.at(-1)?.id}:null);}}/>{!guest&&<Mode creative change={switchMode}/>}</> : <div className="st-group st-image-tools">{TOOLS.map(x => <button key={x.id} type="button" className={`st-tool ${tool === x.id ? 'on' : ''}`} title={`${t(x.label)} (${x.key})`} aria-label={t(x.label)} aria-pressed={tool === x.id} onClick={() => setTool(x.id)}>{x.icon}</button>)}
      </div>}
      workbench={<>
        <Mode creative={false} change={switchMode}/>
        <World onOpen={onOpen} blender={catalog.blender} initial={doc.world}/><VFX onOpen={onOpen}/>
        <button className="st-tool" disabled={readOnly} onClick={()=>launch('rig')}><Bone size={14}/> Rig & Mesh</button>
        <button className="st-tool" disabled={readOnly} onClick={()=>launch('poses')}>Pose Studio</button>
        <button className="st-tool" disabled={readOnly||drafting} onClick={()=>launch('Director')}>AI Director</button>
        <button className="st-tool" disabled={readOnly} onClick={()=>launch('Game')}>Game Preview</button>
      </>}
      chat={<Chat snap={snap} call={call} onError={onError} catalog={catalog} selection={[]} region={sel?.rect || null} mask={maskBlob} onClearSelection={() => setSel(null)} bind={bind} shot={shot} />}
      right={<>
        <div className="st-brush">
          {tool === 'pose' && <small>{t('Kéo để dời lớp, giữ Shift và kéo để xoay quanh khớp.')}</small>}
          <div className="st-row"><span>{t('Màu')}</span><Color value={color} onChange={v => setColor(v.slice(0, 7))} /></div>
          {tool === 'gradient' && <>
            <div className="st-row"><span>{t('Màu cuối')}</span><Color value={endColor} onChange={v => setEndColor(v.slice(0, 7))} /></div>
            <label><input type="checkbox" checked={radial} onChange={e => setRadial(e.target.checked)} /> {t('Toả tròn')}</label>
          </>}
          {tool === 'text' && <>
            <textarea className="st-letter" value={caption} maxLength={512} onChange={e => setCaption(e.target.value)} placeholder={t('Nhập chữ rồi bấm lên ảnh')} style={{ fontFamily: face }} />
            <select aria-label={t('Phông chữ')} value={face} onChange={e => setFace(e.target.value)}>{fonts.map(f => <option key={f}>{f}</option>)}</select>
            <Slider label={t('Cỡ chữ')} min={1} max={512} step={1} value={fontSize} onChange={setFontSize} />
          </>}
          {tool === 'stamp' && <small>{source ? t('Kéo để chép. Alt + bấm để chọn nguồn khác.') : t('Bấm lên lớp hiện tại để lấy mẫu.')}</small>}
          {(brush || drawn || tool === 'stamp') && <Slider label={!drawn ? t('Cỡ cọ') : t('Độ dày nét')} min={1} max={top} step={1} value={Math.min(size, top)} onChange={v => setSize(Math.round(v))} />}
          {(tool === 'fill' || tool === 'wand') && <Slider label={t('Dung sai')} min={0} max={255} step={1} value={tolerance} onChange={v => setTolerance(Math.round(v))} />}
          {(brush || drawn) && !doc.pixel && <Slider label={t('Độ đậm')} min={.02} max={1} step={.01} value={opacity} onChange={setOpacity} />}
          {brush && !doc.pixel && <Slider label={t('Độ mềm')} min={0} max={1} step={.01} value={soft} onChange={setSoft} />}
          {doc.palette.length > 0 && <div className="st-palette">{doc.palette.map((c, i) => <button key={i} type="button" className={c.slice(0, 7) === color ? 'on' : ''} style={{ background: c }} title={c} aria-label={c} onClick={() => setColor(c.slice(0, 7))} />)}</div>}
        </div>
        <ImagePanels doc={doc} catalog={catalog} act={act} pixelOp={pixelOp} readOnly={readOnly} layer={layer} frame={F} setLayer={setLayer} color={color} hasSel={!!sel} onAddImage={addImage} onError={onError} />
      </>}
      bottom={creative ? <InkBar {...{color,setColor,size,setSize,top,smooth,setSmooth,guide,setGuide,hint,setHint,paper,setPaper}} palette={doc.palette} pixel={doc.pixel}
        accept={ghost.length?acceptGhost:undefined} dismiss={()=>setGhost([])}/> : <Frames doc={doc} get={get} transport={transport} act={act} readOnly={readOnly} layer={layer} setLayer={setLayer}
        selection={sel?.rect} showBox={showBox} setShowBox={setShowBox} drawBox={() => { setTool('rect'); setSel(null); }} />}>
      {lab==='poses'&&!readOnly&&<PoseLibrary doc={doc} act={act} transport={transport} get={get} close={()=>openLab('')}/>}
      {lab==='Director'&&<Director doc={doc} act={act} transport={transport} get={get} layer={layer} selection={sel} setLayer={setLayer} close={()=>openLab('')} />}
      {lab==='Game'&&<Game doc={doc} act={act} transport={transport} get={get} layer={layer} selection={sel} setLayer={setLayer} close={()=>openLab('')} />}
      {lab==='rig'&&<Rig doc={doc} act={act} transport={transport} get={get} layer={layer} selection={sel} setLayer={setLayer} close={()=>openLab('')}/>}
      <div className={`st-stage st-canvas tool-${space ? 'pan' : tool}${creative && paper?' co-white':''}`} ref={host} onPointerDown={down} onPointerMove={e=>{if(e.isPrimary)move(e);}} onPointerUp={e=>{if(e.isPrimary)up(e);}} onPointerLeave={() => setCur(null)}
        onPointerCancel={e => { if(!e.isPrimary)return; if(drag.current?.kind==='route'){trace(false);setRoute(null);} drag.current = null; live.current = null; setPivot(null); setShape(null); setPath(null); paint(); }}
        onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={e => { if(guest){e.preventDefault();return;} const f = [...e.dataTransfer.files].find(x => x.type.startsWith('image/')); if (f && !readOnly) { e.preventDefault(); void addImage(f); } }}>
        <div className="st-paper" style={{ left: view.x - (tiled ? doc.w * view.z : 0), top: view.y - (tiled ? doc.h * view.z : 0), width: doc.w * view.z * (tiled ? 3 : 1), height: doc.h * view.z * (tiled ? 3 : 1) }}><canvas ref={cv} className={view.z > 1.01 && (doc.pixel || view.z >= 4) ? 'px' : ''} /></div>
        <svg className="st-over" style={{ left: view.x, top: view.y, width: doc.w * view.z, height: doc.h * view.z }} viewBox={`0 0 ${doc.w} ${doc.h}`} preserveAspectRatio="none">
          {creative && !play && <Guides w={doc.w} h={doc.h} z={view.z} guide={guide} ghost={ghost} size={size}/>}
          {creative && route && !play && !drafting && <polyline points={route.map(p=>p.join(',')).join(' ')} stroke="#238bea" strokeWidth={3/view.z} fill="none" strokeDasharray={7/view.z+' '+4/view.z}/>}
          {showBox && F.hitbox && <rect x={F.hitbox.x} y={F.hitbox.y} width={F.hitbox.w} height={F.hitbox.h} fill="#f5b34220" stroke="#ffb948" strokeWidth={2/view.z} />}
          {rig.map(point=>{
            const parent=rig.find(p=>p.id===point.parent);
            return parent && <line key={point.id} className="st-rig-edge" x1={parent.x} y1={parent.y} x2={point.x} y2={point.y}/>;
          })}
          {cells && <path d={cells} className="grid" />}
          {doc.nine && <path className="nine" d={`M${doc.nine.l} 0V${doc.h}M${doc.w - doc.nine.r} 0V${doc.h}M0 ${doc.nine.t}H${doc.w}M0 ${doc.h - doc.nine.b}H${doc.w}`} />}
          {mirror && <path className="nine" d={`M${doc.w / 2} 0V${doc.h}`} />}
          {tool === 'stamp' && source && <circle className="cur" cx={source[0]} cy={source[1]} r={size / 2} />}
          {shape && tool === 'gradient' && <line x1={shape.a[0]} y1={shape.a[1]} x2={shape.b[0]} y2={shape.b[1]} stroke={endColor} strokeWidth={3 / view.z} />}
          {shape && tool === 'line' && <line x1={shape.a[0]} y1={shape.a[1]} x2={shape.b[0]} y2={shape.b[1]} stroke={color} strokeWidth={size} strokeLinecap="round" opacity={opacity} />}
          {box && tool === 'box' && <rect x={box.x} y={box.y} width={box.w} height={box.h} fill={color} opacity={opacity} />}
          {box && tool === 'oval' && <ellipse cx={box.x + box.w / 2} cy={box.y + box.h / 2} rx={box.w / 2} ry={box.h / 2} fill={color} opacity={opacity} />}
          {!play && ants && <><polygon className="ants a" points={ants} /><polygon className="ants b" points={ants} /></>}
          {!play && sel && !sel.path && ['a', 'b'].map(c => <rect key={c} className={`ants ${c}`} x={sel.rect.x} y={sel.rect.y} width={sel.rect.w} height={sel.rect.h} />)}
          {brush && cur && !play && editable && (doc.pixel ? <rect className="cur" x={Math.floor(cur[0]) - o} y={Math.floor(cur[1]) - o} width={size} height={size} /> : <circle className="cur" cx={cur[0]} cy={cur[1]} r={size / 2} />)}
        </svg>
        {rig.map(point=>(point.id!==layer.id || !pin) && <button key={point.id} className="st-rig-point" title={point.name} aria-label={point.name}
          style={{left:view.x+point.x*view.z,top:view.y+point.y*view.z}} onPointerDown={e=>e.stopPropagation()}
          onClick={()=>{setLayer(point.id);setTool('pose');}}/>)}
        {pin && <button type="button" className="st-joint-handle" title={t('Kéo để dời tâm khớp')} aria-label={t('Kéo để dời tâm khớp')}
          style={{left:view.x+pin.x*view.z,top:view.y+pin.y*view.z}}
          onPointerDown={e=>{
            if(e.button!==0 || holding.current) return;
            e.stopPropagation(); e.preventDefault(); setCur(null);
            holding.current={x:e.clientX,y:e.clientY,pointer:e.pointerId,move:pin.move};
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={e=>{
            e.stopPropagation();
            const h=holding.current;
            if(h && h.pointer===e.pointerId) setPivot(h.move((e.clientX-h.x)/view.z,(e.clientY-h.y)/view.z,doc.w,doc.h));
          }}
          onPointerUp={e=>{
            e.stopPropagation();
            const h=holding.current;
            if(!h || h.pointer!==e.pointerId) return;
            holding.current=null; setPivot(null);
            if(e.clientX===h.x && e.clientY===h.y) return;
            const joint=h.move((e.clientX-h.x)/view.z,(e.clientY-h.y)/view.z,doc.w,doc.h);
            if(joint.x!==layer.joint?.x || joint.y!==layer.joint?.y) void act([{op:'set_joint',layer:layer.id,joint}],{label:t('Xương 2D')});
          }}
          onLostPointerCapture={()=>{ holding.current=null; setPivot(null); }} />}

        <div className="st-view-bar">
          {(activeClip || F.event) && <div className="st-sprite-status">{activeClip}{F.event && <span>{F.event}</span>}</div>}
          <div className="st-group right">
          {doc.layers.some(l=>l.joint) && toggle(showRig,setShowRig,t('Hiện khớp các lớp'),<Bone size={14}/>)}
          {!creative && toggle(mirror, setMirror, t('Vẽ đối xứng trái phải'), <FlipHorizontal2 size={14} />)}
          {!creative && toggle(tiled, setTiled, t('Xem lặp 3 × 3'), <LayoutGrid size={14} />)}
          {g && toggle(grid, setGrid, t('Lưới ô'), <Grid3x3 size={14} />)}
          <button type="button" className="st-tool" title={`${t('Vừa khung nhìn')} (F)`} aria-label={t('Vừa khung nhìn')} onClick={fit}><Focus size={14} /></button>
        </div></div>
        <div className="st-foot"><span>{doc.w} × {doc.h}</span><span>{Math.round(view.z * 100)}%</span>{cur && cur[0] >= 0 && cur[1] >= 0 && cur[0] < doc.w && cur[1] < doc.h && <span>{Math.floor(cur[0])}, {Math.floor(cur[1])}</span>}{sel && <button type="button" className="st-link" onClick={() => setSel(null)}>{t('Bỏ vùng chọn')}</button>}</div>
      </div>
    </EditorFrame>
  );
}

const norm = (a: Pt, b: Pt): Rect => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });
const square = (a: Pt, b: Pt): Pt => { const d = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); return [a[0] + Math.sign(b[0] - a[0] || 1) * d, a[1] + Math.sign(b[1] - a[1] || 1) * d]; };
function rectSel(a: Pt, b: Pt, doc: ImageDoc): Selection | null {
  if (Math.abs(a[0]-b[0])<=.3 && Math.abs(a[1]-b[1])<=.3) return null;
  // Pixel-art selections snap to the nearest grid boundary even at fractional display scales.
  const snap=(p:Pt):Pt=>doc.pixel?[Math.round(p[0]),Math.round(p[1])]:p;
  const r = clampRect(norm(snap(a),snap(b)),doc.w,doc.h) || clampRect(norm(a,b),doc.w,doc.h);
  return r ? { rect:r,mask:null,path:null } : null;
}
function moved(base: HTMLCanvasElement, sel: Selection | null, dx: number, dy: number) { const out = sel ? cut(base, sel) : make(base.width, base.height); ctx2(out).drawImage(sel ? clipTo(base, sel) : base, dx, dy); return out; }
function shifted(sel: Selection, dx: number, dy: number, doc: ImageDoc): Selection | null {
  const r = clampRect({ ...sel.rect, x: sel.rect.x + dx, y: sel.rect.y + dy }, doc.w, doc.h);
  if (!r) return null;
  if (!sel.mask) return { rect: r, mask: null, path: null };
  const m = make(doc.w, doc.h);
  ctx2(m).drawImage(sel.mask, dx, dy);
  return { rect: r, mask: m, path: sel.path?.map(p => [p[0] + dx, p[1] + dy] as Pt) || null };
}
function shapeOf(tool: Tool, a: Pt, b: Pt, color: string, size: number, opacity: number, pixel: boolean) {
  const f = (p: Pt): Pt => (pixel ? [Math.floor(p[0]) + .5, Math.floor(p[1]) + .5] : [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
  if (tool === 'line') return { shape: 'line', points: [f(a), f(b)], stroke: color, width: size, opacity };
  const n = norm(a, b), r = pixel ? { x: Math.floor(n.x), y: Math.floor(n.y), w: Math.max(1, Math.ceil(n.w)), h: Math.max(1, Math.ceil(n.h)) } : { ...n, w: Math.max(.5, n.w), h: Math.max(.5, n.h) };
  return tool === 'box' ? { shape: 'rect', ...r, fill: color, opacity } : { shape: 'ellipse', x: r.x + r.w / 2, y: r.y + r.h / 2, rx: r.w / 2, ry: r.h / 2, fill: color, opacity };
}
