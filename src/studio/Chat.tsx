import { diagnostic } from './diagnostic';
import { useContext, useEffect, useRef, useState } from 'react';
import { ArrowUp, Camera, CircleAlert, CircleCheck, ImagePlus, Layers3, Loader2, Settings2, Square, Trash2, X } from 'lucide-react';
import { t } from '../i18n';
import { TypingEdge } from '../effects/WorkEffects';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { useConfirm } from '../components/ConfirmDialog';
import { BrainContext } from './context';
import { useConcepts } from './Concepts';
import {CliPanel,useUsage} from './creative/CliPanel';
import { BlobImg, Menu } from './EditorFrame';
import { readImageFile } from './Inspector';
import { api, errText, type Catalog, type ChatMsg, type ImageDoc, type ModelDoc, type Snapshot } from './types';

export interface ChatProps {
  snap: Snapshot; catalog: Catalog; call: (f: (id: string) => Promise<Snapshot>) => Promise<Snapshot | null>; onError: (text: string) => void;
  /** Phần đang chọn: agent chỉ được sửa trong đó, trừ khi người dùng bỏ chip. */
  selection: { id: string; name: string }[]; faces?: { part: string; faces: number[] } | null; region?: { x: number; y: number; w: number; h: number } | null; mask?: () => Promise<string | null>;
  onClearSelection: () => void; bind: (f: (text: string) => void) => void; shot: () => string;
}
const flag = (k: string, d: boolean) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch { return d; } };
const save = (k: string, v: boolean) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch { /* chỉ nhớ trong lần mở này */ } };
const empty = (d: ModelDoc | ImageDoc) => (d.kind === 'model' ? !d.parts.length : !d.frames.some(f => Object.keys(f.cels).length));
const drafts = new Map<string, string>();

