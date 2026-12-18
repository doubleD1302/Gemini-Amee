import { diagnostic } from './diagnostic';
import { useEffect, useState } from 'react';
import { Check, CircleAlert, CircleCheck, ExternalLink, Gamepad2, Loader2, Play, Plus, RotateCcw, Square, X } from 'lucide-react';
import { t } from '../i18n';
import type { Brain } from './Brain';
import { api, errText, type Batch, type BatchItem, type Catalog } from './types';

export interface Plan { ticket: string; set: string; brief: string; kind: 'model' | 'image'; style: string; refs: string[]; items: { name: string; type: string; text: string }[] }
/** Danh sách AI đề xuất: sửa, bỏ, thêm rồi mới bắt đầu. */
export function PlanEditor({ plan, catalog, brain, onChange, onClose, onError }: { plan: Plan; catalog: Catalog; brain: Brain; onChange: (p: Plan) => void; onClose: () => void; onError: (s: string) => void }) {
  const [busy, setBusy] = useState(false), types = catalog.types.filter(x => x.kind === plan.kind);
  const set = (i: number, v: Partial<Plan['items'][number]>) => onChange({ ...plan, items: plan.items.map((x, k) => (k === i ? { ...x, ...v } : x)) });
  const items = plan.items.filter(x => x.name.trim() || x.text.trim());
  const start = async () => { setBusy(true); try { await api().batchStart({ ...plan, items, brain: brain.choice, parallel: 2 }); onClose(); } catch (e) { onError(errText(e)); } finally { setBusy(false); } };
  return (
    <div className="st-set" onKeyDown={e => e.stopPropagation()}>
      <header><input className="st-name" value={plan.set} maxLength={80} aria-label={t('Tên bộ')} onChange={e => onChange({ ...plan, set: e.target.value })} /><span className="st-hint">{t(catalog.styles.find(s => s.id === plan.style)?.name || '')}</span><span className="grow" /><button type="button" className="st-icon" aria-label={t('Đóng')} title={t('Đóng')} onClick={onClose}><X size={14} /></button></header>
      <ol>{plan.items.map((x, i) => <li key={i}>
        <input className="st-text" value={x.name} maxLength={80} placeholder={t('Tên')} aria-label={t('Tên')} onChange={e => set(i, { name: e.target.value })} />
        <select value={x.type} aria-label={t('Loại asset')} onChange={e => set(i, { type: e.target.value })}>{types.map(y => <option key={y.id} value={y.id}>{t(y.name)}</option>)}</select>
        <textarea className="st-text" rows={3} value={x.text} maxLength={2000} placeholder={t('Mô tả cho AI')} aria-label={t('Mô tả cho AI')} onChange={e => set(i, { text: e.target.value })} />
        <button type="button" className="st-icon" aria-label={t('Bỏ')} title={t('Bỏ')} onClick={() => onChange({ ...plan, items: plan.items.filter((_, k) => k !== i) })}><X size={13} /></button>
      </li>)}</ol>
      <footer><button type="button" className="st-btn" disabled={plan.items.length >= 24} onClick={() => onChange({ ...plan, items: [...plan.items, { name: '', type: types[0].id, text: '' }] })}><Plus size={13} /> {t('Thêm')}</button><span className="grow" /><button type="button" className="st-btn cta" disabled={busy || items.length < 2 || !brain.choice || !!brain.problem} onClick={() => void start()}>{busy && <Loader2 size={13} className="spin" />}{t('Làm {n} asset', { n: items.length })}</button></footer>
    </div>
  );
}

