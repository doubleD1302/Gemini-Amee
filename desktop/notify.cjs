'use strict';
/**
 * Thông báo hệ thống (Windows/macOS/Linux) khi người dùng KHÔNG nhìn cửa sổ Studio:
 * Gemini trả lời xong một câu hỏi Chat, hoặc Agent cần duyệt / cần câu trả lời.
 * - Chỉ hiện khi cửa sổ không được focus; bấm vào thông báo sẽ đưa Studio lên trước.
 * - Nội dung được rút gọn, bỏ ký tự điều khiển; không bao giờ chứa nội dung file hay prompt đầy đủ.
 * - Chống spam: cùng một khóa (key) chỉ báo một lần trong cooldownMs.
 */

function clip(text, max) {
  const s = String(text == null ? '' : text).replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

class Notifier {
  /**
   * @param {{ Notification?: any, getWindow: () => any, cooldownMs?: number, now?: () => number }} opts
   */
  constructor({ Notification, getWindow, cooldownMs = 4000, now = Date.now } = {}) {
    this.Notification = Notification;
    this.getWindow = getWindow || (() => null);
    this.cooldownMs = cooldownMs;
    this.now = now;
    this.enabled = true;
    this.recent = new Map();   // key -> thời điểm báo gần nhất
  }

  supported() {
    const N = this.Notification;
    try { return !!N && (typeof N.isSupported !== 'function' || N.isSupported()); } catch { return false; }
  }

  windowFocused() {
    const win = this.getWindow();
    if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return false;
    return typeof win.isFocused === 'function' ? win.isFocused() : false;
  }

  /** @returns {boolean} true nếu đã hiện thông báo */
  notify({ title, body = '', key = '' }) {
    if (!this.enabled || !this.supported() || this.windowFocused()) return false;
    const t = this.now();
    if (key) {
      const last = this.recent.get(key);
      if (last && t - last < this.cooldownMs) return false;
      this.recent.set(key, t);
      if (this.recent.size > 50) this.recent.delete(this.recent.keys().next().value);
    }
    const win = this.getWindow();
    try { if (win && typeof win.flashFrame === 'function') win.flashFrame(true); } catch { /* bỏ qua */ }
    try {
      const n = new this.Notification({ title: clip(title, 64) || 'Gemini Project Studio', body: clip(body, 180), silent: false });
      if (n && typeof n.on === 'function') {
        n.on('click', () => {
          const w = this.getWindow();
          if (!w || (typeof w.isDestroyed === 'function' && w.isDestroyed())) return;
          try { if (typeof w.isMinimized === 'function' && w.isMinimized()) w.restore(); w.show(); w.focus(); } catch { /* bỏ qua */ }
        });
      }
      n.show();
      return true;
    } catch {
      return false;
    }
  }

  /** Câu hỏi Chat đã có câu trả lời cuối (hoặc lỗi). */
  chatDone(job, question) {
    if (!job) return false;
    if (job.status === 'final') return this.notify({ key: `chat:${job.id}`, title: 'Gemini đã trả lời', body: question ? `“${clip(question, 120)}”` : 'Câu trả lời đã về Studio.' });
    if (job.status === 'error') return this.notify({ key: `chat:${job.id}`, title: 'Gemini không trả lời được', body: clip(job.answer || 'Mở Studio để xem chi tiết.', 160) });
    return false;
  }

  /** Agent cần người dùng: duyệt thay đổi / trả lời câu hỏi. */
  agentAttention(info = {}, sessionLabel = '') {
    const where = sessionLabel ? ` (${sessionLabel})` : '';
    if (info.kind === 'proposal') return this.notify({ key: `agent:${info.id || ''}`, title: `Agent cần bạn duyệt${where}`, body: info.path ? `Thay đổi: ${clip(info.path, 140)}` : 'Có thao tác đang chờ duyệt.' });
    if (info.kind === 'question') return this.notify({ key: `agentq:${info.id || ''}`, title: `Agent đang hỏi bạn${where}`, body: clip(info.text || 'Mở Studio để trả lời.', 160) });
    if (info.kind === 'done') return this.notify({ key: `agentd:${info.id || ''}`, title: `Agent đã xong${where}`, body: clip(info.text || 'Xem kết quả trong tab Agent.', 160) });
    return this.notify({ key: `agent:${info.id || ''}`, title: `Agent cần bạn${where}`, body: 'Mở Studio để xem.' });
  }
}

module.exports = { Notifier, clip };
