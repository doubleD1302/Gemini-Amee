// Gom các bước "chạy lệnh / tìm web / suy nghĩ" liên tiếp của phiên CLI thành một nhóm thu gọn (mặc định đóng)
// để transcript đỡ rối; lời văn của CLI, file đã sửa, kế hoạch, lỗi vẫn hiện như cũ. Hàm thuần để test bằng node.

export interface TranscriptItemLike { id: string; role: string; title?: string; status?: string }
export type TranscriptEntry<T extends TranscriptItemLike> =
  | { type: 'item'; item: T }
  | { type: 'group'; id: string; items: T[] };

const FOLDABLE = new Set(['tool', 'thinking']);
/** Nhóm chỉ khi có từ chừng này bước liên tiếp trở lên (1 bước thì để nguyên một dòng). */
export const MIN_GROUP = 2;

export function groupTranscript<T extends TranscriptItemLike>(items: T[]): TranscriptEntry<T>[] {
  const out: TranscriptEntry<T>[] = [];
  let run: T[] = [];
  const flush = () => {
    if (run.length >= MIN_GROUP) out.push({ type: 'group', id: `g_${run[0].id}`, items: run });
    else for (const item of run) out.push({ type: 'item', item });
    run = [];
  };
  for (const item of items) {
    if (FOLDABLE.has(item.role)) run.push(item);
    else { flush(); out.push({ type: 'item', item }); }
  }
  flush();
  return out;
}

const SEARCH_RE = /^Tìm web:\s*/;
export interface GroupSummary { commands: number; searches: number; thoughts: number; failed: number; running: boolean; last: string }
export function summarizeGroup(items: TranscriptItemLike[]): GroupSummary {
  const s: GroupSummary = { commands: 0, searches: 0, thoughts: 0, failed: 0, running: false, last: '' };
  for (const it of items) {
    if (it.role === 'thinking') s.thoughts++;
    else if (SEARCH_RE.test(it.title || '')) s.searches++;
    else s.commands++;
    if (it.status === 'failed') s.failed++;
    if (it.status === 'running') s.running = true;
    if (it.role === 'tool' && it.title) s.last = it.title;
  }
  return s;
}

/** Nhãn nhóm, ví dụ "Đã chạy 22 lệnh · tìm web 2 lần · suy nghĩ 3 lần". */
export function groupLabel(s: GroupSummary, lang: 'vi' | 'en' = 'vi'): string {
  const en = lang === 'en';
  const parts: string[] = [];
  if (s.commands) parts.push(en ? `${s.running ? 'Running' : 'Ran'} ${s.commands} command${s.commands > 1 ? 's' : ''}` : `${s.running ? 'Đang chạy' : 'Đã chạy'} ${s.commands} lệnh`);
  if (s.searches) parts.push(en ? `searched the web ${s.searches}×` : `tìm web ${s.searches} lần`);
  if (s.thoughts) parts.push(en ? `thought ${s.thoughts}×` : `suy nghĩ ${s.thoughts} lần`);
  const text = parts.join(' · ') || (en ? 'Steps' : 'Các bước');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Lệnh hiển thị gọn: bỏ vỏ `"…\pwsh.exe" -Command "…"`, `powershell -NoProfile -Command`, `cmd /c`, `bash -lc`
 * (CLI trên Windows bọc mọi lệnh như vậy). Bản đầy đủ vẫn hiện khi rê chuột / xổ ra.
 */
export function shortCommand(cmd: string): string {
  const s = String(cmd || '').trim();
  const m = /^(?:"[^"]*\\)?(?:pwsh|powershell)(?:\.exe)?"?\s+(?:-(?:NoProfile|NoLogo|NonInteractive|ExecutionPolicy\s+\S+)\s+)*-(?:Command|c)\s+([\s\S]+)$/i.exec(s)
    || /^(?:"[^"]*\\)?cmd(?:\.exe)?"?\s+\/[cd](?:\s+\/[cd])*\s+([\s\S]+)$/i.exec(s)
    || /^(?:\/(?:usr\/)?bin\/)?(?:ba|z)?sh\s+-l?c\s+([\s\S]+)$/.exec(s);
  if (!m) return s;
  let inner = m[1].trim();
  const q = inner[0];
  if ((q === '"' || q === "'") && inner.endsWith(q) && inner.length >= 2) {
    inner = inner.slice(1, -1);
    // pwsh/cmd escape: "" hoặc \" trong chuỗi ngoặc kép, '' trong ngoặc đơn.
    inner = q === '"' ? inner.replace(/\\"/g, '"').replace(/""/g, '"') : inner.replace(/''/g, "'");
  } else if (q === '"' || q === "'") {
    inner = inner.slice(1); // tiêu đề bị cắt: không có dấu đóng
  }
  return inner.trim() || s;
}
