// Mang lịch sử Chat sang Agent khi người dùng chuyển chế độ Chat → Agent.
// Hàm thuần (không React, không window) để test được bằng node.

export const CHAT_CARRY_MAX_MESSAGES = 40;

interface CarryMessage { role: string; text: string; status?: string }
interface CarrySession { id: string; title: string; messages?: CarryMessage[] }

const UNUSABLE = new Set(['queued', 'dispatched', 'sent', 'streaming', 'error', 'cancelled']);

/** Các tin nhắn dùng được: chỉ người dùng/Gemini, có chữ, không đang chờ/lỗi/huỷ. Giữ tối đa `max` tin MỚI NHẤT. */
export function carryableMessages(messages: CarryMessage[] | undefined, max = CHAT_CARRY_MAX_MESSAGES): { role: 'user' | 'assistant'; text: string }[] {
  return (messages || [])
    .filter(m => (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim() && !UNUSABLE.has(String(m.status || '')))
    .slice(-max)
    .map(m => ({ role: m.role as 'user' | 'assistant', text: m.text }));
}

/** Lịch sử gửi kèm lần giao việc kế tiếp cho Agent; null nếu cuộc trò chuyện chưa có tin nhắn dùng được. */
export function chatHistoryForAgent(session: CarrySession | null | undefined): { title: string; messages: { role: 'user' | 'assistant'; text: string }[] } | null {
  if (!session) return null;
  const messages = carryableMessages(session.messages);
  if (!messages.length) return null;
  return { title: String(session.title || ''), messages };
}

/** Khi bấm chuyển sang Agent: id cuộc trò chuyện sẽ mang theo (chỉ khi đang ở Chat và có gì để mang). */
export function carryOnSwitch(fromAgentMode: boolean, session: CarrySession | null | undefined): string | null {
  if (fromAgentMode) return null;
  return chatHistoryForAgent(session) ? session!.id : null;
}
