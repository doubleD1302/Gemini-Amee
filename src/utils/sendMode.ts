import { useSyncExternalStore } from 'react';

/**
 * Gửi tin nhắn khi Gemini/Agent/CLI đang làm việc:
 * - 'now': gửi ngay (ngắt câu trả lời/lượt đang chạy).
 * - 'queue': nằm trong hàng đợi, tự chạy khi việc hiện tại xong.
 * Dùng chung cho Chat, Agent và CLI; Ctrl+Enter gửi theo cách còn lại.
 */
export type SendMode = 'now' | 'queue';

const MODE_KEY = 'gps.sendMode';
const QUEUE_KEY = 'gps.chatQueue';
export const MAX_CHAT_QUEUE = 20;

export const parseSendMode = (raw: unknown): SendMode => (raw === 'queue' ? 'queue' : 'now');
export const otherMode = (mode: SendMode): SendMode => (mode === 'now' ? 'queue' : 'now');
/** Cách gửi của một lần nhấn Enter. */
export const modeForKey = (mode: SendMode, e: { ctrlKey: boolean; metaKey: boolean }): SendMode =>
  (e.ctrlKey || e.metaKey ? otherMode(mode) : mode);

let current: SendMode | null = null;
const listeners = new Set<() => void>();
function readMode(): SendMode {
  if (current === null) {
    try { current = parseSendMode(window.localStorage.getItem(MODE_KEY)); } catch { current = 'now'; }
  }
  return current;
}
export function setSendMode(mode: SendMode) {
  current = mode;
  try { window.localStorage.setItem(MODE_KEY, mode); } catch { /* vẫn dùng được trong lần mở này */ }
  listeners.forEach(fn => fn());
}
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useSendMode = (): SendMode => useSyncExternalStore(subscribe, readMode);

/* ---------- hàng đợi của Chat (Agent/CLI có hàng đợi riêng ở backend) ---------- */

/** afterJobId: câu hỏi phải xong trước; trống ⇒ chờ người dùng bấm (sau lỗi/huỷ hoặc mở lại app). */
export interface ChatQueueItem { id: string; text: string; tool: string; analysisMode: string; afterJobId: string }
export type ChatQueues = Record<string, ChatQueueItem[]>;

/** Đọc lại hàng đợi đã lưu. Mã job đếm lại từ đầu mỗi lần mở app nên không mục nào được tự gửi. */
export function parseChatQueues(raw: string | null): ChatQueues {
  let data: unknown;
  try { data = JSON.parse(raw || '{}'); } catch { return {}; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const out: ChatQueues = {};
  for (const [sessionId, list] of Object.entries(data)) {
    if (!Array.isArray(list)) continue;
    const items = list
      .filter(q => q && typeof q.id === 'string' && typeof q.text === 'string' && q.text.trim())
      .slice(0, MAX_CHAT_QUEUE)
      .map(q => ({ id: q.id, text: q.text, tool: str(q.tool), analysisMode: str(q.analysisMode), afterJobId: '' }));
    if (items.length) out[sessionId] = items;
  }
  return out;
}
export function loadChatQueues(): ChatQueues {
  try { return parseChatQueues(window.localStorage.getItem(QUEUE_KEY)); } catch { return {}; }
}
export function saveChatQueues(queues: ChatQueues) {
  try { window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queues)); } catch { /* bỏ qua */ }
}

/** Mục được tự gửi lúc này: câu nó chờ đã trả lời xong và không còn câu nào đang chạy. */
export function nextChatItem(
  queue: ChatQueueItem[] | undefined,
  messages: { role: string; jobId?: string; status?: string }[],
  inFlight: boolean
): ChatQueueItem | null {
  const item = queue?.[0];
  if (!item || !item.afterJobId || inFlight) return null;
  const done = [...messages].reverse().find(m => m.role === 'assistant' && m.jobId === item.afterJobId);
  return done?.status === 'final' ? item : null;
}

/** Tin nhắn thay cho câu vừa bị ngắt: nhắc lại câu cũ vì Gemini có thể chưa nhận hoặc không giữ lượt bị dừng. */
export function withInterrupted(text: string, interrupted: string): string {
  return interrupted ? `Tin nhắn trước của tôi (tôi đã dừng câu trả lời giữa chừng):\n${interrupted}\n\nTin nhắn mới:\n${text}` : text;
}
