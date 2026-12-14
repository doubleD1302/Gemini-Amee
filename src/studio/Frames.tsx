import { Curve } from './lab/Curve';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Diamond, Film, Flag, Gamepad2, Layers2, ListTree, Pause, Play, Plus, SlidersHorizontal, Tag, Trash2, X } from 'lucide-react';
import { t } from '../i18n';
import { cutKey } from './anim';
import { compose, ctx2, type Rect } from './canvas';
import { Num } from './Fields';
import { copyFrames, frameMs, MAX_FRAMES, type Playback, type Segment } from './sprite';
import type { Act } from './useAsset';
import type { ImageDoc, Layer, Op } from './types';
import type { Transport } from './useSpritePlayback';

interface Props {
  doc: ImageDoc; get: (id: string) => HTMLCanvasElement | undefined; act: Act; readOnly: boolean;
  transport: Transport; layer: Layer; setLayer: (id:string) => void;
  selection?: Rect; showBox: boolean; setShowBox: (v:boolean) => void; drawBox: () => void;
}
type Panel = 'graph' | 'clips' | 'timing' | 'onion' | 'game';

function Thumb({ doc, i, get }: { doc: ImageDoc; i: number; get: Props['get'] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const k = Math.min(1, 96 / Math.max(doc.w, doc.h));
    c.width = Math.max(1, Math.round(doc.w*k)); c.height = Math.max(1, Math.round(doc.h*k));
    const g = ctx2(c);
    g.imageSmoothingEnabled = !doc.pixel;
    g.scale(c.width/doc.w,c.height/doc.h);
    compose(g,doc,i,get);
  }, [doc,i,get]);
  return <canvas ref={ref} className={doc.pixel ? 'px' : ''} />;
}

function ClipEditor({doc,act,readOnly,transport:s}: Props) {
  const {range,selected,frame} = s, tags = doc.tags, n = doc.frames.length;
  const [count,setCount] = useState(8), [fps,setFps] = useState(12);
  const [name,setName] = useState('');
  const update = (patch:Partial<Segment>) => void act([{op:'set_tags',tags:tags.map((x,i)=>i===selected ? {...x,...patch} : x)}],{label:t('Chia đoạn')});
  const create = async (copy:boolean) => {
    const length = Math.min(count,MAX_FRAMES-n);
    const tag = {name:name.trim() || t('Đoạn {n}',{n:tags.length+1}),from:copy?n:frame,to:copy?n+length-1:n-1,loop:true};
    const ops = copy ? copyFrames(doc,frame,n,length,fps) : [];
    ops.push({op:'set_tags',tags:[...tags,tag]});
    if (await act(ops,{label:t('Thêm đoạn')})) { setName(''); s.select(tags.length,tag.from); }
  };
  return <>
    {selected >= 0 && <div className="st-sprite-line">
      <input className="st-text" defaultValue={range.name} key={selected+range.name} disabled={readOnly} maxLength={40} aria-label={t('Tên đoạn')}
        onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}
        onBlur={e=>{const v=e.target.value.trim(); if(v && v!==range.name)update({name:v}); else e.target.value=range.name;}} />
      <Num label={t('Từ')} int min={1} max={range.to+1} value={range.from+1} disabled={readOnly} onChange={v=>update({from:v-1})}/>
      <Num label={t('Đến')} int min={range.from+1} max={n} value={range.to+1} disabled={readOnly} onChange={v=>update({to:v-1})}/>
      <label><input type="checkbox" checked={range.loop} disabled={readOnly} onChange={e=>update({loop:e.target.checked})}/>{t('Lặp')}</label>
      <button className="st-tool" disabled={readOnly} title={t('Bỏ đoạn, giữ khung hình')} aria-label={t('Bỏ đoạn, giữ khung hình')}
        onClick={async()=>{if(await act([{op:'set_tags',tags:tags.filter((_,i)=>i!==selected)}],{label:t('Chia đoạn')}))s.select(-1,frame);}}><Trash2 size={13}/></button>
    </div>}
    <div className="st-sprite-line">
      <input className="st-text" value={name} placeholder={t('Đoạn mới')} aria-label={t('Đoạn mới')} disabled={readOnly} maxLength={40} onChange={e=>setName(e.target.value)}/>
      <Num int label={t('Khung')} min={1} max={Math.max(1,MAX_FRAMES-n)} value={Math.min(count,MAX_FRAMES-n)} disabled={readOnly || n>=MAX_FRAMES} onChange={setCount}/>
      <Num int label="FPS" min={1} max={100} value={fps} disabled={readOnly} onChange={setFps}/>
      <button className="st-btn small" disabled={readOnly || n>=MAX_FRAMES || tags.length>=60} onClick={()=>void create(true)}><Plus size={12}/>{t('Tạo từ tư thế này')}</button>
      <button className="st-tool" disabled={readOnly || tags.length>=60} onClick={()=>void create(false)}>{t('Gắn nhãn từ đây đến cuối')}</button>
    </div>
  </>;
}

