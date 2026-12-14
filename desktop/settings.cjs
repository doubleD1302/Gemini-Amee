'use strict';
/**
 * Cài đặt ứng dụng (Giai đoạn 3, mục 7): cổng bridge, giới hạn số lượt/ngữ cảnh, thư mục checkpoint.
 * Lưu NGOÀI project (userData/settings.json), ghi nguyên tử; mọi giá trị đọc từ đĩa hoặc từ giao diện đều bị kẹp vào khoảng an toàn.
 * Không có cài đặt nào làm yếu bất biến an toàn (không có tuỳ chọn tự duyệt lệnh, tắt duyệt, v.v.).
 *
 * Áp dụng ngay: maxTurns, contextBudgetTokens, contextFiles, contextChars.
 * Ngân sách ngữ cảnh tính bằng TOKEN (ước lượng ~3,5 ký tự/token, khớp ContextMeter); bản cũ lưu `contextBudgetChars` được tự chuyển đổi.
 * Áp dụng khi mở lại ứng dụng: bridgePort (cần ghép nối lại extension), checkpointDir.
 */
const fs = require('node:fs');
const path = require('node:path');
const { normalizeReplyLanguage, REPLY_LANGUAGES } = require('./language.cjs');
const { MODES: DELIVERY_MODES, normalizeMode: normalizeDeliveryMode } = require('./delivery.cjs');

const DEFAULTS = Object.freeze({
  maxTurns: 25, contextBudgetTokens: 70000, contextFiles: 12, contextChars: 48000, bridgePort: 47821, checkpointDir: '',
  // Agent tự áp dụng thao tác TẠO/SỬA FILE (luôn có checkpoint hoàn tác). Người dùng chọn bật mặc định (2026-12-09).
  // KHÔNG ảnh hưởng lệnh terminal/tiến trình/git commit/xem trước: các tool `exec` luôn cần duyệt.
  autoApplyEdits: true,
  autoRunCommands: true,
  // Tự chuyển việc sang profile CLI cùng loại còn hạn mức khi profile đang chạy hết hạn mức (desktop/cli-switch.cjs).
  cliAutoSwitch: true,
  // Điều khiển từ điện thoại qua mạng LAN: TẮT mặc định; bật/tắt và đổi cổng áp dụng ngay.
  remoteEnabled: false,
  remotePort: 47823,
  // Ngôn ngữ AI trả lời (Chat + Agent): 'auto' = theo câu hỏi. Xem desktop/language.cjs.
  replyLanguage: 'auto',
  // Tự kiểm tra + tải bản mới từ GitHub Releases (người dùng chọn bật mặc định 2026-12-10); chỉ CÀI khi người dùng bấm.
  autoUpdate: true,
  // Prompt dài vào Gemini Web: 'auto' = chuyển phần dữ liệu sang tệp .txt khi cả prompt dài hơn ngưỡng (và khi tự gửi lại lượt bị treo),
  // 'inline' = luôn gửi thẳng, 'file' = luôn dùng tệp khi có dữ liệu. Ngưỡng theo phép đo 10/12/2026 (desktop/delivery.cjs).
  promptDelivery: 'auto',
  fileDeliveryThreshold: 48000
});
const BOOL_KEYS = Object.freeze(['autoApplyEdits', 'autoRunCommands', 'cliAutoSwitch', 'remoteEnabled', 'autoUpdate']);
const RANGES = Object.freeze({
  maxTurns: [5, 100], contextBudgetTokens: [6000, 1000000], contextFiles: [1, 40], contextChars: [8000, 200000], bridgePort: [1025, 65535], remotePort: [1025, 65535],
  fileDeliveryThreshold: [8000, 400000]
});
const CHARS_PER_TOKEN = 3.5;   // phải khớp desktop/context.cjs
/** Ngân sách ký tự cho ContextMeter từ cài đặt token. */
function budgetCharsFromSettings(s) { return Math.round(s.contextBudgetTokens * CHARS_PER_TOKEN); }
const RESTART_KEYS = Object.freeze(['bridgePort', 'checkpointDir']);
const MAX_FILE_BYTES = 64 * 1024;

