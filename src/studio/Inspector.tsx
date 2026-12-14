import { diagnostic } from './diagnostic';
import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Brush, ChevronRight, Copy, Eye, EyeOff, FlipHorizontal2, ImagePlus, Lock, LockOpen, Plus, Snowflake, Trash2, X } from 'lucide-react';
import { t } from '../i18n';
import { Color, Num, SchemaRows, Slider, Vec } from './Fields';
import type { MeshEdit, ModelScene } from './scene';
import type { Act } from './useAsset';
import { api, errText, type Catalog, type Material, type Mod, type ModelDoc, type Op, type Part, type PartStats, type Src, type SyncPart, type Vec3 } from './types';

/** Đọc tệp ảnh người dùng chọn; WebP/AVIF… được đổi sang PNG trong trang. */
export async function readImageFile(f: File): Promise<Uint8Array> {
  const b = new Uint8Array(await f.arrayBuffer());
  if ((b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8)) return b;
  const bmp = await createImageBitmap(f), c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error(t('Không đọc được ảnh này.'));
  return new Uint8Array(await blob.arrayBuffer());
}

interface Props {
  doc: ModelDoc; catalog: Catalog; selected: string[]; act: Act; readOnly: boolean; scene: ModelScene | null; stats: Record<string, { stats: PartStats; broken?: SyncPart['broken'] }>;
  edit: MeshEdit | null; editPart: string | null; onFreeze: (part: string) => void; onSelect: (ids: string[]) => void; onError: (text: string) => void; onPaint: (part: string) => void;
}
const PROP: Record<string, string> = { t: 'Vị trí', r: 'Góc xoay', s: 'Tỉ lệ' };

export function Inspector(p: Props) {
  const parts = p.selected.map(id => p.doc.parts.find(x => x.id === id)).filter((x): x is Part => !!x);
  const editing = p.edit && p.editPart ? p.doc.parts.find(x => x.id === p.editPart) : null;
  if (p.edit && editing) return <MeshPanel {...p} part={editing} sel={p.edit} />;
  if (!parts.length) return <AssetPanel {...p} />;
  if (parts.length > 1) return <MultiPanel {...p} parts={parts} />;
  return <PartPanel key={parts[0].id} {...p} part={parts[0]} />;
}

export function Section({ title, children, extra, open = true }: { title: string; children: React.ReactNode; extra?: React.ReactNode; open?: boolean }) {
  const [on, setOn] = useState(open);
  return <section className="st-sec"><header><button type="button" onClick={() => setOn(!on)} aria-expanded={on}><ChevronRight size={12} className={on ? 'open' : ''} />{title}</button>{extra}</header>{on && <div className="st-sec-body">{children}</div>}</section>;
}

