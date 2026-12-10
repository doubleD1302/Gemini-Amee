// Agent đang làm gì: suy nghĩ / viết / đọc / sửa file / kiểm tra / chạy lệnh / lập kế hoạch / tổng kết.
// Hàm thuần (không React, không window) để test được bằng node.

export interface LiveTool { tool: string; detail: string }
export interface LiveSummary { prose: string; tools: LiveTool[] }

export type ActivityKind = 'thinking' | 'writing' | 'reading' | 'editing' | 'checking' | 'running' | 'planning' | 'finishing' | 'waiting';
export interface Activity { kind: ActivityKind; label: string; detail: string }

const READ_TOOLS = new Set(['read_file', 'list_dir', 'grep', 'search_code', 'git_status', 'git_diff', 'preview_logs', 'process_logs']);
const EDIT_TOOLS = new Set(['write_file', 'edit_file', 'delete_file']);
const RUN_TOOLS = new Set(['run_command', 'process_start', 'process_send', 'process_stop', 'preview_open', 'preview_screenshot', 'git_commit']);
// Lệnh kiểm tra: test, typecheck, lint, build…
const CHECK_RE = /(^|[\s/\\:"'])(test|tests|tsc|lint|eslint|check|typecheck|vitest|jest|mocha|pytest|unittest|cargo\s+(test|check|clippy)|go\s+(test|vet)|build|verify)(\b|$)/i;

/** Tách câu trả lời đang stream thành phần lời văn và các khối gps-tool (tên tool + đường dẫn/lệnh). */
export function summarizeLiveStream(raw: string): LiveSummary {
  const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
  const proseLines: string[] = [];
  const tools: LiveTool[] = [];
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
          const argLine = lines.slice(i + 1, i + 6).find(l => /^(?:path|command|pattern|query|url|message):\s*/i.test(l.trim()));
          const detail = argLine ? argLine.trim().replace(/^[a-z_]+:\s*/i, '').slice(0, 80) : '';
          tools.push({ tool: toolMatch ? toolMatch[1].toLowerCase() : 'gps-tool', detail });
          continue;
        }
      }
      proseLines.push(line);
    } else {
      const closeRe = new RegExp(`^ {0,3}${fenceChar === '`' ? '`' : '~'}{${fenceLen},}[ \\t]*$`);
      if (closeRe.test(line)) inTool = false;
    }
  }
  return { prose: proseLines.join('\n').trim(), tools };
}

/** Nhóm hoạt động của một tool (dùng chọn biểu tượng + animation). */
export function toolActivity(tool: string, detail = ''): ActivityKind {
  const t = String(tool || '').toLowerCase();
  if (READ_TOOLS.has(t)) return 'reading';
  if (EDIT_TOOLS.has(t)) return 'editing';
  if (t === 'plan') return 'planning';
  if (t === 'finish') return 'finishing';
  if (t === 'ask_user') return 'writing';
  if (t === 'run_command' && CHECK_RE.test(detail)) return 'checking';
  if (RUN_TOOLS.has(t)) return 'running';
  return 'reading';
}

const RUNNING_LABEL: Record<ActivityKind, string> = {
  thinking: 'Đang suy nghĩ', writing: 'Đang viết', reading: 'Đang đọc', editing: 'Đang sửa file', checking: 'Đang kiểm tra',
  running: 'Đang chạy lệnh', planning: 'Đang cập nhật kế hoạch', finishing: 'Đang tổng kết', waiting: 'Đang chờ'
};
const DRAFT_LABEL: Record<ActivityKind, string> = {
  thinking: 'Đang suy nghĩ', writing: 'Đang viết', reading: 'Chuẩn bị đọc', editing: 'Đang viết mã', checking: 'Chuẩn bị kiểm tra',
  running: 'Chuẩn bị chạy lệnh', planning: 'Đang lập kế hoạch', finishing: 'Đang tổng kết', waiting: 'Đang chờ'
};

/**
 * Hoạt động hiện tại của Agent.
 * - runningStep: tool Amee đang thực thi (không có job Gemini).
 * - live: câu trả lời Gemini đang stream (đã tách bằng summarizeLiveStream).
 */
export function describeActivity({ waitingForGemini, connected, live, runningStep }: {
  waitingForGemini: boolean;
  connected: boolean;
  live: LiveSummary | null;
  runningStep?: { tool?: string; label?: string } | null;
}): Activity {
  if (!waitingForGemini) {
    if (runningStep && runningStep.tool) {
      const detail = String(runningStep.label || '');
      const kind = toolActivity(runningStep.tool, detail);
      return { kind, label: RUNNING_LABEL[kind], detail };
    }
    return { kind: 'thinking', label: 'Đang xử lý', detail: '' };
  }
  if (!connected) return { kind: 'waiting', label: 'Đang chờ bạn đưa prompt sang Gemini', detail: '' };
  if (!live || (!live.prose && !live.tools.length)) return { kind: 'thinking', label: 'Đang suy nghĩ', detail: '' };
  const last = live.tools[live.tools.length - 1];
  if (last) {
    const kind = toolActivity(last.tool, last.detail);
    return { kind, label: DRAFT_LABEL[kind], detail: last.detail || last.tool };
  }
  return { kind: 'writing', label: 'Đang viết', detail: '' };
}

/** "12 giây", "3 phút 05 giây". */
export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} giây`;
  const m = Math.floor(s / 60), r = s % 60;
  return `${m} phút ${String(r).padStart(2, '0')} giây`;
}
