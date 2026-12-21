import { Recipes } from './lab/Recipes';
import { useLayout } from './lab/UI';
import { diagnostic } from './diagnostic';
import { ProjectControls } from './context';
import { useContext, useLayoutEffect, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, CircleAlert, CircleCheck, Download, Gamepad2, History, Maximize, Minimize, Loader2, MessageSquare, PanelRight, Redo2, ShieldCheck, Sparkles, Square, TriangleAlert, Undo2, X } from 'lucide-react';
import { t } from '../i18n';
import { api, errText, type CheckResult, type EngineResult, type Issue, type Snapshot, type Which } from './types';

export const typing = (e: KeyboardEvent) => { const el = e.target as HTMLElement | null; return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) && !(el instanceof HTMLInputElement && /^(range|checkbox|color|button)$/.test(el.type)); };
export type Notify = (text: string, actions?: { label: string; run: () => void }[]) => void;
interface Props {
  creative?: { guest:boolean; rail: React.ReactNode; panel: React.ReactNode };
  workbench?: React.ReactNode;
  selectionUndo?: () => void; selectionRedo?: () => void;
  snap: Snapshot; exports: string[]; which: Which; setWhich: (w: Which) => void; tools?: React.ReactNode; chat: React.ReactNode; right: React.ReactNode; bottom?: React.ReactNode; children: React.ReactNode;
  call: (f: (id: string) => Promise<Snapshot>) => Promise<Snapshot | null>; rename: (name: string) => void; onBack: () => void; onError: (text: string) => void; notify: Notify; onIssue: (i: Issue) => void; askAi: (text: string) => void; partName: (id: string) => string;
}
const FORMAT: Record<string, string> = { godot2d:'Godot · SpriteFrames',rig2d:'Godot · Rig + JSON',unity2d:'Unity · Sprite + Editor (.cs.txt)',unreal2d:'Unreal · Paper2D', godot_lod: 'Godot (LOD)', unity_lod: 'Unity (LOD)', unreal_lod: 'Unreal (LOD)', godot: 'Godot (GLB)', unity: 'Unity (FBX)', unreal: 'Unreal (FBX)', glb: 'GLB (Web / three.js)', fbx: 'FBX', obj: 'OBJ', blend: 'Blender (.blend)', png: 'Ảnh PNG', sheet: 'Sprite sheet + JSON', frames: 'Từng khung PNG', ameeasset: 'Gói Amee (.ameeasset)' };
const readBool = (k: string, d: boolean) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch { return d; } };
const saveBool = (k: string, v: boolean) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* chỉ nhớ trong lần mở này */ } };

/** Menu nổi dưới một nút, đóng khi bấm ra ngoài hoặc Esc. */
export function Menu({ button, title, children, align = 'left', className = '', disabled, up }: { button: React.ReactNode; title: string; children: (close: () => void) => React.ReactNode; align?: 'left' | 'right'; className?: string; disabled?: boolean; up?: boolean }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const anchor = ref.current!;
    const menu = anchor.querySelector<HTMLElement>('.st-pop')!;
    const dock = anchor.closest('.draft-inspector, .ms-options');
    function place() {
      const box = anchor.getBoundingClientRect();
      const above = box.top - 55, below = window.innerHeight - box.bottom - 12;
      const height = Math.min(menu.scrollHeight + 2, 460);
      const upwards = up ? above >= height || above > below : below < height && above > below;
      if (dock) {
        menu.style.position='fixed';
        menu.style.inset='auto';
        menu.style.right = (window.innerWidth - box.right) + 'px';
        menu.style.maxHeight=Math.max(90,Math.min(460,upwards ? above : below)) + 'px';
        if (upwards) menu.style.bottom = (window.innerHeight - box.top + 6) + 'px';
        else menu.style.top = box.bottom + 6 + 'px';
        return;
      }
      menu.style.top = upwards ? 'auto' : 'calc(100% + 6px)';
      menu.style.bottom = upwards ? 'calc(100% + 6px)' : 'auto';
      menu.style.maxHeight = Math.max(90, Math.min(460, upwards ? above : below)) + 'px';
      menu.style.translate = '';
      const {left,right} = menu.getBoundingClientRect();
      menu.style.translate = Math.max(8-left, Math.min(0,window.innerWidth-right-8)) + 'px';
    }
    place();
    window.addEventListener('resize',place);
    const dismiss = () => setOpen(false);
    dock?.addEventListener('scroll',dismiss);
    return () => { window.removeEventListener('resize',place); dock?.removeEventListener('scroll',dismiss); };
  },[open,up]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); ref.current?.querySelector('button')?.focus(); } };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', esc, true); };
  }, [open]);
  return <div className="st-pop-wrap" ref={ref}><button type="button" className={`st-tool ${className} ${open ? 'on' : ''}`} title={title} aria-label={title} aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>{button}</button>{open && <div className={`st-pop ${align} ${up ? 'up' : ''}`}>{children(() => setOpen(false))}</div>}</div>;
}

