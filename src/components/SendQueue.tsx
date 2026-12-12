import { ArrowUp, ListPlus, Play, Trash2, X } from 'lucide-react';
import { t } from '../i18n';
import { setSendMode, type SendMode } from '../utils/sendMode';
import './SendQueue.css';

/** Chọn cách gửi khi đang có việc chạy. */
export function SendModeToggle({ mode, nowHint }: { mode: SendMode; nowHint: string }) {
  return (
    <div className="send-mode" role="group" aria-label={t('Cách gửi khi đang có việc chạy')}>
      <button type="button" aria-pressed={mode === 'now'} onClick={() => setSendMode('now')} title={`${nowHint} ${t('Ctrl+Enter gửi theo cách còn lại.')}`}>
        <ArrowUp size={12} /> <span>{t('Gửi ngay')}</span>
      </button>
      <button type="button" aria-pressed={mode === 'queue'} onClick={() => setSendMode('queue')} title={`${t('Chờ việc hiện tại xong rồi tự gửi.')} ${t('Ctrl+Enter gửi theo cách còn lại.')}`}>
        <ListPlus size={12} /> <span>{t('Xếp hàng')}</span>
      </button>
    </div>
  );
}

interface QueueListProps {
  items: { id: string; text: string }[];
  disabled?: boolean;
  /** Dòng phụ khi hàng đợi không tự chạy (vd. sau lỗi). */
  note?: string;
  onSendNow?: (id: string) => void;
  onRemove?: (id: string) => void;
  onClear?: () => void;
  onRunNext?: () => void;
}
/** Danh sách tin nhắn đang xếp hàng: gửi ngay, bỏ từng mục, xoá hết. */
export function QueueList({ items, disabled, note, onSendNow, onRemove, onClear, onRunNext }: QueueListProps) {
  if (!items.length) return null;
  return (
    <section className="send-queue" aria-label={t('Hàng đợi')}>
      <header>
        <strong>{t('Hàng đợi')} · {items.length}</strong>
        {note && <small>{note}</small>}
        <span className="send-queue-grow" />
        {onRunNext && <button type="button" disabled={disabled} onClick={onRunNext}><Play size={12} /> {t('Chạy tiếp')}</button>}
        {onClear && items.length > 1 && <button type="button" disabled={disabled} onClick={onClear}><Trash2 size={12} /> {t('Xoá hết')}</button>}
      </header>
      <ol>
        {items.map(q => (
          <li key={q.id}>
            <span className="send-queue-text" title={q.text}>{q.text}</span>
            {onSendNow && <button type="button" disabled={disabled} onClick={() => onSendNow(q.id)}><ArrowUp size={12} /> {t('Gửi ngay')}</button>}
            {onRemove && <button type="button" className="icon" disabled={disabled} onClick={() => onRemove(q.id)} aria-label={t('Bỏ khỏi hàng đợi')} title={t('Bỏ khỏi hàng đợi')}><X size={13} /></button>}
          </li>
        ))}
      </ol>
    </section>
  );
}
