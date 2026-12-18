import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, CircleAlert, Clock3, Images, ListChecks, Loader2, Minus, RotateCw, WandSparkles, X } from 'lucide-react';
import { getUiLanguage, t } from '../i18n';
import { PlanEditor, type Plan } from './Batch';
import type { Brain } from './Brain';
import { api, errText, type Catalog, type ConceptImage, type ConceptJob, type ConceptRequest } from './types';
import './concepts.css';

const enqueue = (request: ConceptRequest) =>
  api().conceptPreview(crypto.randomUUID(), { ...request, english: getUiLanguage() === 'en' });
export const useConcepts = () => enqueue;

const ready = (job: ConceptJob) => job.stage === 'ready' || job.stage === 'planned';
function elapsed(job: ConceptJob, now: number) {
  const seconds = Math.max(0, Math.floor(((job.ended || now) - (job.started || job.created)) / 1000));
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}

function status(job: ConceptJob) {
  const { stage, task, received, position } = job;
  if (stage === 'queued') return t('Chờ đến lượt · số {n}', { n: position });
  if (stage === 'prepare') return t('Đang chuẩn bị ảnh tham khảo');
  if (stage === 'error') return t('Chưa hoàn thành');
  if (stage === 'planned') return t('Danh sách đã sẵn sàng');
  if (stage === 'ready') return task === 'revise' ? t('Đã chỉnh xong') : t('Đã vẽ đủ 3 mẫu');
  if (stage === 'render') return t('Đang kiểm tra và kết xuất ảnh');
  if (task === 'plan') return t('Đang lập danh sách asset');
  if (stage === 'receiving') return t('Đã nhận {n}/{total} mẫu', { n: received, total: task === 'revise' ? 1 : 3 });
  return task === 'revise' ? t('Đang chỉnh mẫu…') : t('AI đang vẽ 3 mẫu…');
}

type Props = { catalog: Catalog | null; brain: Brain; onOpen: (id: string | null) => void; onError: (msg: string) => void };

export function ConceptQueue(props: Props) {
  const [jobs, setJobs] = useState<ConceptJob[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [view, setView] = useState('');
  const [now, setNow] = useState(Date.now);
  const active = jobs.find(j => !j.ended && j.started);
  const done = jobs.filter(ready).length;
  const failed = jobs.filter(j => j.error).length;
  const selected = jobs.find(j => j.key === view);
  const { onError } = props;
  useEffect(() => {
    let serial = 0;
    let previous = new Set<string>();
    const accept = (list: ConceptJob[]) => {
      if (list.some(j => !previous.has(j.key))) setExpanded(true);
      previous = new Set(list.map(j => j.key));
      setJobs(list);
      setNow(Date.now());
    };
    const load = () => {
      const at = ++serial;
      api().conceptList().then(list => { if (at === serial) accept(list); }, e => { if (at === serial) onError(errText(e)); });
    };
    const off = api().onEvent(e => {
      if (e.type === 'concepts') { serial++; accept(e.payload as ConceptJob[]); }
      if (e.type === 'project') { setView(''); accept([]); load(); }
    });
    load();
    return () => { serial++; off(); };
  }, [onError]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active?.key]);
  if (!jobs.length) return null;
  const run = (task: Promise<unknown>) => void task.catch(e => onError(errText(e)));
  const close = () => { setView(''); setExpanded(true); };
  return <>
    <aside className="concept-dock" data-open={expanded} aria-label={t('Hàng chờ thiết kế')}>
      <button type="button" className="cq-head" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <ListChecks size={17} />
        <b>{t('Hàng chờ')}<small>{jobs.length}</small></b>
        <span role="status">{done ? t('{n} sẵn sàng', { n: done }) : failed ? t('{n} lỗi', { n: failed }) :
          active ? elapsed(active, now) : t('Đang chờ')}</span>
        <ChevronDown size={15} />
      </button>
      {expanded && <div className="cq-list">
        {jobs.map(job => {
          const waiting = job.stage === 'queued';
          const finished = ready(job);
          const working = !waiting && !job.ended;
          const step = job.stage === 'prepare' ? 0 : job.stage === 'render' ? 2 : 1;
          return <section key={job.key} className="cq-job" data-stage={job.stage}>
            <div className="cq-label">
              {job.error ? <CircleAlert size={16} /> : finished ? <Check size={16} /> :
                waiting ? <Clock3 size={15} /> : <Loader2 size={16} className="spin" />}
              <b title={job.text}>{job.text}</b><time>{elapsed(job, now)}</time>
              <button className="st-icon" type="button" title={t('Hủy yêu cầu')} aria-label={t('Hủy yêu cầu')}
                onClick={() => run(api().conceptDrop(job.key))}><X size={14} /></button>
            </div>
            <div className="cq-info">
              <span>{status(job)}</span>
              {finished || job.count > 0 && job.error && job.task === 'revise' ?
                <button className="cq-view" onClick={() => setView(job.key)}>{job.stage === 'planned' ? t('Xem danh sách') : t('Xem mẫu')}</button> :
                working && job.chars > 0 ? <small>{t('{n} ký tự', { n: job.chars })}</small> : null}
            </div>
            {working && <>
              <div className="cq-track" aria-hidden="true">
                {[0, 1, 2].map(i => <i key={i} className={step === i ? 'active' : step > i ? 'done' : ''} />)}
              </div>
              <div className="cq-steps">
                <span>{t('Chuẩn bị')}</span><span>{job.task === 'plan' ? t('Lập danh sách') : t('Vẽ mẫu')}</span><span>{t('Kiểm tra')}</span>
              </div>
              <small className="cq-wait">{job.model && job.model + ' · '}
                {job.stage === 'drawing' ? t('Đang chờ AI trả dữ liệu') : t('Đang chạy nền')}</small>
            </>}
            {job.error && <div className="cq-error">
              <span>{errText(job.error)}</span>
              <button type="button" onClick={() => run(api().conceptRetry(job.key))}><RotateCw size={12} />{t('Thử lại')}</button>
            </div>}
          </section>;
        })}
      </div>}
    </aside>
    {selected && props.catalog && <Gallery key={selected.key} job={selected} {...props} catalog={props.catalog} close={close} />}
  </>;
}

