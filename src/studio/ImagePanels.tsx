import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, ImagePlus, Layers, Lock, LockOpen, Merge, Plus, Trash2, X } from 'lucide-react';
import { t } from '../i18n';
import { cutKey, type Joint, type CutKey } from './anim';
import { Num, Slider } from './Fields';
import { readImageFile, Section } from './Inspector';
import type { Act } from './useAsset';
import { api, EASE, errText, type Catalog, type Frame, type ImageDoc, type Layer, type Op, type Snapshot } from './types';

interface Props { doc: ImageDoc; catalog: Catalog; act: Act; pixelOp: (op: Op, label: string, all?: boolean) => Promise<Snapshot | null>; readOnly: boolean; layer: Layer; frame: Frame; setLayer: (id: string) => void; color: string; hasSel: boolean; onAddImage: (f: File) => void; onError: (s: string) => void }
const BLENDS: Record<string, string> = { normal: 'Thường', multiply: 'Nhân', screen: 'Sáng lên', add: 'Cộng sáng' };
const MAX = 4096;

export function ImagePanels(p: Props) {
  const { doc, act, readOnly, layer, setLayer } = p, file = useRef<HTMLInputElement>(null), list = [...doc.layers].reverse();
  const ren = (l: Layer, name: string) => { if (name && name !== l.name) void act([{ op: 'set_layer', layer: l.id, name }], { label: t('Đổi tên lớp') }); };
  const at = doc.layers.indexOf(layer);
  return (
    <div className="st-insp grow">
      <Section title={t('Lớp')} extra={<>
        <button type="button" className="st-icon" disabled={readOnly} title={t('Thêm ảnh thành lớp')} aria-label={t('Thêm ảnh thành lớp')} onClick={() => file.current?.click()}><ImagePlus size={13} /></button>
        <button type="button" className="st-icon" disabled={readOnly} title={t('Thêm lớp')} aria-label={t('Thêm lớp')} onClick={() => { const id = `lop-${Date.now().toString(36)}`; void act([{ op: 'add_layer', id, name: t('Lớp {n}', { n: doc.layers.length + 1 }), at: at + 1 }], { label: t('Thêm lớp') }).then(s => { if (s) setLayer(id); }); }}><Plus size={13} /></button>
      </>}>
        <input ref={file} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) p.onAddImage(f); }} />
        <div className="st-layers" role="listbox" aria-label={t('Lớp')}>{list.map(l => <div key={l.id} className={`st-part ${l.id === layer.id ? 'on' : ''} ${l.hidden || l.groupHidden ? 'hidden' : ''}`} role="option" aria-selected={l.id === layer.id} tabIndex={0} onClick={() => setLayer(l.id)} onKeyDown={e => { if (e.key === 'Enter') setLayer(l.id); }}>
          <span className="tw"><Layers size={11} /></span><span className="nm" title={l.id}>{l.group && <small>{l.group} / </small>}{l.name}</span>{l.mask && <small>{t('Mặt nạ')}</small>}
          {l.locked && <Lock size={11} />}
          <button type="button" className="eye" disabled={readOnly || l.locked} aria-label={l.hidden ? t('Hiện') : t('Ẩn')} onClick={e => { e.stopPropagation(); void act([{ op: 'set_layer', layer: l.id, hidden: !l.hidden }], { label: l.hidden ? t('Hiện') : t('Ẩn') }); }}>{l.hidden ? <EyeOff size={12} /> : <Eye size={12} />}</button>
        </div>)}</div>
        <div className="st-part-head flat">
          <input className="st-title" key={layer.id + layer.name} defaultValue={layer.name} maxLength={80} disabled={readOnly || layer.locked} aria-label={t('Tên lớp')} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => ren(layer, e.target.value.trim())} />
          <button type="button" className="st-icon" disabled={readOnly} title={layer.locked ? t('Mở khoá') : t('Khoá: AI không được sửa')} aria-label={layer.locked ? t('Mở khoá') : t('Khoá')} onClick={() => void act([{ op: 'lock_layer', layer: layer.id, locked: !layer.locked }], { label: layer.locked ? t('Mở khoá') : t('Khoá') })}>{layer.locked ? <Lock size={13} /> : <LockOpen size={13} />}</button>
          <button type="button" className="st-icon" disabled={readOnly || at >= doc.layers.length - 1} title={t('Đưa lên')} aria-label={t('Đưa lên')} onClick={() => void act([{ op: 'move_layer', layer: layer.id, at: at + 1 }], { label: t('Đổi thứ tự lớp') })}><ArrowUp size={13} /></button>
          <button type="button" className="st-icon" disabled={readOnly || at < 1} title={t('Đưa xuống')} aria-label={t('Đưa xuống')} onClick={() => void act([{ op: 'move_layer', layer: layer.id, at: at - 1 }], { label: t('Đổi thứ tự lớp') })}><ArrowDown size={13} /></button>
          <button type="button" className="st-icon" disabled={readOnly} title={t('Nhân bản')} aria-label={t('Nhân bản')} onClick={() => void act([{ op: 'add_layer', name: t('{name} bản sao', { name: layer.name }).slice(0, 80), copy: layer.id, at: at + 1 }], { label: t('Nhân bản') })}><Copy size={13} /></button>
          <button type="button" className="st-icon" disabled={readOnly || at < 1} title={t('Gộp xuống lớp dưới')} aria-label={t('Gộp xuống lớp dưới')} onClick={() => { const low = doc.layers[at - 1].id; void act([{ op: 'merge_layer', layer: layer.id }], { label: t('Gộp lớp') }).then(s => { if (s) setLayer(low); }); }}><Merge size={13} /></button>
          <button type="button" className="st-icon" disabled={readOnly || doc.layers.length < 2 || layer.locked} title={t('Xoá lớp')} aria-label={t('Xoá lớp')} onClick={() => void act([{ op: 'remove_layer', layer: layer.id }], { label: t('Xoá lớp') })}><Trash2 size={13} /></button>
        </div>
        <Slider label={t('Độ đậm')} min={0} max={1} step={.01} value={layer.opacity} disabled={readOnly} onChange={(v, m) => void act([{ op: 'set_layer', layer: layer.id, opacity: v }], { label: t('Độ đậm'), merge: m && `${m}-${layer.id}` })} />
        <div className="st-row"><span>{t('Hoà trộn')}</span><select value={layer.blend} disabled={readOnly} onChange={e => void act([{ op: 'set_layer', layer: layer.id, blend: e.target.value }], { label: t('Hoà trộn') })}>{Object.entries(BLENDS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></div>
      </Section>
      <Cutout {...p} />
      <LayerOptions {...p} />
      <Effects {...p} />
      <Sheet {...p} />
      <Canvas {...p} />
    </div>
  );
}

