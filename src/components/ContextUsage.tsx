import { useEffect, useRef, useState } from 'react';
import type { AgentContext, AgentContextPart } from '../types';
import './ContextUsage.css';

/** Nhãn + màu từng nguồn ngữ cảnh. Thứ tự khớp CONTEXT_PARTS ở desktop/context.cjs. */
export const CONTEXT_PART_INFO: { key: AgentContextPart; label: string; hint: string; color: string }[] = [
  { key: 'system', label: 'Chỉ dẫn hệ thống', hint: 'Quy tắc bắt buộc và cách dùng giao thức gọi công cụ', color: '#6b9bd1' },
  { key: 'toolDefs', label: 'Mô tả công cụ', hint: 'Danh sách công cụ Agent được dùng (đọc/ghi file, lệnh, git…)', color: '#d08a5a' },
  { key: 'tree', label: 'Cây thư mục dự án', hint: 'Cây thư mục rút gọn gửi kèm system prompt', color: '#4fa89a' },
  { key: 'rules', label: 'Quy tắc dự án (.gps)', hint: 'Quy tắc/kỹ năng của dự án đã được bạn duyệt', color: '#a58bd6' },
  { key: 'user', label: 'Tin nhắn của bạn', hint: 'Mục tiêu và các tin nhắn bạn gửi Agent', color: '#c9a46a' },
  { key: 'attachments', label: 'Tệp đính kèm', hint: 'Nội dung tệp văn bản đính kèm (ảnh không tính)', color: '#c47a9b' },
  { key: 'tools', label: 'Kết quả công cụ', hint: 'Nội dung file đã đọc, output lệnh, kết quả tìm kiếm…', color: '#8a9a5b' },
  { key: 'recap', label: 'Bản tóm tắt chuyển chat', hint: 'Sổ tiến độ do ứng dụng ghi khi mở chat Gemini mới', color: '#5f8f9f' },
  { key: 'assistant', label: 'Câu trả lời của Gemini', hint: 'Các câu trả lời Gemini đã gửi trong chat này', color: '#9aa0a6' },
  { key: 'other', label: 'Khác', hint: 'Nhắc định dạng, thông báo của ứng dụng, phần chưa phân loại', color: '#6b6f74' }
];

