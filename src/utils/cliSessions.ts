// Nhiều phiên CLI song song: mỗi phiên giữ profile (loại CLI) riêng; chọn CLI khác không đụng phiên đang chạy/đang có hội thoại.
// Hàm thuần để test được bằng node.

// Các tệp phiên và lịch sử dùng mã cli1 … cli999. Hội thoại cũ không chiếm lượt chạy.
export const MAX_CLI_SESSIONS = 999;

interface ProfileLike { id: string; kind: string; loggedIn: boolean }
interface SessionLike { status?: string; thread?: string; pending?: unknown; items?: unknown[]; queue?: unknown[] }

export function restoredCliIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((id): id is string => typeof id === 'string' && /^cli[1-9]\d{0,2}$/.test(id)))];
}

/** Id phiên kế tiếp dạng cliN chưa dùng; '' khi đã đủ MAX_CLI_SESSIONS. */
export function nextCliId(ids: string[]): string {
  const used = new Set(ids);
  if (used.size >= MAX_CLI_SESSIONS) return '';
  let n = 1;
  while (used.has(`cli${n}`)) n++;
  return `cli${n}`;
}

interface UpdateLike { historyId?: string; seq?: number; items: { id: string }[]; patch?: { base: number; first: string; count: number } }
/**
 * Ghép bản cập nhật từng phần của phiên CLI vào trạng thái đang có; mục không đổi giữ nguyên tham chiếu để không phải vẽ lại.
 * null ⇒ không khớp (lỡ một bản cập nhật), phải hỏi lại trạng thái đầy đủ.
 */
export function applyCliUpdate<T extends UpdateLike>(prev: T | undefined, next: T): T | null {
  if (!next.patch) return next;
  if (!prev || prev.historyId !== next.historyId || prev.seq === undefined || prev.seq < next.patch.base) return null;
  if (next.seq !== undefined && prev.seq >= next.seq) return prev;   // trạng thái đầy đủ vừa tải đã mới hơn
  const changed = new Map(next.items.map(i => [i.id, i]));
  const items = prev.items.map(i => { const n = changed.get(i.id); if (n) changed.delete(i.id); return n || i; });
  items.push(...changed.values());
  const start = next.patch.first ? items.findIndex(i => i.id === next.patch!.first) : items.length;
  const kept = start > 0 ? items.slice(start) : items;
  if (start < 0 || kept.length !== next.patch.count) return null;
  const { patch: _patch, ...rest } = next;
  return { ...rest, items: kept } as unknown as T;
}

/** Phiên trống: chưa chạy, chưa có transcript, không có hàng đợi ⇒ dùng lại được cho việc mới. */
export function isBlankSession(st: SessionLike | undefined): boolean {
  // Khi đang tải lại dự án, chưa nhận được trạng thái không có nghĩa là phiên trống.
  return !!st && st.status !== 'running' && !st.thread && !st.pending && !st.items?.length && !st.queue?.length;
}

/**
 * Phiên dùng cho một việc mới bằng CLI `kind`: phiên đang chọn nếu còn trống, không thì một phiên trống khác,
 * không có thì tạo phiên mới. Không bao giờ chọn phiên đang chạy hoặc đã có hội thoại.
 * Trả { id, create } hoặc null khi đã đủ số phiên và không còn phiên trống.
 */
export function targetSessionForNewTask(activeId: string, ids: string[], states: Record<string, SessionLike | undefined>): { id: string; create: boolean } | null {
  if (ids.includes(activeId) && isBlankSession(states[activeId])) return { id: activeId, create: false };
  const blank = ids.find(id => isBlankSession(states[id]));
  if (blank) return { id: blank, create: false };
  const id = nextCliId(ids);
  return id ? { id, create: true } : null;
}

/**
 * Profile của một phiên: lựa chọn riêng của phiên → profile phiên đã chạy lần cuối → lựa chọn mặc định chung
 * → profile đã đăng nhập đầu tiên → profile đầu tiên. Chỉ trả id còn tồn tại.
 */
export function sessionProfileId(
  prefs: { profileId: string; bySession?: Record<string, string> },
  sessionId: string,
  stateProfileId: string | undefined,
  profiles: ProfileLike[]
): string {
  const ok = (id: string | undefined) => !!id && profiles.some(p => p.id === id);
  const own = prefs.bySession ? prefs.bySession[sessionId] : '';
  if (ok(own)) return own as string;
  if (ok(stateProfileId)) return stateProfileId as string;
  if (ok(prefs.profileId)) return prefs.profileId;
  return (profiles.find(p => p.loggedIn) || profiles[0])?.id || '';
}

interface SwitchPrefs { profileId: string; bySession?: Record<string, string>; switchSeen?: Record<string, number>; model: Record<string, string>; effort: Record<string, string>; speed: Record<string, boolean> }
/**
 * Amee tự chuyển profile (hết hạn mức): chọn profile mới cho phiên đó, đúng một lần cho mỗi lần chuyển để người dùng vẫn đổi tay lại được.
 * Model/mức suy nghĩ/Fast đang dùng đi theo nếu profile mới chưa có lựa chọn riêng. Không có gì đổi ⇒ trả lại đúng đối tượng cũ.
 */
export function followSwitch<T extends SwitchPrefs>(prefs: T, sessionId: string, switched: { from: string; to: string; at: number }, used: { model: string; effort: string; speed: boolean }): T {
  if ((prefs.switchSeen || {})[sessionId] === switched.at) return prefs;
  const { to } = switched, keep = <V,>(map: Record<string, V>, value: V) => (map[to] === undefined ? { ...map, [to]: value } : map);
  return { ...rememberSessionProfile(prefs, sessionId, to), switchSeen: { ...prefs.switchSeen, [sessionId]: switched.at }, model: keep(prefs.model, used.model), effort: keep(prefs.effort, used.effort), speed: keep(prefs.speed, used.speed) };
}

/** Nhớ profile riêng của từng phiên đang mở, kể cả khi có nhiều hội thoại cũ. */
export function rememberSessionProfile<T extends { profileId: string; bySession?: Record<string, string> }>(prefs: T, sessionId: string, profileId: string): T {
  const rest = Object.entries(prefs.bySession || {}).filter(([k]) => k !== sessionId);
  const bySession = Object.fromEntries([...rest, [sessionId, profileId]].slice(-MAX_CLI_SESSIONS));
  return { ...prefs, profileId, bySession };
}

/** Bỏ lựa chọn của phiên đã đóng. */
export function forgetSession<T extends { bySession?: Record<string, string> }>(prefs: T, sessionId: string): T {
  if (!prefs.bySession || !(sessionId in prefs.bySession)) return prefs;
  const bySession = { ...prefs.bySession };
  delete bySession[sessionId];
  return { ...prefs, bySession };
}