function Gallery({ job, catalog, brain, onOpen, close }: Props & { job: ConceptJob; catalog: Catalog; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<ConceptImage[]>([]);
  const [plan, setPlan] = useState<Plan>();
  const [index, setIndex] = useState(job.selected);
  const [note, setNote] = useState(job.error ? job.note || '' : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chosen = items[index];
  const { key } = job;
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    let live = true;
    api().conceptDetails(key).then(data => {
      if (live) { setItems(data.items); setPlan(data.plan); }
    }, e => { if (live) setError(errText(e)); });
    return () => { live = false; dialog.close(); };
  }, [key]);
  useEffect(() => {
    ref.current?.querySelector('.concept-list [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
  }, [index, items]);
  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setError(''); setBusy(true);
    try { await action(); close(); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };
  const approve = () => run(async () => {
    const pick = { key, index };
    if (job.target === 'set') return api().batchPlan({ pick });
    if (job.target === 'restyle') return api().batchRestyle({ pick });
    const asset = await api().chat(job.id, { pick });
    if (!document.querySelector('.co-guest')) onOpen(asset.id);
  });
  return <dialog className="concept-dialog" ref={ref} aria-labelledby="concept-title"
    onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); close(); }}>
    <header>
      <Images size={19} />
      <strong id="concept-title">{plan ? t('Danh sách asset') : t('Chọn mẫu thiết kế')}</strong>
      <button className="st-icon" type="button" aria-label={t('Thu gọn')} title={t('Thu gọn')} onClick={close}><Minus size={17} /></button>
    </header>
    {plan ? <PlanEditor plan={plan} catalog={catalog} brain={brain} onChange={setPlan} onClose={close} onError={setError} /> :
    chosen && <>
      <div className="concept-grid">
        <div className="concept-list">
          {items.map((item, i) => <button type="button" key={i} aria-pressed={index === i}
            disabled={busy} onClick={() => { if (i !== index) { setIndex(i); setNote(''); setError(''); } }}>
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
        if (note.trim()) void run(() => api().conceptPreview(key, null, { index, text: note.trim() }));
      }}>
        <input className="st-text" type="text" maxLength={1200} value={note} disabled={busy}
          aria-label={t('Yêu cầu chỉnh mẫu')} placeholder={t('Muốn thay đổi gì ở mẫu này?')} onChange={e => setNote(e.target.value)} />
        <button type="submit" className="st-btn" disabled={busy || !note.trim()}>
          <WandSparkles size={15} />{t('Chỉnh mẫu')}
        </button>
      </form>
      <footer>
        <span>{note.trim() ? t('Chỉnh mẫu hoặc xóa yêu cầu trước khi chốt.') : t('Chưa có thay đổi nào trong thư viện.')}</span>
        <button type="button" className="st-btn" disabled={busy} onClick={() => void run(() => api().conceptDrop(key))}>{t('Hủy')}</button>
        <button type="button" className="st-btn cta" disabled={busy || !!note.trim()} onClick={() => void approve()}>
          <Check size={15} />{job.target === 'set' ? t('Chốt mẫu và lập danh sách') : t('Chốt mẫu và tạo asset')}
        </button>
      </footer>
    </>}
    {error && <p role="alert">{error}</p>}
  </dialog>;
}
