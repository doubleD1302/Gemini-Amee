'use strict';
/**
 * Xem trước web nội bộ (Giai đoạn 3, mục 2): mở dev server của project trong một cửa sổ riêng và chụp màn hình để gửi lại cho Gemini.
 *
 * An toàn (tùy chọn và luôn hỏi quyền):
 *  - CHỈ http(s) tới localhost / 127.0.0.1 / [::1] / *.localhost; không file:, data:, javascript:, không có user:pass@ trong URL,
 *    không chuyển hướng sang host khác (will-navigate/will-redirect bị chặn), không mở cửa sổ phụ, không tải xuống.
 *  - Cửa sổ sandbox, contextIsolation, KHÔNG nodeIntegration, phiên (partition) trong bộ nhớ tách khỏi giao diện Amee:
 *    không dùng chung cookie/localStorage; mọi quyền (camera, vị trí, thông báo...) bị từ chối.
 *  - Mở trang và chụp màn hình do NGƯỜI DÙNG bấm, hoặc do agent đề xuất qua tool `preview_open` / `preview_screenshot` (kind 'exec' ⇒ luôn
 *    qua thẻ duyệt, không có chế độ tự duyệt). Ảnh chụp có thể chứa dữ liệu nhạy cảm của ứng dụng nên chỉ rời máy khi đã được duyệt.
 *  - Ảnh đi vào hệ thống đính kèm (attachments.cjs): kiểm tra magic bytes, giới hạn dung lượng, không ghi vào project.
 * Lớp này không import electron: BrowserWindow được truyền vào (factory) nên test được bằng cửa sổ giả.
 */

const PARTITION = 'gps-web-preview';   // không có tiền tố "persist:" → phiên trong bộ nhớ
const MAX_WIDTH = 1280;
const MAX_URL = 2000;
const MAX_LOGS = 80;

function cleanLogText(s, max = 600) {
  return String(s == null ? '' : s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ').trim().slice(0, max);
}
function normalizeLevel(lv) {
  if (typeof lv === 'string') {
    const low = lv.toLowerCase();
    if (low === 'error' || low === 'err') return 'error';
    if (low === 'warning' || low === 'warn') return 'warning';
    return 'info';
  }
  if (lv >= 3) return 'error';
  if (lv === 2) return 'warning';
  return 'info';
}

/** Chuẩn hoá + kiểm tra URL xem trước. Ném lỗi tiếng Việt nếu không phải localhost an toàn. */
function validateUrl(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) throw new Error('Hãy nhập địa chỉ trang xem trước, ví dụ http://localhost:5173');
  if (raw.length > MAX_URL) throw new Error('Địa chỉ quá dài.');
  // "localhost:5173" không phải một scheme: dấu ':' theo sau bởi cổng (toàn chữ số) → thiếu scheme, thêm http://.
  // Mọi scheme thật (file:, javascript:, data:...) vẫn bị từ chối ở bước kiểm tra protocol/host bên dưới.
  const withScheme = /^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i.test(raw) ? raw : `http://${raw}`;
  let u;
  try { u = new URL(withScheme); } catch { throw new Error('Địa chỉ không hợp lệ.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Chỉ hỗ trợ http:// hoặc https:// tới máy này.');
  if (u.username || u.password) throw new Error('Địa chỉ không được chứa tên đăng nhập/mật khẩu.');
  if (!isLocalHost(u.hostname)) throw new Error('Chỉ xem trước được trang chạy trên máy này (localhost, 127.0.0.1 hoặc [::1]).');
  return u.href;
}

function isLocalHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1' || /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.localhost$/.test(h);
}

/** Điều hướng bên trong cửa sổ xem trước: cùng điều kiện như khi mở. */
function isAllowedNavigation(url) {
  try { validateUrl(url); return true; } catch { return false; }
}

class WebPreview {
  /**
   * @param deps { createWindow(options) -> window }  window cần: webContents{ session, setWindowOpenHandler, on, loadURL, capturePage, getTitle, getURL, isDestroyed }, on, close, isDestroyed
   */
  constructor(deps) {
    this.createWindow = deps.createWindow;
    this.win = null;
    this.url = '';
    this._logs = [];
    this.onChange = deps.onChange || (() => {});
  }

  _pushLog(entry) {
    const message = cleanLogText(entry && entry.message, 600);
    if (!message) return;
    const item = {
      at: Date.now(),
      level: normalizeLevel(entry.level),
      message,
      source: cleanLogText(entry.source, 200),
      line: Number.isInteger(entry.line) && entry.line > 0 ? entry.line : 0
    };
    this._logs.push(item);
    if (this._logs.length > MAX_LOGS) this._logs.splice(0, this._logs.length - MAX_LOGS);
    this.onChange(this.status());
  }