/* ---------- không chọn gì: thông tin asset, thanh chỉnh, vật liệu ---------- */
function AssetPanel({ doc, catalog, act, readOnly, onError }: Props) {
  const [make, setMake] = useState(false);
  const meta = (patch: Record<string, unknown>, label: string) => void act([{ op: 'set_meta', ...patch }], { label });
  return (
    <div className="st-insp">
      {doc.params.length > 0 && <Section title={t('Thanh chỉnh')}>{doc.params.map(x => <div className="st-param" key={x.id}>
        <Slider label={x.name} value={x.value} min={x.min} max={x.max} step={x.step} disabled={readOnly} onChange={(v, m) => void act([{ op: 'set_param', id: x.id, value: v }], { label: x.name, merge: m && `${m}-${x.id}` })} />
        <button type="button" className="st-icon" disabled={readOnly} title={t('Xoá thanh chỉnh')} onClick={() => void act([{ op: 'remove_param', id: x.id }], { label: t('Xoá thanh chỉnh') })}><X size={11} /></button>
      </div>)}</Section>}
      <Section title={t('Asset')}>
        <div className="st-row"><span>{t('Loại')}</span><select value={doc.type} disabled={readOnly} onChange={e => meta({ type: e.target.value }, t('Đổi loại'))}>{catalog.types.filter(x => x.kind === 'model').map(x => <option key={x.id} value={x.id}>{t(x.name)}</option>)}</select></div>
        <div className="st-row"><span>{t('Phong cách')}</span><select value={doc.style} disabled={readOnly} onChange={e => meta({ style: e.target.value }, t('Đổi phong cách'))}>{catalog.styles.filter(x => x.kind === 'model').map(x => <option key={x.id} value={x.id}>{t(x.name)}</option>)}</select></div>
        <div className="st-row"><span title={t('Số tam giác tối đa; vượt quá thì kiểm tra sẽ báo')}>{t('Giới hạn tam giác')}</span><Num label="↔" int step={100} min={12} max={2_000_000} value={doc.budget} disabled={readOnly} onChange={(v, m) => void act([{ op: 'set_meta', budget: v }], { label: t('Giới hạn tam giác'), merge: m })} /></div>
        <textarea className="st-notes" key={doc.notes} defaultValue={doc.notes} disabled={readOnly} maxLength={4000} rows={2} placeholder={t('Ghi chú cho AI, ví dụ: luôn dùng gỗ sẫm, không có kim loại')} onKeyDown={e => e.stopPropagation()} onBlur={e => { if (e.target.value !== doc.notes) meta({ notes: e.target.value }, t('Ghi chú')); }} />
      </Section>
      <Section title={t('Vật liệu')} extra={<button type="button" className="st-icon" disabled={readOnly} title={t('Thêm vật liệu')} onClick={() => void act([{ op: 'set_material', id: newId(Object.keys(doc.materials), 'vat-lieu'), name: t('Vật liệu mới') }], { label: t('Thêm vật liệu') })}><Plus size={13} /></button>}>
        {Object.entries(doc.materials).map(([id, m]) => <MaterialRow key={id} id={id} m={m} act={act} readOnly={readOnly} onError={onError} onRemove={() => void act([{ op: 'remove_material', id }], { label: t('Xoá vật liệu') })} />)}
        {!Object.keys(doc.materials).length && <p className="st-hint">{t('Chưa có vật liệu nào.')}</p>}
      </Section>
      {!make ? <button type="button" className="st-link pad" disabled={readOnly || !doc.parts.length} onClick={() => setMake(true)}><Plus size={12} /> {t('Tạo thanh chỉnh')}</button> : <ParamForm doc={doc} catalog={catalog} act={act} onDone={() => setMake(false)} />}
    </div>
  );
}
const newId = (used: string[], base: string) => { for (let i = 1; ; i++) { const id = `${base}-${i}`; if (!used.includes(id)) return id; } };