function Cutout({ doc, layer, frame, act, readOnly, catalog }: Props) {
  const j = layer.joint, disabled = readOnly || layer.locked;
  const save = (joint: Joint | null, merge = '') => void act([{op:'set_joint',layer:layer.id,joint}],{label:t('Xương 2D'),merge});
  const key = j && cutKey(doc,j,frame.id), has = j?.keys.some(k => k.frame === frame.id);
  const set = (patch: Partial<CutKey> | null, merge = '') => {
    if (!j || !key) return;
    const keys = j.keys.filter(k => k.frame !== frame.id);
    if (patch) keys.push({...key,...patch});
    save({...j,keys},merge);
  };
  return <Section title={t('Xương 2D')}>
    {!j || !key ? <button className="st-btn" disabled={disabled} onClick={()=>save({x:doc.w/2,y:doc.h/2,parent:null,keys:[]})}>{t('Gắn xương vào lớp')}</button> :
    <div className="st-cutout">
      <select aria-label={t('Lớp cha')} value={j.parent || ''} disabled={disabled} onChange={e=>save({...j,parent:e.target.value || null})}>
        <option value="">{t('Không có lớp cha')}</option>
        {doc.layers.filter(l=>l.id!==layer.id && l.joint).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
      <div className="st-row">
        <Num label={t('Tâm X')} value={j.x} disabled={disabled} min={0} max={doc.w} onChange={(x,m)=>save({...j,x},m)} />
        <Num label={t('Tâm Y')} value={j.y} disabled={disabled} min={0} max={doc.h} onChange={(y,m)=>save({...j,y},m)} />
      </div>
      <Slider label={t('Góc xoay')} min={-180} max={180} step={1} disabled={disabled} value={key.angle} onChange={(angle,m)=>set({angle},m)}/>
      <div className="st-row">
        <Num label={t('Dời X')} value={key.dx} disabled={disabled} min={-8192} max={8192} onChange={(dx,m)=>set({dx},m)} />
        <Num label={t('Dời Y')} value={key.dy} disabled={disabled} min={-8192} max={8192} onChange={(dy,m)=>set({dy},m)} />
      </div>
      <div className="st-row">
        <span>{t('Kiểu chuyển')}</span>
        <select value={key.ease || 'linear'} disabled={disabled} aria-label={t('Kiểu chuyển')} onChange={e=>set({ease:e.target.value})}>
          {catalog.eases.map(v=><option key={v} value={v}>{t(EASE[v])}</option>)}
        </select>
      </div>
      <div className="st-row">
        <button className="st-btn" disabled={disabled} onClick={()=>set(has ? null : {})}>{has ? t('Xoá mốc') : t('Đặt mốc')}</button>
        <button className="st-btn" disabled={disabled} onClick={()=>save(null)}>{t('Tháo xương')}</button>
      </div>
      <p className="st-hint">{t('Nhân bản khung rồi xoay hoặc dời lớp để đặt mốc.')}</p>
    </div>}
  </Section>;
}

function LayerOptions({ layer, doc, act, pixelOp, hasSel, readOnly }: Props) {
  const [group, setGroup] = useState('');
  const groups = [...new Set(doc.layers.flatMap(l => l.group ? [l.group] : []))];
  const disabled = readOnly || layer.locked, members = doc.layers.filter(l => l.group === layer.group);
  const groupLocked = members.some(l => l.locked);
  const move = (value: string | null) => void act([{ op: 'group_layers', layers: [layer.id], group: value }], { label: t('Nhóm lớp') });
  return <Section title={t('Mặt nạ và nhóm lớp')}>
    <div className="st-group">
      <button className="st-btn" disabled={disabled || !hasSel} onClick={() => void pixelOp({ op: 'layer_mask', mode: 'hide' }, t('Che vùng chọn'))}>{t('Che vùng chọn')}</button>
      <button className="st-btn" disabled={disabled || !hasSel || !layer.mask} onClick={() => void pixelOp({ op: 'layer_mask', mode: 'show' }, t('Hiện lại vùng'))}>{t('Hiện lại vùng')}</button>
      {layer.mask && <button className="st-icon" disabled={disabled} aria-label={t('Bỏ mặt nạ')} title={t('Bỏ mặt nạ')} onClick={() => void act([{ op: 'layer_mask', layer: layer.id, mode: 'remove' }], { label: t('Bỏ mặt nạ') })}><X size={13} /></button>}
    </div>
    <div className="st-row">
      <select aria-label={t('Nhóm lớp')} disabled={disabled} value={layer.group || ''} onChange={e => move(e.target.value || null)}>
        <option value="">{t('Không thuộc nhóm')}</option>
        {groups.map(g => <option key={g}>{g}</option>)}
      </select>
      {layer.group && <button className="st-btn" disabled={readOnly || groupLocked} onClick={() => void act([{ op: 'set_group', group: layer.group, hidden: !layer.groupHidden }], { label: t('Nhóm lớp') })}>{layer.groupHidden ? t('Hiện nhóm') : t('Ẩn nhóm')}</button>}
    </div>
    <div className="st-row">
      <input className="st-text" value={group} maxLength={80} disabled={disabled} placeholder={t('Tên nhóm mới')} onChange={e => setGroup(e.target.value)} />
      <button className="st-btn" disabled={disabled || !group.trim() || groups.includes(group.trim())} onClick={() => { move(group.trim()); setGroup(''); }}>{t('Tạo nhóm')}</button>
    </div>
  </Section>;
}

/** Hiệu ứng trên lớp đang chọn; có vùng chọn thì chỉ đổi trong vùng. */
function Effects({ doc, pixelOp, readOnly, color, hasSel }: Props) {
  const zero = { hue: 0, saturation: 0, lightness: 0, contrast: 0 }, [adj, setAdj] = useState(zero), [all, setAll] = useState(false), [busy, setBusy] = useState(false), many = doc.frames.length > 1;
  const run = async (op: Op, label: string) => { setBusy(true); try { return await pixelOp(op, label, all && many); } finally { setBusy(false); } };
  const off = readOnly || busy, b = (label: string, op: Op, title?: string) => <button type="button" className="st-btn" disabled={off} title={title} onClick={() => void run(op, label)}>{label}</button>;
  const changed = Object.values(adj).some(v => v !== 0);
  return (
    <Section title={t('Chỉnh lớp')}>
      <p className="st-hint">{hasSel ? t('Chỉ đổi trong vùng đang chọn.') : t('Đổi cả lớp đang chọn.')}</p>
      {many && <label className="st-check-row"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> {t('Áp cho mọi khung hình')}</label>}
      <Slider label={t('Sắc màu')} min={-180} max={180} step={1} value={adj.hue} disabled={off} onChange={v => setAdj({ ...adj, hue: v })} />
      <Slider label={t('Độ rực')} min={-1} max={1} step={.01} value={adj.saturation} disabled={off} onChange={v => setAdj({ ...adj, saturation: v })} />
      <Slider label={t('Độ sáng')} min={-1} max={1} step={.01} value={adj.lightness} disabled={off} onChange={v => setAdj({ ...adj, lightness: v })} />
      <Slider label={t('Tương phản')} min={-1} max={1} step={.01} value={adj.contrast} disabled={off} onChange={v => setAdj({ ...adj, contrast: v })} />
      {changed && <div className="st-btns"><button type="button" className="st-btn primary" disabled={off} onClick={() => void run({ op: 'adjust', ...adj }, t('Chỉnh màu')).then(s => { if (s) setAdj(zero); })}>{t('Áp dụng')}</button><button type="button" className="st-btn" onClick={() => setAdj(zero)}>{t('Bỏ')}</button></div>}
      <div className="st-btns">
        {b(t('Tách nền'), { op: 'remove_background' }, t('Xoá màu nền nối liền với mép ảnh'))}
        {b(t('Viền ngoài'), { op: 'outline', color, size: doc.pixel ? 1 : Math.max(1, Math.round(doc.w / 128)) }, t('Dùng màu đang chọn'))}
        {!doc.pixel && b(t('Làm mờ'), { op: 'blur', radius: Math.max(1, Math.round(doc.w / 200)) })}
        {b(t('Lật ngang'), { op: 'transform', flip: 'x' })}{b(t('Lật dọc'), { op: 'transform', flip: 'y' })}{b(t('Xoay 90°'), { op: 'transform', rotate: 90 })}
        {b(t('Khử đường nối'), { op: 'make_seamless' }, t('Làm mép ảnh khớp nhau để lát lặp'))}
        {doc.palette.length > 1 && b(t('Ép về bảng màu'), { op: 'quantize' })}
      </div>
    </Section>
  );
}

/** Nhập dải khung hình và chống giật. */
function Sheet({ doc, act, readOnly, layer, onError }: Props) {
  const ref = useRef<HTMLInputElement>(null), [sheet, setSheet] = useState<{ blob: string; w: number; h: number } | null>(null), [cols, setCols] = useState(4), [rows, setRows] = useState(1), [bg, setBg] = useState(true);
  return (
    <Section title={t('Dải khung hình')} open={doc.type === 'sprite' || doc.type === 'vfx'}>
      <input ref={ref} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readImageFile(f).then(b => api().putImage(b)).then(r => { setSheet(r); setCols(Math.max(1, Math.min(32, Math.round(r.w / r.h)))); setRows(1); }).catch(x => onError(errText(x))); }} />
      {sheet ? <>
        <div className="st-row"><span>{t('Cột')}</span><Num label="↔" int min={1} max={64} value={cols} onChange={setCols} /></div>
        <div className="st-row"><span>{t('Hàng')}</span><Num label="↔" int min={1} max={64} value={rows} onChange={setRows} /></div>
        <label className="st-check-row"><input type="checkbox" checked={bg} onChange={e => setBg(e.target.checked)} /> {t('Tách nền từng khung')}</label>
        <div className="st-btns"><button type="button" className="st-btn primary" disabled={readOnly} onClick={() => void act([{ op: 'import_sheet', blob: sheet.blob, cols, rows, layer: layer.id, remove_background: bg }], { label: t('Nhập dải khung hình') }).then(s => { if (s) setSheet(null); })}>{t('Cắt thành {n} khung', { n: cols * rows })}</button><button type="button" className="st-btn" onClick={() => setSheet(null)}>{t('Bỏ')}</button></div>
      </> : <div className="st-btns"><button type="button" className="st-btn" disabled={readOnly} onClick={() => ref.current?.click()}>{t('Nhập ảnh dải khung…')}</button>
        {doc.frames.length > 1 && <button type="button" className="st-btn" disabled={readOnly} title={t('Đưa chân của mọi khung về cùng một chỗ')} onClick={() => void act([{ op: 'align_frames' }], { label: t('Chống giật') })}>{t('Chống giật')}</button>}</div>}
    </Section>
  );
}