/** Bộ đang làm hoặc vừa xong: tiến độ từng cái, kết quả chấm cả bộ, kiểm tra trong Godot. */
export function BatchPanel({ onOpen, onError }: { onOpen: (id: string) => void; onError: (s: string) => void }) {
  const [b, setB] = useState<Batch | null>(null);
  useEffect(() => { let on = true; api().batch().then(x => { if (on) setB(x); }, () => {}); const off = api().onEvent(e => { if (e.type === 'batch') setB(e.payload as Batch | null); }); return () => { on = false; off(); }; }, []);
  if (!b) return null;
  const call = (f: () => Promise<unknown>) => void f().catch(e => onError(errText(e)));
  const ended = b.items.filter(x => x.state === 'done' || x.state === 'fail').length, good = b.items.filter(x => x.pass).length, running = b.status === 'running';
  return (
    <section className="st-set" aria-live="polite">
      <header><b>{b.set}</b><span className="st-hint">{running ? (b.judging ? t('Đang chấm cả bộ…') : t('Đã xong {n}/{m}', { n: ended, m: b.items.length })) : b.status === 'paused' ? t('Đang dừng ở {n}/{m}', { n: ended, m: b.items.length }) : t('{n}/{m} đạt', { n: good, m: b.items.length })}</span><span className="grow" />
        {running ? <button type="button" className="st-btn" onClick={() => call(() => api().batchStop())}><Square size={11} /> {t('Dừng')}</button> : <>
          {b.status === 'paused' && <button type="button" className="st-btn cta" onClick={() => call(() => api().batchResume())}><Play size={12} /> {t('Chạy tiếp')}</button>}
          <button type="button" className="st-icon" aria-label={t('Đóng')} title={t('Đóng (giữ lại các asset đã làm)')} onClick={() => call(() => api().batchClear())}><X size={14} /></button></>}</header>
      <div className="st-set-bar"><i style={{ width: `${ended / b.items.length * 100}%` }} /></div>
      {b.why && <p className="st-hint warn"><CircleAlert size={13} /> {diagnostic(b.why)}</p>}
      {b.verdict && <p className={`st-score ${b.verdict.same ? 'ok' : 'warn'}`}>{b.verdict.same ? <CircleCheck size={14} /> : <CircleAlert size={14} />}<b>{b.verdict.same ? t('Cùng phong cách') : t('Chưa đồng đều')} · {b.verdict.score}/10</b><span>{b.verdict.summary}</span></p>}
      <ol className="rows">{b.items.map((x, i) => <Row key={i} x={x} odd={b.verdict?.odd.find(o => o.i === i)?.problem} running={running} onOpen={() => onOpen(x.asset)} onRetry={() => call(() => api().batchRetry(i))} />)}</ol>
    </section>
  );
}
function Row({ x, odd, running, onOpen, onRetry }: { x: BatchItem; odd?: string; running: boolean; onOpen: () => void; onRetry: () => void }) {
  const text = x.state === 'fail' ? diagnostic(x.error) : x.state === 'run' ? t('AI đang làm') : x.state === 'wait' ? t('Chờ') : [odd, ...x.left.map(diagnostic)].filter(Boolean).join(' ') || (x.pass ? t('Đạt') : t('Chưa đạt'));
  return (
    <li className={x.state}>
      {x.state === 'run' ? <Loader2 size={14} className="spin" /> : x.state === 'fail' ? <CircleAlert size={14} className="warn" /> : x.state === 'done' ? (x.pass ? <Check size={14} className="ok" /> : <CircleAlert size={14} className="warn" />) : <i className="wait" />}
      <b>{x.name}</b><span title={text}>{text}</span>
      {x.score != null && <em>{x.score}/10</em>}
      {x.engine && <em className={x.engine.ok ? '' : 'bad'} title={`Godot: ${diagnostic(x.engine.text)}`}><Gamepad2 size={13} /> {x.engine.ok ? 'OK' : t('Lỗi')}</em>}
      {(x.state === 'done' || x.state === 'fail') && <button type="button" className="st-icon" title={running ? t('Xếp lại vào hàng để làm tiếp') : t('Làm lại')} aria-label={t('Làm lại')} onClick={onRetry}><RotateCcw size={13} /></button>}
      {x.asset && <button type="button" className="st-icon" title={t('Mở')} aria-label={t('Mở')} onClick={onOpen}><ExternalLink size={13} /></button>}
    </li>
  );
}