  logs({ errorsOnly = false, limit = 40 } = {}) {
    const st = this.status();
    const max = Math.min(MAX_LOGS, Math.max(1, Number(limit) || 40));
    const errorCount = this._logs.filter(l => l.level === 'error').length;
    const filtered = errorsOnly ? this._logs.filter(l => l.level === 'error') : this._logs;
    return { open: st.open, url: st.url, total: this._logs.length, errorCount, entries: filtered.slice(-max).map(l => ({ ...l })) };
  }

  clearLogs() {
    this._logs = [];
    this.onChange(this.status());
    return this.logs();
  }

  status() {
    const open = !!(this.win && !this.win.isDestroyed());
    return { open, url: open ? this.url : '' };
  }

  async open(url) {
    const target = validateUrl(url);
    if (!this.status().open) this._create();
    this._logs = [];
    this.url = target;
    this.onChange(this.status());
    try { await this.win.webContents.loadURL(target); }
    catch (err) { throw new Error(`Không tải được ${target}: ${err && err.message ? err.message : err} (dev server đã chạy chưa?)`); }
    this.url = String(this.win.webContents.getURL() || target);
    this.onChange(this.status());
    return this.status();
  }

  _create() {
    const win = this.createWindow({
      width: 1100, height: 760, title: 'Xem trước web · Amee', autoHideMenuBar: true, show: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, partition: PARTITION, spellcheck: false }
    });
    const wc = win.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    const guard = (event, url) => { if (!isAllowedNavigation(url)) event.preventDefault(); };
    wc.on('will-navigate', guard);
    wc.on('will-redirect', guard);
    wc.on('will-attach-webview', event => event.preventDefault());
    wc.on('console-message', (...args) => {
      // Hỗ trợ cả chữ ký sự kiện mới của Electron ({ level, message, lineNumber, sourceId }) và chữ ký cũ (event, level, message, line, sourceId).
      if (args[0] && typeof args[0] === 'object' && typeof args[0].message === 'string') {
        const d = args[0];
        this._pushLog({ level: d.level, message: d.message, line: Number(d.lineNumber) || 0, source: d.sourceId || '' });
      } else {
        this._pushLog({ level: args[1], message: args[2], line: Number(args[3]) || 0, source: args[4] || '' });
      }
    });
    wc.on('did-fail-load', (_event, code, desc, failedUrl) => {
      if (code === -3) return; // ERR_ABORTED khi điều hướng lại là bình thường
      this._pushLog({ level: 'error', message: `Tải trang lỗi (${code}): ${desc || 'không rõ'}`, source: failedUrl || '' });
    });
    wc.on('render-process-gone', (_event, details) => {
      this._pushLog({ level: 'error', message: `Tiến trình trang xem trước bị dừng (${(details && details.reason) || 'crashed'}).` });
    });
    const ses = wc.session;
    if (ses) {
      if (ses.setPermissionRequestHandler) ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
      if (ses.setPermissionCheckHandler) ses.setPermissionCheckHandler(() => false);
      if (ses.on) ses.on('will-download', event => event.preventDefault());
    }
    win.on('closed', () => { this.win = null; this.url = ''; this.onChange(this.status()); });
    this.win = win;
  }

  /** Chụp trang hiện tại → PNG (thu nhỏ nếu rộng hơn 1280px). Người gọi PHẢI đã có sự duyệt. */
  async capture({ originalSize = false } = {}) {
    if (!this.status().open) throw new Error('Chưa mở trang xem trước. Hãy mở một địa chỉ localhost trước.');
    const win = this.win;
    const url = validateUrl(win.webContents.getURL());
    let img = await win.webContents.capturePage();
    if (win !== this.win || win.isDestroyed() || win.webContents.getURL() !== url) throw new Error('Trang xem trước đã thay đổi. Hãy chụp lại.');
    if (!img || (img.isEmpty && img.isEmpty())) throw new Error('Không chụp được trang (trang trống hoặc cửa sổ bị ẩn).');
    let size = img.getSize();
    if (originalSize && size.width * size.height > 12_000_000) throw new Error('Ảnh chụp vượt quá 12 triệu điểm ảnh.');
    if (!originalSize && size.width > MAX_WIDTH) {
      img = img.resize({ width: MAX_WIDTH });
      size = img.getSize();
    }
    const png = img.toPNG();
    return { png, width: size.width, height: size.height, url, title: String(this.win.webContents.getTitle() || '').slice(0, 120) };
  }

  close() {
    if (this.win && !this.win.isDestroyed()) this.win.close();
    this.win = null;
    this.url = '';
    this._logs = [];
    this.onChange(this.status());
  }
}

module.exports = { WebPreview, validateUrl, isLocalHost, isAllowedNavigation, PARTITION, MAX_WIDTH };