/** Mọi con số của một bộ phận có thể gắn vào thanh chỉnh. */
function numericPaths(p: Part, catalog: Catalog) {
  const out: { path: string; label: string; v: number }[] = [], ax = ['X', 'Y', 'Z'];
  for (const k of ['t', 'r', 's'] as const) p[k].forEach((v, i) => out.push({ path: `${k}.${i}`, label: `${t(PROP[k])} ${ax[i]}`, v }));
  const walk = (o: Record<string, unknown>, fields: Record<string, { label?: string }>, pre: string, name: string) => {
    for (const [k, v] of Object.entries(o)) {
      if (!fields[k]) continue;
      const l = t(fields[k].label || k);
      if (typeof v === 'number') out.push({ path: `${pre}${k}`, label: `${name}: ${l}`, v });
      else if (Array.isArray(v) && v.length <= 3 && v.every(x => typeof x === 'number')) v.forEach((x, i) => out.push({ path: `${pre}${k}.${i}`, label: `${name}: ${l} ${ax[i]}`, v: x as number }));
    }
  };
  const src = catalog.schema.sources[p.src.kind];
  if (src) walk(p.src, src.fields, 'src.', t(src.label));
  for (const m of p.mods) { const d = catalog.schema.mods[m.type]; if (d) walk(m, d.fields, `mods.${m.id}.`, t(d.label)); }
  return out;
}
function ParamForm({ doc, catalog, act, onDone }: { doc: ModelDoc; catalog: Catalog; act: Act; onDone: () => void }) {
  const [part, setPart] = useState(doc.parts[0].id), p = doc.parts.find(x => x.id === part) || doc.parts[0], list = numericPaths(p, catalog);
  const [path, setPath] = useState(''), cur = list.find(x => x.path === path) || list[0], [name, setName] = useState('');
  const v = cur.v, lo = v > 0 ? v * 0.4 : v - 1, hi = v > 0 ? v * 2 : v + 1;
  return (
    <Section title={t('Thanh chỉnh mới')} extra={<button type="button" className="st-icon" onClick={onDone} title={t('Đóng')}><X size={12} /></button>}>
      <div className="st-row"><span>{t('Bộ phận')}</span><select value={part} onChange={e => setPart(e.target.value)}>{doc.parts.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
      <div className="st-row"><span>{t('Số cần chỉnh')}</span><select value={cur.path} onChange={e => setPath(e.target.value)}>{list.map(x => <option key={x.path} value={x.path}>{x.label}</option>)}</select></div>
      <div className="st-row"><span>{t('Tên')}</span><input className="st-text" value={name} maxLength={60} placeholder={cur.label} onKeyDown={e => e.stopPropagation()} onChange={e => setName(e.target.value)} /></div>
      <button type="button" className="st-btn" onClick={() => void act([{ op: 'add_param', name: name.trim() || cur.label, min: Math.round(lo * 1e3) / 1e3, max: Math.round(hi * 1e3) / 1e3, bind: [{ part: p.id, path: cur.path, mul: 1, add: 0 }] }], { label: t('Tạo thanh chỉnh') }).then(s => { if (s) onDone(); })}>{t('Tạo')}</button>
    </Section>
  );
}

function MaterialRow({ id, m, act, readOnly, onRemove, onError, open: start = false }: { id: string; m: Material; act: Act; readOnly: boolean; onRemove?: () => void; onError: (s: string) => void; open?: boolean }) {
  const [open, setOpen] = useState(start), file = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<Material>, merge = '') => void act([{ op: 'set_material', id, ...patch }], { label: t('Sửa vật liệu {name}', { name: m.name }), merge: merge && `${merge}-${id}-${Object.keys(patch)[0]}` });
  return (
    <div className={`st-mat ${open ? 'open' : ''}`}>
      <div className="st-mat-head">
        <button type="button" className="st-mat-name" onClick={() => setOpen(!open)}><i style={{ background: m.color }} />{m.name}</button>
        {onRemove && <button type="button" className="st-icon" disabled={readOnly} title={t('Xoá vật liệu')} onClick={onRemove}><Trash2 size={12} /></button>}
      </div>
      {open && <div className="st-mat-body">
        <div className="st-row"><span>{t('Tên')}</span><input className="st-text" key={m.name} defaultValue={m.name} disabled={readOnly} maxLength={80} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => { const v = e.target.value.trim(); if (v && v !== m.name) set({ name: v }); }} /></div>
        <div className="st-row"><span>{t('Màu')}</span><Color value={m.color} disabled={readOnly} onChange={(color, g) => set({ color }, g)} /></div>
        <Slider label={t('Độ nhám')} min={0} max={1} step={0.01} value={m.roughness} disabled={readOnly} onChange={(roughness, g) => set({ roughness }, g)} />
        <Slider label={t('Kim loại')} min={0} max={1} step={0.01} value={m.metallic} disabled={readOnly} onChange={(metallic, g) => set({ metallic }, g)} />
        <Slider label={t('Phát sáng')} min={0} max={10} step={0.1} value={m.emission} disabled={readOnly} onChange={(emission, g) => set({ emission }, g)} />
        <Slider label={t('Độ đục')} min={0} max={1} step={0.01} value={m.alpha} disabled={readOnly} onChange={(alpha, g) => set({ alpha }, g)} />
        <div className="st-row"><span>{t('Ảnh phủ')}</span><div className="st-inline">
          <button type="button" className="st-btn small" disabled={readOnly} onClick={() => file.current?.click()}><ImagePlus size={12} /> {m.texture ? t('Đổi ảnh') : t('Chọn ảnh')}</button>
          {m.texture && <button type="button" className="st-icon" disabled={readOnly} title={t('Bỏ ảnh phủ')} onClick={() => set({ texture: null })}><X size={12} /></button>}
          <input ref={file} type="file" accept="image/*" hidden onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { set({ texture: (await api().putImage(await readImageFile(f))).blob }); } catch (err) { onError(errText(err)); } }} />
        </div></div>
        {m.texture && <p className="st-hint">{t('Ảnh phủ chỉ hiện ở bộ phận đã có thao tác Trải UV.')}</p>}
      </div>}
    </div>
  );
}

