import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { BookOpen, Brain, ChevronDown, ChevronUp, ClipboardPaste, FilePen, FileSearch, Flag, GitBranch, Globe, ListChecks, MessageSquare, PenLine, ShieldCheck, TerminalSquare } from 'lucide-react';
import { t } from '../i18n';
import { formatElapsed, toolActivity, type Activity, type ActivityKind, type LiveTool } from '../utils/agentActivity';
import './AgentActivity.css';

const KIND_ICON: Record<ActivityKind, ReactNode> = {
  thinking: <Brain size={15} />,
  writing: <PenLine size={15} />,
  reading: <BookOpen size={15} />,
  editing: <FilePen size={15} />,
  checking: <ShieldCheck size={15} />,
  running: <TerminalSquare size={15} />,
  planning: <ListChecks size={15} />,
  finishing: <Flag size={15} />,
  waiting: <ClipboardPaste size={15} />
};

function chipIcon(tool: string, detail: string) {
  if (tool === 'git_status' || tool === 'git_diff' || tool === 'git_commit') return <GitBranch size={12} />;
  if (tool === 'preview_open' || tool === 'preview_screenshot' || tool === 'preview_logs') return <Globe size={12} />;
  if (tool === 'ask_user') return <MessageSquare size={12} />;
  const kind = toolActivity(tool, detail);
  if (kind === 'reading') return <FileSearch size={12} />;
  if (kind === 'thinking' || kind === 'waiting') return <Brain size={12} />;
  return KIND_ICON[kind];
}

/** Đồng hồ đếm từ lúc `startKey` đổi (mỗi lượt Gemini / mỗi tool). */
function useElapsed(startKey: string): number {
  const [start, setStart] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const s = Date.now(); setStart(s); setNow(s); }, [startKey]);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return Math.max(0, now - start);
}

/**
 * Thẻ "Agent đang làm gì": biểu tượng có animation riêng cho từng hoạt động (suy nghĩ, viết, đọc, sửa, kiểm tra, chạy lệnh…),
 * nhãn ánh chạy, số ký tự + thời gian, các tool Gemini đang soạn và phần xem trực tiếp (children).
 */
export function AgentActivity({ activity, startKey, chars, tools, expanded, onToggleExpanded, manual, onToggleManual, children }: {
  activity: Activity;
  startKey: string;
  chars: number;
  tools: LiveTool[];
  expanded: boolean;
  onToggleExpanded?: () => void;
  manual?: boolean;
  onToggleManual?: () => void;
  children?: ReactNode;
}) {
  const elapsed = useElapsed(startKey);
  const { kind } = activity;
  const meta = [chars > 0 ? t('{n} ký tự', { n: chars.toLocaleString('vi-VN') }) : '', formatElapsed(elapsed)].filter(Boolean).join(' · ');
  return (
    <div className={`aa aa-${kind}`} role="status" aria-live="polite">
      <div className="aa-head">
        <span className="aa-ico" aria-hidden="true">
          {KIND_ICON[kind]}
          {kind === 'reading' && <span className="aa-scan" />}
          {kind === 'checking' && <span className="aa-ring" />}
        </span>
        <span className="aa-text">
          <span className="aa-label">
            <span className="aa-shimmer">{t(activity.label)}</span>
            {kind === 'thinking' && <span className="aa-dots"><i /><i /><i /></span>}
            {(kind === 'writing' || kind === 'editing') && <span className="aa-caret" />}
            {kind === 'running' && <span className="aa-cursor">_</span>}
            <span className="aa-meta">{meta}</span>
          </span>
          {activity.detail && <code className="aa-detail" title={activity.detail}>{activity.detail}</code>}
        </span>
        {onToggleExpanded && (
          <button type="button" className="aa-btn" onClick={onToggleExpanded} aria-expanded={expanded} title={expanded ? t('Thu gọn') : t('Xem trực tiếp')}>
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            <span>{expanded ? t('Thu gọn') : t('Xem trực tiếp')}</span>
          </button>
        )}
        {onToggleManual && (
          <button type="button" className={`aa-btn ${manual ? 'on' : ''}`} onClick={onToggleManual} title={t('Dùng khi tab Gemini bị kẹt không tự gửi/nhận được')}>
            <ClipboardPaste size={12} />
            <span>{manual ? t('Ẩn thủ công') : t('Thủ công')}</span>
          </button>
        )}
      </div>
      <div className="aa-progress" aria-hidden="true"><span /></div>
      {children}
      {tools.length > 0 && (
        <ul className="aa-tools" aria-label={t('Công cụ Gemini đang soạn')}>
          {tools.map((tool, i) => {
            const last = i === tools.length - 1;
            return (
              <li key={i} className={`aa-tool k-${toolActivity(tool.tool, tool.detail)} ${last ? 'is-last' : ''}`} title={tool.detail ? `${tool.tool}: ${tool.detail}` : tool.tool}>
                <span className="aa-tool-ico">{chipIcon(tool.tool, tool.detail)}</span>
                <span className="aa-tool-name">{tool.tool}</span>
                {tool.detail && <span className="aa-tool-detail">{tool.detail}</span>}
                {last && <span className="aa-tool-pulse" aria-hidden="true" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
