import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Images, Loader2, RotateCw, WandSparkles, X } from 'lucide-react';
import { getUiLanguage, t } from '../i18n';
import { api, errText, type ConceptImage, type ConceptPick, type ConceptRequest } from './types';
import './concepts.css';

type Select = (request: ConceptRequest) => Promise<ConceptPick | null>;
interface Session { key: string; request: ConceptRequest; resolve: (choice: ConceptPick | null) => void }
const Context = createContext<Select | null>(null);
export const useConcepts = () => useContext(Context)!;

export function ConceptProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const active = useRef<Session | null>(null);
  const finish = useCallback((index?: number) => {
    const current = active.current;
    if (!current) return;
    active.current = null;
    setSession(null);
    if (index === undefined) void api().conceptDrop(current.key).catch(() => {});
    current.resolve(index === undefined ? null : { key: current.key, index });
  }, []);
  const select = useCallback<Select>(request => new Promise(resolve => {
    finish();
    active.current = { key: crypto.randomUUID(), request, resolve };
    setSession(active.current);
  }), [finish]);
  useEffect(() => {
    const off = api().onEvent(e => { if (e.type === 'project') finish(); });
    return () => { off(); finish(); };
  }, [finish]);
  return <Context.Provider value={select}>
    {children}
    {session && <Gallery key={session.key} session={session} finish={finish} />}
  </Context.Provider>;
}

function Gallery({ session, finish }: { session: Session; finish: (index?: number) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<ConceptImage[]>([]);
  const [index, setIndex] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const { request, key } = session;
  const chosen = items[index];
  const generate = useCallback(async (revision?: { index: number; text: string }) => {
    setBusy(true);
    setError('');
    try {
      const next = await api().conceptPreview(key, revision ? null : { ...request, english: getUiLanguage() === 'en' }, revision);
      setIndex(items.length);
      setItems(items.concat(next));
      setNote('');
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  }, [request, key, items]);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const timer = window.setTimeout(() => void generate(), 0);
    return () => { clearTimeout(timer); dialog.close(); };
  }, []);
  useEffect(() => {
    ref.current?.querySelector('.concept-list [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
  }, [index, items]);
  const select = (i: number) => {
    if (i === index) return;
    setIndex(i);
    setError('');
    setNote('');
  };
  return <dialog className="concept-dialog" ref={ref} aria-labelledby="concept-title"
    onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); finish(); }}>
    <header>
      <Images size={19} />
      <strong id="concept-title">{t('Chọn mẫu thiết kế')}</strong>
      <button className="st-icon" type="button" aria-label={t('Đóng')} onClick={() => finish()}><X size={17} /></button>
    </header>
    {chosen ? <>
      <div className="concept-grid">
        <div className="concept-list">
          {items.map((item, i) => <button type="button" key={i} aria-pressed={index === i}
            disabled={busy} onClick={() => select(i)}>
            <img src={item.image} alt="" />
            <span><small>{t('Mẫu {n}', { n: i + 1 })}</small>{item.title}</span>
            {index === i && <Check size={16} />}
          </button>)}
        </div>
        <figure>
          <img src={chosen.image} alt={chosen.title || t('Mẫu {n}', { n: index + 1 })} />
          <figcaption>{chosen.detail}</figcaption>
        </figure>
      </div>
      <form onSubmit={e => {
        e.preventDefault();
        if (!busy && note.trim()) void generate({ index, text: note.trim() });
      }}>
        <input className="st-text" type="text" maxLength={1200} value={note} disabled={busy}
          aria-label={t('Yêu cầu chỉnh mẫu')} placeholder={t('Muốn thay đổi gì ở mẫu này?')} onChange={e => setNote(e.target.value)} />
        <button type="submit" className="st-btn" disabled={busy || !note.trim()}>
          {busy ? <Loader2 size={15} className="spin" /> : <WandSparkles size={15} />}
          {busy ? t('Đang chỉnh mẫu…') : t('Chỉnh mẫu')}
        </button>
      </form>
    </> : <div className="concept-wait" role="status">
      {busy ? <><Loader2 className="spin" size={27} /><b>{t('AI đang vẽ 3 mẫu…')}</b></>
        : <button className="st-btn" onClick={() => void generate()}><RotateCw size={15} />{t('Thử lại')}</button>}
    </div>}
    {error && <p role="alert">{error}</p>}
    <footer>
      <span>{note.trim() ? t('Chỉnh mẫu hoặc xóa yêu cầu trước khi chốt.') : t('Chưa có thay đổi nào trong thư viện.')}</span>
      <button type="button" className="st-btn" onClick={() => finish()}>{t('Hủy')}</button>
      <button type="button" className="st-btn cta" disabled={busy || !chosen || !!note.trim()} onClick={() => finish(index)}>
        <Check size={15} />{request.target === 'set' ? t('Chốt mẫu và lập danh sách') : t('Chốt mẫu và tạo asset')}
      </button>
    </footer>
  </dialog>;
}
