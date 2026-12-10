import { useConfirm } from './ConfirmDialog';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { agentHandoffText } from '../utils/sessionMenu';
import type { ReactNode } from 'react';
import {
  Bot, Check, Circle, CircleCheck, ExternalLink, ChevronDown, ChevronRight, ClipboardCopy,
  FilePen, FileSearch, History, GitBranch, Globe, ListChecks, LoaderCircle, MessageSquareWarning,
  Paperclip, ScrollText, Play, RotateCcw, ShieldAlert, ShieldCheck, Square, TerminalSquare, Undo2, X
} from 'lucide-react';
import type { AgentAttachment, AgentPending, AgentPlan, AgentPlanStatus, AgentState, AgentStep, CheckpointInfo, DiffHunkView, PreviousSession, WorktreeDiffResult } from '../types';
import { LiveAgentProse, ProgressiveMarkdown } from './ProgressiveText';
import { t } from '../i18n';
import { RulesPanel } from './RulesPanel';
import { GitPanel } from './GitPanel';
import { TerminalPanel } from './TerminalPanel';
import { PreviewPanel } from './PreviewPanel';
import { ContextUsagePanel, contextRows } from './ContextUsage';
import './AgentPanel.css';

const EMPTY: AgentState = {
  id: null, goal: '', status: 'idle', turn: 0, maxTurns: 25, conversationUrl: null, jobId: null,
  liveText: '', error: '', question: '', plan: null, attachments: [], queue: [], worktree: null, policy: { autoEdits: false },
  context: { chars: 0, tokens: 0, budgetChars: 240000, budgetTokens: 68572, ratio: 0, chatIndex: 0, rotations: 0, turnsInChat: 0, rotateRequested: false },
  steps: [], pending: []
};

const fmt = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(0)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

/** Tách văn xuôi và danh sách tool đang được Gemini stream trực tiếp để hiển thị gọn gàng. */
function summarizeLiveStream(raw: string): { prose: string; tools: string[] } {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const proseLines: string[] = [];
  const tools: string[] = [];
  let inTool = false;
  let fenceLen = 0;
  let fenceChar = '`';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!inTool) {
      const m = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\n`]*)$/.exec(line);
      if (m) {
        const info = m[2].trim();
        const nextNonEmpty = (lines.slice(i + 1, i + 4).find(l => l.trim() !== '') || '').trim();
        if (/^gps-tool\b/i.test(info) || /^tool:\s*[a-z][a-z0-9_]*\s*$/i.test(nextNonEmpty)) {
          inTool = true;
          fenceChar = m[1][0];
          fenceLen = m[1].length;
          const toolMatch = /^tool:\s*([a-z][a-z0-9_]*)/i.exec(nextNonEmpty);
          const pathLine = lines.slice(i + 1, i + 6).find(l => /^(?:path|command|pattern|query):\s*/i.test(l.trim()));
          const detail = pathLine ? pathLine.trim().replace(/^[a-z_]+:\s*/i, '').slice(0, 60) : '';
          tools.push(`${toolMatch ? toolMatch[1] : 'gps-tool'}${detail ? ` (${detail})` : ''}`);
          continue;
        }
      }
      proseLines.push(line);
    } else {
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}[ \\t]*$`);
      if (closeRe.test(line)) {
        inTool = false;
      }
    }
  }
  return { prose: proseLines.join('\n').trim(), tools };
}

/** Ước lượng ngữ cảnh đã dùng trong cuộc trò chuyện Gemini hiện tại (không phải số token thật). Bấm để xem phân bổ. */
function ContextMeterBar({ context: c, canRotate, onRotate }: { context: AgentState['context']; canRotate: boolean; onRotate: () => void }) {
  const [open, setOpen] = useState(false);
  const { rows, usedRatio } = contextRows(c);
  const pct = Math.round(usedRatio * 100);
  return (
    <div className="agent-context">
      <button type="button" className="agent-context-toggle" onClick={() => setOpen(o => !o)} aria-expanded={open} title="Xem phân bổ ngữ cảnh của chat Gemini hiện tại">
        <span className="agent-context-line">
          <span>Ngữ cảnh chat #{c.chatIndex}: ~{fmt(c.tokens)} token · {pct}% ngân sách</span>
          {c.rotations > 0 && <span className="agent-context-rot">đã chuyển chat {c.rotations} lần</span>}
          {c.rotateRequested && <span className="agent-context-rot">mở chat mới ở lượt sau</span>}
          <span className="agent-context-more">{open ? 'Thu gọn' : 'Chi tiết'}</span>
        </span>
        <span className="agent-context-bar ctx-bar">
          {rows.map(r => <span key={r.key} className="ctx-seg" style={{ width: `${Math.min(100, r.ratio * 100)}%`, background: r.color }} />)}
        </span>
      </button>
      {open && <div className="agent-context-detail"><ContextUsagePanel context={c} canRotate={canRotate} onRotate={onRotate} /></div>}
    </div>
  );
}

const PLAN_STATUS_LABEL: Record<AgentPlanStatus, string> = { pending: 'chưa làm', in_progress: 'đang làm', done: 'xong' };

/**
 * Checklist kế hoạch do model lập (tool `plan`) — chỉ để xem, không có nút nào thực thi gì.
 * Văn bản mục do model viết (không tin cậy) nên chỉ render bằng text thuần của React (không markdown/HTML).
 */
