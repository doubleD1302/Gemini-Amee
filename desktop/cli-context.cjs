'use strict';
/**
 * Hội thoại CLI đang chiếm bao nhiêu ngữ cảnh. Chỉ dùng số chính CLI báo, không ước lượng:
 * - Codex: dòng token_count cuối trong nhật ký của đúng hội thoại đó (lượt gọi model gần nhất + giới hạn của model).
 * - agy, OpenCode: token của bước gần nhất trong luồng sự kiện. Giới hạn: OpenCode có theo model, agy không báo.
 * Số token cộng dồn của cả lượt (state.usage) KHÔNG phải mức đầy: mỗi lần gọi model lại gửi lại toàn bộ hội thoại.
 */
const fs = require('node:fs');
const path = require('node:path');

const UUID7_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAIL_BYTES = [256 * 1024, 4 * 1024 * 1024];
const MAX_TOKENS = 1e9;

const tokens = v => { const n = Math.round(Number(v)); return n > 0 && n < MAX_TOKENS ? n : 0; };

/** {used, window, at} hợp lệ, hoặc null. window = null ⇒ CLI không báo giới hạn. */
function normalizeContext(c) {
  if (!c || typeof c !== 'object') return null;
  const used = tokens(c.used);
  return used ? { used, window: tokens(c.window) || null, at: Number(c.at) || 0 } : null;
}

/** Nhật ký của một hội thoại Codex: thư mục theo ngày tạo, lấy từ chính mã hội thoại (UUIDv7 bắt đầu bằng thời điểm tạo). */
async function findRollout(home, thread) {
  if (!UUID7_RE.test(thread)) return '';
  const born = parseInt(thread.replace('-', '').slice(0, 12), 16);
  for (const shift of [0, -1, 1]) {
    const d = new Date(born);
    d.setDate(d.getDate() + shift);
    const dir = path.join(home, 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
    const name = (await fs.promises.readdir(dir).catch(() => [])).find(f => f.startsWith('rollout-') && f.endsWith(`-${thread}.jsonl`));
    if (name) return path.join(dir, name);
  }
  return '';
}

/** Dòng token_count cuối cùng trong một đoạn nhật ký Codex. Chỉ lấy con số. */
function lastCodexContext(text) {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"token_count"')) continue;
    let o; try { o = JSON.parse(lines[i]); } catch { continue; }
    const info = o.payload && o.payload.type === 'token_count' && o.payload.info;
    const c = info && info.last_token_usage && normalizeContext({ used: info.last_token_usage.total_tokens, window: info.model_context_window, at: Date.parse(o.timestamp) });
    if (c) return c;
  }
  return null;
}

/** Chỉ đọc phần cuối file (nhật ký có thể hàng chục MB); đoạn cuối toàn kết quả lệnh dài thì đọc rộng hơn một lần. */
async function readCodexContext(home, thread) {
  const file = await findRollout(home, thread);
  if (!file) return null;
  const fh = await fs.promises.open(file, 'r');
  try {
    const { size } = await fh.stat();
    for (const max of TAIL_BYTES) {
      const len = Math.min(size, max);
      const { buffer, bytesRead } = await fh.read(Buffer.alloc(len), 0, len, size - len);
      const found = lastCodexContext(buffer.toString('utf8', 0, bytesRead));
      if (found || len === size) return found;
    }
    return null;
  } finally { await fh.close(); }
}

module.exports = { normalizeContext, lastCodexContext, readCodexContext };