/** Tạo bộ 16 ô nối mép từ hai ô đất. Ô đếm từ 1, trái sang phải rồi xuống dưới. */
function AutoTile({ doc, act, readOnly, color, layer }: Pick<Props, 'doc' | 'act' | 'readOnly' | 'color' | 'layer'>) {
  const g = doc.grid!, cols = Math.floor(doc.w / g.w), n = cols * Math.floor(doc.h / g.h), [a, setA] = useState(1), [b, setB] = useState(2), [rim, setRim] = useState(true);
  const cell = (i: number) => [(i - 1) % cols, Math.floor((i - 1) / cols)];
  if (n < 2) return null;
  const again = doc.auto, run = () => void act([{ op: 'autotile', a: cell(Math.min(a, n)), b: cell(Math.min(b, n)), layer: layer.id, ...(rim ? { rim: color, rim_width: Math.max(1, Math.round(g.w / 24)) } : {}), ...(again ? { at: [again.x, again.y] } : {}) }], { label: t('Tạo bộ nối mép') });
  return <>
    <div className="st-row"><span>{t('Nối mép ô')}</span><div className="st-vec"><Num label="1" title={t('Đất phía trên (số thứ tự ô)')} int min={1} max={n} value={Math.min(a, n)} disabled={readOnly} onChange={setA} /><Num label="2" title={t('Đất phía dưới (số thứ tự ô)')} int min={1} max={n} value={Math.min(b, n)} disabled={readOnly} onChange={setB} /></div></div>
    <label className="st-check-row"><input type="checkbox" checked={rim} disabled={readOnly} onChange={e => setRim(e.target.checked)} /> {t('Viền ranh giới bằng màu đang chọn')}</label>
    <div className="st-btns"><button type="button" className="st-btn" disabled={readOnly || a === b || layer.locked} title={t('Tạo 16 ô chuyển tiếp luôn khớp mép, đặt bên dưới các ô đang có')} onClick={run}>{again ? t('Tạo lại bộ nối mép') : t('Tạo bộ nối mép')}</button></div>
  </>;
}

