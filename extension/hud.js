'use strict';
/**
 * Vị trí HUD "Amee · …" trên trang Gemini: viên nhỏ, kéo thả được và tự tránh che nút/ô nhập/chữ của trang.
 * Chỉ gồm hàm thuần (không đụng DOM thật ngoài phần tử được truyền vào) để test được bằng node.
 */
(function (root) {
  // Thứ tự ưu tiên khi chọn chỗ tự động; hoà điểm thì lấy chỗ đứng trước.
  const CANDIDATES = ['bottom-right', 'bottom-left', 'top-center', 'right-middle', 'left-middle', 'bottom-center', 'top-right', 'top-left'];

  // Phần tử người dùng có thể bấm/gõ vào.
  const INTERACTIVE = 'button, a[href], input, textarea, select, [role="button"], [role="link"], [role="menuitem"], [role="menuitemradio"], [role="tab"], [role="textbox"], [role="switch"], [role="checkbox"], [contenteditable="true"], rich-textarea, gem-button, mat-icon';

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  /** Giữ HUD (w×h) nằm trọn trong khung nhìn vw×vh, cách mép `margin`. */
  function clampPosition(pos, vw, vh, w, h, margin = 8) {
    const maxLeft = Math.max(margin, vw - w - margin);
    const maxTop = Math.max(margin, vh - h - margin);
    return { left: Math.round(clamp(Number(pos && pos.left) || 0, margin, maxLeft)), top: Math.round(clamp(Number(pos && pos.top) || 0, margin, maxTop)) };
  }

  /** Toạ độ góc trên-trái của từng chỗ đặt ứng viên. */
  function candidatePositions(vw, vh, w, h, margin = 8) {
    const right = vw - w - margin, bottom = vh - h - margin;
    const cx = Math.round((vw - w) / 2), cy = Math.round((vh - h) / 2);
    const map = {
      'bottom-right': { left: right, top: bottom },
      'bottom-left': { left: margin, top: bottom },
      'top-center': { left: cx, top: margin },
      'right-middle': { left: right, top: cy },
      'left-middle': { left: margin, top: cy },
      'bottom-center': { left: cx, top: bottom },
      'top-right': { left: right, top: margin },
      'top-left': { left: margin, top: margin }
    };
    return CANDIDATES.map(name => ({ name, ...clampPosition(map[name], vw, vh, w, h, margin) }));
  }

  /** Các điểm lấy mẫu phủ khắp hình chữ nhật (lưới cols×rows, lùi vào trong 2px). */
  function samplePoints(rect, cols = 4, rows = 2) {
    const pts = [];
    const x0 = rect.left + 2, y0 = rect.top + 2, x1 = rect.left + rect.width - 2, y1 = rect.top + rect.height - 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        pts.push({ x: Math.round(cols === 1 ? (x0 + x1) / 2 : x0 + (x1 - x0) * c / (cols - 1)), y: Math.round(rows === 1 ? (y0 + y1) / 2 : y0 + (y1 - y0) * r / (rows - 1)) });
      }
    }
    return pts;
  }

  /** Phần tử đáng tránh: nút/ô nhập/liên kết… hoặc chữ hiển thị (có nút văn bản trực tiếp không rỗng). */
  function isBlockingElement(el, isOwnUi) {
    if (!el || el.nodeType !== 1) return false;
    if (isOwnUi && isOwnUi(el)) return false;
    try { if (el.closest && el.closest(INTERACTIVE)) return true; } catch (_) {}
    for (const n of Array.from(el.childNodes || [])) {
      if (n.nodeType === 3 && String(n.textContent || '').trim()) return true;
    }
    const tag = String(el.tagName || '').toLowerCase();
    return tag === 'img' || tag === 'video' || tag === 'canvas' || tag === 'svg';
  }

  /**
   * Chọn chỗ đặt ít che nhất. score(pos) trả số điểm bị che (0 = trống).
   * Trả { name, left, top, score }.
   */
  function choosePosition({ vw, vh, w, h, margin = 8, score }) {
    let best = null;
    for (const cand of candidatePositions(vw, vh, w, h, margin)) {
      const s = Number(score(cand)) || 0;
      if (!best || s < best.score) best = { ...cand, score: s };
      if (s === 0) break;
    }
    return best;
  }

  /** Vị trí đã lưu → chỉ nhận số hữu hạn, còn lại là null (tự chọn). */
  function sanitizeSaved(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const left = Number(raw.left), top = Number(raw.top);
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
    return { left: Math.round(left), top: Math.round(top) };
  }

  const api = { CANDIDATES, INTERACTIVE, clampPosition, candidatePositions, samplePoints, isBlockingElement, choosePosition, sanitizeSaved };
  root.__gpsHud = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