function PlanChecklist({ plan }: { plan: AgentPlan }) {
  const [open, setOpen] = useState(true);
  const total = plan.items.length;
  const done = plan.items.filter(i => i.status === 'done').length;
  return (
    <div className="agent-plan" role="region" aria-label="Kế hoạch của agent">
      <button className="agent-plan-head" onClick={() => setOpen(o => !o)} aria-expanded={open} title="Kế hoạch do Gemini lập; chỉ để hiển thị, không tự thực thi gì">
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <ListChecks size={14} />
        <strong>Kế hoạch</strong>
        <span className="agent-plan-count">{done}/{total} xong</span>
        <span className="agent-plan-bar" aria-hidden="true"><span className="agent-plan-fill" style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} /></span>
      </button>
      {open && (
        <ul className="agent-plan-list">
          {plan.items.map((item, i) => (
            <li key={i} className={`agent-plan-item ${item.status}`}>
              <span className="agent-plan-icon" role="img" aria-label={PLAN_STATUS_LABEL[item.status]} title={PLAN_STATUS_LABEL[item.status]}>
                {item.status === 'done' ? <CircleCheck size={14} /> : item.status === 'in_progress' ? <LoaderCircle size={14} className="agent-spin" /> : <Circle size={14} />}
              </span>
              <span className="agent-plan-text">{item.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const ATTACH_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,.txt,.md,.log,.json,.csv,.ts,.tsx,.js,.jsx,.py,.go,.rs,.java,.css,.html,.yml,.yaml,.toml,.xml,.sh,.sql';
const ATTACH_MAX_BYTES = 4 * 1024 * 1024;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp.'));
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.readAsDataURL(file);
  });
}
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Nút đính kèm + danh sách tệp chờ gửi. Ảnh đi qua extension; tệp văn bản được nhúng thẳng vào prompt. */
function AttachBar({ items, disabled, onPick, onRemove }: { items: AgentAttachment[]; disabled: boolean; onPick: (files: File[]) => void; onRemove: (id: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="agent-attach">
      <button type="button" className="agent-link agent-attach-btn" disabled={disabled} onClick={() => input.current?.click()} title="Đính kèm ảnh chụp lỗi hoặc tệp văn bản (log...). Có thể dán ảnh bằng Ctrl+V vào ô nhập.">
        <Paperclip size={12} /> Đính kèm
      </button>
      <input ref={input} type="file" hidden multiple accept={ATTACH_ACCEPT} onChange={e => { const f = Array.from(e.target.files || []); e.target.value = ''; if (f.length) onPick(f); }} />
      {items.map(a => (
        <span key={a.id} className={`agent-chip ${a.kind}`} title={`${a.name} · ${a.kind === 'image' ? 'ảnh gửi qua extension' : 'văn bản nhúng vào prompt'}`}>
          <span className="agent-chip-name">{a.name}</span>
          <span className="agent-chip-meta">{a.kind === 'image' ? 'ảnh' : 'văn bản'} · {kb(a.size)}</span>
          <button type="button" aria-label={`Bỏ đính kèm ${a.name}`} onClick={() => onRemove(a.id)}><X size={11} /></button>
        </span>
      ))}
    </div>
  );
}

type DockTab = 'changes' | 'git' | 'terminal' | 'preview' | 'rules';
const DOCK_TABS: { id: DockTab; label: string; title: string; icon: ReactNode }[] = [
  { id: 'changes', label: 'Thay đổi', title: 'Lịch sử thay đổi & hoàn tác', icon: <History size={13} /> },
  { id: 'git', label: 'Git', title: 'Trạng thái git, diff và commit có xác nhận', icon: <GitBranch size={13} /> },
  { id: 'terminal', label: 'Terminal', title: 'Tiến trình nền, log trực tiếp', icon: <TerminalSquare size={13} /> },
  { id: 'preview', label: 'Xem trước', title: 'Xem trước web localhost + chụp màn hình', icon: <Globe size={13} /> },
  { id: 'rules', label: 'Quy tắc', title: 'Quy tắc & kỹ năng của project', icon: <ScrollText size={13} /> }
];

const STATUS_LABEL: Record<AgentState['status'], string> = {
  idle: 'Sẵn sàng',
  running: 'Đang làm việc',
  waiting_approval: 'Chờ bạn duyệt',
  waiting_user: 'Chờ bạn trả lời',
  done: 'Hoàn thành',
  error: 'Gặp lỗi',
  cancelled: 'Đã dừng'
};

function toolIcon(tool?: string) {
  if (tool === 'run_command' || tool === 'process_start' || tool === 'process_send') return <TerminalSquare size={14} />;
  if (tool === 'git_commit' || tool === 'git_status' || tool === 'git_diff') return <GitBranch size={14} />;
  if (tool === 'preview_open' || tool === 'preview_screenshot') return <Globe size={14} />;
  if (tool === 'write_file' || tool === 'edit_file') return <FilePen size={14} />;
  return <FileSearch size={14} />;
}
function errText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');
}


type DiffMode = 'unified' | 'split';
const EDITOR_CHOICES: { id: string; label: string }[] = [
  { id: 'vscode', label: 'VS Code' }, { id: 'cursor', label: 'Cursor' }, { id: 'windsurf', label: 'Windsurf' },
  { id: 'vscode-insiders', label: 'VS Code Insiders' }, { id: 'vscodium', label: 'VSCodium' }, { id: 'default', label: 'Ứng dụng mặc định' }
];
interface DiffPrefs {
  mode: DiffMode;
  editor: string;
  open: (rel: string, line?: number) => void;
  previewInStudio?: (rel: string, line?: number) => void;
}
const DiffPrefsContext = createContext<DiffPrefs>({ mode: 'unified', editor: 'vscode', open: () => undefined });

function readPref(key: string, fallback: string): string {
  try { return window.localStorage.getItem(key) || fallback; } catch { return fallback; }
}
function writePref(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* bỏ qua: chỉ là tiện ích */ }
}

/** Diff cạnh nhau: cột trái = bản hiện tại, cột phải = bản sau khi sửa; có số dòng. */
function SideBySide({ view }: { view: DiffHunkView[] }) {
  return (
    <div className="agent-sbs">
      {view.map((h, hi) => (
        <div key={hi} className="agent-sbs-hunk">
          <div className="agent-sbs-header">{h.header}</div>
          <table>
            <tbody>
              {h.rows.map((r, ri) => (
                <tr key={ri} className={r.k}>
                  <td className="ln">{r.l ? r.l.n : ''}</td>
                  <td className={`cell left ${r.l ? (r.k === 'ctx' ? '' : 'del') : 'empty'}`}><pre>{r.l ? r.l.s || ' ' : ''}</pre></td>
                  <td className="ln">{r.r ? r.r.n : ''}</td>
                  <td className={`cell right ${r.r ? (r.k === 'ctx' ? '' : 'add') : 'empty'}`}><pre>{r.r ? r.r.s || ' ' : ''}</pre></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

function OpenInEditorButton({ rel, line }: { rel: string; line?: number }) {
  const prefs = useContext(DiffPrefsContext);
  if (!rel) return null;
  return (
    <div className="agent-editor-links">
      {prefs.previewInStudio && (
        <button className="agent-link" title={`Xem ${rel} tại dòng ${line || 1} ngay trong Amee`} onClick={() => prefs.previewInStudio?.(rel, line)}>
          Xem trong Amee (dòng {line || 1})
        </button>
      )}
      <button className="agent-link" title={`Mở ${rel} trong editor ngoài tại dòng ${line || 1} (bản hiện tại trên đĩa)`} onClick={() => prefs.open(rel, line)}>
        <ExternalLink size={11} /> Mở editor dòng {line || 1}
      </button>
    </div>
  );
}

function DiffView({ diff, view }: { diff: string; view?: DiffHunkView[] }) {
  const prefs = useContext(DiffPrefsContext);
  if (!diff) return null;
  if (prefs.mode === 'split' && view && view.length) return <SideBySide view={view} />;
  return (
    <pre className="agent-diff">
      {diff.split('\n').map((line, i) => {
        let cls = '';
        if (line.startsWith('+++') || line.startsWith('---')) cls = 'meta';
        else if (line.startsWith('@@')) cls = 'hunk';
        else if (line.startsWith('+')) cls = 'add';
        else if (line.startsWith('-')) cls = 'del';
        return <span key={i} className={`agent-diff-line ${cls}`}>{line || ' '}{'\n'}</span>;
      })}
    </pre>
  );
}

function ApprovalCard({ item, busy, onDecide }: {
  item: AgentPending;
  busy: boolean;
  onDecide: (id: string, decision: 'approve' | 'reject' | 'approve_all_edits' | 'approve_group', reason?: string) => void;
}) {
  const isExec = item.kind === 'exec';
  const [tab, setTab] = useState<'one' | 'group'>(item.group ? 'group' : 'one');
  const [showReason, setShowReason] = useState(false);
  const [reason, setReason] = useState('');
  const group = item.group || null;
  const showGroup = !!group && tab === 'group';
  return (
    <div className={`agent-approval ${isExec ? 'exec' : 'edit'}`}>
      <div className="agent-approval-head">
        {isExec ? <ShieldAlert size={15} /> : <FilePen size={15} />}
        <strong>
          {isExec
            ? (item.tool === 'git_commit' ? 'Tạo Git Commit'
              : item.tool === 'preview_open' ? 'Mở Xem trước Web'
              : item.tool === 'preview_screenshot' ? 'Chụp màn hình Xem trước'
              : item.tool === 'process_start' ? 'Chạy tiến trình nền'
              : item.tool === 'process_send' ? 'Gửi input tiến trình'
              : 'Chạy lệnh')
            : item.tool === 'write_file' ? 'Ghi file' : 'Sửa file'}
        </strong>
        {item.source === 'vibe' && <span className="agent-badge">đề xuất ngoài</span>}
      </div>
      <code className="agent-approval-target" title={item.label}>{isExec && item.tool === 'run_command' ? '$ ' : ''}{item.label}</code>
      {item.summary && <div className="agent-approval-summary">{showGroup && group ? group.summary : item.summary}</div>}
      {group && (
        <div className="agent-tabs" role="tablist">
          <button className={tab === 'group' ? 'on' : ''} role="tab" aria-selected={tab === 'group'} onClick={() => setTab('group')}>Tổng hợp {group.count} thao tác</button>
          <button className={tab === 'one' ? 'on' : ''} role="tab" aria-selected={tab === 'one'} onClick={() => setTab('one')}>Chỉ thao tác này</button>
        </div>
      )}
      {!isExec && <DiffView diff={showGroup && group ? group.diff : item.diff} view={showGroup && group ? group.view : item.view} />}
      {!isExec && <div className="agent-approval-tools"><OpenInEditorButton rel={item.label} line={showGroup && group ? group.line : item.line} /></div>}
      {isExec && <div className="agent-warn">Thao tác thực thi cục bộ trong thư mục dự án. Chỉ duyệt nếu bạn hiểu rõ nội dung trên.</div>}

      {showReason && item.source === 'agent' && (
        <div className="agent-reject-reason">
          <input
            type="text"
            value={reason}
            onChange={e => setReason(e.target.value)}
            placeholder="Lý do từ chối hoặc hướng dẫn khác cho Agent (tuỳ chọn, Enter để gửi)…"
            maxLength={240}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onDecide(item.id, 'reject', reason.trim());
              }
              if (e.key === 'Escape') setShowReason(false);
            }}
            autoFocus
          />
        </div>
      )}

      <div className="agent-approval-actions">
        <button className="agent-btn primary" disabled={busy} onClick={() => onDecide(item.id, 'approve')}><Check size={14} /> Duyệt{group ? ' thao tác này' : ''}</button>
        {group && item.source === 'agent' && (
          <button className="agent-btn primary" disabled={busy} title="Áp dụng tuần tự cả nhóm thao tác sửa cùng file đã xem ở tab Tổng hợp. Mỗi thao tác vẫn có checkpoint riêng để hoàn tác; lệnh terminal vẫn luôn hỏi." onClick={() => onDecide(item.id, 'approve_group')}><Check size={14} /> Duyệt cả {group.count}</button>
        )}
        <button className="agent-btn" disabled={busy} onClick={() => onDecide(item.id, 'reject', reason.trim())}><X size={14} /> Từ chối</button>
        {item.source === 'agent' && !showReason && (
          <button className="agent-btn ghost small" disabled={busy} title="Kèm lý do để Agent điều chỉnh hướng làm" onClick={() => setShowReason(true)}>
            <MessageSquareWarning size={13} /> Lý do…
          </button>
        )}
        {!isExec && item.source === 'agent' && (
          <button className="agent-btn ghost" disabled={busy} title="Các lần sửa file sau sẽ tự áp dụng. Lệnh terminal vẫn luôn hỏi." onClick={() => onDecide(item.id, 'approve_all_edits')}>
            Duyệt &amp; tự duyệt sửa file
          </button>
        )}
      </div>
    </div>
  );
}

const FILE_TOOLS = new Set(['write_file', 'edit_file', 'delete_file']);
/** File đã tạo/sửa/xoá thành công kể từ tin nhắn gần nhất của người dùng trước bước `idx` (cho tin nhắn hoàn thành). */
export function changedFilesBefore(steps: AgentStep[], idx: number): string[] {
  const out: string[] = [];
  for (let i = idx - 1; i >= 0; i--) {
    const s = steps[i];
    if (s.type === 'user') break;
    if (s.type === 'tool' && s.status === 'done' && s.tool && FILE_TOOLS.has(s.tool) && s.label && !out.includes(s.label)) out.unshift(s.label);
  }
  return out;
}

/** Tool `finish` hiển thị như tin nhắn hoàn thành trong chat (kiểu Claude/Codex), không phải thẻ tool thu gọn. */
function FinishMessage({ step, changed, onOpenFile, fresh }: { step: AgentStep; changed: string[]; onOpenFile?: (rel: string, line?: number) => void; fresh: boolean }) {
  const summary = (step.output || step.text || '').trim();
  return (
    <div className="agent-step assistant agent-finish" role="status">
      <div className="agent-finish-head"><CircleCheck size={15} /> <strong>Đã hoàn thành</strong></div>
      <ProgressiveMarkdown animate={fresh} revealFrom="" content={summary && summary !== 'Hoàn thành.' ? summary : 'Agent đã hoàn thành nhiệm vụ.'} onOpenFile={p => onOpenFile?.(p)} />
      {changed.length > 0 && (
        <div className="agent-finish-files">
          <span>Đã thay đổi {changed.length} file:</span>
          {changed.map(f => <button key={f} type="button" className="agent-finish-file" title={`Mở ${f}`} onClick={() => onOpenFile?.(f)}>{f}</button>)}
        </div>
      )}
    </div>
  );
}

function StepRow({ step, onOpenFile, changed, fresh, preview }: { step: AgentStep; onOpenFile?: (rel: string, line?: number) => void; changed?: string[]; fresh: boolean; preview: string }) {
  const [open, setOpen] = useState(false);
  if (step.type === 'tool' && step.tool === 'finish' && step.status === 'done') return <FinishMessage step={step} changed={changed || []} onOpenFile={onOpenFile} fresh={fresh} />;
  if (step.type === 'assistant') {
    return <div className="agent-step assistant"><ProgressiveMarkdown animate={fresh} revealFrom={preview} content={step.text || ''} onOpenFile={p => onOpenFile?.(p)} /></div>;
  }
  if (step.type === 'user') return <div className="agent-step user">{step.text}</div>;
  if (step.type === 'info') return <div className="agent-step info">{step.text}</div>;
  if (step.type === 'error') return <div className="agent-step error">{step.text}</div>;
  const hasDetail = !!(step.diff || step.output || step.text);
  const status = step.status || 'running';
  return (
    <div className={`agent-step tool ${status}`}>
      <button className="agent-step-head" onClick={() => hasDetail && setOpen(o => !o)} aria-expanded={open}>
        {hasDetail ? (open ? <ChevronDown size={13} /> : <ChevronRight size={13} />) : <span className="agent-chevron-pad" />}
        {toolIcon(step.tool)}
        <span className="agent-step-tool">{step.tool}</span>
        <span className="agent-step-label" title={step.label}>{step.label}</span>
        <span className={`agent-step-status ${status}`}>
          {status === 'running' && <LoaderCircle size={12} className="agent-spin" />}
          {status === 'done' && 'xong'}
          {status === 'failed' && 'thất bại'}
          {status === 'error' && 'lỗi'}
          {status === 'rejected' && 'từ chối'}
          {status === 'waiting_approval' && 'chờ duyệt'}
          {status === 'expired' && 'hết hạn'}
          {status === 'interrupted' && 'bị gián đoạn'}
        </span>
      </button>
      {step.summary && <div className="agent-step-summary">{step.summary}</div>}
      {open && (
        <div className="agent-step-detail">
          {step.diff && <DiffView diff={step.diff} view={step.view} />}
          {step.diff && (step.tool === 'edit_file' || step.tool === 'write_file') && <div className="agent-approval-tools"><OpenInEditorButton rel={step.label || ''} line={step.line} /></div>}
          {step.output && <pre className="agent-output">{step.output}</pre>}
          {step.text && !step.output && <pre className="agent-output">{step.text}</pre>}
        </div>
      )}
    </div>
  );
}

/**
 * layout:
 *  - 'full' (mặc định): bảng Agent đầy đủ (trạng thái, luồng bước, khung nhập riêng, dock công cụ).
 *  - 'transcript': chỉ luồng bước + thẻ duyệt, hiển thị trong khung chat giữa (khung nhập chung của Amee điều khiển Agent).
 *  - 'tools': chỉ tuỳ chọn diff + dock công cụ (Thay đổi/Git/Terminal/Xem trước/Quy tắc) cho khung bên phải.
 */
function PinnedRequirements({ value, busy, onSave }: { value: string; busy: boolean; onSave: (text: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);
  return (
    <details className="agent-requirements">
      <summary>Yêu cầu xuyên suốt{value ? ' · đã ghim' : ''}</summary>
      <div className="agent-rules-body">
        <textarea aria-label="Yêu cầu xuyên suốt" rows={3} maxLength={12000} value={draft}
          placeholder="Ví dụ: giữ API v1 tương thích với ứng dụng Android."
          onChange={e => setDraft(e.target.value)} />
        <div className="agent-row">
          <button className="agent-btn" disabled={busy || draft.trim() === value} onClick={() => onSave(draft)}>Lưu yêu cầu</button>
          {value && <button className="agent-btn ghost" disabled={busy} onClick={() => onSave('')}>Bỏ ghim tất cả</button>}
        </div>
      </div>
    </details>
  );
}

export function AgentPanel({ sessionId = 'main', connected, workspaceOpen, onToast, onFilesChanged, onOpenFileInStudio, onReviewCheckpoints, onDelegateToCli, layout = 'full', hidePlan = false, dockRequest }: {
  layout?: 'full' | 'transcript' | 'tools';
  /** Ẩn checklist kế hoạch (transcript) khi tab Agent bên phải đang hiện nó. */
  hidePlan?: boolean;
  dockRequest?: { tab: DockTab; revision: number } | null;
  sessionId?: string;
  connected: boolean;
  workspaceOpen: boolean;
  onToast: (message: string) => void;
  onFilesChanged?: () => void;
  onOpenFileInStudio?: (rel: string, line?: number) => void;
  onReviewCheckpoints?: () => void;
  onDelegateToCli?: (prompt: string) => void;
}) {
  const confirm = useConfirm();
  function confirmCheckpointOverwrite(err: unknown): Promise<boolean> {
    const message = errText(err);
    if (!message.startsWith('Xung đột file:')) throw err;
    return confirm('Ghi đè thay đổi', message, true);
  }
  const api = useMemo(() => window.studio.agentFor(sessionId), [sessionId]);
  const [state, setState] = useState<AgentState>(EMPTY);
  const [wtDiff, setWtDiff] = useState<WorktreeDiffResult | null>(null);
  const [goal, setGoal] = useState('');
  const [reply, setReply] = useState('');
  const [manual, setManual] = useState('');
  const [forceManual, setForceManual] = useState(false);
  const [showLiveStream, setShowLiveStream] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previous, setPrevious] = useState<PreviousSession | null>(null);
  const [diffMode, setDiffMode] = useState<DiffMode>(() => (readPref('gps.diffMode', 'unified') === 'split' ? 'split' : 'unified'));
  const [editor, setEditor] = useState<string>(() => { const v = readPref('gps.editor', 'vscode'); return EDITOR_CHOICES.some(e => e.id === v) ? v : 'vscode'; });
  const [checkpoints, setCheckpoints] = useState<CheckpointInfo[]>([]);
  const [runningProcs, setRunningProcs] = useState(0);
  const [dock, setDock] = useState<DockTab | null>(null);
  useEffect(() => { if (dockRequest) setDock(dockRequest.tab); }, [dockRequest]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastStepCount = useRef(0);
  const [openedAt] = useState(Date.now);
  // Carry the visible prefix from the temporary preview into the committed assistant step.
  const lastPreview = useRef({ jobId: state.jobId, text: '' });
  const rememberPreview = useCallback((text: string) => { lastPreview.current = { jobId: state.jobId, text }; }, [state.jobId]);
  const previewPrefix = lastPreview.current.jobId === state.jobId ? lastPreview.current.text : '';

  useEffect(() => {
    let alive = true;
    api.state().then(s => { if (alive) setState(s); }).catch(() => {});
    const off = api.onState(s => { if (alive) setState(s); });
    return () => { alive = false; off(); };
  }, [api]);

  // Theo dõi số tiến trình nền đang chạy để hiển thị badge trên thanh Dock
  useEffect(() => {
    let alive = true;
    window.studio.terminal.list().then(l => { if (alive) setRunningProcs(l.filter(p => p.status === 'running').length); }).catch(() => {});
    const off = window.studio.terminal.onUpdate(l => { if (alive) setRunningProcs(l.filter(p => p.status === 'running').length); });
    return () => { alive = false; off(); };
  }, []);

  // Phiên đã lưu của project hiện tại (nếu có) — hiện thẻ "Tiếp tục phiên trước" khi chưa có phiên nào đang chạy.
  useEffect(() => {
    let alive = true;
    if (!workspaceOpen || state.id) { setPrevious(null); return () => { alive = false; }; }
    api.previous().then(p => { if (alive) setPrevious(p); }).catch(() => { if (alive) setPrevious(null); });
    return () => { alive = false; };
  }, [api, workspaceOpen, state.id]);

  const openInEditor = useCallback((rel: string, line?: number) => {
    api.openInEditor(rel, line || 1, editor).then(r => {
      if (r.opened === 'none') onToast(`Không mở được file${r.error ? ': ' + r.error : ''}.`);
      else if (r.fallback) onToast('Không mở được bằng editor đã chọn (chưa cài hoặc chưa đăng ký) → đã mở bằng ứng dụng mặc định, không tới đúng dòng.');
    }).catch(err => onToast(errText(err)));
  }, [api, editor, onToast]);

  const prefs = useMemo<DiffPrefs>(
    () => ({ mode: diffMode, editor, open: openInEditor, previewInStudio: onOpenFileInStudio }),
    [diffMode, editor, openInEditor, onOpenFileInStudio]
  );

  const refreshCheckpoints = useCallback(() => {
    if (!workspaceOpen) { setCheckpoints([]); return; }
    api.checkpoints().then(setCheckpoints).catch(() => {});
  }, [api, workspaceOpen]);

  useEffect(() => {
    refreshCheckpoints();
  }, [refreshCheckpoints]);

  useEffect(() => {
    if (state.steps.length !== lastStepCount.current) {
      lastStepCount.current = state.steps.length;
      refreshCheckpoints();
      if (layout === 'full') bottomRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [state.steps.length, refreshCheckpoints, layout]);

  useEffect(() => {
    if (state.status !== 'running') setForceManual(false);
  }, [state.status, state.jobId]);

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try { await fn(); } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  }, []);

  const start = () => run(async () => { await api.start(goal); setGoal(''); });
  const send = () => run(async () => { await api.reply(reply); setReply(''); });
  const resetSession = () => run(async () => {
    const fresh = await api.reset();
    setState(fresh);
    setGoal('');
    setReply('');
    setError('');
  });
  const addFiles = (files: File[]) => run(async () => {
    for (const f of files) {
      if (f.size > ATTACH_MAX_BYTES) throw new Error(`${f.name}: tệp quá lớn (tối đa ${ATTACH_MAX_BYTES / 1024 / 1024} MB).`);
      await api.attach(f.name || 'anh-dan.png', await fileToBase64(f));
    }
  });
  const removeAttachment = (id: string) => run(async () => { await api.detach(id); });
  const onPasteFiles = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData.files || []);
    if (files.length) { e.preventDefault(); void addFiles(files); }
  };
  const decide = (id: string, decision: 'approve' | 'reject' | 'approve_all_edits' | 'approve_group', reason?: string) =>
    run(async () => {
      await api.approve(id, decision, reason);
      if (decision !== 'reject') {
        refreshCheckpoints();
        onFilesChanged?.();
      }
    });
  const copyPrompt = () => run(async () => {
    if (!state.jobId) return;
    const prompt = await api.jobPrompt(state.jobId);
    if (!prompt) throw new Error('Không còn prompt cho lượt này.');
    await window.studio.copy(prompt);
    onToast('Đã sao chép prompt. Dán vào gemini.google.com, rồi dán câu trả lời vào ô bên dưới.');
  });
  const pasteManualClipboard = () => run(async () => {
    const clip = await window.studio.readClipboard();
    if (!clip || !clip.trim()) throw new Error('Bộ nhớ tạm đang trống.');
    setManual(clip.trim());
    onToast('Đã dán nội dung từ Clipboard.');
  });
  const importManual = () => run(async () => {
    if (!state.jobId) return;
    await window.studio.importReply(state.jobId, manual);
    setManual('');
    setForceManual(false);
  });
  const undo = (cp: CheckpointInfo) => run(async () => {
    try {
      await api.undo(cp.id);
    } catch (err) {
      if (!await confirmCheckpointOverwrite(err)) return;
      await api.undo(cp.id, true);
    }
    refreshCheckpoints();
    onFilesChanged?.();
    onToast(`Đã hoàn tác ${cp.path}`);
  });
  const redo = (cp: CheckpointInfo) => run(async () => {
    if (!api.redo) return;
    try {
      await api.redo(cp.id);
    } catch (err) {
      if (!await confirmCheckpointOverwrite(err)) return;
      await api.redo(cp.id, true);
    }
    refreshCheckpoints();
    onFilesChanged?.();
    onToast(`Đã làm lại ${cp.path}`);
  });
  const undoMilestone = (milestoneId: string, label: string) => run(async () => {
    if (!api.undoMilestone) return;
    try {
      const res = await api.undoMilestone(milestoneId);
      refreshCheckpoints();
      onFilesChanged?.();
      onToast(`Đã hoàn tác cả mốc "${label || res.milestoneId}" (${res.count} thay đổi).`);
    } catch (err) {
      if (!await confirmCheckpointOverwrite(err)) return;
      const res = await api.undoMilestone(milestoneId, true);
      refreshCheckpoints();
      onFilesChanged?.();
      onToast(`Đã hoàn tác cả mốc "${label || res.milestoneId}" (${res.count} thay đổi).`);
    }
  });
  const redoMilestone = (milestoneId: string, label: string) => run(async () => {
    if (!api.redoMilestone) return;
    try {
      const res = await api.redoMilestone(milestoneId);
      refreshCheckpoints();
      onFilesChanged?.();
      onToast(`Đã làm lại mốc "${label || res.milestoneId}" (${res.count} thay đổi).`);
    } catch (err) {
      if (!await confirmCheckpointOverwrite(err)) return;
      const res = await api.redoMilestone(milestoneId, true);
      refreshCheckpoints();
      onFilesChanged?.();
      onToast(`Đã làm lại mốc "${label || res.milestoneId}" (${res.count} thay đổi).`);
    }
  });
  const buildCliHandoff = useCallback(() => agentHandoffText(state), [state]);

  const milestones = useMemo(() => {
    const map = new Map<string, { id: string; label: string; active: number; undone: number; at: number }>();
    for (const cp of checkpoints) {
      if (!cp.milestoneId) continue;
      const cur = map.get(cp.milestoneId) || { id: cp.milestoneId, label: cp.milestoneLabel || cp.milestoneId, active: 0, undone: 0, at: cp.at };
      if (cp.undone) cur.undone++; else cur.active++;
      if (cp.at > cur.at) cur.at = cp.at;
      map.set(cp.milestoneId, cur);
    }
    return [...map.values()].sort((a, b) => b.at - a.at).slice(0, 8);
  }, [checkpoints]);

  const { status } = state;
  const working = status === 'running' || status === 'waiting_approval';
  const hasRun = !!state.id;
  const canStart = !hasRun && !working;
  const awaitingReply = hasRun && (status === 'waiting_user' || status === 'done' || status === 'cancelled' || status === 'error');
  const stepList = useMemo(() => state.steps, [state.steps]);
  const waitingForGemini = status === 'running' && !!state.jobId;
  const liveSummary = useMemo(() => (state.liveText ? summarizeLiveStream(state.liveText) : null), [state.liveText]);
  const activeCheckpointCount = useMemo(() => checkpoints.filter(c => !c.undone).length, [checkpoints]);

  if (!workspaceOpen) {
    return <div className="agent-pane agent-empty"><Bot size={28} /><p>Hãy mở một thư mục dự án để dùng Agent.</p></div>;
  }

  const isTranscript = layout === 'transcript';
  const isTools = layout === 'tools';

  const prefsBar = (
    <div className="agent-prefs">
      <span className="agent-prefs-label">Diff</span>
      <div className="agent-seg" role="group" aria-label="Kiểu hiển thị diff">
        <button className={diffMode === 'unified' ? 'on' : ''} onClick={() => { setDiffMode('unified'); writePref('gps.diffMode', 'unified'); }} title="Diff gộp (unified)">Gộp</button>
        <button className={diffMode === 'split' ? 'on' : ''} onClick={() => { setDiffMode('split'); writePref('gps.diffMode', 'split'); }} title="Diff cạnh nhau: trái = hiện tại, phải = sau khi sửa">Cạnh nhau</button>
      </div>
      <span className="agent-prefs-label">Mở bằng</span>
      <select className="agent-select" value={editor} onChange={e => { setEditor(e.target.value); writePref('gps.editor', e.target.value); }} title="Editor dùng cho nút 'Mở editor dòng N'" aria-label="Editor">
        {EDITOR_CHOICES.map(e => <option key={e.id} value={e.id}>{e.label}</option>)}
      </select>
    </div>
  );

  if (isTools) {
    return (
      <DiffPrefsContext.Provider value={prefs}>
      <div className="agent-pane agent-pane-tools">
        <div className="agent-top">
          <div className="agent-top-main">
            <div className={`agent-status ${status}`}>
              {working && <LoaderCircle size={13} className="agent-spin" />}
              <span>{STATUS_LABEL[status]}</span>
              {hasRun && status !== 'idle' && <span className="agent-turn">lượt {state.turn}/{state.maxTurns}</span>}
            </div>
          </div>
          {prefsBar}
        </div>
        <div className="agent-plan-dock">
          {hasRun && state.plan && state.plan.items.length > 0
            ? <PlanChecklist plan={state.plan} />
            : <div className="agent-plan-empty"><ListChecks size={14} /> Kế hoạch của Agent sẽ hiện ở đây khi Gemini lập kế hoạch.</div>}
        </div>
        {renderDock(true)}
      </div>
      </DiffPrefsContext.Provider>
    );
  }

  return (
    <DiffPrefsContext.Provider value={prefs}>
    <div className={`agent-pane ${isTranscript ? 'agent-pane-transcript' : ''}`}>
      {!isTranscript && <div className="agent-top">
        <div className="agent-top-main">
          <div className={`agent-status ${status}`}>
            {working && <LoaderCircle size={13} className="agent-spin" />}
            <span>{STATUS_LABEL[status]}</span>
            {hasRun && status !== 'idle' && <span className="agent-turn">lượt {state.turn}/{state.maxTurns}</span>}
          </div>
          <label className="agent-toggle" title="Khi bật, các lần sửa/tạo file tự áp dụng (vẫn hoàn tác được). Chạy lệnh terminal LUÔN cần bạn duyệt.">
            <input
              type="checkbox" checked={state.policy.autoEdits}
              onChange={e => { void api.setPolicy({ autoEdits: e.target.checked }); }}
            />
            <span>Tự ghi file</span>
          </label>
        </div>
        {prefsBar}
      </div>}
      {state.worktree && (
        <div className="agent-note" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <GitBranch size={13} />
          <span>Worktree cô lập ({state.worktree.slot || sessionId}{state.worktree.branch ? ` · nhánh gốc ${state.worktree.branch}` : ''}) — không đụng thư mục chính</span>
          {api.worktreeDiff && (
            <button type="button" className="agent-btn small" disabled={busy} onClick={() => run(async () => {
              if (wtDiff) { setWtDiff(null); return; }
              setWtDiff(await api.worktreeDiff!());
            })}>
              {wtDiff ? 'Ẩn diff' : 'Xem diff với dự án chính'}
            </button>
          )}
          {api.worktreeApply && (
            <button type="button" className="agent-btn small primary" disabled={busy || working} onClick={() => run(async () => {
              const res = await api.worktreeApply!();
              setWtDiff(null);
              refreshCheckpoints();
              onFilesChanged?.();
              onToast(`Đã áp dụng ${res.applied} file từ worktree vào dự án chính (có thể hoàn tác 1 chạm ở mục Thay đổi).`);
            })}>
              Áp dụng vào dự án chính
            </button>
          )}
        </div>
      )}
      {wtDiff && (
        <div className="agent-step" style={{ margin: '0 12px 8px' }}>
          <strong>So với thư mục dự án chính ({wtDiff.files.length} file khác biệt):</strong>
          {wtDiff.files.length === 0 ? (
            <div className="agent-cp-empty">Chưa có thay đổi nào khác với dự án chính.</div>
          ) : (
            <pre className="agent-term-log" style={{ maxHeight: 180, overflow: 'auto', marginTop: 6 }}>{wtDiff.diff}</pre>
          )}
        </div>
      )}
      {hasRun && state.context.chatIndex > 0 && (
        <ContextMeterBar
          context={state.context}
          canRotate={status !== 'running' && status !== 'waiting_approval'}
          onRotate={() => { void api.rotateNext().then(setState).catch(() => undefined); }}
        />
      )}
      {hasRun && !hidePlan && state.plan && state.plan.items.length > 0 && <PlanChecklist plan={state.plan} />}
      {workspaceOpen && !previous && <PinnedRequirements key={sessionId + (state.id || '-idle')}
        value={state.requirements || ''} busy={busy}
        onSave={text => { void run(async () => { setState(await api.setRequirements(text, state.id)); }); }} />}
      {state.policy.autoEdits && !isTranscript && (
        <div className="agent-note"><ShieldCheck size={13} /> Sửa file tự áp dụng.{state.policy.autoExec ? ' Lệnh terminal tự chạy; lệnh nguy hiểm vẫn hỏi bạn.' : ' Lệnh terminal vẫn luôn hỏi bạn.'}</div>
      )}

      <div className="agent-scroll">
        {!hasRun && previous && (
          <div className="agent-resume">
            <div className="agent-resume-head"><History size={14} /> <strong>Phiên trước đã lưu của dự án này</strong></div>
            <div className="agent-resume-goal" title={previous.goal}>{previous.goal}</div>
            <div className="agent-resume-meta">
              {previous.recoveredFromBackup ? 'Bản dự phòng lưu lúc' : 'Lưu lúc'} {previous.savedAt ? new Date(previous.savedAt).toLocaleString('vi-VN') : 'không rõ'} · {previous.stepCount} bước
              {!!previous.queued && <> · {previous.queued} {t('chặng đang chờ')}</>}
              {previous.filesChanged.length > 0 && <> · đã sửa {previous.filesChanged.length} file ({previous.filesChanged.slice(0, 3).join(', ')}{previous.filesChanged.length > 3 ? '…' : ''})</>}
            </div>
            {previous.interrupted && <div className="agent-warn">Phiên bị gián đoạn khi ứng dụng đóng.{previous.expiredApprovals > 0 ? ` ${previous.expiredApprovals} yêu cầu duyệt đang chờ đã HẾT HẠN và sẽ không tự chạy.` : ''}</div>}
            <div className="agent-resume-note">{previous.recoveredFromBackup ? 'Bản lưu mới nhất không đọc được. Hãy xem lại tiến độ trước khi gửi yêu cầu tiếp theo.' : previous.status === 'waiting_user'
              ? 'Amee sẽ mở lại phiên và chờ bạn trả lời. Câu trả lời sẽ được gửi cùng bản tóm tắt tiến độ sang chat Gemini mới.'
              : 'Khi cần gửi tiếp, Amee mở chat Gemini mới kèm bản tóm tắt tiến độ. Các yêu cầu duyệt cũ đã hết hạn.'}</div>
            <div className="agent-row">
              {!previous.recoveredFromBackup && <button className="agent-btn primary" disabled={busy || (!connected && previous.status !== 'waiting_user' && !(previous.status === 'idle' && !previous.queued))} onClick={() => run(async () => { await api.resume({ continueRun: true }); setPrevious(null); })}><Play size={14} /> Tiếp tục phiên trước</button>}
              <button className="agent-btn" disabled={busy} onClick={() => run(async () => { await api.resume({ continueRun: false }); setPrevious(null); })}>Chỉ xem lại</button>
              <button className="agent-btn ghost" disabled={busy} onClick={() => run(async () => { await api.discardPrevious(); setPrevious(null); })}>Bỏ</button>
            </div>
          </div>
        )}
        {!hasRun && state.pending.length === 0 && (
          <div className="agent-intro">
            <Bot size={22} />
            <p>Giao một mục tiêu{isTranscript ? ' ở khung nhập bên dưới' : ''}: Gemini sẽ tự đọc code, lập kế hoạch, {state.policy.autoEdits ? <b>tự tạo/sửa file</b> : 'đề xuất sửa file'} và chạy kiểm tra qua Amee. Mọi thay đổi đều kèm diff và <b>hoàn tác được</b>; {state.policy.autoExec ? 'lệnh terminal tự chạy, lệnh nguy hiểm vẫn hỏi bạn trước.' : 'lệnh terminal luôn hỏi bạn trước.'}</p>
            {!connected && <p className="agent-warn">Extension chưa kết nối. Vẫn dùng được 100% ở chế độ thủ công: Amee tạo prompt cho từng lượt, bạn dán sang Gemini rồi dán câu trả lời về.</p>}
          </div>
        )}

        {stepList.some(s => s.buildCheck && s.status === 'failed') && <details className="agent-build-history">
          <summary>{t('Lịch sử lỗi build')}</summary>
          <ol>{stepList.filter(s => s.buildCheck).map(step => {
            const check = step.buildCheck!;
            return <li key={step.id}>
              <strong>{t('Lần {n}', { n: check.attempt })} · {t(step.status === 'done' ? 'Đạt' : 'Thất bại')}</strong> <code>{check.command}</code>
              {check.edits.length > 0 && <div>{t('File Agent vừa sửa')} · {check.edits.join(', ')}</div>}
              {check.errors.map((e, i) => <div key={i}>
                {e.file && <code>{e.file}:{e.line} </code>}{e.code} {e.message}
                {e.streak > 1 && <strong> · {t('Lặp {n} lần', { n: e.streak })}</strong>}
              </div>)}
              {step.status === 'failed' && !check.errors.length && <small>{t('Xem log lệnh để biết chi tiết.')}</small>}
            </li>;
          })}</ol>
          <button className="agent-btn" onClick={() => onReviewCheckpoints ? onReviewCheckpoints() : setDock('changes')}>{t('Xem điểm hoàn tác')}</button>
        </details>}
        {stepList.map((step, i) => <StepRow key={step.id} step={step} fresh={step.at > openedAt} preview={previewPrefix} onOpenFile={onOpenFileInStudio} changed={step.tool === 'finish' ? changedFilesBefore(stepList, i) : undefined} />)}

        {state.pending.map(item => <ApprovalCard key={item.id} item={item} busy={busy} onDecide={decide} />)}

        {waitingForGemini && (
          <div className="agent-live-box">
            <div className="agent-live">
              <LoaderCircle size={13} className="agent-spin" />
              <span>
                {state.liveText ? `Gemini đang viết… (${state.liveText.length.toLocaleString('vi-VN')} ký tự)` : connected ? 'Đang chờ Gemini suy luận & phản hồi…' : 'Đang chờ bạn đưa prompt sang Gemini'}
              </span>
              {state.liveText && (
                <button type="button" className="agent-link" onClick={() => setShowLiveStream(v => !v)}>
                  {showLiveStream ? 'Thu gọn' : 'Xem trực tiếp'}
                </button>
              )}
              {connected && (
                <button type="button" className="agent-link" onClick={() => setForceManual(v => !v)} title="Dùng khi tab Gemini bị kẹt không tự gửi/nhận được">
                  {forceManual ? 'Ẩn thủ công' : 'Thủ công (copy/dán)'}
                </button>
              )}
            </div>
            {!connected && (
              <div className="agent-warn agent-offline">
                <span>Extension không phản hồi: mở hoặc tải lại tab gemini.google.com/app. Amee tự gửi tiếp khi tab kết nối lại, hoặc chép/dán thủ công bên dưới.</span>
                <button type="button" className="agent-link" onClick={() => { void window.studio.openGemini('default'); }}>Mở tab Gemini</button>
              </div>
            )}
            {showLiveStream && liveSummary && (liveSummary.prose || liveSummary.tools.length > 0) && (
              <div className="agent-live-preview">
                {liveSummary.prose && <LiveAgentProse key={state.jobId} content={liveSummary.prose} revealFrom={previewPrefix} onVisible={rememberPreview} />}
                {liveSummary.tools.length > 0 && (
                  <div className="agent-live-tools">
                    {liveSummary.tools.map((t, idx) => (
                      <span key={idx} className="agent-live-tool-chip">⚡ {t}</span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {waitingForGemini && (!connected || forceManual) && (
          <div className="agent-manual">
            <div className="agent-row">
              <button className="agent-btn" disabled={busy} onClick={copyPrompt}><ClipboardCopy size={14} /> 1. Sao chép prompt lượt này</button>
              <button className="agent-btn ghost" disabled={busy} onClick={pasteManualClipboard}>⚡ Dán từ Clipboard</button>
            </div>
            <textarea
              placeholder="2. Dán nguyên văn câu trả lời của Gemini (gồm cả khối ```gps-tool) vào đây…"
              value={manual}
              onChange={e => setManual(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && manual.trim() && !busy) { e.preventDefault(); void importManual(); } }}
              rows={4}
            />
            <button className="agent-btn primary" disabled={busy || !manual.trim()} onClick={importManual}>3. Áp dụng câu trả lời (Ctrl+Enter)</button>
          </div>
        )}

        {status === 'waiting_user' && state.question && <div className="agent-question">{state.question}</div>}
        {status === 'error' && state.error && <div className="agent-step error">{state.error}</div>}
        {error && <div className="agent-step error">{error}</div>}
        {isTranscript && (status === 'error' || awaitingReply || (hasRun && !!onDelegateToCli)) && (
          <div className="agent-row agent-transcript-actions">
            {status === 'error' && <button className="agent-btn primary" disabled={busy} onClick={() => run(() => api.retry())}><RotateCcw size={14} /> Thử lại lượt vừa lỗi</button>}
            {awaitingReply && !state.question && (state.queue?.length || 0) > 0 && api.runQueued && (
              <button className="agent-btn primary" disabled={busy} onClick={() => run(() => api.runQueued!())}><Play size={14} /> Chạy mục kế trong hàng đợi ({state.queue!.length})</button>
            )}
            {hasRun && onDelegateToCli && (
              <button className="agent-btn" disabled={busy} onClick={() => onDelegateToCli(buildCliHandoff())} title="Chuyển mục tiêu + kế hoạch + tiến độ hiện tại sang Codex / Antigravity / OpenCode CLI để code nhanh">
                <TerminalSquare size={14} /> Chuyển sang CLI thực thi
              </button>
            )}
            {(status === 'error' || awaitingReply) && (
              <button className="agent-btn ghost" disabled={busy} onClick={resetSession} title="Đặt lại để bắt đầu mục tiêu mới">Phiên mới</button>
            )}
          </div>
        )}
        {(state.queue?.length || 0) > 0 && (
          <div className="agent-step" style={{ marginTop: 8 }}>
            <div className="agent-row" style={{ justifyContent: 'space-between' }}>
              <strong>Hàng đợi nhiệm vụ nối tiếp ({state.queue!.length})</strong>
              {api.clearQueue && <button type="button" className="agent-btn small ghost" disabled={busy} onClick={() => run(() => api.clearQueue!())}>Xoá hết</button>}
            </div>
            {state.queue!.map((q, qi) => (
              <div key={q.id} className="agent-row" style={{ marginTop: 4, fontSize: 12 }}>
                <span style={{ opacity: 0.7 }}>#{qi + 1}</span>
                <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={q.text}>{q.text}</span>
                {api.unqueue && <button type="button" className="agent-btn small ghost" disabled={busy} onClick={() => run(() => api.unqueue!(q.id))} aria-label="Bỏ khỏi hàng đợi"><X size={11} /></button>}
              </div>
            ))}
          </div>
        )}
        {isTranscript && state.attachments.length > 0 && (
          <AttachBar items={state.attachments} disabled={busy} onPick={addFiles} onRemove={removeAttachment} />
        )}
        <div ref={bottomRef} />
      </div>

      {!isTranscript && <div className="agent-composer">
        {canStart && (
          <>
            <textarea
              placeholder="Mục tiêu cho Agent (Enter để bắt đầu, Shift+Enter xuống dòng). Ví dụ: tìm và sửa lỗi đăng nhập, rồi chạy test"
              value={goal}
              onChange={e => setGoal(e.target.value)}
              onPaste={onPasteFiles}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (goal.trim() && !busy) void start(); } }}
              rows={3}
            />
            <AttachBar items={state.attachments} disabled={busy} onPick={addFiles} onRemove={removeAttachment} />
            <button className="agent-btn primary" disabled={busy || !goal.trim()} onClick={start}><Play size={14} /> Bắt đầu (Enter)</button>
          </>
        )}
        {awaitingReply && (
          <>
            {status === 'error' && (
              <div className="agent-row">
                <button className="agent-btn primary" disabled={busy} onClick={() => run(() => api.retry())}><RotateCcw size={14} /> Thử lại lượt vừa lỗi</button>
                <button className="agent-btn" disabled={busy} onClick={resetSession}>Phiên mới</button>
              </div>
            )}
            <textarea
              placeholder={status === 'waiting_user' ? 'Trả lời câu hỏi của Agent…' : status === 'error' ? 'Hoặc nhập chỉ dẫn mới để tiếp tục…' : 'Giao thêm việc cho Agent (cùng cuộc trò chuyện)…'}
              value={reply} onChange={e => setReply(e.target.value)} onPaste={onPasteFiles} rows={2}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (reply.trim() && !busy) void send(); } }}
            />
            <AttachBar items={state.attachments} disabled={busy} onPick={addFiles} onRemove={removeAttachment} />
            <div className="agent-row">
              <button className="agent-btn primary" disabled={busy || !reply.trim()} onClick={send}>Gửi tiếp (Enter)</button>
              {status !== 'error' && (
                <button className="agent-btn" disabled={busy} onClick={resetSession} title="Đặt lại để bắt đầu mục tiêu mới">Phiên mới</button>
              )}
            </div>
          </>
        )}
        {working && (
          <button className="agent-btn danger" onClick={() => run(() => api.cancel())}><Square size={13} /> Dừng agent</button>
        )}
      </div>}

      {!isTranscript && renderDock(false)}
    </div>
    </DiffPrefsContext.Provider>
  );

  function renderDock(alwaysOpen: boolean) {
    const current = dock || (alwaysOpen ? 'changes' : null);
    return (
      <div className={`agent-dock ${alwaysOpen ? 'agent-dock-open' : ''}`}>
        <div className="agent-dock-tabs" role="tablist" aria-label="Công cụ">
          {DOCK_TABS.map(t => {
            const count = t.id === 'changes' ? activeCheckpointCount : t.id === 'terminal' ? runningProcs : 0;
            return (
              <button key={t.id} role="tab" aria-selected={current === t.id} className={current === t.id ? 'on' : ''} onClick={() => setDock(cur => (cur === t.id && !alwaysOpen ? null : t.id))} title={t.title}>
                {t.icon}
                <span>{t.label}</span>
                {count > 0 && <span className="agent-dock-badge">{count}</span>}
              </button>
            );
          })}
        </div>
        {current && (
          <div className="agent-dock-body">
            {current === 'changes' && (
              <div className="agent-cp-list">
                {milestones.length > 0 && (
                  <div className="agent-milestones" style={{ marginBottom: 10, paddingBottom: 8, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                    <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.75, marginBottom: 6 }}>Hoàn tác 1 chạm theo mốc yêu cầu</div>
                    {milestones.map(m => (
                      <div key={m.id} className="agent-cp" style={{ marginBottom: 4 }}>
                        <div className="agent-cp-info">
                          <strong style={{ fontSize: 12 }} title={m.label}>{m.label}</strong>
                          <span>{m.active > 0 ? `${m.active} thay đổi đang áp dụng` : 'đã hoàn tác'}{m.undone > 0 && m.active > 0 ? ` · ${m.undone} đã hoàn tác` : ''}</span>
                        </div>
                        <div className="agent-row" style={{ gap: 4 }}>
                          {m.active > 0 && api.undoMilestone && (
                            <button className="agent-btn small" disabled={busy} onClick={() => undoMilestone(m.id, m.label)}><Undo2 size={12} /> Hoàn tác mốc</button>
                          )}
                          {m.undone > 0 && api.redoMilestone && (
                            <button className="agent-btn small ghost" disabled={busy} onClick={() => redoMilestone(m.id, m.label)}><RotateCcw size={12} /> Làm lại</button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {checkpoints.length === 0 && <div className="agent-cp-empty">Chưa có thay đổi nào trong dự án này.</div>}
                {checkpoints.map(cp => (
                  <div key={cp.id} className={`agent-cp ${cp.undone ? 'undone' : ''}`}>
                    <div className="agent-cp-info">
                      <code
                        title={cp.path}
                        onClick={() => onOpenFileInStudio?.(cp.path)}
                        style={onOpenFileInStudio ? { cursor: 'pointer' } : undefined}
                      >
                        {cp.path}
                      </code>
                      <span>{cp.created ? 'tạo mới' : cp.deleted ? 'xoá' : 'sửa'} · {cp.source} · {new Date(cp.at).toLocaleTimeString('vi-VN')}{cp.undone ? ' · đã hoàn tác' : ''}</span>
                    </div>
                    {!cp.undone && <button className="agent-btn small" disabled={busy} onClick={() => undo(cp)}><Undo2 size={12} /> Hoàn tác</button>}
                    {cp.undone && (cp.hasNext || cp.deleted) && api.redo && (
                      <button className="agent-btn small ghost" disabled={busy} onClick={() => redo(cp)}><RotateCcw size={12} /> Làm lại</button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {current === 'git' && <GitPanel onToast={onToast} defaultOpen />}
            {current === 'terminal' && <TerminalPanel defaultOpen />}
            {current === 'preview' && <PreviewPanel sessionId={sessionId} onToast={onToast} defaultOpen />}
            {current === 'rules' && <RulesPanel onToast={onToast} defaultOpen />}
          </div>
        )}
      </div>
    );
  }
}
