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

export type ChangeKind = 'add' | 'update' | 'delete' | 'rename';
/** Loại thay đổi; phiên lưu từ bản cũ có thể còn giữ tên công cụ (`write_file`, `edit_file`…). */
export function changeKind(kind: string): ChangeKind {
  if (/delete|remove/i.test(kind)) return 'delete';
  if (/move|rename/i.test(kind)) return 'rename';
  return /^add|create/i.test(kind) ? 'add' : 'update';
}
/** Tổng số dòng; không file nào biết số dòng ⇒ không có tổng. */
export function changeTotals(changes: { added?: number; removed?: number }[]): { added?: number; removed?: number } {
  const known = changes.filter(c => c.added !== undefined && c.removed !== undefined);
  return known.length ? { added: known.reduce((n, c) => n + c.added!, 0), removed: known.reduce((n, c) => n + c.removed!, 0) } : {};
}

export type ToolKind = 'command' | 'delete' | 'read' | 'search' | 'web' | 'mcp' | 'think';
/** Loại của một bước, đoán theo lệnh đầu tiên (chỉ để chọn biểu tượng). */
export function toolKind(item: TranscriptItemLike): ToolKind {
  if (item.role === 'thinking') return 'think';
  const title = item.title || '';
  if (SEARCH_RE.test(title) || /^(search_web|read_url\w*|webfetch|websearch|browser_\w+)\b/i.test(title)) return 'web';
  const cmd = shortCommand(title).replace(/^[&\s"']+/, '');
  if (/^(Remove-Item|rm|del|erase|rmdir|rd|unlink|git\s+rm)\b/i.test(cmd)) return 'delete';
  if (/^(rg|grep|grep_search|find_by_name|findstr|Select-String|glob|find|fd|ls|dir|Get-ChildItem|list|list_dir|git\s+grep)\b/i.test(cmd)) return 'search';
  if (/^(Get-Content|gc|cat|type|head|tail|sed\s+-n|read|read_file|view_file|view|git\s+(diff|show|log|status))\b/i.test(cmd)) return 'read';
  return /^[\w-]+\.[\w-]+$/.test(title) && !/\.(exe|cmd|bat|ps1|sh|py|js)$/i.test(title) ? 'mcp' : 'command';
}

interface PlanItemLike extends TranscriptItemLike { items?: { text: string; done: boolean; status?: 'pending' | 'in_progress' | 'done' }[] }
/**
 * Kế hoạch ghim trên đầu khung CLI: của lượt gần nhất, hoặc kế hoạch cũ còn bước chưa xong. Mục đó không vẽ lại trong transcript;
 * kế hoạch của các lượt trước vẫn nằm ở chỗ cũ.
 */
export function pinnedPlan<T extends PlanItemLike>(items: T[]): { id: string; items: { text: string; status: 'pending' | 'in_progress' | 'done' }[] } | null {
  let newer = false;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.role === 'user') newer = true;
    if (it.role !== 'plan' || !it.items || !it.items.length) continue;
    const list = it.items.map(x => ({ text: x.text, status: x.status || (x.done ? 'done' as const : 'pending' as const) }));
    return newer && list.every(x => x.status === 'done') ? null : { id: it.id, items: list };
  }
  return null;
}