function Settings(p: Props & {panel: Panel}) {
  const {transport:s,doc,act,readOnly,selection,showBox,setShowBox} = p;
  const {onion,setOnion,range} = s, frame = doc.frames[s.frame];
  const [fps,setFps] = useState(12);
  const frames = doc.frames.slice(range.from,range.to+1);
  const setBox = (hitbox:Rect|null, all=false) => {
    if (hitbox) setShowBox(true);
    void act((all?frames:[frame]).map(f=>({op:'set_frame',frame:f.id,hitbox})),{label:t('Vùng va chạm')});
  };
  if (p.panel==='graph') return <Curve {...p}/>;
  if (p.panel==='clips') return <ClipEditor {...p}/>;
  if (p.panel==='game') return <div className="st-sprite-line">
    <Flag size={13}/><input className="st-text" key={frame.id+'-'+frame.event} defaultValue={frame.event} placeholder={t('Sự kiện khung')} aria-label={t('Sự kiện khung')} maxLength={80} disabled={readOnly}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}} onBlur={e=>{ const event=e.target.value.trim(); if(event!==(frame.event||''))void act([{op:'set_frame',frame:frame.id,event}],{label:t('Sự kiện khung')}); }}/>
    <label><input type="checkbox" checked={showBox} onChange={e=>setShowBox(e.target.checked)}/>{t('Vùng va chạm')}</label>
    <button className="st-btn small" disabled={readOnly} onClick={()=>{ if(selection)setBox(selection); else p.drawBox(); }}>{selection?t('Dùng vùng chọn'):t('Vẽ vùng chọn')}</button>
    {frame.hitbox && <>
      <span>{frame.hitbox.w} × {frame.hitbox.h} px</span>
      <button className="st-tool" disabled={readOnly || frames.length<2} onClick={()=>setBox(frame.hitbox!,true)}>{s.selected<0?t('Dùng cho mọi khung'):t('Dùng cho cả đoạn')}</button>
      <button className="st-icon" disabled={readOnly} title={t('Xoá vùng va chạm')} aria-label={t('Xoá vùng va chạm')} onClick={()=>setBox(null)}><Trash2 size={13}/></button>
    </>}
    <em>{t('Xuất cùng sprite sheet + JSON')}</em>
  </div>;
  if (p.panel==='onion') return <div className="st-sprite-line">
    <Num label={t('Mỗi bên')} int min={1} max={4} value={onion.depth} onChange={depth=>setOnion({...onion,depth})}/>
    <Num label={t('Độ mờ')} unit="%" int min={1} max={100} value={onion.opacity} onChange={opacity=>setOnion({...onion,opacity})}/>
    <label><input type="checkbox" checked={onion.tint} onChange={e=>setOnion({...onion,tint:e.target.checked})}/>{t('Trước màu hồng, sau màu xanh')}</label>
  </div>;
  return <div className="st-sprite-line">
    <Num int label="FPS" min={1} max={100} value={fps} disabled={readOnly} onChange={setFps}/>
    <button className="st-btn small" disabled={readOnly} onClick={()=>void act(frames.map((f,i)=>({op:'set_frame',frame:f.id,ms:frameMs(i,fps)})),{label:t('Đổi thời gian')})}>{s.selected<0?t('Đặt FPS toàn bộ'):t('Đặt FPS cho đoạn')}</button>
    <button className="st-tool" disabled={readOnly} onClick={()=>void act(doc.frames.map(f=>({op:'set_frame',frame:f.id,ms:frame.ms})),{label:t('Đổi thời gian')})}>{frame.ms} ms · {t('Dùng cho mọi khung')}</button>
  </div>;
}