const CPT_DEFAULT = 3.5;
function fmtTok(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}M`;
  if (n >= 1000) return `${(n / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}K`;
  return Math.round(n).toLocaleString('vi-VN');
}
function fmtPct(r: number): string {
  return `${(r * 100).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

export interface ContextRow { key: string; label: string; hint: string; color: string; chars: number; tokens: number; ratio: number }

/** Tính các dòng hiển thị (token ước lượng, tỉ lệ theo ngân sách). Dòng "Còn trống" luôn có ở cuối. */
export function contextRows(c: AgentContext): { rows: ContextRow[]; free: ContextRow; usedRatio: number } {
  const cpt = c.charsPerToken || CPT_DEFAULT;
  const budget = Math.max(1, c.budgetChars);
  const parts = c.parts || { other: c.chars };
  const rows = CONTEXT_PART_INFO
    .map(info => {
      const chars = Math.max(0, Number(parts[info.key]) || 0);
      return { ...info, chars, tokens: Math.ceil(chars / cpt), ratio: chars / budget };
    })
    .filter(r => r.chars > 0);
  const freeChars = Math.max(0, budget - c.chars);
  const free = { key: 'free', label: 'Còn trống', hint: 'Phần còn lại trước khi Agent tự mở chat Gemini mới', color: 'transparent', chars: freeChars, tokens: Math.ceil(freeChars / cpt), ratio: freeChars / budget };
  return { rows, free, usedRatio: Math.min(1, c.chars / budget) };
}

/** Bảng "Ngữ cảnh": phân bổ ước lượng của cuộc trò chuyện Gemini hiện tại. */
export function ContextUsagePanel({ context: c, canRotate, onRotate }: { context: AgentContext; canRotate: boolean; onRotate: () => void }) {
  const { rows, free, usedRatio } = contextRows(c);
  const cpt = c.charsPerToken || CPT_DEFAULT;
  return (
    <div className="ctx-panel">
      <div className="ctx-title">Ngữ cảnh</div>
      <div className="ctx-head">
        <span className="ctx-used">{Math.round(usedRatio * 100)}% đã dùng</span>
        <span className="ctx-total">~{fmtTok(c.tokens)} / {fmtTok(c.budgetTokens)} token</span>
      </div>
      <div className="ctx-bar" role="img" aria-label={`Đã dùng ${Math.round(usedRatio * 100)}% ngân sách ngữ cảnh`}>
        {rows.map(r => <span key={r.key} className="ctx-seg" style={{ width: `${Math.min(100, r.ratio * 100)}%`, background: r.color }} title={`${r.label}: ~${fmtTok(r.tokens)} token`} />)}
      </div>
      <div className="ctx-limit">
        <span>Tự mở chat mới ở</span>
        <span className="ctx-mono">~{fmtTok(c.budgetTokens)} token</span>
      </div>
      <p className="ctx-note">
        Khi gần chạm ngưỡng, Agent mở chat Gemini mới kèm bản tóm tắt tiến độ. Số liệu là ước lượng (~{cpt.toLocaleString('vi-VN')} ký tự/token): Gemini Web không cho biết số token thật. Đổi ngưỡng ở Cài đặt → Ngân sách ngữ cảnh.
      </p>
      <ul className="ctx-rows">
        {rows.map(r => (
          <li key={r.key} title={r.hint}>
            <span className="ctx-dot" style={{ background: r.color }} />
            <span className="ctx-label">{r.label}</span>
            <span className="ctx-num">{fmtTok(r.tokens)}</span>
            <span className="ctx-pct">{fmtPct(r.ratio)}</span>
          </li>
        ))}
        <li className="ctx-free" title={free.hint}>
          <span className="ctx-dot ctx-dot-free" />
          <span className="ctx-label">{free.label}</span>
          <span className="ctx-num">{fmtTok(free.tokens)}</span>
          <span className="ctx-pct">{fmtPct(free.ratio)}</span>
        </li>
      </ul>
      <div className="ctx-foot">
        <span>
          {c.chatIndex > 0 ? `Chat Gemini #${c.chatIndex} · ${c.turnsInChat} lượt gửi` : 'Chưa gửi gì cho Gemini'}
          {c.rotations > 0 ? ` · đã chuyển chat ${c.rotations} lần` : ''}
        </span>
        <button type="button" className="ctx-rotate" disabled={!canRotate || c.rotateRequested || c.chatIndex === 0} onClick={onRotate} title="Lần gửi kế tiếp sẽ mở chat Gemini mới kèm bản tóm tắt">
          {c.rotateRequested ? 'Sẽ mở chat mới ở lượt sau ✓' : 'Chat mới ở lượt sau'}
        </button>
      </div>
    </div>
  );
}

/** Vòng tròn % nhỏ; bấm để mở bảng Ngữ cảnh (popover). */
export function ContextIndicator({ context, canRotate, onRotate, placement = 'up' }: { context: AgentContext; canRotate: boolean; onRotate: () => void; placement?: 'up' | 'down' }) {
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
  const ratio = Math.min(1, context.budgetChars ? context.chars / context.budgetChars : 0);
  const pct = Math.round(ratio * 100);
  const level = ratio >= 0.85 ? 'high' : ratio >= 0.6 ? 'mid' : 'low';
  const r = 6, circ = 2 * Math.PI * r;
  const title = context.chatIndex > 0
    ? `Ngữ cảnh chat Gemini: ${pct}% ngân sách ước lượng — bấm để xem chi tiết`
    : 'Ngữ cảnh: chưa mở chat Gemini nào cho phiên Agent này — bấm để xem chi tiết';
  return (
    <div className="ctx-indicator" ref={ref}>
      <button type="button" className={`ctx-chip ${level}`} onClick={() => setOpen(o => !o)} aria-expanded={open} title={title}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r={r} className="ctx-ring-bg" />
          <circle cx="8" cy="8" r={r} className="ctx-ring-fg" strokeDasharray={`${circ * ratio} ${circ}`} transform="rotate(-90 8 8)" />
        </svg>
        <span>{pct}%</span>
      </button>
      {open && (
        <div className={`ctx-popover ${placement}`} role="dialog" aria-label="Ngữ cảnh">
          <ContextUsagePanel context={context} canRotate={canRotate} onRotate={onRotate} />
        </div>
      )}
    </div>
  );
}
