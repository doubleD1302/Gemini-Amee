import { Artboard, Dimensions, Geometry, SolidPreview, initialOps, validSize, type Size, type Solid } from './lab/AssetDraft';
import { World } from './lab/World';
import { VFX } from './lab/VFX';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Library as LibraryIcon, LayoutGrid, List, Sparkles, X, Box, ChevronDown, Copy, FolderInput, Image as ImageIcon, Loader2, MoreHorizontal, Plus, Search, Trash2, TriangleAlert } from 'lucide-react';
import { getUiLanguage, t } from '../i18n';
import { BrainPicker, type Brain } from './Brain';
import { useConcepts } from './Concepts';
import { BlobImg, Menu, type Notify } from './EditorFrame';
import { readImageFile } from './Inspector';
import { BatchPanel, PlanEditor, type Plan } from './Batch';
import { StyleMaker } from './StyleMaker';
import { PencilLine } from 'lucide-react';
import { rememberMode } from './creative/drawing';
import { api, errText, type AssetRow, type Catalog } from './types';

type Kind = 'model' | 'image';
export interface LibraryPosition { query: string; only: 'all' | Kind; set: string; scroll: number }
interface Props { position: React.MutableRefObject<LibraryPosition | null>; folders: React.ReactNode; tools: React.ReactNode; catalog: Catalog; onCatalog: (c: Catalog) => void; onOpen: (id: string) => void; onError: (text: string) => void; notify: Notify; brain: Brain }
const LAST = 'gps.studio.new';
interface Choice { kind: Kind; type: Record<Kind, string>; style: Record<Kind, string> }
const readChoice = (): Partial<Choice> => { try { return JSON.parse(localStorage.getItem(LAST) || '{}') || {}; } catch { return {}; } };
/** Tên tạm từ câu yêu cầu; AI có thể đặt lại. */
const nameOf = (s: string) => { const x = s.trim().split(/[\n.,;:]/)[0].slice(0, 48).trim(); return x ? x[0].toUpperCase() + x.slice(1) : ''; };

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
function usePreference(key: string) {
  const [value, update] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  return [value, (next: boolean) => { update(next); try { localStorage.setItem(key, next ? '1' : '0'); } catch { /* session only */ } }] as const;
}
export function Library({ position, folders, tools, catalog, onCatalog, onOpen, onError, notify, brain }: Props) {
  const [rows, setRows] = useState<AssetRow[] | null>(null), [q, setQ] = useState(position.current?.query ?? ''), [only, setOnly] = useState<'all' | Kind>(position.current?.only ?? 'all'), [set, setSet] = useState(position.current?.set ?? '');
  const [view, show] = useState<'new'|'library'|'ai'|null>(null);
  const [label, rename] = useState('');
  const [dimensions, setDimensions] = useState<Size | null>(null);
  const [fill, setFill] = useState('');
  const [shape, chooseShape] = useState<Solid>('empty');
  const active = (view === 'library' && !rows?.length) ? 'new' : view ?? (rows?.length ? 'library' : 'new');
  const library = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!rows || !position.current) return;
    library.current!.scrollTop = position.current.scroll;
    position.current = null;
  }, [rows,position]);
  const [choice, setChoice] = useState<Choice>(() => { const c = readChoice(), ok = (id: unknown, l: { id: string; kind: string }[], k: Kind) => (l.some(x => x.id === id && x.kind === k) ? id as string : l.find(x => x.kind === k)!.id); return { kind: c.kind === 'model' ? 'model' : 'image', type: { model: ok(c.type?.model, catalog.types, 'model'), image: ok(c.type?.image ?? 'sprite', catalog.types, 'image') }, style: { model: ok(c.style?.model, catalog.styles, 'model'), image: ok(c.style?.image, catalog.styles, 'image') } }; });
  const [text, setText] = useState(''), [refs, setRefs] = useState<string[]>([]), [busy, setBusy] = useState(false), [making, setMaking] = useState(false), [whole, setWhole] = useState(false), [plan, setPlan] = useState<Plan | null>(null), img = useRef<HTMLInputElement>(null);
  const { kind } = choice, type = catalog.types.find(x => x.id === choice.type[kind])!, style = catalog.styles.find(x => x.id === choice.style[kind]) || catalog.styles.find(x => x.kind === kind)!;
  useEffect(() => { api().list().then(setRows, e => { setRows(prev => prev ?? []); onError(errText(e)); }); return api().onEvent(ev => { if (ev.type === 'library') setRows(ev.payload as AssetRow[]); }); }, [onError]);
  const pick = (patch: Partial<Choice>) => { const n = { ...choice, ...patch }; setChoice(n); try { localStorage.setItem(LAST, JSON.stringify(n)); } catch { /* chỉ nhớ trong lần mở này */ } };
  const run = useCallback(async (f: () => Promise<void>) => { if (busy) return; setBusy(true); try { await f(); } catch (e) { onError(errText(e)); } finally { setBusy(false); } }, [busy,onError]);
  const size: Size = dimensions || type.size || [64,64];
  const concepts = useConcepts();
  const image = kind === 'image';
  const sketch = () => run(async () => {
    const s = await api().create({kind:'image', type:'sprite', style:'cartoon', pixel:false,
      w:768, h:768, name:t('Phác thảo')});
    rememberMode(s.id, true);
    onOpen(s.id);
  });
  const create = (ai: boolean) => run(async () => {
    if (!ai && image && !validSize(size)) return;
    show(active);
    const spec = { kind, type: type.id, style: style.id };
    if (ai) {
      const pick = await concepts({ target: 'chat', id: null, options: {
        create: { ...spec, name: nameOf(text) }, text: text.trim(), brain: brain.choice!, images: refs, mode: 'build',
      } });
      if (pick) onOpen((await api().chat(null, { pick })).id);
      return;
    }
    const s = await api().create({ ...spec, name: label.trim() || undefined, ...(image ? {w:size[0],h:size[1]} : {}) });
    const ops = initialOps(size,fill,shape,image);
    if (ops.length) await api().apply(s.id,ops,{label:t('Tạo mới')});
    onOpen(s.id);
  });
  const planSet = () => run(async () => {
    const pick = await concepts({ target: 'set', options: { text: text.trim(), kind, style: style.id, refs, brain: brain.choice } });
    if (pick) setPlan({ ...await api().batchPlan({ pick }), brief: text.trim(), kind, style: style.id, refs });
  });
  const restyle = (id: string) => run(async () => {
    const pick = await concepts({ target: 'restyle', options: { ids: shown.map(r => r.id).slice(0, 24), style: id, brain: brain.choice } });
    if (pick) await api().batchRestyle({ pick });
  });
  const submit = () => (whole ? planSet() : create(true));
  const importFiles = () => run(async () => {
    const r = await api().importFiles();
    for (const e of r.errors) onError(e);
    if (r.opened.length === 1) onOpen(r.opened[0]); else if (r.opened.length) {show('library');setQ('');setOnly('all');setSet('');notify(t('Đã nhập {n} asset.', { n: r.opened.length }));}
  });
  const addRefs = async (files: Iterable<File>) => { for (const f of files) { try { const r = await api().putImage(await readImageFile(f)); setRefs(x => (x.length >= 3 || x.includes(r.blob) ? x : [...x, r.blob])); } catch (e) { onError(errText(e)); } } };
  const closeMaker = useCallback(() => setMaking(false), []);
  const dropStyle = () => run(async () => { const c = await api().removeStyle(style.id); pick({ style: { ...choice.style, [kind]: c.styles.find(x => x.kind === kind)!.id } }); onCatalog(c); });

  const sets = useMemo(() => [...new Set((rows || []).map(r => r.set).filter(Boolean))], [rows]);
  const [list, setList] = usePreference('gps.studio.list');
  const [alpha, setAlpha] = usePreference('gps.studio.alpha');
  const search = useRef<HTMLInputElement>(null);
  const pendingSearch = useRef(false);
  const shown = useMemo(() => {
    const term = fold(q.trim());
    const items = (rows || []).filter(r => (only === 'all' || r.kind === only) && (!set || r.set === set) && (!term || fold(r.name).includes(term)));
    if (alpha) {
      const collator = new Intl.Collator(getUiLanguage(), { numeric: true });
      return items.sort((a,b) => collator.compare(a.name,b.name));
    }
    return items.sort((a,b) => b.updated - a.updated);
  }, [rows, only, set, q, alpha]);
  useEffect(() => {
    function find(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'f' || !search.current || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      if (!search.current.closest('[hidden]')) search.current.focus();
      else { pendingSearch.current = true; show('library'); return; }
      search.current.select();
    }
    window.addEventListener('keydown', find, true);
    return () => window.removeEventListener('keydown', find, true);
  }, []);
  useLayoutEffect(()=>{
    if (active==='library' && pendingSearch.current) {
      pendingSearch.current = false;
      search.current?.focus();
      search.current?.select();
    }
  },[active]);
  const locale = getUiLanguage();
  const cards = useMemo(() => {
    const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
    const remove = (a: AssetRow) => run(async () => { const tok = await api().remove(a.id); notify(t('Đã xoá {name}', { name: a.name }), [{ label: t('Hoàn tác'), run: () => void api().restore(tok).catch(e => onError(errText(e))) }]); });
    return <div className={'st-cards'+(list?' list':'')}>{shown.map(a => <div key={a.id} className="st-card">
          <button type="button" className="st-card-open" onClick={() => {
              position.current = {query:q,only,set,scroll:library.current?.scrollTop || 0};
              onOpen(a.id);
            }}>
            <Thumb id={a.id} v={a.thumb} pixel={a.kind === 'image' && !!catalog.styles.find(s => s.id === a.style)?.pixel} />
            <b title={a.name}>{a.name}</b><em>{a.kind === 'image' ? '2D' : '3D'} · {t(catalog.types.find(x => x.id === a.type)?.name || a.type)} · {date.format(a.updated)}</em>
            {a.draft && <span className={`st-tag ${a.draft}`}>{a.draft === 'running' ? <><Loader2 size={10} className="spin" /> {t('AI đang làm')}</> : t('Chờ bạn xem')}</span>}
          </button>
          <Menu title={t('Thao tác khác')} align="right" button={<MoreHorizontal size={14} />}>{close => <div className="st-menu-list"><button type="button" onClick={() => { close(); void run(async () => { await api().duplicate(a.id); }); }}><Copy size={13} /> {t('Nhân đôi')}</button><button type="button" disabled={a.draft === 'running'} onClick={() => { close(); void remove(a); }}><Trash2 size={13} /> {t('Xoá')}</button></div>}</Menu>
        </div>)}</div>;
  }, [catalog, shown, list, locale, run, notify, onError, onOpen, position, q, only, set]);
  const noBlender = kind === 'model' && !catalog.blender, blocked = !text.trim() || busy || !brain.choice || !!brain.problem || noBlender;
  const kindPicker = <div className="st-seg"><button type="button" aria-pressed={image} className={image?'on':''} onClick={() => pick({ kind: 'image' })}><ImageIcon size={14} /> 2D</button><button type="button" aria-pressed={!image} className={image?'':'on'} onClick={() => pick({ kind: 'model' })}><Box size={14} /> 3D</button></div>;
  const typePicker = <Menu title={t('Loại asset')} className="wide" button={<><span>{t(type.name)}</span><ChevronDown size={11} /></>}>{close => <div className="st-grid-menu">{catalog.types.filter(x => x.kind === kind).map(x => <button key={x.id} type="button" className={x.id === type.id ? 'on' : ''} onClick={() => { setDimensions(null);pick({ type: { ...choice.type, [kind]: x.id } }); close(); }}><b>{t(x.name)}</b><em>{t(x.hint)}</em></button>)}</div>}</Menu>;
  const stylePicker = <Menu title={t('Phong cách')} className="wide" button={<><span>{t(style.name)}</span><ChevronDown size={11} /></>}>{close => <div className="st-grid-menu">{catalog.styles.filter(x => x.kind === kind).map(x => <button key={x.id} type="button" className={x.id === style.id ? 'on' : ''} onClick={() => { pick({ style: { ...choice.style, [kind]: x.id } }); close(); }}><b>{t(x.name)}</b>{(active!=='ai'||!whole) && catalog.proven.includes(`${type.id}+${x.id}`) && <em>{t('Đã kiểm chứng')}</em>}{x.palette.length > 0 && <span className="st-swatches">{x.palette.slice(0, 8).map((c, i) => <i key={i} style={{ background: c }} />)}</span>}</button>)}<button type="button" className="st-add-style" onClick={() => { close(); setMaking(true); }}><b><Plus size={12} /> {t('Từ ảnh mẫu…')}</b><em>{t('Tạo phong cách riêng của bạn')}</em></button>{style.custom && <button type="button" onClick={() => { close(); dropStyle(); }}><b><Trash2 size={12} /> {t('Xoá phong cách này')}</b><em>{t('Asset đã làm không đổi')}</em></button>}</div>}</Menu>;
  const setup = noBlender && <p className="st-hint warn"><TriangleAlert size={13} /> {t('Chưa tìm thấy Blender. Studio dùng Blender (miễn phí, blender.org) để dựng model 3D.')} <button type="button" className="st-link" onClick={() => void run(async () => onCatalog(await api().chooseBlender()))}>{t('Chọn blender.exe…')}</button> <button type="button" className="st-link" onClick={() => void run(async () => onCatalog(await api().catalog()))}>{t('Tìm lại')}</button></p>;
  if (!rows) return <div className="st-loading" aria-busy="true"/>;
  return (
    <div className="studio-home">
      <nav className="st-rail">
        {folders}
        <div className="rail-stack">
          {!!rows.length && <button type="button" aria-pressed={active==='library'} onClick={()=>show('library')}><LibraryIcon/>{t('Thư viện asset')}</button>}
          <button type="button" aria-pressed={active==='new'} onClick={()=>show('new')}><Plus/>{t('Tạo mới')}</button>
          <button type="button" disabled={busy} onClick={()=>void sketch()}><PencilLine/>{t('Vẽ cùng Amee')}</button>
          <button type="button" aria-pressed={active==='ai'} onClick={()=>show('ai')}><Sparkles/>{t('Tạo bằng AI')}</button>
          <button type="button" disabled={busy} onClick={()=>void importFiles()}><FolderInput/>{t('Nhập tệp…')}</button>
        </div>
        <div className="rail-stack">
          {tools}
          <World onOpen={onOpen} blender={catalog.blender}/><VFX onOpen={onOpen}/>
        </div>
      </nav>
      <div ref={library} className="st-library" data-view={active}>
      {making && <StyleMaker kind={kind} brain={brain} onError={onError} onClose={closeMaker} onDone={(c, id) => { setMaking(false); onCatalog(c); pick({ style: { ...choice.style, [kind]: id } }); }} />}
      <BatchPanel onOpen={onOpen} onError={onError} />
      {active==='new' && <div className="draft-layout">
        {image ? <Artboard key={type.id} size={size} fill={fill} setSize={setDimensions}/> : <SolidPreview shape={shape}/>}
        <div className="draft-inspector">
          <div className="st-composer-bar">{kindPicker}</div>
          <label className="draft-label" htmlFor="asset-name">{t('Tên asset')}</label>
          <input id="asset-name" className="st-text" value={label} onChange={e=>rename(e.target.value)} maxLength={80} placeholder={t(type.name)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!noBlender)void create(false);}}/>
          <div className="draft-label">{t('Loại asset')}</div>
          {typePicker}
          <div className="draft-label">{t('Phong cách')}</div>
          {stylePicker}
          {image ? <Dimensions size={size} setSize={setDimensions} fill={fill} setFill={setFill}/> : <Geometry shape={shape} choose={chooseShape}/>}
          {setup}
          <div className="draft-actions">
            <button className="st-btn cta" type="button" disabled={busy||noBlender||(image&&!validSize(size))} onClick={()=>void create(false)}>
              {busy?<Loader2 className="spin" size={16}/>:<Plus size={16}/>}
              {image?t('Tạo ảnh'):shape==='empty'?t('Model trống'):t('Tạo mô hình')}
            </button>
          </div>
        </div>
      </div>}
      {active==='ai' && <section className="st-new">
        <form className="st-composer big" onSubmit={e => { e.preventDefault(); if (!blocked) void submit(); }}>
          {refs.length > 0 && <div className="st-chips">{refs.map(b => <span key={b} className="st-chip img"><BlobImg id={b} alt={t('Ảnh mẫu')} /><button type="button" aria-label={t('Bỏ ảnh')} onClick={() => setRefs(x => x.filter(y => y !== b))}>×</button></span>)}</div>}
          <textarea aria-label={t('Mô tả asset')} value={text} rows={3} maxLength={12000} placeholder={whole ? t('Mô tả bộ asset') : t('Mô tả asset')} onChange={e => setText(e.target.value)}
            onPaste={e => { const f = [...e.clipboardData.files].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); void addRefs(f); } }}
            onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!blocked) void submit(); } }} />
          <div className="st-composer-bar">
            {kindPicker}
            <div className="st-seg"><button type="button" className={whole ? '' : 'on'} onClick={() => setWhole(false)}>{t('Một asset')}</button><button type="button" className={whole ? 'on' : ''} title={t('AI lập danh sách, bạn sửa rồi mới bắt đầu')} onClick={() => setWhole(true)}>{t('Cả bộ')}</button></div>
            {!whole && typePicker}
            {stylePicker}
            <button type="button" className="st-tool" title={t('Thêm ảnh mẫu (tối đa 3)')} aria-label={t('Thêm ảnh mẫu (tối đa 3)')} disabled={refs.length >= 3} onClick={() => img.current?.click()}><ImageIcon size={14} /></button>
            <span className="grow" />
            <BrainPicker brain={brain} align="right" />
            <button type="submit" className="st-send" title={t('Xem 3 mẫu')} aria-label={t('Xem 3 mẫu')} disabled={blocked}>{busy ? <Loader2 size={14} className="spin" /> : <ArrowUp size={15} />}</button>
          </div>
          <input ref={img} type="file" accept="image/*" multiple hidden onChange={e => { const f = [...(e.target.files || [])]; e.target.value = ''; void addRefs(f); }} />
        </form>
        <p className="st-hint">{t('AI vẽ 3 mẫu để bạn chọn và chỉnh sửa. Chốt mẫu để bắt đầu tạo asset.')}</p>
        {setup}
        {brain.problem && <p className="st-hint warn">{brain.problem}</p>}
        {plan && <PlanEditor plan={plan} catalog={catalog} brain={brain} onChange={setPlan} onClose={() => setPlan(null)} onError={onError} />}

      </section>}
      {rows.length > 0 && <section className="st-assets" hidden={active!=='library'}>
        <header>
          <div className="st-seg">{([['all', 'Tất cả'], ['model', '3D'], ['image', '2D']] as const).map(([k, l]) => <button key={k} type="button" className={only === k ? 'on' : ''} onClick={() => setOnly(k)}>{t(l)}</button>)}</div>
          {sets.length > 0 && <select value={set} aria-label={t('Bộ asset')} onChange={e => setSet(e.target.value)}><option value="">{t('Mọi bộ')}</option>{sets.map(s => <option key={s} value={s}>{s}</option>)}</select>}
          {set && shown.length > 1 && shown.every(r => r.kind === shown[0].kind) && <Menu title={t('Làm bản mới của cả bộ theo phong cách khác')} disabled={busy || !brain.choice || !!brain.problem} className="wide" button={<>{t('Đổi phong cách cả bộ')}<ChevronDown size={11} /></>}>{close => <div className="st-grid-menu">{catalog.styles.filter(x => x.kind === shown[0].kind && x.id !== shown[0].style).map(x => <button key={x.id} type="button" onClick={() => { close(); void restyle(x.id); }}><b>{t(x.name)}</b></button>)}</div>}</Menu>}
          <span className="grow" />
          <label className="st-search"><Search size={13} /><input ref={search} value={q} placeholder={t('Tìm asset')} aria-label={t('Tìm asset')} onChange={e => setQ(e.target.value)} onKeyDown={e => {e.stopPropagation(); if (e.key === 'Escape') setQ('');}} />{q && <button type="button" aria-label={t('Xoá bộ lọc')} className="st-icon" onClick={()=>setQ('')}><X size={13}/></button>}</label>
          <select aria-label={t('Sắp xếp')} value={alpha?'az':'recent'} onChange={e=>setAlpha(e.target.value==='az')}>
            <option value="recent">{t('Mới nhất')}</option><option value="az">{t('Tên A–Z')}</option>
          </select>
          <div className="st-seg">{[LayoutGrid,List].map((Icon,i)=><button type="button" key={i} aria-pressed={list===!!i} aria-label={i?t('Dạng danh sách'):t('Dạng lưới')} title={i?t('Dạng danh sách'):t('Dạng lưới')} className={list===!!i?'on':''} onClick={()=>setList(!!i)}><Icon size={15}/></button>)}</div>
        </header>
        {cards}
        {!shown.length && <p className="st-hint">{t('Không có asset nào khớp.')} <button className="st-link" onClick={()=>{setQ('');setSet('');setOnly('all');}}>{t('Xoá bộ lọc')}</button></p>}
      </section>}
      </div>
    </div>
  );
}
const loaders = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | undefined;
const Thumb = memo(function Thumb({ id, v, pixel }: { id: string; v: number; pixel: boolean }) {
  const [url, setUrl] = useState('');
  const host = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let on = true, made = '';
    setUrl('');
    const node = host.current!;
    const io = observer ??= new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) loaders.get(e.target)?.();
    }, { rootMargin: '180px', scrollMargin: '180px' } as IntersectionObserverInit);
    loaders.set(node, () => {
      io.unobserve(node);
      loaders.delete(node);
      api().thumb(id).then(b => {
        if (!on || !b) return;
        made = URL.createObjectURL(new Blob([b as unknown as BlobPart], { type: 'image/png' }));
        setUrl(made);
      }, () => {});
    });
    io.observe(node);
    return () => { on = false; io.unobserve(node); loaders.delete(node); if (made) URL.revokeObjectURL(made); };
  }, [id, v]);
  return <span className="st-img-wait" ref={host}>{url && <img src={url} decoding="async" alt="" className={pixel ? 'px' : ''} />}</span>;
});