/* ---------- một bộ phận ---------- */
function PartPanel({ part: p, doc, catalog, act, readOnly, stats, onFreeze, onPaint, onError, onSelect, scene }: Props & { part: Part }) {
  const off = readOnly || !!p.locked, s = stats[p.id], srcDef = catalog.schema.sources[p.src.kind];
  const set = (patch: Partial<Part>, label: string, merge = '') => void act([{ op: 'set_part', part: p.id, ...patch }], { label, merge: merge && `${merge}-${p.id}-${Object.keys(patch)[0]}` });
  const [adding, setAdding] = useState(false);
  const kin = new Set([p.id]);
  for (let grew = true; grew;) { grew = false; for (const q of doc.parts) if (q.parent && kin.has(q.parent) && !kin.has(q.id)) { kin.add(q.id); grew = true; } }
  const mat = p.material ? doc.materials[p.material] : null;
  const reparent = (parent: string | null) => { const at = scene?.localFor(p.id, parent); void act([{ op: 'set_part', part: p.id, parent, ...(at || {}) }], { label: t('Đổi bộ phận cha') }); };
  const pickMaterial = (v: string) => {
    if (v !== '+') { set({ material: v || null }, t('Đổi vật liệu')); return; }
    const id = newId(Object.keys(doc.materials), 'vat-lieu');
    void act([{ op: 'set_material', id, name: p.name, ...(mat ? { color: mat.color, roughness: mat.roughness, metallic: mat.metallic } : {}) }, { op: 'set_part', part: p.id, material: id }], { label: t('Thêm vật liệu') });
  };
  return (
    <div className="st-insp">
      <div className="st-part-head">
        <input className="st-title" key={p.name} defaultValue={p.name} disabled={off} maxLength={80} aria-label={t('Tên bộ phận')} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => { const v = e.target.value.trim(); if (v && v !== p.name) set({ name: v }, t('Đổi tên')); }} />
        <button type="button" className="st-icon" disabled={off} title={p.hidden ? t('Hiện') : t('Ẩn')} onClick={() => set({ hidden: !p.hidden }, p.hidden ? t('Hiện') : t('Ẩn'))}>{p.hidden ? <EyeOff size={14} /> : <Eye size={14} />}</button>
        <button type="button" className={`st-icon ${p.locked ? 'on' : ''}`} disabled={readOnly} title={p.locked ? t('Mở khoá') : t('Khoá: AI và bạn đều không sửa được')} onClick={() => void act([{ op: 'lock_part', part: p.id, locked: !p.locked }], { label: p.locked ? t('Mở khoá') : t('Khoá') })}>{p.locked ? <Lock size={14} /> : <LockOpen size={14} />}</button>
        <button type="button" className="st-icon" disabled={readOnly} title={`${t('Nhân đôi')} (Ctrl+D)`} onClick={() => void act([{ op: 'duplicate_part', part: p.id }], { label: t('Nhân đôi') }).then(r => { if (r?.created?.length) onSelect(r.created); })}><Copy size={14} /></button>
        <button type="button" className="st-icon" disabled={readOnly} title={t('Nhân đôi đối xứng qua trục X')} onClick={() => void act([{ op: 'duplicate_part', part: p.id, mirror: 'x' }], { label: t('Đối xứng') }).then(r => { if (r?.created?.length) onSelect(r.created); })}><FlipHorizontal2 size={14} /></button>
        <button type="button" className="st-icon" disabled={off} title={`${t('Xoá')} (Delete)`} onClick={() => void act([{ op: 'remove_part', part: p.id }], { label: t('Xoá {name}', { name: p.name }) })}><Trash2 size={14} /></button>
      </div>
      {s && <p className="st-stat">{t('{n} tam giác', { n: s.stats.tris.toLocaleString() })}{s.stats.faces ? ` · ${t('{n} mặt', { n: s.stats.faces.toLocaleString() })}` : ''}</p>}
      {s?.broken && <p className="st-warn" role="alert">{t('Thao tác này không dựng được: {error}', { error: diagnostic(s.broken.error) })}</p>}
      <Section title={t('Biến đổi')}>
        {(['t', 'r', 's'] as const).map(k => <div className="st-row" key={k}><span>{t(PROP[k])}</span><Vec value={p[k]} disabled={off} step={k === 'r' ? 1 : k === 's' ? 0.01 : undefined} onChange={(v, m) => set({ [k]: v as Vec3 }, t(PROP[k]), m)} /></div>)}
        <div className="st-row"><span>{t('Gắn vào')}</span><select value={p.parent || ''} disabled={off} onChange={e => reparent(e.target.value || null)}><option value="">{t('Không')}</option>{doc.parts.filter(q => !kin.has(q.id)).map(q => <option key={q.id} value={q.id}>{q.name}</option>)}</select></div>
        {doc.rig && <div className="st-row"><span>{t('Theo xương')}</span><select value={p.bone || ''} disabled={off} onChange={e => void act([{ op: 'set_part', part: p.id, bone: e.target.value || null }], { label: t('Gắn xương') })}><option value="">{t('Không')}</option><option value="auto">{t('Tự chia')}</option>{doc.rig.bones.map(b => <option key={b.id} value={b.id}>{b.id}</option>)}</select></div>}
      </Section>
      <Section title={t('Hình gốc')} extra={p.src.kind !== 'mesh' || p.mods.length ? <button type="button" className="st-icon" disabled={off} title={t('Biến thành lưới thường (không chỉnh lại được hình gốc, vẫn hoàn tác được)')} onClick={() => onFreeze(p.id)}><Snowflake size={13} /></button> : undefined}>
        {p.src.kind !== 'mesh' && <div className="st-row"><span>{t('Kiểu')}</span><select value={p.src.kind} disabled={off} onChange={e => void act([{ op: 'set_src', part: p.id, src: { kind: e.target.value } }], { label: t('Đổi hình gốc') })}>{Object.entries(catalog.schema.sources).filter(([k]) => k !== 'mesh').map(([k, d]) => <option key={k} value={k}>{t(d.label)}</option>)}</select></div>}
        {srcDef && p.src.kind !== 'mesh' && <SchemaRows fields={srcDef.fields} value={p.src} disabled={off} onChange={(patch, m) => void act([{ op: 'set_src', part: p.id, src: { ...p.src, ...patch } as Src }], { label: t('Sửa hình gốc'), merge: m && `${m}-src-${Object.keys(patch)[0]}` })} />}
        {p.src.kind === 'mesh' && <p className="st-hint">{t('Lưới tự do. Bấm "Sửa lưới" (Tab) để sửa từng điểm, cạnh, mặt.')}</p>}
      </Section>
      <Section title={t('Thao tác ({n})', { n: p.mods.length })} extra={<button type="button" className="st-icon" disabled={off} title={t('Thêm thao tác')} onClick={() => setAdding(!adding)}><Plus size={13} /></button>}>
        {adding && <div className="st-menu">{Object.entries(catalog.schema.mods).filter(([, d]) => !d.edit).map(([k, d]) => <button key={k} type="button" onClick={() => { setAdding(false); void act([{ op: 'add_mod', part: p.id, mod: { type: k, ...defaults(d.fields), ...(k === 'boolean' ? { src: { kind: 'box' } } : {}) } }], { label: t(d.label) }); }}>{t(d.label)}</button>)}</div>}
        {p.mods.map((m, i) => <ModCard key={m.id} m={m} i={i} last={i === p.mods.length - 1} p={p} doc={doc} catalog={catalog} act={act} off={off} broken={s?.broken?.mod === m.id} />)}
        {!p.mods.length && !adding && <p className="st-hint">{t('Bo cạnh, đục rỗng, đối xứng, lặp, cắt khối… xếp chồng và sửa lại bất cứ lúc nào.')}</p>}
      </Section>
      <Section title={t('Vật liệu')}>
        <div className="st-row"><span>{t('Đang dùng')}</span><select value={p.material || ''} disabled={off} onChange={e => pickMaterial(e.target.value)}><option value="">{t('Không')}</option>{Object.entries(doc.materials).map(([id, m]) => <option key={id} value={id}>{m.name}</option>)}<option value="+">{t('+ Vật liệu mới')}</option></select></div>
        {mat && <MaterialRow key={p.material} id={p.material!} m={mat} act={act} readOnly={off} onError={onError} open />}
        <button type="button" className="st-btn small" disabled={off} onClick={() => onPaint(p.id)}><Brush size={12} /> {t('Vẽ lên bề mặt')}</button>
      </Section>
    </div>
  );
}
export function defaults(fields: Catalog['schema']['mods'][string]['fields']) {
  const o: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(fields)) if (f.def !== undefined && f.def !== null && !f.optional) o[k] = f.def;
  return o;
}

