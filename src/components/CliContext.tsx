import { useEffect, useRef, useState } from 'react';
import type { CliKind, CliSessionState } from '../types';
import { getUiLanguage, t } from '../i18n';
import './ContextUsage.css';

const RING = 2 * Math.PI * 6;

function fmt(n: number): string {
  const loc = getUiLanguage() === 'en' ? 'en-US' : 'vi-VN';
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString(loc, { maximumFractionDigits: 2 })}M`;
  if (n >= 1000) return `${(n / 1000).toLocaleString(loc, { maximumFractionDigits: n < 10_000 ? 1 : 0 })}K`;
  return n.toLocaleString(loc);
}
function noteFor(kind: CliKind, known: boolean): string {
  if (kind === 'codex') return t('Codex tự nén hội thoại khi gần đầy. Mở hội thoại mới giúp bạn chủ động hơn và tốn ít hạn mức hơn cho mỗi tin.');
  if (known) return t('Hội thoại càng dài, mỗi tin càng tốn hạn mức. Hội thoại mới bắt đầu bằng bản tóm tắt ngắn.');
  return kind === 'agy' ? t('Antigravity CLI không báo giới hạn của model, nên chỉ có số đã dùng.') : t('OpenCode chưa cho biết giới hạn của model này, nên chỉ có số đã dùng.');
}

/** Ngữ cảnh của hội thoại CLI: vòng % (chỉ số token khi CLI không báo giới hạn), bấm để xem và chọn mở hội thoại mới. */
export function CliContext({ context, kind, freshNext, onFreshNext }: {
  context: NonNullable<CliSessionState['context']>;
  kind: CliKind;
  freshNext: boolean;
  onFreshNext?: (on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const { used, window: limit } = context;
  const ratio = limit ? Math.min(1, used / limit) : 0;
  const pct = Math.round(ratio * 100);
  const level = ratio >= 0.85 ? 'high' : ratio >= 0.6 ? 'mid' : 'low';
  const short = limit ? `${pct}%` : fmt(used);
  return (
    <div className="ctx-indicator" ref={ref}>
      <button type="button" className={`ctx-chip ${level}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(o => !o)} title={t('Ngữ cảnh hội thoại CLI: {n}. Bấm để xem chi tiết', { n: limit ? short : t('{n} token', { n: short }) })}>
        {limit && (
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="6" className="ctx-ring-bg" />
            <circle cx="8" cy="8" r="6" className="ctx-ring-fg" strokeDasharray={`${RING * ratio} ${RING}`} transform="rotate(-90 8 8)" />
          </svg>
        )}
        <span>{limit ? short : t('{n} token', { n: short })}</span>
      </button>
      {open && (
        <div className="ctx-popover up" role="dialog" aria-label={t('Ngữ cảnh')}>
          <div className="ctx-panel">
            <div className="ctx-title">{t('Ngữ cảnh')}</div>
            <div className="ctx-head">
              <span className="ctx-used">{limit ? t('{n}% đã dùng', { n: pct }) : t('{n} token đã dùng', { n: fmt(used) })}</span>
              {limit && <span className="ctx-total">{t('{n} token', { n: `${fmt(used)} / ${fmt(limit)}` })}</span>}
            </div>
            {limit && (
              <>
                <div className="ctx-bar" role="img" aria-label={t('{n}% đã dùng', { n: pct })}><span className={`ctx-seg ctx-seg-cli ${level}`} style={{ width: `${ratio * 100}%` }} /></div>
                <div className="ctx-limit"><span>{t('Còn trống')}</span><span className="ctx-mono">{t('{n} token', { n: fmt(Math.max(0, limit - used)) })}</span></div>
              </>
            )}
            <p className="ctx-note">{noteFor(kind, !!limit)}</p>
            {onFreshNext && (
              <div className="ctx-foot">
                <button type="button" className="ctx-rotate" aria-pressed={freshNext} onClick={() => onFreshNext(!freshNext)} title={freshNext ? t('Bấm lần nữa để tiếp tục hội thoại hiện tại') : t('Tin nhắn kế tiếp mở hội thoại mới, kèm yêu cầu đầu tiên, kế hoạch, file đã sửa và nội dung gần nhất')}>
                  {freshNext ? t('Sẽ mở hội thoại mới ở tin sau ✓') : t('Hội thoại mới kèm tóm tắt')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
