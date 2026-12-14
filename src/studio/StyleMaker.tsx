import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Sparkles, X } from 'lucide-react';
import { t } from '../i18n';
import type { Brain } from './Brain';
import { BlobImg } from './EditorFrame';
import { readImageFile } from './Inspector';
import { api, errText, type Catalog, type Look } from './types';

/** Tạo phong cách riêng từ ảnh mẫu: bảng màu lấy bằng mã, phần mô tả do AI viết và người dùng sửa được. */
export function StyleMaker({ kind, brain, onDone, onClose, onError }: { kind: 'model' | 'image'; brain: Brain; onDone: (c: Catalog, id: string) => void; onClose: () => void; onError: (s: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null), file = useRef<HTMLInputElement>(null);
  const [refs, setRefs] = useState<string[]>([]), [colors, setColors] = useState<string[]>([]), [name, setName] = useState(''), [guide, setGuide] = useState(''), [look, setLook] = useState<Look>({}), [pixel, setPixel] = useState(false), [busy, setBusy] = useState('');
  useEffect(() => { const d = ref.current; d?.showModal(); return () => d?.close(); }, []);
  useEffect(() => { if (!refs.length) { setColors([]); return; } let on = true; api().palette(refs, 12).then(c => { if (on) setColors(c); }, e => onError(errText(e))); return () => { on = false; }; }, [refs, onError]);
  const add = async (files: Iterable<File>) => { for (const f of files) { try { const r = await api().putImage(await readImageFile(f)); setRefs(x => (x.length >= 4 || x.includes(r.blob) ? x : [...x, r.blob])); } catch (e) { onError(errText(e)); } } };
  const describe = async () => { setBusy('ai'); try { const r = await api().describeStyle(refs, brain.choice!, kind); setGuide(r.guide); setName(n => n || r.name); setLook(r.look); setPixel(r.pixel); } catch (e) { onError(errText(e)); } finally { setBusy(''); } };
  const save = async () => { setBusy('save'); try { const r = await api().saveStyle({ kind, name: name.trim(), guide: guide.trim(), colors, refs, pixel, ...(kind === 'model' ? { look: { ...look, ...(pixel ? { pixel: true } : {}) } } : {}) }); onDone(r, r.id); } catch (e) { onError(errText(e)); setBusy(''); } };
  const flag = (on: boolean, set: (v: boolean) => void, label: string) => <label className="st-check-row"><input type="checkbox" checked={on} onChange={e => set(e.target.checked)} /> {label}</label>;
  return (
    <dialog ref={ref} className="st-dialog" aria-label={t('Phong cách từ ảnh mẫu')} onCancel={e => { e.preventDefault(); if (!busy) onClose(); }} onKeyDown={e => e.stopPropagation()} onPaste={e => { const f = [...e.clipboardData.files].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); void add(f); } }}>
      <header><b>{t('Phong cách từ ảnh mẫu')}</b><button type="button" className="st-icon" aria-label={t('Đóng')} disabled={!!busy} onClick={onClose}><X size={14} /></button></header>
      <div className="st-refs">{refs.map(b => <span key={b}><BlobImg id={b} alt={t('Ảnh mẫu')} /><button type="button" aria-label={t('Bỏ ảnh')} onClick={() => setRefs(x => x.filter(y => y !== b))}><X size={11} /></button></span>)}
        {refs.length < 4 && <button type="button" className="add" onClick={() => file.current?.click()}><ImagePlus size={16} /><span>{t('Thêm ảnh')}</span></button>}</div>
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={e => { const f = [...(e.target.files || [])]; e.target.value = ''; void add(f); }} />
      {colors.length > 0 && <div className="st-palette edit">{colors.map(c => <button key={c} type="button" style={{ background: c }} title={t('Xoá {c}', { c })} aria-label={t('Xoá {c}', { c })} onClick={() => setColors(x => x.filter(y => y !== c))}><X size={11} /></button>)}</div>}
      <label className="st-field"><span>{t('Tên')}</span><input className="st-text" value={name} maxLength={60} onChange={e => setName(e.target.value)} /></label>
      <label className="st-field"><span>{t('Mô tả cho AI')}</span><textarea className="st-notes" rows={6} maxLength={2000} value={guide} placeholder={t('Hình khối, nét viền, ánh sáng, độ chi tiết, điều cần tránh…')} onChange={e => setGuide(e.target.value)} /></label>
      {kind === 'model' && <>{flag(look.shade === 'toon', v => setLook({ ...look, shade: v ? 'toon' : undefined }), t('Tô bóng kiểu hoạt hình'))}{flag(!!look.outline, v => setLook({ ...look, outline: v ? .006 : 0 }), t('Viền đậm quanh hình'))}</>}
      {flag(pixel, setPixel, t('Điểm ảnh to, mép cứng'))}
      <footer><button type="button" className="st-btn" disabled={!refs.length || !!busy || !brain.choice || !!brain.problem} title={brain.problem || undefined} onClick={() => void describe()}>{busy === 'ai' ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />} {t('Nhờ AI mô tả')}</button><button type="button" className="st-btn cta" disabled={!!busy || !name.trim() || !guide.trim()} onClick={() => void save()}>{t('Lưu phong cách')}</button></footer>
    </dialog>
  );
}