function clampInt(v, [min, max], dflt) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? parseInt(v, 10) : NaN;
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function isInside(base, target) {
  const rel = path.relative(base, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Thư mục checkpoint: tuyệt đối, KHÔNG nằm trong project (bất biến: checkpoint ngoài project), không phải thư mục gốc ổ đĩa,
 * tạo được và ghi được. Trả về đường dẫn chuẩn hoá. Rỗng = dùng mặc định trong userData.
 */
function validateCheckpointDir(dir, projectRoot) {
  const raw = String(dir == null ? '' : dir).trim();
  if (!raw) return '';
  if (raw.includes('\0') || raw.length > 500) throw new Error('Đường dẫn thư mục checkpoint không hợp lệ.');
  if (!path.isAbsolute(raw)) throw new Error('Thư mục checkpoint phải là đường dẫn tuyệt đối.');
  const abs = path.resolve(raw);
  if (path.parse(abs).root === abs) throw new Error('Không dùng thư mục gốc của ổ đĩa làm nơi lưu checkpoint.');
  if (projectRoot) {
    let real;
    try { real = fs.realpathSync(projectRoot); } catch { real = projectRoot; }
    if (isInside(real, abs) || isInside(abs, real)) throw new Error('Thư mục checkpoint phải nằm NGOÀI thư mục dự án (và không được chứa dự án).');
  }
  try {
    fs.mkdirSync(abs, { recursive: true });
    const probe = path.join(abs, `.gps-write-test-${process.pid}`);
    fs.writeFileSync(probe, 'x');
    fs.rmSync(probe, { force: true });
  } catch (err) { throw new Error(`Không ghi được vào thư mục checkpoint: ${err.message}`); }
  return abs;
}

/** Chuẩn hoá một object cài đặt thô (không kiểm tra thư mục checkpoint trên đĩa; việc đó làm ở set()/khởi động). */
function sanitize(raw) {
  const r0 = raw && typeof raw === 'object' ? raw : {};
  // Di trú: bản cũ lưu ngân sách bằng KÝ TỰ (contextBudgetChars) → đổi sang token.
  const r = r0.contextBudgetTokens === undefined && typeof r0.contextBudgetChars === 'number' ? { ...r0, contextBudgetTokens: Math.round(r0.contextBudgetChars / CHARS_PER_TOKEN) } : r0;
  const out = {};
  for (const k of Object.keys(RANGES)) out[k] = clampInt(r[k], RANGES[k], DEFAULTS[k]);
  out.checkpointDir = typeof r.checkpointDir === 'string' && r.checkpointDir.length <= 500 && !r.checkpointDir.includes('\0') ? r.checkpointDir.trim() : '';
  for (const k of BOOL_KEYS) out[k] = typeof r[k] === 'boolean' ? r[k] : DEFAULTS[k];
  out.replyLanguage = normalizeReplyLanguage(r.replyLanguage);
  out.promptDelivery = normalizeDeliveryMode(r.promptDelivery);
  return out;
}

class SettingsStore {
  constructor(file) { this.file = file; this.value = this._read(); }
  _read() {
    try {
      if (fs.statSync(this.file).size > MAX_FILE_BYTES) return { ...DEFAULTS };
      return sanitize(JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch { return { ...DEFAULTS }; }
  }
  get() { return { ...this.value }; }
  /**
   * Áp dụng một phần cài đặt. Giá trị số sai kiểu/ngoài khoảng bị từ chối bằng lỗi rõ ràng (không âm thầm kẹp).
   * @returns {{ settings: object, restartRequired: string[] }}
   */
  set(patch, { projectRoot = null } = {}) {
    const p = patch && typeof patch === 'object' ? patch : {};
    const next = { ...this.value };
    for (const k of Object.keys(p)) {
      if (!(k in DEFAULTS)) throw new Error(`Cài đặt không tồn tại: ${k}`);
      if (k === 'checkpointDir') { next.checkpointDir = validateCheckpointDir(p[k], projectRoot); continue; }
      if (k === 'replyLanguage') {
        if (normalizeReplyLanguage(p[k]) !== p[k]) throw new Error(`${LABELS[k]} không hợp lệ.`);
        next[k] = p[k];
        continue;
      }
      if (k === 'promptDelivery') {
        if (!DELIVERY_MODES.includes(p[k])) throw new Error(`${LABELS[k]} không hợp lệ.`);
        next[k] = p[k];
        continue;
      }
      if (BOOL_KEYS.includes(k)) {
        if (typeof p[k] !== 'boolean') throw new Error(`${LABELS[k]} phải là bật/tắt.`);
        next[k] = p[k];
        continue;
      }
      const [min, max] = RANGES[k];
      const n = typeof p[k] === 'number' ? p[k] : typeof p[k] === 'string' && /^\s*\d+\s*$/.test(p[k]) ? parseInt(p[k], 10) : NaN;
      if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${LABELS[k]} phải là số nguyên từ ${min.toLocaleString('vi-VN')} đến ${max.toLocaleString('vi-VN')}.`);
      next[k] = n;
    }
    const restartRequired = RESTART_KEYS.filter(k => next[k] !== this.value[k]);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
    this.value = next;
    return { settings: { ...next }, restartRequired };
  }
  reset() {
    try { fs.rmSync(this.file, { force: true }); } catch { /* ignore */ }
    this.value = { ...DEFAULTS };
    return this.get();
  }
}

const LABELS = {
  maxTurns: 'Số lượt tối đa mỗi lần chạy', contextBudgetTokens: 'Ngân sách ngữ cảnh mỗi cuộc trò chuyện (token)', contextFiles: 'Số file tối đa gửi kèm',
  contextChars: 'Số ký tự tối đa gửi kèm', bridgePort: 'Cổng bridge', checkpointDir: 'Thư mục checkpoint',
  autoApplyEdits: 'Agent tự ghi/tạo/xoá file (có hoàn tác)',
  autoRunCommands: 'Toàn quyền: Agent tự chạy lệnh terminal (lệnh nguy hiểm vẫn hỏi)',
  cliAutoSwitch: 'Tự chuyển profile CLI cùng loại khi hết hạn mức',
  remoteEnabled: 'Điều khiển từ điện thoại (mạng LAN)',
  autoUpdate: 'Tự kiểm tra và tải bản mới từ GitHub',
  remotePort: 'Cổng điều khiển từ xa',
  replyLanguage: 'Ngôn ngữ AI trả lời',
  promptDelivery: 'Cách gửi prompt dài',
  fileDeliveryThreshold: 'Ngưỡng chuyển sang tệp .txt (ký tự)'
};

module.exports = { REPLY_LANGUAGES, SettingsStore, budgetCharsFromSettings, DEFAULTS, RANGES, RESTART_KEYS, LABELS, BOOL_KEYS, sanitize, validateCheckpointDir, clampInt };
