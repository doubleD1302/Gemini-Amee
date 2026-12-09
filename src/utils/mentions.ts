/**
 * Ghim file bằng cú pháp @đường/dẫn trong khung nhập.
 * Backend (desktop/workspace.cjs → pinnedPaths) đọc lại đúng cú pháp này và luôn gửi kèm các file được ghim.
 */

export interface MentionQuery {
  /** Vị trí ký tự '@' trong chuỗi */
  start: number;
  /** Phần đã gõ sau '@' (tới con trỏ) */
  query: string;
}

/** Ký tự được phép đứng ngay trước '@' (đầu dòng hoặc khoảng trắng/ngoặc/nháy) — tránh nhầm với email a@b.com. */
const BEFORE_AT = /[\s(\[{"'`]/;
/** Ký tự kết thúc một đường dẫn ghim (khớp backend). */
const STOP = /[\s@"'`<>|()[\]{}]/;
export const MAX_PINNED = 8;

/** Trả về truy vấn @ đang gõ tại vị trí con trỏ, hoặc null nếu con trỏ không nằm trong một @mention. */
export function findMentionAt(text: string, caret: number): MentionQuery | null {
  if (caret < 1 || caret > text.length) return null;
  let i = caret - 1;
  while (i >= 0) {
    const ch = text[i];
    if (ch === '@') {
      if (i > 0 && !BEFORE_AT.test(text[i - 1])) return null;
      const query = text.slice(i + 1, caret);
      if (query.length > 200) return null;
      return { start: i, query };
    }
    if (STOP.test(ch)) return null;
    i--;
  }
  return null;
}

function subsequenceScore(hay: string, needle: string): number {
  // Khớp theo thứ tự ký tự (fuzzy): điểm cao hơn khi các ký tự liền nhau.
  let hi = 0, score = 0, streak = 0;
  for (const ch of needle) {
    const found = hay.indexOf(ch, hi);
    if (found === -1) return -1;
    streak = found === hi ? streak + 1 : 0;
    score += 1 + streak;
    hi = found + 1;
  }
  return score;
}

/** Xếp hạng đường dẫn file cho truy vấn @ (không phân biệt hoa/thường, chấp nhận dấu \ của Windows). */
export function rankMentionFiles(paths: string[], query: string, limit = 8): string[] {
  const q = query.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  const scored: Array<{ path: string; score: number }> = [];
  for (const path of paths) {
    const p = path.toLowerCase();
    const name = p.slice(p.lastIndexOf('/') + 1);
    let score: number;
    if (!q) score = 100 - Math.min(99, p.split('/').length * 10 + p.length / 20);
    else if (p === q) score = 10000;
    else if (name === q) score = 5000;
    else if (name.startsWith(q)) score = 3000 - name.length;
    else if (p.startsWith(q)) score = 2500 - p.length;
    else if (name.includes(q)) score = 2000 - name.length;
    else if (p.includes(q)) score = 1500 - p.length;
    else {
      const s = subsequenceScore(p, q);
      if (s < 0) continue;
      score = s * 10 - p.length / 10;
    }
    scored.push({ path, score });
  }
  scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return scored.slice(0, limit).map(s => s.path);
}

/** Thay truy vấn @ đang gõ bằng đường dẫn đã chọn; trả về chuỗi mới và vị trí con trỏ mới. */
export function applyMention(text: string, mention: MentionQuery, caret: number, path: string): { text: string; caret: number } {
  // Bỏ cả phần còn lại của "từ" sau con trỏ (khi người dùng sửa giữa chừng một @mention cũ).
  let end = caret;
  while (end < text.length && !STOP.test(text[end])) end++;
  const insert = `@${path}`;
  const after = text.slice(end);
  const hasSpace = after.startsWith(' ');
  const sep = hasSpace || after.startsWith('\n') ? '' : ' ';
  const next = text.slice(0, mention.start) + insert + sep + after;
  // Con trỏ luôn đứng sau dấu cách ngay sau đường dẫn để gõ tiếp được ngay.
  return { text: next, caret: mention.start + insert.length + (hasSpace ? 1 : sep.length) };
}

/** Các file đang được ghim trong câu hỏi (khớp chính xác đường dẫn có trong dự án), giữ thứ tự xuất hiện. */
export function extractMentions(text: string, paths: string[]): string[] {
  const byLower = new Map(paths.map(p => [p.toLowerCase(), p]));
  const out: string[] = [];
  const re = /(^|[\s(\[{"'`])@([^\s@"'`<>|()[\]{}]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && out.length < MAX_PINNED) {
    const raw = m[2].replace(/\\/g, '/').replace(/^\.\//, '').replace(/[.,;:!?]+$/, '').toLowerCase();
    const hit = byLower.get(raw);
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

/** Bỏ một @mention khỏi câu hỏi (nút × trên chip). */
export function removeMention(text: string, path: string): string {
  const esc = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(^|[\\s(\\[{"'\`])@${esc}(?=$|[\\s.,;:!?)\\]}])\\s?`, 'gi'), '$1').replace(/[ \t]{2,}/g, ' ');
}