function ModCard({ m, i, last, p, doc, catalog, act, off, broken }: { m: Mod; i: number; last: boolean; p: Part; doc: ModelDoc; catalog: Catalog; act: Act; off: boolean; broken?: boolean }) {
  const [open, setOpen] = useState(last), d = catalog.schema.mods[m.type];
  const set = (values: Record<string, unknown>, merge = '') => void act([{ op: 'set_mod', part: p.id, mod: m.id, values }], { label: t(d.label), merge: merge && `${merge}-${m.id}-${Object.keys(values)[0]}` });
  const cut = m.src as Src | undefined, cutDef = cut && catalog.schema.sources[cut.kind];
  return (
    <div className={`st-mod ${m.off ? 'off' : ''} ${broken ? 'broken' : ''}`}>
      <div className="st-mod-head">
        <input type="checkbox" checked={!m.off} disabled={off} title={t('Bật/tắt thao tác')} onChange={e => set({ off: !e.target.checked })} />
        <button type="button" className="name" onClick={() => setOpen(!open)}>{t(d?.label || m.type)}</button>
        <button type="button" className="st-icon" disabled={off || i === 0} title={t('Lên')} onClick={() => void act([{ op: 'move_mod', part: p.id, mod: m.id, at: i - 1 }], { label: t('Đổi thứ tự thao tác') })}><ArrowUp size={12} /></button>
        <button type="button" className="st-icon" disabled={off || last} title={t('Xuống')} onClick={() => void act([{ op: 'move_mod', part: p.id, mod: m.id, at: i + 1 }], { label: t('Đổi thứ tự thao tác') })}><ArrowDown size={12} /></button>
        <button type="button" className="st-icon" disabled={off} title={t('Xoá')} onClick={() => void act([{ op: 'remove_mod', part: p.id, mod: m.id }], { label: t('Xoá thao tác') })}><X size={12} /></button>
      </div>
      {open && d && <div className="st-mod-body">
        <SchemaRows fields={d.fields} value={m} parts={doc.parts} self={p.id} disabled={off} onChange={(patch, g) => ('part' in patch && !patch.part ? set({ src: { kind: 'box' } }) : set(patch, g))} />
        {cut && cutDef && <><div className="st-row"><span>{t('Hình cắt')}</span><select value={cut.kind} disabled={off} onChange={e => set({ src: { kind: e.target.value } })}>{Object.entries(catalog.schema.sources).filter(([k]) => k !== 'mesh').map(([k, x]) => <option key={k} value={k}>{t(x.label)}</option>)}</select></div>
          <SchemaRows fields={cutDef.fields} value={cut} disabled={off} onChange={(patch, g) => set({ src: { ...cut, ...patch } }, g)} /></>}
      </div>}
    </div>
  );
}