const blobUrls = new Map<string, Promise<string>>();
/** Ảnh trong kho Studio theo mã. Nội dung không bao giờ đổi nên giữ URL dùng lại. */
export function useBlob(id: string | null | undefined) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    setUrl('');
    if (!id) return;
    let on = true, p = blobUrls.get(id);
    if (!p) { p = api().blob(id).then(b => (b ? URL.createObjectURL(new Blob([b as unknown as BlobPart], { type: 'image/png' })) : '')); blobUrls.set(id, p); p.catch(() => blobUrls.delete(id)); }
    p.then(u => { if (on) setUrl(u); }, () => {});
    return () => { on = false; };
  }, [id]);
  return url;
}
export function BlobImg({ id, alt = '', className }: { id: string; alt?: string; className?: string }) { const u = useBlob(id); return u ? <img src={u} alt={alt} className={className} /> : <span className={`st-img-wait ${className || ''}`} />; }

export function EditorFrame(p: Props) {
  const { snap, call } = p, d = snap.draft, doc = snap.doc;
  const {layout,grip,bar}=useLayout(doc.kind);
  const project=useContext(ProjectControls);
  const [focus, setFocus] = useState(false);
  const focusLabel = focus ? t('Thoát chế độ tập trung') : t('Chế độ tập trung');
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'F8' || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      setFocus(v => !v);
    };
    window.addEventListener('keydown',key,true);
    return () => window.removeEventListener('keydown',key,true);
  }, []);
  const [chatOn, setChatOn] = useState(() => readBool('gps.studio.chat', !!snap.chat.length || !!d)), [rightOn, setRightOn] = useState(() => readBool('gps.studio.right', true));
  const [check, setCheck] = useState<CheckResult | 'busy' | null>(null), [exporting, setExporting] = useState(false), [engine, setEngine] = useState<EngineResult | 'busy' | null>(null);
  useEffect(() => { setCheck(null); }, [snap.doc, p.which]);
  const runCheck = async () => { setCheck('busy'); setEngine(null); try { setCheck(await api().check(snap.id, p.which)); } catch (e) { setCheck(null); p.onError(errText(e)); } };
  const toProject = async (f: string) => {
    setExporting(true);
    try {
      const r = await api().exportProject(snap.id, f), first = r.files[0]?.path || '';
      p.notify(t('Đã đưa vào dự án: {files}', { files: r.files.map(x => x.path).join(', ') }), [
        { label: t('Mở thư mục'), run: () => void api().reveal(first).catch(e => p.onError(errText(e))) },
        { label: t('Hoàn tác'), run: () => void api().undoExport(r.token).then(() => p.notify(t('Đã hoàn tác lần xuất.')), e => p.onError(errText(e))) }]);
    } catch (e) { p.onError(errText(e)); } finally { setExporting(false); }
  };
  const toFile = async (f: string) => { setExporting(true); try { const r = await api().exportFile(snap.id, f); if (r.files) p.notify(t('Đã lưu {files}', { files: r.files.slice(0, 3).join(', ') + (r.files.length > 3 ? '…' : '') })); } catch (e) { p.onError(errText(e)); } finally { setExporting(false); } };
  const keep = async () => { const s = await call(id => api().keep(id)); if (!s) return; p.setWhich('doc'); if (s.conflicts?.length) p.notify(t('Đã giữ. {n} chỗ bạn tự sửa trong lúc AI làm được giữ theo bản của bạn.', { n: s.conflicts.length })); };
  const tryEngine = async () => { setEngine('busy'); try { const r = await api().engineCheck(snap.id); setEngine(r); if (!r) p.onError(t('Chưa tìm thấy Godot trên máy này.')); } catch (e) { setEngine(null); p.onError(errText(e)); } };
  const list = check && check !== 'busy' ? check.issues : [];
  const comparing=!!p.creative && !!d && p.which==='draft';
  return (
    <div className={'st-editor'+(focus?' focused':'')+(p.creative?' co-editor':'')+(p.creative?.guest?' co-guest':'')}>
      <header className="st-head">
        {!p.creative?.guest && <><button type="button" className="st-tool" title={t('Về thư viện')} aria-label={t('Về thư viện')} onClick={p.onBack}><ArrowLeft size={16} /></button>
        <input className="st-name" key={doc.name} defaultValue={doc.name} maxLength={80} aria-label={t('Tên asset')} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => { const v = e.target.value.trim(); if (v && v !== doc.name) p.rename(v); else e.target.value = doc.name; }} /></>}
        <div className="st-group" inert={comparing} style={comparing?{opacity:.45}:undefined}>
          <button type="button" className="st-tool" disabled={!snap.undo && !p.selectionUndo} title={`${t('Hoàn tác')}${p.selectionUndo ? ' · ' + t('Chọn theo màu') : snap.undoLabel ? `: ${t(snap.undoLabel)}` : ''} (Ctrl+Z)`} aria-label={t('Hoàn tác')} onClick={p.selectionUndo || (() => void call(id => api().undo(id)))}><Undo2 size={15} /></button>
          <button type="button" className="st-tool" disabled={!snap.redo && !p.selectionRedo} title={`${t('Làm lại')}${p.selectionRedo ? ' · ' + t('Chọn theo màu') : snap.redoLabel ? `: ${t(snap.redoLabel)}` : ''} (Ctrl+Y)`} aria-label={t('Làm lại')} onClick={p.selectionRedo || (() => void call(id => api().redo(id)))}><Redo2 size={15} /></button>
          {!p.creative?.guest && <Menu button={<History size={15} />} title={t('Lịch sử sửa')} disabled={!snap.history.length}>{close => <div className="st-history">{[...snap.history].reverse().map(h => <button key={`${h.at}-${h.n}`} type="button" title={t('Quay về trước bước này')} onClick={() => { close(); void call(id => api().undo(id, h.n)); }}>{h.by === 'agent' ? <Sparkles size={12} /> : <i />}<span>{t(h.label)}</span><time>{new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></button>)}</div>}</Menu>}
        </div>
        <div className="st-head-mid">{p.tools}</div>
        {!p.creative && <div className="st-pop-wrap">
          <button type="button" className="st-tool wide" onClick={() => void (check ? setCheck(null) : runCheck())}>{check === 'busy' ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={14} />}{t('Kiểm tra')}</button>
          {check && check !== 'busy' && <div className="st-pop right st-check">
            <div className="st-check-head">{list.length ? <><CircleAlert size={14} className="warn" />{t('{n} điểm cần xem', { n: list.length })}</> : <><CircleCheck size={14} className="ok" />{t('Không thấy lỗi kỹ thuật')}</>}<button type="button" className="st-icon" onClick={() => setCheck(null)} aria-label={t('Đóng')}><X size={13} /></button></div>
            <p className="st-hint">{check.tris !== undefined ? `${t('{n} tam giác', { n: check.tris.toLocaleString() })} · ${(check.size || []).map(v => v.toFixed(2)).join(' × ')} m` : `${check.w} × ${check.h} px · ${t('{n} khung', { n: check.frames || 1 })}`}</p>
            {list.map((x, i) => <button type="button" key={i} className={`st-issue ${x.level}`} onClick={() => p.onIssue(x)}>{x.level === 'error' ? <CircleAlert size={13} /> : <TriangleAlert size={13} />}<span>{x.part && <b>{p.partName(x.part)}: </b>}{diagnostic(x.text)}</span></button>)}
            {engine && engine !== 'busy' && <p className={`st-hint ${engine.ok ? '' : 'warn'}`}>{engine.ok ? t('Godot mở và chạy đúng.') : diagnostic(engine.text)}</p>}
            <button type="button" className="st-btn" disabled={engine === 'busy'} onClick={() => void tryEngine()}>{engine === 'busy' ? <Loader2 size={13} className="spin" /> : <Gamepad2 size={13} />} {t('Thử trong Godot')}</button>
            {list.length > 0 && <button type="button" className="st-btn" disabled={d?.state === 'running'} onClick={() => { setCheck(null); setFocus(false); setChatOn(true); p.askAi(`${t('Sửa các lỗi kiểm tra sau, không đổi hình dáng và phong cách:')}\n${list.map(x => `- ${x.part ? `${p.partName(x.part)}: ` : ''}${diagnostic(x.text)}`).join('\n')}`); }}><Sparkles size={13} /> {t('Nhờ AI sửa')}</button>}
          </div>}
        </div>}
        {!p.creative?.guest && <Menu align="right" className="wide cta" disabled={exporting} title={t('Xuất')} button={<>{exporting ? <Loader2 size={14} className="spin" /> : <Download size={14} />}{t('Xuất')}<ChevronDown size={12} /></>}>{close => <div className="st-export">
          <h4>{t('Đưa vào dự án (assets/amee)')}</h4>{p.exports.map(f => <button key={f} type="button" onClick={() => { close(); void toProject(f); }}>{t(FORMAT[f] || f)}</button>)}
          <h4>{t('Lưu thành tệp…')}</h4>{[...p.exports, 'ameeasset'].map(f => <button key={f} type="button" onClick={() => { close(); void toFile(f); }}>{t(FORMAT[f] || f)}</button>)}
        </div>}</Menu>}
        <button type="button" className={'st-tool'+(focus?' on':'')} title={focusLabel+' (F8)'} aria-label={focusLabel} aria-pressed={focus} aria-keyshortcuts="F8" onClick={() => setFocus(!focus)}>{focus ? <Minimize size={15}/> : <Maximize size={15}/>}</button>
        <button type="button" className={`st-tool ${chatOn ? 'on' : ''}`} title={t('Khung chat AI')} aria-label={t('Khung chat AI')} onClick={() => { setFocus(false); setChatOn(!chatOn); saveBool('gps.studio.chat', !chatOn); }}><MessageSquare size={15} /></button>
        <button type="button" className={`st-tool ${rightOn ? 'on' : ''}`} title={t('Bảng thuộc tính')} aria-label={t('Bảng thuộc tính')} onClick={() => { setFocus(false); setRightOn(!rightOn); saveBool('gps.studio.right', !rightOn); }}><PanelRight size={15} /></button>
      </header>
      {!p.creative && <div className="lab-bar gp-bar">
        {project?.folders}
        <div className="st-labs">{p.workbench}<Recipes doc={doc} disabled={!!p.snap.draft}/></div>
        {project?.tools}{bar}
      </div>}
      <div className={'st-body '+(!p.creative && layout.swap?'reversed':'')}>
        {p.creative ? p.creative.rail : <><aside hidden={!chatOn} className="st-left" style={{width:layout.chat}}>{p.chat}</aside>{chatOn && grip('chat')}</>}
        <main className="st-center" style={layout.timeline?{'--timeline-height':layout.timeline+'px'} as React.CSSProperties:undefined}>
          {d && <div className={`st-draft ${d.state}`}>
            {d.state === 'running' ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
            <span className="txt">{d.state === 'running' ? (d.steps.length ? d.steps[d.steps.length - 1].text : t('AI đang làm…')) : p.creative && d.by==='JSON' ? t('Xem trước chuyển động') : d.note || t('AI đã sửa xong')}</span>
            {d.variants.length > 1 && <div className="st-variants">{d.variants.map((v, i) => <button key={i} type="button" className={d.pick === i ? 'on' : ''} title={v.name} disabled={d.state === 'running'} onClick={() => { p.setWhich('draft'); void call(id => api().pick(id, i)); }}>{v.thumb ? <BlobImg id={v.thumb} alt={v.name} /> : v.name}</button>)}</div>}
            <div className="st-seg"><button type="button" className={p.which !== 'draft' ? 'on' : ''} onClick={() => p.setWhich('doc')}>{t('Trước')}</button><button type="button" className={p.which === 'draft' ? 'on' : ''} onClick={() => p.setWhich('draft')}>{t('Sau')}</button></div>
            {d.state === 'running' ? <button type="button" className="st-btn" onClick={() => void call(id => api().stop(id))}><Square size={11} /> {t('Dừng')}</button>
              : <><button type="button" className="st-btn" onClick={() => void call(id => api().discard(id)).then(() => p.setWhich('doc'))}>{t('Bỏ')}</button><button type="button" className="st-btn cta" onClick={() => void keep()}><Check size={13} /> {t('Giữ')}</button></>}
          </div>}
          {p.children}
          {!p.creative && p.bottom && grip('timeline')}{p.bottom}
        </main>
        {p.creative ? <aside className="co-panel">{p.creative.panel}</aside> :
          rightOn && <>{grip('inspector')}<aside className="st-right" style={{width:layout.inspector}}>{p.right}</aside></>}
      </div>
    </div>
  );
}