function Tracks({doc,transport:s,layer,setLayer,act,readOnly}:Props) {
  const [drag,setDrag] = useState<{layer:string;frame:string}|null>(null);
  const choose = (id:string,i:number) => { setLayer(id); s.seek(i); };
  return <div className="st-tracks">
    <div className="st-track ruler"><strong>{t('Lớp')}</strong>{doc.frames.map((f,i)=>
      <button key={f.id} data-current={i===s.frame} className={i===s.frame?'current':''} onClick={()=>s.seek(i)} title={f.event || f.ms+' ms'}>{i+1}{f.event && <Flag size={9}/>}</button>
    )}</div>
    {[...doc.layers].reverse().map(l=>{
      const j=l.joint, keys=new Set(j?.keys.map(k=>k.frame)), locked=readOnly||l.locked;
      const save = (next:NonNullable<typeof j>['keys']) => void act([{op:'set_joint',layer:l.id,joint:{...j,keys:next}}],{label:t('Xương 2D')});
      return <div key={l.id} className={'st-track '+(l.id===layer.id?'selected':'')}>
        <button className="name" title={l.name} onClick={()=>setLayer(l.id)}>{l.name}</button>
        {doc.frames.map((f,i)=>{
          const key=keys.has(f.id), canDrop=drag && drag.layer===l.id && drag.frame!==f.id && !key && !locked;
          return <button key={f.id} className={[i===s.frame?'current':'', f.cels[l.id]?'filled':'',key?'key':'',canDrop?'target':''].join(' ')}
            title={l.name+' · '+(i+1)+(j?' · '+t('Bấm đúp để bật/tắt mốc, kéo mốc sang ô trống'):'')}
            onClick={()=>choose(l.id,i)} onDoubleClick={()=>{
              if (!j || locked) return;
              save(key ? j.keys.filter(k=>k.frame!==f.id) : [...j.keys,cutKey(doc,j,f.id)]);
            }} draggable={!!key&&!locked} onDragStart={e=>{e.dataTransfer.setData('text/amee-key',f.id); setDrag({layer:l.id,frame:f.id});}}
            onDragEnd={()=>setDrag(null)} onDragOver={e=>{if(canDrop)e.preventDefault();}}
            onDrop={e=>{ if(!canDrop || !j) return; e.preventDefault(); setDrag(null); choose(l.id,i); save(j.keys.map(k=>k.frame===drag.frame?{...k,frame:f.id}:k)); }}>
            {key ? <Diamond size={11} fill="currentColor"/> : f.cels[l.id] ? <i/> : null}
          </button>;
        })}
      </div>;
    })}
  </div>;
}

