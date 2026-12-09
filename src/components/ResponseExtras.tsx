import { useEffect, useState } from 'react';
import { Brain, ChevronRight, CornerDownRight } from 'lucide-react';
import { t } from '../i18n';
import './ResponseExtras.css';

function seconds(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return t('{number} giây', { number: s });
  const minutes = t('{number} phút', { number: Math.floor(s / 60) });
  return s % 60 ? `${minutes} ${t('{number} giây', { number: s % 60 })}` : minutes;
}

/**
 * Tiến trình suy nghĩ của Gemini: các bước Gemini hiển thị lần lượt khi đang suy nghĩ (văn bản thuần, không tin cậy).
 * Đang chạy ⇒ mở sẵn, bước cuối nhấp nháy; xong ⇒ thu gọn thành "Đã suy nghĩ N giây · K bước".
 */
export function ThinkingSteps({ steps, thinkingMs, live }: { steps: string[]; thinkingMs?: number; live: boolean }) {
  const [open, setOpen] = useState(live);
  useEffect(() => { if (!live) setOpen(false); }, [live]);
  if (!steps.length) return null;
  const current = steps[steps.length - 1];
  const head = live
    ? <>{t('Đang suy nghĩ')}<span className="think-current"> · {current}</span></>
    : <>{thinkingMs ? `${t('Đã suy nghĩ')} ${seconds(thinkingMs)}` : t('Đã suy nghĩ xong')}<span className="think-count"> · {steps.length === 1 ? t('1 bước') : t('{count} bước', { count: steps.length })}</span></>;
  return (
    <div className={`think ${live ? 'live' : ''} ${open ? 'open' : ''}`}>
      <button type="button" className="think-head" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <Brain size={14} className="think-ico" />
        <span className="think-title">{head}</span>
        <ChevronRight size={14} className="think-chev" />
      </button>
      {open && (
        <ol className="think-steps">
          {steps.map((s, i) => (
            <li key={i} className={live && i === steps.length - 1 ? 'now' : ''}>{s}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Gợi ý bước tiếp theo Gemini đưa ra cuối câu trả lời; bấm ⇒ gửi thành câu hỏi kế tiếp. */
export function SuggestionChips({ title, items, onPick, disabled }: { title?: string; items: string[]; onPick: (text: string) => void; disabled?: boolean }) {
  if (!items.length) return null;
  return (
    <div className="suggest">
      {title && <p className="suggest-title">{title}</p>}
      <div className="suggest-list">
        {items.map(it => (
          <button key={it} type="button" className="suggest-item" onClick={() => onPick(it)} disabled={disabled} title={t(disabled ? 'Đợi câu trả lời hiện tại xong' : 'Gửi câu này cho Gemini')}>
            <span>{it}</span>
            <CornerDownRight size={14} />
          </button>
        ))}
      </div>
    </div>
  );
}