function Canvas({ doc, catalog, act, readOnly, color, frame, layer, onError }: Props) {
  const [size, setSize] = useState({ w: doc.w, h: doc.h }), [mode, setMode] = useState('scale');
  useEffect(() => { setSize({ w: doc.w, h: doc.h }); }, [doc.w, doc.h]);
  const meta = (patch: Record<string, unknown>, label: string, merge = '') => void act([{ op: 'set_meta', ...patch }], { label, merge });
  const kinds = (k: 'types' | 'styles') => (catalog[k] as { id: string; kind: string; name: string }[]).filter(x => x.kind === 'image').map(x => <option key={x.id} value={x.id}>{t(x.name)}</option>);
  const nine = doc.nine || { l: 0, t: 0, r: 0, b: 0 }, resized = size.w !== doc.w || size.h !== doc.h;
  const fromImage = async () => { try { const ids = Object.values(frame.cels); if (!ids.length) return; meta({ palette: await api().palette(ids, 16) }, t('Bảng màu')); } catch (e) { onError(errText(e)); } };
  return <>
    <Section title={t('Asset')}>
      <div className="st-row"><span>{t('Loại')}</span><select value={doc.type} disabled={readOnly} onChange={e => meta({ type: e.target.value }, t('Đổi loại'))}>{kinds('types')}</select></div>
      <div className="st-row"><span>{t('Phong cách')}</span><select value={doc.style} disabled={readOnly} onChange={e => meta({ style: e.target.value }, t('Đổi phong cách'))}>{kinds('styles')}</select></div>
      <div className="st-row"><span>{t('Kích thước')}</span><div className="st-vec"><Num label="W" int min={1} max={MAX} value={size.w} disabled={readOnly} onChange={w => setSize(s => ({ w, h: mode === 'scale' ? Math.max(1, Math.round(w * doc.h / doc.w)) : s.h }))} /><Num label="H" int min={1} max={MAX} value={size.h} disabled={readOnly} onChange={h => setSize(s => ({ h, w: mode === 'scale' ? Math.max(1, Math.round(h * doc.w / doc.h)) : s.w }))} /></div></div>
      {resized && <><div className="st-row"><span>{t('Cách đổi')}</span><select value={mode} onChange={e => setMode(e.target.value)}><option value="scale">{t('Thu phóng hình')}</option><option value="canvas">{t('Chỉ đổi khung, giữ hình')}</option></select></div>
        <div className="st-btns"><button type="button" className="st-btn primary" disabled={readOnly} onClick={() => void act([{ op: 'resize', ...size, mode, anchor: mode === 'canvas' ? 'center' : undefined }], { label: t('Đổi kích thước') })}>{t('Đổi kích thước')}</button><button type="button" className="st-btn" onClick={() => setSize({ w: doc.w, h: doc.h })}>{t('Bỏ')}</button></div></>}
      <label className="st-check-row"><input type="checkbox" checked={doc.pixel} disabled={readOnly} onChange={e => meta({ pixel: e.target.checked }, t('Pixel art'))} /> {t('Pixel art (không làm mịn mép)')}</label>
      <label className="st-check-row"><input type="checkbox" checked={doc.tile} disabled={readOnly} onChange={e => meta({ tile: e.target.checked }, t('Lát lặp'))} /> {t('Lát lặp được (kiểm tra đường nối)')}</label>
      <label className="st-check-row"><input type="checkbox" checked={!!doc.grid} disabled={readOnly} onChange={e => meta({ grid: e.target.checked ? { w: Math.min(16, doc.w), h: Math.min(16, doc.h) } : null }, t('Lưới ô'))} /> {t('Chia ô (tileset)')}</label>
      {doc.grid && <div className="st-row"><span>{t('Cỡ ô')}</span><div className="st-vec"><Num label="W" int min={1} max={doc.w} value={doc.grid.w} disabled={readOnly} onChange={(w, m) => meta({ grid: { ...doc.grid!, w } }, t('Lưới ô'), m)} /><Num label="H" int min={1} max={doc.h} value={doc.grid.h} disabled={readOnly} onChange={(h, m) => meta({ grid: { ...doc.grid!, h } }, t('Lưới ô'), m)} /></div></div>}
      {doc.grid && <AutoTile doc={doc} act={act} readOnly={readOnly} color={color} layer={layer} />}
      <label className="st-check-row"><input type="checkbox" checked={!!doc.nine} disabled={readOnly} onChange={e => { const q = Math.max(1, Math.floor(Math.min(doc.w, doc.h) / 4)); meta({ nine: e.target.checked ? { l: q, t: q, r: q, b: q } : null }, t('Viền 9 mảnh')); }} /> {t('Viền 9 mảnh (khung co giãn)')}</label>
      {doc.nine && <div className="st-row"><span>{t('Viền')}</span><div className="st-vec four">{([['l', t('Trái')], ['t', t('Trên')], ['r', t('Phải')], ['b', t('Dưới')]] as const).map(([k, name]) => <Num key={k} label={name[0]} title={name} int min={0} max={MAX} value={nine[k]} disabled={readOnly} onChange={(v, m) => meta({ nine: { ...nine, [k]: v } }, t('Viền 9 mảnh'), m)} />)}</div></div>}
      <textarea className="st-notes" key={doc.notes} defaultValue={doc.notes} disabled={readOnly} maxLength={4000} rows={2} placeholder={t('Ghi chú cho AI, ví dụ: luôn chiếu sáng từ trái')} onKeyDown={e => e.stopPropagation()} onBlur={e => { if (e.target.value !== doc.notes) meta({ notes: e.target.value }, t('Ghi chú')); }} />
    </Section>
    <Section title={t('Bảng màu')} extra={<button type="button" className="st-icon" disabled={readOnly || doc.palette.includes(color)} title={t('Thêm màu đang chọn')} aria-label={t('Thêm màu đang chọn')} onClick={() => meta({ palette: [...doc.palette, color] }, t('Bảng màu'))}><Plus size={13} /></button>}>
      {doc.palette.length ? <div className="st-palette edit">{doc.palette.map((c, i) => <button key={i} type="button" style={{ background: c }} disabled={readOnly} title={t('Xoá {c}', { c })} aria-label={t('Xoá {c}', { c })} onClick={() => meta({ palette: doc.palette.filter((_, k) => k !== i) }, t('Bảng màu'))}><X size={11} /></button>)}</div> : <p className="st-hint">{t('Chưa có bảng màu: AI được dùng màu tự do.')}</p>}
      <div className="st-btns"><button type="button" className="st-btn" disabled={readOnly} onClick={() => void fromImage()}>{t('Lấy từ ảnh')}</button></div>
    </Section>
  </>;
}