/* ---------- nhiều bộ phận ---------- */
function MultiPanel({ parts, doc, act, readOnly, scene, onSelect }: Props & { parts: Part[] }) {
  const a = parts[0], tools = parts.slice(1), free = parts.filter(p => !p.locked);
  const bool = (mode: string, label: string) => void act([...tools.map(b => ({ op: 'add_mod', part: a.id, mod: { type: 'boolean', mode, part: b.id } })), ...tools.map(b => ({ op: 'set_part', part: b.id, hidden: true }))], { label });
  const align = (axis: number, side: 'min' | 'mid' | 'max') => {
    if (!scene) return;
    const ref = scene.bounds([a.id]), at = (b: typeof ref) => (side === 'min' ? b.min.getComponent(axis) : side === 'max' ? b.max.getComponent(axis) : (b.min.getComponent(axis) + b.max.getComponent(axis)) / 2), ops: Op[] = [];
    for (const p of tools) { if (p.locked) continue; const d: Vec3 = [0, 0, 0]; d[axis] = at(ref) - at(scene.bounds([p.id])); ops.push({ op: 'set_part', part: p.id, t: scene.offsetFor(p.id, d) }); }
    if (ops.length) void act(ops, { label: t('Căn thẳng') });
  };
  return (
    <div className="st-insp">
      <p className="st-multi">{t('{n} bộ phận', { n: parts.length })}</p>
      <Section title={t('Cắt và hợp khối')}>
        <p className="st-hint">{t('Áp vào "{name}" (chọn đầu tiên); các khối còn lại được ẩn và vẫn chỉnh được.', { name: a.name })}</p>
        <div className="st-btns"><button type="button" className="st-btn" disabled={readOnly || a.locked} onClick={() => bool('cut', t('Cắt khối'))}>{t('Cắt bỏ')}</button><button type="button" className="st-btn" disabled={readOnly || a.locked} onClick={() => bool('union', t('Hợp khối'))}>{t('Hợp')}</button><button type="button" className="st-btn" disabled={readOnly || a.locked} onClick={() => bool('intersect', t('Giao khối'))}>{t('Giao')}</button></div>
      </Section>
      <Section title={t('Căn theo "{name}"', { name: a.name })}>
        {['X', 'Y', 'Z'].map((x, i) => <div className="st-row" key={x}><span>{x}</span><div className="st-btns"><button type="button" className="st-btn small" disabled={readOnly} onClick={() => align(i, 'min')}>{t('Mép đầu')}</button><button type="button" className="st-btn small" disabled={readOnly} onClick={() => align(i, 'mid')}>{t('Giữa')}</button><button type="button" className="st-btn small" disabled={readOnly} onClick={() => align(i, 'max')}>{t('Mép cuối')}</button></div></div>)}
      </Section>
      <Section title={t('Cả nhóm')}>
        <div className="st-row"><span>{t('Vật liệu')}</span><select value="" disabled={readOnly || !free.length} onChange={e => void act(free.map(p => ({ op: 'set_part', part: p.id, material: e.target.value })), { label: t('Đổi vật liệu') })}><option value="" disabled>{t('Chọn…')}</option>{Object.entries(doc.materials).map(([id, m]) => <option key={id} value={id}>{m.name}</option>)}</select></div>
        <div className="st-btns">
          <button type="button" className="st-btn" disabled={readOnly || !free.length} onClick={() => void act(free.map(p => ({ op: 'set_part', part: p.id, hidden: !a.hidden })), { label: a.hidden ? t('Hiện') : t('Ẩn') })}>{a.hidden ? t('Hiện') : t('Ẩn')}</button>
          <button type="button" className="st-btn" disabled={readOnly} onClick={() => void act(parts.map(p => ({ op: 'lock_part', part: p.id, locked: !a.locked })), { label: a.locked ? t('Mở khoá') : t('Khoá') })}>{a.locked ? t('Mở khoá') : t('Khoá')}</button>
          <button type="button" className="st-btn" disabled={readOnly} onClick={() => void act(parts.map(p => ({ op: 'duplicate_part', part: p.id })), { label: t('Nhân đôi') }).then(r => { if (r?.created?.length) onSelect(r.created); })}>{t('Nhân đôi')}</button>
        </div>
      </Section>
    </div>
  );
}

