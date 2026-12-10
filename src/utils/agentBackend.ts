// Nơi chạy Agent: Gemini Web (vòng lặp gps-tool của Amee) hoặc một CLI chạy thẳng trong thư mục dự án.
// Hàm thuần để test được bằng node.

export type CliKindId = 'codex' | 'agy' | 'opencode';
export type AgentBackend = 'gemini' | CliKindId;

export const AGENT_BACKENDS: { id: AgentBackend; label: string; hint: string }[] = [
  { id: 'gemini', label: 'Gemini Web', hint: 'Agent của Amee qua Gemini Web: đọc code, sửa file có checkpoint, lệnh theo cài đặt duyệt' },
  { id: 'codex', label: 'Codex CLI', hint: 'Codex CLI chạy thẳng trong thư mục dự án (toàn quyền của CLI, không qua duyệt của Amee)' },
  { id: 'agy', label: 'Antigravity CLI', hint: 'Antigravity CLI chạy thẳng trong thư mục dự án (toàn quyền của CLI, không qua duyệt của Amee)' },
  { id: 'opencode', label: 'OpenCode CLI', hint: 'OpenCode CLI chạy thẳng trong thư mục dự án (toàn quyền của CLI, không qua duyệt của Amee)' }
];

export function isCliBackend(b: AgentBackend): b is CliKindId {
  return b === 'codex' || b === 'agy' || b === 'opencode';
}

interface ProfileLike { id: string; kind: string; loggedIn: boolean }

/**
 * Profile dùng khi chuyển sang CLI loại `kind`: giữ profile đang chọn nếu đúng loại,
 * nếu không thì profile đã đăng nhập đầu tiên của loại đó, rồi profile đầu tiên; '' nếu chưa có profile nào.
 */
export function pickProfileForKind(profiles: ProfileLike[], kind: CliKindId, currentId: string): string {
  const same = profiles.filter(p => p.kind === kind);
  if (same.some(p => p.id === currentId)) return currentId;
  return (same.find(p => p.loggedIn) || same[0])?.id || '';
}