export function Frames(p: Props) {
  const {doc,get,transport:s,act,readOnly,layer} = p;
  const {frame,play,onion,range,selected} = s;
  const f=doc.frames[frame], n=doc.frames.length, single=range.from===range.to;
  const [panel,setPanel] = useState<Panel|null>(null), [over,setOver] = useState(-1);
  const [tracks,setTracks] = useState(false), ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const host=ref.current, active=host?.querySelector<HTMLElement>('[data-current=true]');
    if (!host || !active) return;
    const reveal=()=>{
      const x=active.getBoundingClientRect().left-host.getBoundingClientRect().left, pad=tracks?104:6;
      if (x<pad) host.scrollLeft += x-pad;
      else if (x+active.offsetWidth>host.clientWidth) host.scrollLeft += x+active.offsetWidth-host.clientWidth+6;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(host);
    return ()=>observer.disconnect();
  },[frame,tracks]);
  const change = (ops:Op[],label:string,at:number) => {
    s.stop();
    void act(ops,{label}).then(snapshot=>{ if(snapshot) s.seek(at); });
  };
  const add = (copy:boolean) => {
    const at=frame+1;
    const ops:Op[]=copy ? copyFrames(doc,frame,at,1) : [{op:'add_frame',at}];
    if (selected>=0 && frame===range.to) {
      const tags=doc.tags.map((tag,i)=>({...tag,from:tag.from>=at?tag.from+1:tag.from,to:tag.to>=at||i===selected?tag.to+1:tag.to}));
      ops.push({op:'set_tags',tags});
      void act(ops,{label:copy?t('Nhân bản khung hình'):t('Thêm khung hình')}).then(r=>{if(r)s.select(selected,at);});
    } else change(ops,copy?t('Nhân bản khung hình'):t('Thêm khung hình'),at);
  };
  const button = (label:string,icon:React.ReactNode,click:()=>void,disabled=false,on?:boolean,shortcut='') =>
    <button type="button" className={'st-tool '+(on?'on':'')} disabled={disabled} aria-label={label} title={label+shortcut} aria-pressed={on} onClick={click}>{icon}</button>;
  const settings = (key:Panel,label:string,icon:React.ReactNode) => button(label,icon,()=>{
    s.stop(); setPanel(panel===key?null:key);
    if(key==='onion' && panel!==key)s.setOnion({...onion,enabled:true});
  },false,panel===key);
  const j=layer.joint, hasKey=j?.keys.some(k=>k.frame===f.id);
  return <div className="st-frames st-sprite">
    <div className="st-frames-bar">
      <select className="segment" aria-label={t('Đoạn phát')} value={selected} onChange={e=>s.select(Number(e.target.value))}>
        <option value={-1}>{t('Tất cả')} ({n})</option>
        {doc.tags.map((tag,i)=><option key={i} value={i}>{tag.name} · {tag.from+1}–{tag.to+1}</option>)}
      </select>
      {settings('clips',t('Chia đoạn'),<Tag size={14}/>)}
      <i className="st-gap"/>
      {button(t('Khung trước'),<ChevronLeft size={15}/>,()=>s.step(-1),single,undefined,' (,)')}
      {button(play?t('Dừng phát'):t('Phát'),play?<Pause size={14}/>:<Play size={14} fill="currentColor"/>,s.toggle,single,play,' (Enter)')}
      {button(t('Khung sau'),<ChevronRight size={15}/>,()=>s.step(1),single,undefined,' (.)')}
      <span className="st-num-text">{frame+1}/{n}</span>
      <i className="st-gap"/>
      <select className="mode" aria-label={t('Chế độ xem thử')} value={s.mode} onChange={e=>s.setMode(e.target.value as Playback)}>
        <option value="auto">{selected<0 ? t('Tự động') : t('Theo đoạn')}</option>
        <option value="once">{t('Một lần')}</option><option value="loop">{t('Lặp')}</option><option value="pingpong">{t('Qua lại')}</option>
      </select>
      <select className="speed" value={s.speed} aria-label={t('Tốc độ xem thử')} onChange={e=>s.setSpeed(Number(e.target.value))}>
        {[.25,.5,1,1.5,2].map(v=><option key={v} value={v}>{v}×</option>)}
      </select>
      <span className="st-num-text">{(s.duration/1000).toFixed(2)} s</span>
    </div>
    <div className="st-frames-bar">
      <div className="st-seg">
        {button(t('Dải khung hình'),<Film size={14}/>,()=>setTracks(false),false,!tracks)}
        {button(t('Mốc theo lớp'),<ListTree size={15}/>,()=>setTracks(true),false,tracks)}
      </div>
      <Num label="ms" int step={10} min={10} max={60000} value={f.ms} disabled={readOnly||play} title={t('Thời gian hiện khung này')} onChange={(ms,m)=>void act([{op:'set_frame',frame:f.id,ms}],{label:t('Đổi thời gian'),merge:m&&m+f.id})}/>
      {j && settings('graph','Graph Editor',<>Graph</>)}
      {settings('timing',t('Đổi thời gian'),<>FPS</>)}
      {button(t('Hiện mờ khung trước và sau'),<Layers2 size={14}/>,()=>s.setOnion({...onion,enabled:!onion.enabled}),single,onion.enabled)}
      {settings('onion',t('Tuỳ chỉnh khung mờ'),<SlidersHorizontal size={13}/>)}
      {settings('game',t('Dữ liệu game'),<><Gamepad2 size={15}/> Game</>)}
      <i className="st-gap"/>
      {j && button(hasKey?t('Xoá mốc'):t('Đặt mốc'),<Diamond size={13} fill={hasKey?'currentColor':'none'}/>,()=>{
        const keys=hasKey?j.keys.filter(k=>k.frame!==f.id):[...j.keys,cutKey(doc,j,f.id)];
        void act([{op:'set_joint',layer:layer.id,joint:{...j,keys}}],{label:t('Xương 2D')});
      },readOnly||play||layer.locked,hasKey)}
      {button(t('Thêm khung hình'),<Plus size={15}/>,()=>add(false),readOnly||play||n>=MAX_FRAMES)}
      {button(t('Nhân bản khung hình'),<Copy size={14}/>,()=>add(true),readOnly||play||n>=MAX_FRAMES)}
      {button(t('Xoá khung hình'),<Trash2 size={14}/>,()=>change([{op:'remove_frame',frame:f.id}],t('Xoá khung hình'),Math.max(0,frame-1)),readOnly||play||n<2)}
    </div>
    {panel && <div className="st-sprite-settings">
      <div><Settings {...p} panel={panel} readOnly={readOnly||play}/></div>
      {button(t('Đóng'),<X size={13}/>,()=>setPanel(null))}
    </div>}
    <div className={tracks?'st-track-scroll':'st-strip'} ref={ref}>
      {tracks ? <Tracks {...p} readOnly={readOnly||play}/> : doc.frames.map((x,i)=>{
        const tag=doc.tags.find(y=>y.from===i);
        return <button key={x.id} type="button" className={[i===frame?'on':'',over===i?'over':'',i<range.from||i>range.to?'outside':''].join(' ')}
          title={[i+1,x.ms+' ms',tag?.name,x.event].filter(Boolean).join(' · ')} aria-current={i===frame} data-current={i===frame} onClick={()=>s.seek(i)}
          draggable={!readOnly&&!play&&n>1} onDragStart={e=>{e.dataTransfer.setData('text/amee-frame',x.id);e.dataTransfer.effectAllowed='move';}}
          onDragOver={e=>{if(e.dataTransfer.types.includes('text/amee-frame')){e.preventDefault();setOver(i);}}} onDragLeave={()=>setOver(-1)} onDragEnd={()=>setOver(-1)}
          onDrop={e=>{const id=e.dataTransfer.getData('text/amee-frame');setOver(-1);if(!id||id===x.id||readOnly||play)return;e.preventDefault();change([{op:'move_frame',frame:id,at:i}],t('Đổi thứ tự khung hình'),i);}}>
          <Thumb doc={doc} i={i} get={get}/><span>{i+1} <small>{x.ms}ms</small></span>
          {tag && <em>{tag.name}</em>}{x.event && <Flag className="event" size={11} fill="currentColor"/>}
        </button>;
      })}
    </div>
  </div>;
}
