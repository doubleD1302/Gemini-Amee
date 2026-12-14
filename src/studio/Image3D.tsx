import { useEffect, useRef, useState } from 'react';
import { Box, ImagePlus, Loader2, Square, X } from 'lucide-react';
import { t } from '../i18n';
import { BlobImg, type Notify } from './EditorFrame';
import { readImageFile } from './Inspector';
import { api, errText, type Image3DState, type Which } from './types';

const FACES = [2000, 5000, 10000, 30000];
const label = (j: NonNullable<Image3DState['job']>) => (j.step === 'tao' ? t('Đang tạo hình {at}/{of}', { at: j.at, of: j.of }) : j.step === 'luoi' ? t('Đang dựng lưới') : j.step === 'gon' ? t('Đang làm gọn lưới') : t('Đang nạp model AI'));

/** Nút + hộp thoại "Ảnh thành 3D": chạy TripoSG trên máy; đóng hộp thoại thì việc vẫn chạy và nút hiện tiến độ. */
export function Image3D({ type, style, disabled, onOpen, onError, notify, source }: { source?: {asset:string;which:Which;frame:string;name:string}; type: string; style: string; disabled: boolean; onOpen: (id: string) => void; onError: (s: string) => void; notify: Notify }) {
  const ref = useRef<HTMLDialogElement>(null), file = useRef<HTMLInputElement>(null), shown = useRef(false);
  const [st, setSt] = useState<Image3DState | null>(null), [open, setOpen] = useState(false), [img, setImg] = useState(''), [name, setName] = useState(''), [size, setSize] = useState('1'), [faces, setFaces] = useState(5000), [err, setErr] = useState('');
  useEffect(() => { let on = true; api().image3d().then(s => { if (on) setSt(s); }, () => {}); const off = api().onEvent(e => { if (e.type === 'image3d') setSt(e.payload as Image3DState); }); return () => { on = false; shown.current = false; off(); }; }, []);
  useEffect(() => { shown.current = open; if (!open) return; const d = ref.current; d?.showModal(); return () => d?.close(); }, [open]);
  const [preview,setPreview] = useState(''), [clean,setClean] = useState(true), [preparing,setPreparing] = useState(false);
  const key = source ? [source.asset,source.frame,source.which].join('/') : img;
  const ready = st?.ready;
  useEffect(() => {
    if (!open || !ready || !key) { setPreview(''); setPreparing(false); return; }
    let active = true;
    setPreview(''); setErr(''); setPreparing(true);
    const input = source ? {asset:source.asset,which:source.which,frame:source.frame} : {blob:img};
    api().image3dPreview({...input,clean}).then(r => {
      if (active) { setImg(r.blob); setPreview(r.preview); }
    },e=>{if(active) setErr(errText(e));}).finally(()=>{if(active) setPreparing(false);});
    return () => {active=false;};
  },[open,ready,key,clean]);
  const job = st?.job || null, meters = Number(size.replace(',', '.'));
  const add = async (f?: File) => { if (!f) return; setErr(''); try { setImg((await api().putImage(await readImageFile(f))).blob); setName(n => n || f.name.replace(/\.[^.]+$/, '').slice(0, 60)); } catch (e) { setErr(errText(e)); } };
  const choose = async () => { setErr(''); try { setSt(await api().image3dChoose()); } catch (e) { setErr(errText(e)); } };
  const run = async () => {
    setErr('');
    try {
      const r = await api().image3dRun({ blob: img, name: name.trim(), type, style, size: meters, faces, clean });
      if (shown.current) { setOpen(false); onOpen(r.id); }
      if (!r.pose.colored) notify(t('Góc nhìn chưa khớp đủ để phủ màu. Model giữ màu trung bình của ảnh.'));
      else if (!shown.current) notify(t('Đã dựng xong model từ ảnh.'));
    } catch (e) { if (shown.current) setErr(errText(e)); else onError(errText(e)); }
  };
  return <>
    <button type="button" className={source ? 'st-tool' : 'st-btn'} disabled={disabled} title={t('Dựng khối 3D từ một ảnh, chạy trên máy của bạn')} onClick={() => { if(source) setName(source.name.slice(0,60)); setOpen(true); }}>{job ? <Loader2 size={13} className="spin" /> : <Box size={13} />} {job ? label(job) : source ? t('Dựng 3D') : t('Ảnh thành 3D')}</button>
    {open && <dialog ref={ref} className="st-dialog" aria-label={t('Ảnh thành 3D')} onCancel={e => { e.preventDefault(); setOpen(false); }} onKeyDown={e => e.stopPropagation()} onPaste={e => { const f = [...e.clipboardData.files].find(x => x.type.startsWith('image/')); if (f && !job && !source) { e.preventDefault(); void add(f); } }}>
      <header><b>{t('Ảnh thành 3D')}</b><button type="button" className="st-icon" aria-label={t('Đóng')} onClick={() => setOpen(false)}><X size={14} /></button></header>
      {st && !st.ready ? <>
        <p className="st-hint">{t('Tính năng này dùng TripoSG, một model AI miễn phí chạy ngay trên máy, không gửi ảnh đi đâu. Cần card NVIDIA từ 8 GB và khoảng 10 GB ổ đĩa.')}</p>
        <p className="st-hint">{t('Amee chưa biết TripoSG nằm ở đâu. Hãy chọn thư mục đã cài (bên trong có code, weights16 và venv).')}</p>
      </> : <>
        {key ? <>
          <div className="st-cut-preview">
            {preview ? <BlobImg key={preview} id={preview} alt={t('Ảnh đã tách nền')} /> : preparing && <Loader2 size={20} className="spin" />}
            {!source && !job && <button type="button" className="st-icon" aria-label={t('Bỏ ảnh')} onClick={() => {setImg('');setName('');setErr('');}}><X size={14}/></button>}
          </div>
          <label className="st-shadow-option"><input type="checkbox" checked={clean} disabled={!!job} onChange={e=>setClean(e.target.checked)}/>{t('Bỏ bóng đổ và mảnh mỏng sát đáy')}</label>
        </> : <div className="st-refs"><button type="button" className="add" disabled={!!job} onClick={() => file.current?.click()}><ImagePlus size={16} /><span>{t('Thêm ảnh')}</span></button></div>}
        <input ref={file} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void add(f); }} />
        <p className="st-hint">{t('Chọn một vật trên nền trơn hoặc trong suốt. Kiểm tra phần chân và đế trước khi dựng. Studio sẽ phủ màu nếu góc nhìn khớp.')}</p>
        <label className="st-field"><span>{t('Tên')}</span><input className="st-text" value={name} maxLength={60} disabled={!!job} onChange={e => setName(e.target.value)} /></label>
        <label className="st-field"><span>{t('Cạnh dài nhất (mét)')}</span><input className="st-text" inputMode="decimal" value={size} disabled={!!job} onChange={e => setSize(e.target.value)} /></label>
        <div className="st-field"><span>{t('Số tam giác')}</span><div className="st-seg">{FACES.map(n => <button key={n} type="button" className={n === faces ? 'on' : ''} disabled={!!job} onClick={() => setFaces(n)}>{n.toLocaleString('vi')}</button>)}</div></div>
      </>}
      {err && <p className="st-hint warn" role="alert">{err}</p>}
      {job && <p className="st-hint" role="status"><Loader2 size={12} className="spin" /> {label(job)}. {t('Thường mất khoảng hai phút.')}</p>}
      <footer>{st && !st.ready ? <button type="button" className="st-btn cta" onClick={() => void choose()}>{t('Chọn thư mục…')}</button>
        : job ? <button type="button" className="st-btn" onClick={() => void api().image3dStop()}><Square size={12} /> {t('Dừng')}</button>
          : <button type="button" className="st-btn cta" disabled={preparing || !preview || !img || !(meters > 0 && meters <= 100)} onClick={() => void run()}>{t('Dựng 3D')}</button>}</footer>
    </dialog>}
  </>;
}