/* ---------- sửa lưới ---------- */
function MeshPanel({ part: p, sel, act, readOnly, scene, doc }: Props & { part: Part; sel: MeshEdit }) {
  const [color, setColor] = useState('#d9a441');
  const m = scene?.data(p.id), off = readOnly || !!p.locked, n = sel.kind === 'face' ? sel.faces.length : sel.kind === 'edge' ? sel.edges.length : sel.verts.length;
  if (!m) return null;
  m.geo.computeBoundingBox();
  const b = m.geo.boundingBox!, unit = Math.round(Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) * 100) / 1000 || 0.05;
  const add = (type: string, extra: Record<string, unknown>, label: string) => void act([{ op: 'add_mod', part: p.id, mod: { type, ...extra, expect: { v: m.nv, f: m.nf } } }], { label });
  return (
    <div className="st-insp">
      <p className="st-multi">{t('Sửa lưới: {name}', { name: p.name })}</p>
      <p className="st-stat">{t('{v} điểm · {f} mặt', { v: m.nv.toLocaleString(), f: m.nf.toLocaleString() })} · {t('đang chọn {n}', { n })}</p>
      <div className="st-btns pad"><button type="button" className="st-btn small" onClick={() => scene?.selectAllEdit()}>{t('Chọn hết')} (A)</button><button type="button" className="st-btn small" onClick={() => scene?.clearEditSel()}>{t('Bỏ chọn')}</button></div>
      {sel.kind === 'face' && <Section title={t('Mặt')}>
        <div className="st-btns">
          <button type="button" className="st-btn" disabled={off || !n} onClick={() => add('extrude_faces', { faces: sel.faces, distance: unit }, t('Đùn mặt'))}>{t('Đùn')}</button>
          <button type="button" className="st-btn" disabled={off || !n} onClick={() => add('inset_faces', { faces: sel.faces, thickness: unit / 2, depth: 0 }, t('Thụt mặt'))}>{t('Thụt')}</button>
          <button type="button" className="st-btn" disabled={off || !n} onClick={() => add('delete_faces', { faces: sel.faces }, t('Xoá mặt'))}>{t('Xoá')}</button>
          <button type="button" className="st-btn" disabled={off || !n} onClick={() => add('flip_faces', { faces: sel.faces }, t('Đảo mặt'))}>{t('Đảo')}</button>
        </div>
        <div className="st-row"><span>{t('Tô màu')}</span><div className="st-inline"><Color value={color} onChange={setColor} /><button type="button" className="st-btn small" disabled={off || !n} onClick={() => add('paint', { faces: sel.faces, color }, t('Tô màu mặt'))}>{t('Tô')}</button></div></div>
        {p.material && doc.materials[p.material]?.color !== '#ffffff' && <p className="st-hint">{t('Màu tô được nhân với màu vật liệu. Để màu đúng như chọn, đặt vật liệu thành trắng.')}</p>}
      </Section>}
      {sel.kind === 'edge' && <Section title={t('Cạnh')}><div className="st-btns">
        <button type="button" className="st-btn" disabled={off || !n} onClick={() => add('bevel_edges', { edges: sel.edges, width: unit / 4, segments: 2 }, t('Bo cạnh chọn'))}>{t('Bo cạnh')}</button>
        <button type="button" className="st-btn" disabled={off || n !== 1} onClick={() => add('loop_cut', { edge: sel.edges[0], cuts: 1 }, t('Cắt vòng'))}>{t('Cắt vòng')}</button>
      </div></Section>}
      <p className="st-hint pad">{t('Kéo mũi tên (W) để dời, R để co giãn phần đang chọn. Giữ Shift để chọn thêm. Tab để thoát.')}</p>
      <p className="st-hint pad">{t('Mỗi lần sửa là một thao tác, có thể chỉnh lại số hoặc xoá ở danh sách thao tác.')}</p>
    </div>
  );
}