export function Chat({ snap, call, onError, selection, faces = null, region = null, mask, onClearSelection, bind, shot }: ChatProps) {
  const brain = useContext(BrainContext)!, confirm = useConfirm();
  const [text, setText] = useState(() => drafts.get(snap.id) || ''), [images, setImages] = useState<string[]>([]), [variants, setVariants] = useState(1), [sending, setSending] = useState(false);
  const [review, setReview] = useState(() => flag('gps.studio.review', false)), [auto, setAuto] = useState(() => flag('gps.studio.autoKeep', false));
  const list = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null), box = useRef<HTMLTextAreaElement>(null), stick = useRef(true);
  const running = snap.draft?.state === 'running', doc = snap.draft?.doc || snap.doc, fresh = empty(doc), model = doc.kind === 'model';
  const usage=useUsage(snap.id,running);
  const concepts = useConcepts();
  const preview = fresh || (!selection.length && !region);
  useEffect(() => { drafts.set(snap.id, text); }, [snap.id, text]);
  useEffect(() => { const el = list.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [snap.chat]);
  useEffect(() => { const el = box.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(200, el.scrollHeight)}px`; } }, [text]);

  const send = async (body: string) => {
    const value = body.trim();
    if (!value || sending || usage.full || !brain.choice || brain.problem) return;
    setSending(true);
    stick.current = true;
    try {
      const sel = selection.map(s => s.id), m = region && mask ? await mask() : null;
      const scope = fresh ? null : model ? (sel.length ? { parts: sel } : null) : sel.length || region ? { ...(sel.length ? { layers: sel } : {}), ...(region ? { region } : {}), ...(m ? { mask: m } : {}) } : null;
      const options = { text: value, brain: brain.choice, scope, faces, images, variants, auto, review, mode: fresh ? 'build' as const : 'edit' as const };
      if (preview) await concepts({ target: 'chat', id: snap.id, options });
      else if (!await call(id => api().chat(id, options))) return;
      setText(''); setImages([]); setVariants(1);
    } catch (e) { onError(errText(e)); } finally { setSending(false); }
  };
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => { bind(x => void sendRef.current(x)); }, [bind]);

  const addFiles = async (files: Iterable<File>) => {
    for (const f of files) { if (!f.type.startsWith('image/')) continue; try { const r = await api().putImage(await readImageFile(f)); setImages(x => (x.length >= 3 || x.includes(r.blob) ? x : [...x, r.blob])); } catch (e) { onError(errText(e)); } }
  };
  const addShot = async () => { const url = shot(); if (!url) return; try { const b = new Uint8Array(await (await fetch(url)).arrayBuffer()), r = await api().putImage(b); setImages(x => (x.length >= 3 ? x : [...x, r.blob])); } catch (e) { onError(errText(e)); } };
  const opts = [review, auto].filter(Boolean).length;
  return (
    <div className="st-chat" onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); void addFiles(e.dataTransfer.files); } }}>
      <CliPanel brain={brain} usage={usage}/>
      <div className="st-msgs" ref={list} onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
        {snap.chat.map(m => <Message key={m.id} m={m} />)}
      </div>
      <form className="st-composer" onSubmit={e => { e.preventDefault(); void send(text); }}>
        <TypingEdge />
        {(selection.length > 0 || region || images.length > 0) && <div className="st-chips">
          {!fresh && (selection.length > 0 || region) && <span className="st-chip on"><Layers3 size={11} />{faces ? t('Chỉ sửa {n} mặt của {name}', { n: faces.faces.length, name: selection[0]?.name || faces.part }) : region ? t('Chỉ sửa vùng {w} × {h}', { w: region.w, h: region.h }) : t('Chỉ sửa: {names}', { names: selection.slice(0, 3).map(s => s.name).join(', ') + (selection.length > 3 ? ` +${selection.length - 3}` : '') })}<button type="button" aria-label={t('Bỏ giới hạn')} title={t('Bỏ giới hạn')} onClick={onClearSelection}><X size={11} /></button></span>}
          {images.map(b => <span key={b} className="st-chip img"><BlobImg id={b} alt={t('Ảnh mẫu')} /><button type="button" aria-label={t('Bỏ ảnh')} onClick={() => setImages(x => x.filter(y => y !== b))}><X size={11} /></button></span>)}
        </div>}
        <textarea ref={box} value={text} rows={2} maxLength={12000} placeholder={running ? t('AI đang làm. Tin gửi lúc này sẽ chạy tiếp theo.') : fresh ? t('Mô tả asset') : t('Mô tả thay đổi')} onChange={e => setText(e.target.value)}
          onPaste={e => { const f = [...e.clipboardData.files].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); void addFiles(f); } }}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); } }} />
        <div className="st-composer-bar">
          <button type="button" className="st-tool" title={t('Thêm ảnh mẫu (tối đa 3)')} aria-label={t('Thêm ảnh mẫu (tối đa 3)')} disabled={images.length >= 3} onClick={() => file.current?.click()}><ImagePlus size={14} /></button>
          {!fresh && <button type="button" className="st-tool" title={t('Kèm góc nhìn đang xem')} aria-label={t('Kèm góc nhìn đang xem')} disabled={images.length >= 3} onClick={() => void addShot()}><Camera size={14} /></button>}
          <Menu title={t('Cách làm')} align="right" button={<><Settings2 size={14} />{(opts > 0 || (!preview && variants > 1)) && <i className="st-badge" />}</>}>{() => <div className="st-opts">
            {preview ? <p className="st-hint">{t('AI vẽ 3 mẫu để bạn chọn và chỉnh sửa. Chốt mẫu để bắt đầu tạo asset.')}</p> :
              <label><span>{t('Số phương án')}</span><select value={variants} onChange={e => setVariants(Number(e.target.value))}>{[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}</select></label>}
            {!fresh && <label><span>{t('Tự chấm và sửa lại')}<em>{t('Một phiên AI khác xem ảnh và góp ý. Lâu hơn, tốn thêm lượt.')}</em></span><input type="checkbox" checked={review} onChange={e => { setReview(e.target.checked); save('gps.studio.review', e.target.checked); }} /></label>}
            <label><span>{t('Tự giữ kết quả')}<em>{t('Không hỏi Giữ / Bỏ. Vẫn hoàn tác được.')}</em></span><input type="checkbox" checked={auto} onChange={e => { setAuto(e.target.checked); save('gps.studio.autoKeep', e.target.checked); }} /></label>
            {snap.chat.length > 0 && <button type="button" className="st-link" disabled={running} onClick={async () => { if (await confirm('Xoá đoạn chat', t('AI sẽ quên các yêu cầu trước của asset này. Model và ảnh giữ nguyên.'), true)) void call(id => api().clearChat(id)); }}><Trash2 size={12} /> {t('Xoá đoạn chat')}</button>}
          </div>}</Menu>
          <span className="grow" />
          {running && !text.trim() ? <button type="button" className="st-send" title={t('Dừng')} aria-label={t('Dừng')} onClick={() => void call(id => api().stop(id))}><Square size={12} /></button>
            : <button type="submit" className="st-send" title={running ? t('Xếp hàng') : t('Gửi')} aria-label={running ? t('Xếp hàng') : t('Gửi')} disabled={!text.trim() || sending || usage.full || !brain.choice || !!brain.problem}>{sending ? <Loader2 size={14} className="spin" /> : <ArrowUp size={15} />}</button>}
        </div>
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={e => { const f = [...(e.target.files || [])]; e.target.value = ''; void addFiles(f); }} />
      </form>
    </div>
  );
}

function Message({ m }: { m: ChatMsg }) {
  if (m.role === 'info' || m.role === 'error') return <div className={`st-msg info ${m.role}`}>{diagnostic(t(m.text))}</div>;
  if (m.role === 'user') return <div className={`st-msg user ${m.status || ''}`}>{m.images?.length ? <div className="st-msg-imgs">{m.images.map(b => <BlobImg key={b} id={b} alt={t('Ảnh mẫu')} />)}</div> : null}<p>{m.text}</p>{m.status === 'queued' && <em>{t('Đang chờ lượt')}</em>}{m.status === 'dropped' && <em>{t('Chưa chạy vì lượt trước dừng')}</em>}</div>;
  const run = m.status === 'running';
  return (
    <div className={`st-msg agent ${m.status || ''}`}>
      <header>{m.meta || 'AI'}{run && <span><Loader2 size={11} className="spin" />{m.step ? t(m.step) : t('Đang làm')}</span>}</header>
      {m.text && <div className="st-md"><MarkdownRenderer reply content={m.text} /></div>}
      {!run && m.score != null && <div className={`st-score ${m.pass ? 'ok' : 'warn'}`}>{m.pass ? <CircleCheck size={13} /> : <CircleAlert size={13} />}<b>{m.pass ? t('Đạt {s}/10', { s: m.score }) : t('Chưa đạt, {s}/10', { s: m.score })}</b><span>{t('sau {n} vòng', { n: m.rounds || 1 })}</span></div>}
      {!run && m.left && m.left.length > 0 && <div className="st-left-over"><b>{t('Còn chưa ổn')}</b><ul>{m.left.map((x, i) => <li key={i}>{diagnostic(x)}</li>)}</ul></div>}
      {m.judgeError && <p className="st-hint">{t('Không chấm được bằng AI: {e}', { e: diagnostic(m.judgeError) })}</p>}
      {m.status === 'stopped' && <p className="st-hint">{m.changed ? t('Đã dừng. Phần đã làm nằm trong bản nháp.') : t('Đã dừng.')}</p>}
      {m.error && <p className="st-msg-error" role="alert">{diagnostic(m.error)}</p>}
    </div>
  );
}
