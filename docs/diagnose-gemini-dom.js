/* Tự sinh bởi scripts/make-diagnostic-snippet.cjs — đừng sửa tay. */
'use strict';
/**
 * Bảng bộ chọn DOM của Gemini Web + logic tìm phần tử + chẩn đoán.
 * - Toàn bộ selector nằm trong SELECTORS (mỗi mục là danh sách ứng viên theo thứ tự ưu tiên).
 * - Các hàm find* nhận `doc` (document hoặc đối tượng giả có querySelectorAll) nên test được không cần jsdom.
 * - diagnose() thử TỪNG ứng viên và báo cái nào khớp/không khớp/lỗi cú pháp.
 * Lưu ý: các selector vẫn là phỏng đoán cho tới khi chạy trên Gemini thật — chạy "Kiểm tra bộ chọn".
 */
(function (root) {
  const SELECTORS = {
    composer: [
      'rich-textarea .ql-editor[contenteditable="true"]',
      '.ql-editor[contenteditable="true"]',
      '[role="textbox"][contenteditable="true"]',
      'div[contenteditable="true"][data-placeholder]',
      'div[contenteditable="true"]',
      'textarea[aria-label*="prompt" i]'
    ],
    // Vùng bao quanh ô nhập, dùng để giới hạn tìm nút Gửi (closest).
    composerContainer: ['.chat-input-container', '.input-area-container', '.input-area', 'rich-textarea', 'form'],
    // UI của chính extension (HUD, nút "Đề xuất ghi"): KHÔNG BAO GIỜ được coi là phần tử của Gemini.
    // Lỗi thật đã gặp: nút HUD có title "Gửi câu trả lời…" bị khớp nhầm thành nút Gửi của Gemini.
    ownUi: '#gps-bridge-hud, #gps-bridge-diag, .gps-vibe-btn',
    // Nút Gửi và nút Dừng của Gemini có thể là CÙNG một nút (đổi nhãn khi đang tạo câu trả lời).
    stopLabelParts: ['stop', 'ngừng', 'dừng'],
    sendButton: [
      '[data-test-id="send-button-container"] button',
      'div[class*="send-button-container"] button',
      'div[class*="send-button-container"] [role="button"]',
      'button.send-button',
      'button[class*="send-button"]',
      'button[data-test-id="send-button"]',
      'button[data-testid="send-button"]',
      'button[data-test-id*="send"]',
      'button[data-testid*="send"]',
      'button[aria-label="Send message"]',
      'button[aria-label="Send prompt"]',
      'button[aria-label*="Send" i]',
      'button[title*="Send" i]',
      'button[mattooltip*="Send" i]',
      'button[aria-label*="Gửi" i]',
      'button[title*="Gửi" i]',
      'button[mattooltip*="Gửi" i]',
      'button[aria-label*="Envoyer" i]',
      'button[aria-label*="Enviar" i]',
      'button[aria-label*="Senden" i]',
      'button[aria-label*="送信" i]',
      'button[aria-label*="发送" i]',
      'button[aria-label*="發送" i]',
      'button[aria-label*="보내기" i]',
      'button[aria-label*="전송" i]',
      'button[aria-label*="Отправить" i]',
      'button[aria-label*="Invia" i]',
      'button[aria-label*="Submit" i]',
      '[role="button"][aria-label*="Send" i]',
      '[role="button"][aria-label*="Gửi" i]',
      '[role="button"][data-test-id*="send"]'
    ],
    // Dự phòng theo biểu tượng (mat-icon "send") và "nút cuối cùng không phải mic/đính kèm".
    sendIconSelector: 'mat-icon, .google-symbols, svg',
    sendIconTexts: ['send', 'send_spark'],
    sendIconNameIncludes: 'send',
    sendExcludeLabels: ['mic', 'audio', 'upload', 'file', 'attach', 'thêm', 'tệp', 'tải lên', 'giọng nói', 'công cụ', 'chế độ', 'tool', 'voice', 'mode', 'settings', 'cài đặt', 'ngừng', 'stop', 'dừng'],
    stopButton: [
      // Đã xác nhận trên Gemini tiếng Việt: aria-label "Ngừng tạo câu trả lời".
      'button[aria-label*="Ngừng tạo" i]',
      '[role="button"][aria-label*="Ngừng tạo" i]',
      '[role="button"][aria-label*="Dừng tạo" i]',
      '[role="button"][aria-label*="Stop response" i]',
      '[role="button"][aria-label*="Stop generating" i]',
      '[data-test-id="stop-button"]',
      'button[aria-label*="Stop" i]',
      'button[aria-label*="Dừng" i]',
      'button[title*="Stop" i]',
      'button[title*="Dừng" i]',
      'button[data-test-id*="stop"]',
      'button[data-testid*="stop"]',
      'button[aria-label*="Arrêter" i]',
      'button[aria-label*="Detener" i]',
      'button[aria-label*="停止" i]'
    ],
    response: ['model-response', '[data-test-id="model-response"]'],
    responseContent: ['message-content', '.model-response-text', '.markdown', '.markdown-main-panel'],
    newChat: [
      '[data-test-id="new-chat-button"]',
      'a[data-test-id="new-chat-button"]',
      'button[aria-label*="New chat" i]',
      'a[aria-label*="New chat" i]',
      '[aria-label*="Cuộc trò chuyện mới" i]',
      '[aria-label*="Chat mới" i]',
      'a[href="/app"]',
      'a[href$="/app"]'
    ],
    codeBlock: ['model-response pre', '.model-response-text pre', 'message-content pre', 'code-block'],
    // Đính kèm ảnh (Giai đoạn 2, mục 7). TOÀN BỘ ứng viên dưới đây là PHỎNG ĐOÁN, chưa kiểm chứng trên Gemini thật.
    // Xem trước tệp đã đính kèm trong vùng soạn tin (dùng để xác nhận upload thành công bằng cách đếm).
    attachmentPreview: [
      'uploader-file-preview',
      'uploader-file-preview-container [data-test-id*="preview"]',
      '[data-test-id*="file-preview"]',
      '[data-test-id*="image-preview"]',
      '.file-preview-container [role="listitem"]',
      '.attachment-preview',
      '[class*="file-preview"]',
      '[class*="image-preview"]'
    ],
    fileInput: ['input[type="file"]'],
    // Nút mở menu chọn model/chế độ trên Gemini Web (đã xác nhận mẫu tiếng Việt: "Mở công cụ chọn chế độ, hiện tại là …").
    modelSwitcher: [
      'button[aria-label*="Mở công cụ chọn chế độ" i]',
      'button[aria-label*="công cụ chọn chế độ" i]',
      'button[aria-label*="chọn mô hình" i]',
      'button[aria-label*="Open mode picker" i]',
      'button[aria-label*="Open model picker" i]',
      'button[aria-label*="mode picker" i]',
      'button[aria-label*="model picker" i]',
      'button[aria-label*="model selector" i]',
      '[data-test-id="bard-mode-menu-button"]',
      'bard-mode-switcher button',
      '[data-test-id*="mode-menu"] button',
      '[data-test-id*="mode-menu"]',
      '[data-test-id*="model-switcher"] button',
      '[data-test-id*="bard-mode"] button',
      '.input-area-switch button',
      '[role="button"][aria-label*="chọn chế độ" i]',
      '[role="button"][aria-label*="mode picker" i]'
    ],
    // Chữ trên nút chọn chế độ (đã xác nhận 2026-12-09): ".picker-primary-text" = model ("Carbon"),
    // ".picker-secondary-text" = cấp độ tư duy ("Cao"); chế độ Tự động có thể không có dòng phụ.
    pickerPrimary: ['.picker-primary-text', '[class*="picker-primary"]'],
    pickerSecondary: ['.picker-secondary-text', '[class*="picker-secondary"]'],
    // Menu chế độ gốc (đã xác nhận 2026-12-09): <gem-menu data-test-id="gem-mode-menu" role="menu">, mục <gem-menu-item role="menuitemradio">
    // có ".label" (tên hiển thị) và ".sublabel" (tên model, ví dụ "4 Carbon"). Mục "Cấp độ tư duy" là role="menuitem" aria-haspopup="true",
    // mở một <gem-menu> con (Thấp / Trung bình / Cao).
    modeMenuRoot: [
      'gem-menu[data-test-id="gem-mode-menu"]',
      '[data-test-id="bard-mode-desktop-gem-menu"] > gem-menu',
      '[data-test-id="bard-mode-desktop-gem-menu"] gem-menu',
      '[data-test-id*="bard-mode"][data-test-id*="menu"] gem-menu',
      '[data-test-id*="mode-menu"][role="menu"]'
    ],
    gemMenu: ['gem-menu', '[role="menu"]'],
    gemMenuItem: ['gem-menu-item', '[role="menuitemradio"]', '[role="menuitem"]'],
    // Các mục trong menu chọn model khi popup đang mở (Angular Material CDK overlay / menuitemradio / option).
    modelMenuItem: [
      '.cdk-overlay-container [role="menuitemradio"]',
      '.cdk-overlay-container [role="menuitem"]',
      '.cdk-overlay-container [role="option"]',
      '.cdk-overlay-container button.mat-mdc-menu-item',
      'bard-mode-switcher-menu [role="menuitem"]',
      '[data-test-id*="bard-mode"] [role="menuitem"]',
      '[role="menu"] [role="menuitemradio"]',
      '[role="menu"] [role="menuitem"]',
      '[role="listbox"] [role="option"]'
    ],
    // Nút "+" (đã xác nhận 2026-12-09, tiếng Việt): <gem-icon-button class="menu-button gem-menu-button"><button aria-label="Nội dung tải lên và công cụ" aria-haspopup="menu">.
    // Menu: <gem-menu role="menu" aria-label="Tuỳ chọn trình đơn"> (không có data-test-id), mục gem-menu-item role menuitem/menuitemcheckbox
    // (".label", aria-description). Hai menu con ("Lựa chọn tải lên khác", "Các công cụ khác") là gem-menu.submenu-gem-menu trong overlay RIÊNG,
    // mở bằng sự kiện hover (pointerover/mouseover/mouseenter…). Công tắc "Trí thông minh cá nhân" là <personalization-toggle> chứa button[role=switch].
    toolsButton: [
      'gem-icon-button.menu-button button[aria-haspopup="menu"]',
      'button[aria-label="Nội dung tải lên và công cụ"]',
      'button[aria-haspopup="menu"][aria-label*="tải lên" i]',
      'button[aria-haspopup="menu"][aria-label*="upload" i]',
      'button[aria-haspopup="menu"][aria-label*="tools" i]'
    ],
    // Công cụ đang chọn hiện thành nút trong ô nhập: <gem-button data-test-id="deselect-drawer-item-gem-button"><button aria-label="Bỏ chọn Hình ảnh">.
    toolChip: [
      '[data-test-id="deselect-drawer-item-gem-button"] button',
      'toolbox-drawer gem-button.selected-item-gem-button button',
      '.toolbox-drawer-container button[aria-label^="Bỏ chọn"]',
      '.toolbox-drawer-container button[aria-label^="Deselect" i]'
    ],
    personalToggle: ['personalization-toggle button[role="switch"]', 'personalization-toggle [role="switch"]'],
    // Media trong câu trả lời. ĐÃ thấy thật: ảnh GIF = generated-video > .gif-container > img.gif-image (src blob:https://gemini…),
    // nút "Tải ảnh GIF xuống". PHỎNG ĐOÁN (chưa có mẫu thật): generated-image/single-image img, <video>, <audio>, liên kết tải tệp.
    responseMedia: [
      'generated-image img', 'single-image img', 'generated-video img', 'generated-video video', 'generated-music audio',
      'video', 'audio', 'response-element img', '.attachment-container img'
    ],
    responseFileLink: ['a[download]', 'a[href^="blob:"]'],
    // Khung media Gemini dựng TRƯỚC khi ảnh/video/nhạc có xong (ĐÃ thấy thật 2026-12-11: generated-image > div.loader rồi single-image > img).
    // Còn khung mà chưa có media bên trong ⇒ Gemini đang tạo, extension phải chờ chứ không chốt câu trả lời chỉ có chữ/trống.
    responseMediaContainer: ['generated-image', 'generated-video', 'generated-music'],
    // Tiến trình suy nghĩ (ĐÃ thấy thật 2026-12-09): trong lúc trả lời, Gemini hiện TỪNG bước một dòng
    // thinking-overlay > div.thinking-container > div.animated-thinking-content > span ("Evaluating…"); xong thì trống.
    // Giao diện cũ có khung suy nghĩ đầy đủ (model-thoughts / .thoughts-content) — giữ làm dự phòng, chưa thấy thật.
    thinkingStep: [
      'thinking-overlay .animated-thinking-content',
      'thinking-overlay .thinking-container',
      'model-thoughts .thoughts-content',
      '.thoughts-container .thoughts-content'
    ],
    // Gợi ý bước tiếp theo (ĐÃ thấy thật): <elicitations><div.elicitations-container>
    //   <div.elicitations-message role=heading>tiêu đề</div><button.elicitation-item><div.elicitation-label>…</div></button>…
    elicitations: ['elicitations .elicitations-container', 'elicitations'],
    elicitationTitle: ['.elicitations-message'],
    elicitationItem: ['button.elicitation-item', '.elicitation-item']
  };

  // Mô tả từng mục để HUD giải thích khi không tìm thấy.
  const TARGETS = [
    { key: 'composer', label: 'Ô nhập (composer)', needs: '' },
    { key: 'sendButton', label: 'Nút Gửi', needs: 'Nút Gửi thường chỉ hiện khi ô nhập có chữ — gõ vài ký tự rồi kiểm tra lại.' },
    { key: 'stopButton', label: 'Nút Dừng', needs: 'Chỉ hiện khi Gemini đang trả lời — bấm kiểm tra ngay khi nó đang viết.' },
    { key: 'response', label: 'Khối trả lời', needs: 'Cần có ít nhất một câu trả lời của Gemini trong chat.' },
    { key: 'responseContent', label: 'Nội dung trả lời', needs: 'Cần có ít nhất một câu trả lời của Gemini trong chat.' },
    { key: 'codeBlock', label: 'Khối code', needs: 'Cần có câu trả lời chứa khối code.' },
    { key: 'newChat', label: 'Nút chat mới', needs: 'Có thể nằm trong thanh bên đang thu gọn.' }
  ];

  function defaultVisible(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return true;
    try {
      if (typeof getComputedStyle === 'function' && getComputedStyle(el).display === 'contents') {
        return Array.from(el.children || []).some(c => {
          const cr = typeof c.getBoundingClientRect === 'function' ? c.getBoundingClientRect() : null;
          return !!(cr && cr.width > 0 && cr.height > 0);
        });
      }
    } catch (_) {}
    return false;
  }

  // querySelectorAll không ném lỗi ra ngoài: selector sai cú pháp được ghi nhận.
  function safeAll(scope, selector) {
    try {
      return { list: Array.from(scope.querySelectorAll(selector)), error: '' };
    } catch (e) {
      return { list: [], error: String((e && e.message) || e) };
    }
  }

  /** Ứng viên đầu tiên có phần tử (đã lọc hiển thị). reverse: lấy phần tử cuối. */
  function isOwnUi(el) {
    try { return !!(el && typeof el.closest === 'function' && el.closest(SELECTORS.ownUi)); } catch (_) { return false; }
  }

  function labelOf(el) {
    const g = n => (el && typeof el.getAttribute === 'function' && el.getAttribute(n)) || '';
    return (g('aria-label') + ' ' + g('title') + ' ' + g('mattooltip')).toLowerCase();
  }

  function isStopLike(el) {
    const label = labelOf(el);
    return SELECTORS.stopLabelParts.some(x => label.includes(x));
  }

  function findFirst(scope, candidates, { isVisible = defaultVisible, reverse = false, requireVisible = true, accept = null } = {}) {
    for (let i = 0; i < candidates.length; i++) {
      let list = safeAll(scope, candidates[i]).list.filter(e => !isOwnUi(e));
      if (accept) list = list.filter(accept);
      if (requireVisible) list = list.filter(isVisible);
      if (reverse) list = list.slice().reverse();
      if (list.length) return { el: list[0], selector: candidates[i], index: i };
    }
    return null;
  }

  function findComposer(doc, opts) {
    return findFirst(doc, SELECTORS.composer, opts);
  }

  /** Danh sách khối trả lời theo ứng viên đầu tiên có kết quả (không gộp để tránh đếm đôi). */
  function findResponses(doc) {
    const hit = findFirst(doc, SELECTORS.response, { requireVisible: false });
    if (!hit) return { els: [], selector: '', index: -1 };
    return { els: safeAll(doc, hit.selector).list, selector: hit.selector, index: hit.index };
  }

  function findResponseContent(responseEl) {
    if (!responseEl) return null;
    return findFirst(responseEl, SELECTORS.responseContent, { requireVisible: false });
  }

  function findResponseParts(responseEl) {
    const selectors = [...SELECTORS.responseContent, 'table-block', 'table', '[role="table"]'];
    const candidates = safeAll(responseEl, selectors.join(',')).list;
    const selected = new Set(candidates);
    return candidates.filter(part => {
      for (let parent = part.parentElement; parent && parent !== responseEl; parent = parent.parentElement) {
        if (selected.has(parent)) return false;
      }
      return true;
    });
  }

  function findStopButton(doc, opts) {
    return findFirst(doc, SELECTORS.stopButton, opts);
  }

  /**
   * Nút chat mới. Khi thanh bên đang thu gọn, nút vẫn có trong DOM nhưng không hiển thị
   * (quan sát thật: khớp nhưng visible=0) → dự phòng: lấy phần tử ẩn đầu tiên (via = 'hidden').
   */
  function findNewChat(doc, opts) {
    const hit = findFirst(doc, SELECTORS.newChat, opts);
    if (hit) return hit;
    const hidden = findFirst(doc, SELECTORS.newChat, Object.assign({}, opts, { requireVisible: false }));
    return hidden ? Object.assign(hidden, { via: 'hidden' }) : null;
  }

  function findCodeBlocks(doc) {
    const hit = findFirst(doc, SELECTORS.codeBlock, { requireVisible: false });
    return hit ? { els: safeAll(doc, hit.selector).list, selector: hit.selector, index: hit.index } : { els: [], selector: '', index: -1 };
  }

  /**
   * Số xem trước tệp đính kèm đang có trong vùng soạn tin (0 nếu không thấy). Chỉ dùng ứng viên khớp ĐẦU TIÊN
   * để không đếm đôi (một xem trước thường khớp nhiều selector lồng nhau). Không tính UI của extension.
   */
  function countAttachmentPreviews(doc, opts = {}) {
    const scope = opts.scope || doc;
    for (const sel of SELECTORS.attachmentPreview) {
      const list = safeAll(scope, sel).list.filter(e => !isOwnUi(e));
      if (list.length) return list.length;
    }
    return 0;
  }

  /** Các <input type=file> trong trang (thường bị ẩn; không yêu cầu hiển thị). */
  function findFileInputs(doc) {
    const out = [];
    for (const sel of SELECTORS.fileInput) for (const e of safeAll(doc, sel).list) if (!isOwnUi(e) && !out.includes(e)) out.push(e);
    return out;
  }

  // ---- Đọc & chuyển đổi Model trên Gemini Web (đồng bộ 2 chiều với Amee) ----

  const ICON_LIGATURE_RE = /^(?:keyboard_arrow_down|keyboard_arrow_up|expand_more|expand_less|arrow_drop_down|arrow_drop_up|check_circle|radio_button_checked|radio_button_unchecked|auto_awesome|spark|bolt|psychology|check|done|lock)\b/gi;
  const UPGRADE_ITEM_RE = /^(?:nâng cấp|upgrade|get gemini advanced|dùng thử|try gemini|tìm hiểu thêm|learn more|quản lý gói|manage subscription)\b/i;

  function cleanModelLabel(raw, max = 60) {
    if (!raw) return '';
    let s = String(raw).replace(/[\x00-\x1f\x7f]/g, ' ');
    if (s.includes('@')) return '';
    // Bỏ tên ligature của Material Icon thường dính ở đầu/cuối textContent
    s = s.trim().replace(ICON_LIGATURE_RE, '').trim();
    s = s.replace(/\s+(?:keyboard_arrow_down|expand_more|arrow_drop_down|check_circle|check|done)\s*$/i, '').trim();
    s = s.replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max).trim() : s;
  }

  /**
   * Trích tên model đang bật từ aria-label/title hoặc chữ hiển thị trên nút chọn chế độ của Gemini Web.
   * Ví dụ thật trên Gemini tiếng Việt: "Mở công cụ chọn chế độ, hiện tại là Hydrogen Cao" -> "Hydrogen Cao".
   * Ví dụ tiếng Anh: "Open mode picker, currently 2.5 Pro" -> "2.5 Pro".
   */
  function extractModelNameFromLabel(ariaOrTitle, innerText) {
    const rawAttr = String(ariaOrTitle || '').replace(/\s+/g, ' ').trim();
    if (rawAttr && !rawAttr.includes('@')) {
      const patterns = [
        /hiện tại là\s+([^·|]+?)$/i,
        /đang chọn\s+([^·|]+?)$/i,
        /currently(?:\s+set\s+to|\s+selected)?\s*:?\s+([^·|]+?)$/i,
        /(?:mode|model)\s+picker\s*[,:-]\s*([^·|]+?)$/i,
        /chọn\s+(?:chế độ|mô hình)\s*[,:-]\s*([^·|]+?)$/i
      ];
      for (const re of patterns) {
        const m = re.exec(rawAttr);
        if (m && m[1]) {
          // Tách mệnh đề phụ sau dấu ", " (ví dụ ", nhấn để thay đổi") nhưng giữ nguyên dấu chấm thập phân như "2.5 Pro"
          const firstClause = m[1].split(/,\s+/)[0].replace(/[.;)]+$/, '').trim();
          const cleaned = cleanModelLabel(firstClause, 60);
          if (cleaned && !/^currently\b|^hiện tại\b/i.test(cleaned)) return cleaned;
        }
      }
    }
    const fromText = cleanModelLabel(innerText, 60);
    if (fromText && !/^(?:mở công cụ|open mode|open model|chọn chế độ|mode|model)$/i.test(fromText)) {
      return fromText;
    }
    return '';
  }

  function findModelSwitcher(doc, opts = {}) {
    const isVisible = opts.isVisible || defaultVisible;
    const accept = el => !isStopLike(el);
    return findFirst(doc, SELECTORS.modelSwitcher, { isVisible, accept });
  }

  function firstText(scope, candidates, max = 60) {
    if (!scope || typeof scope.querySelector !== 'function') return '';
    for (const sel of candidates) {
      let node = null;
      try { node = scope.querySelector(sel); } catch (_) { node = null; }
      const t = node ? cleanModelLabel(node.textContent, max) : '';
      if (t) return t;
    }
    return '';
  }

  /**
   * Đọc thụ động model + cấp độ tư duy đang hiển thị trên Gemini Web (không cần click mở menu).
   * label = tên model (ví dụ "Carbon"); thinking = cấp độ tư duy ("Cao") hoặc '' nếu không có.
   * Giao diện cũ không tách 2 dòng: label = cả chuỗi trích từ aria-label, thinking = ''.
   */
  function readCurrentModel(doc, opts = {}) {
    const hit = findModelSwitcher(doc, opts);
    if (!hit || !hit.el) return null;
    const g = n => (hit.el.getAttribute && hit.el.getAttribute(n)) || '';
    const primary = firstText(hit.el, SELECTORS.pickerPrimary, 60);
    let secondary = firstText(hit.el, SELECTORS.pickerSecondary, 40);
    const aria = [g('aria-label'), g('title'), g('mattooltip')].filter(Boolean).join(' · ');
    // Giao diện 2026-12-10: dòng chính là thương hiệu "Gemini", tên model nằm ở dòng phụ ("Carbon") và nút
    // không còn hiện cấp độ tư duy (thinkingShown = false: cấp độ chỉ đọc được trong menu chế độ).
    if (primary && isBrandLabel(primary)) {
      let name = secondary;
      if (!name && aria) {
        const full = extractModelNameFromLabel(aria, '');
        name = cleanModelLabel(full.replace(/^\s*(?:google\s+)?gemini\b\s*/i, ''), 60);
      }
      if (!name) return { el: hit.el, selector: hit.selector, index: hit.index, label: primary, thinking: '', thinkingShown: false };
      const split = splitThinkingTail(name);
      return { el: hit.el, selector: hit.selector, index: hit.index, label: split.label, thinking: split.thinking, thinkingShown: Boolean(split.thinking) };
    }
    if (primary) {
      if (!secondary && aria) {
        const full = extractModelNameFromLabel(aria, '');
        const fFull = normalizeFold(full);
        const fPrimary = normalizeFold(primary);
        if (fFull && fPrimary && fFull.startsWith(fPrimary + ' ')) {
          const tail = full.slice(primary.length).trim();
          if (tail && isKnownThinkingLabel(tail)) secondary = cleanModelLabel(tail, 40);
        }
      }
      return { el: hit.el, selector: hit.selector, index: hit.index, label: primary, thinking: secondary, thinkingShown: true };
    }
    const text = (hit.el.innerText !== undefined ? hit.el.innerText : hit.el.textContent) || '';
    const label = extractModelNameFromLabel(aria, text);
    return { el: hit.el, selector: hit.selector, index: hit.index, label, thinking: '', thinkingShown: true };
  }

  function isBrandLabel(text) {
    return /^(?:google )?gemini$/.test(normalizeFold(text));
  }

  /** "Carbon Cao" -> { label: "Carbon", thinking: "Cao" }; "Carbon" -> { label: "Carbon", thinking: "" }. */
  function splitThinkingTail(text) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    for (const n of [2, 1]) {
      if (words.length <= n) continue;
      const tail = words.slice(-n).join(' ');
      if (isKnownThinkingLabel(tail)) return { label: cleanModelLabel(words.slice(0, -n).join(' '), 60), thinking: cleanModelLabel(tail, 40) };
    }
    return { label: cleanModelLabel(text, 60), thinking: '' };
  }

  // ---- Menu chế độ dạng <gem-menu> (giao diện Gemini 2026-12) ----
  const THINKING_TRIGGER_RE = /^(?:cap do tu duy|muc do tu duy|muc tu duy|do sau tu duy|tu duy|muc do suy nghi|muc suy nghi|do sau suy nghi|suy nghi|thinking level|thinking depth|thinking effort|thinking|reasoning level|reasoning effort|reasoning)\b/;

  function ownerMenu(el) {
    try { return el && typeof el.closest === 'function' ? el.closest('gem-menu, [role="menu"]') : null; } catch (_) { return null; }
  }

  function belongsToMenu(item, menu) {
    const nearest = ownerMenu(item);
    if (nearest === menu) return true;
    // Hỗ trợ cấu trúc bọc <gem-menu><div role="menu"><gem-menu-item> mà không nhận nhầm mục của menu con.
    if (nearest && menu) {
      let cur = nearest;
      while (cur && cur !== menu) {
        const tag = String(cur.tagName || '').toLowerCase();
        const role = (cur.getAttribute && cur.getAttribute('role')) || '';
        if (tag === 'gem-menu-item' || role === 'menuitem' || role === 'menuitemradio' || role === 'menuitemcheckbox') return false;
        cur = cur.parentElement;
      }
      if (cur === menu) return true;
    }
    return false;
  }

  function findModeMenuRoot(doc, opts = {}) {
    const isVisible = opts.isVisible || defaultVisible;
    const notSubmenu = el => {
      try {
        if (el.closest && el.closest('.submenu-container')) return false;
        if (el.parentElement && el.parentElement.closest && el.parentElement.closest('gem-menu, [role="menu"]')) return false;
      } catch (_) {}
      return true;
    };
    const hit = findFirst(doc, SELECTORS.modeMenuRoot, { isVisible, accept: notSubmenu });
    if (hit) return hit.el;
    // Dự phòng nếu Gemini bỏ data-test-id="gem-mode-menu" nhưng vẫn giữ các mục bard-mode-option-*.
    for (const opt of safeAll(doc, '[data-test-id^="bard-mode-option-"]').list) {
      if (isOwnUi(opt) || !isVisible(opt)) continue;
      const menu = ownerMenu(opt);
      if (menu && !isOwnUi(menu) && isVisible(menu) && notSubmenu(menu)) return menu;
    }
    return null;
  }

  /** Các mục THUỘC TRỰC TIẾP một menu (bỏ mục của menu con lồng bên trong). */
  function directMenuItems(menu, isVisible) {
    if (!menu) return [];
    const raw = safeAll(menu, SELECTORS.gemMenuItem.join(', ')).list.filter(i => belongsToMenu(i, menu)).filter(isVisible);
    if (!raw.length) return [];
    const seen = new Set(raw);
    return raw.filter(item => {
      for (let p = item.parentElement; p && p !== menu; p = p.parentElement) {
        if (seen.has(p)) return false;
      }
      return true;
    });
  }

  function itemTexts(item) {
    const label = firstText(item, ['.label', '[class*="label"]:not([class*="sublabel"])'], 80);
    const sub = firstText(item, ['.sublabel', '[class*="sublabel"]'], 140);
    if (label) return { label, sub };
    const lines = String((item.innerText !== undefined ? item.innerText : item.textContent) || '').split(/\r?\n/).map(l => cleanModelLabel(l, 140)).filter(Boolean);
    return { label: cleanModelLabel(lines[0] || '', 80), sub: cleanModelLabel(lines.slice(1).join(' · '), 140) };
  }

  function isSelectedItem(item) {
    const g = n => (item.getAttribute && item.getAttribute(n)) || '';
    const cls = ' ' + g('class').toLowerCase() + ' ';
    return g('aria-checked') === 'true' || g('aria-selected') === 'true' || cls.includes(' selected ') || cls.includes('is-selected') || cls.includes('mdc-list-item--selected');
  }

  function isThinkingTrigger(item) {
    const g = n => (item.getAttribute && item.getAttribute(n)) || '';
    const role = g('role');
    if (role === 'menuitemradio') return false;
    const { label } = itemTexts(item);
    const hp = g('aria-haspopup');
    return THINKING_TRIGGER_RE.test(normalizeFold(label)) ||
      ((hp === 'true' || hp === 'menu' || hp === 'listbox') && (role === 'menuitem' || !role));
  }

  /** "4 Carbon" -> "Carbon"; "Gemini 3 Pro" -> giữ nguyên; rỗng -> ''. Dùng làm id ổn định khớp với chữ trên nút chọn. */
  function shortModelName(sub, label) {
    const m = /^\s*\d+(?:\.\d+)?\s+([^·|]{1,40})$/.exec(String(sub || ''));
    return m ? cleanModelLabel(m[1], 40) : cleanModelLabel(label, 60);
  }

  /** Mục chọn model trong menu gem-menu gốc (không gồm "Cấp độ tư duy"). [] nếu menu kiểu mới chưa mở. */
  function findGemModeItems(doc, opts = {}) {
    const isVisible = opts.isVisible || defaultVisible;
    const root = opts.root || findModeMenuRoot(doc, { isVisible });
    if (!root) return [];
    const out = [];
    for (const item of directMenuItems(root, isVisible)) {
      if (isOwnUi(item) || isThinkingTrigger(item)) continue;
      const { label, sub } = itemTexts(item);
      if (!label) continue;
      const g = n => (item.getAttribute && item.getAttribute(n)) || '';
      const disabled = Boolean(item.disabled) || g('aria-disabled') === 'true';
      const isUpgrade = UPGRADE_ITEM_RE.test(label) || UPGRADE_ITEM_RE.test(sub);
      out.push({ el: item, id: shortModelName(sub, label), label, description: sub, selected: isSelectedItem(item), disabled, isUpgrade });
      if (out.length >= 12) break;
    }
    return out;
  }

  /** Mục "Cấp độ tư duy" trong menu chế độ đang mở (null nếu model hiện tại không có cấp độ tư duy). */
  function findThinkingTrigger(doc, opts = {}) {
    const isVisible = opts.isVisible || defaultVisible;
    const root = opts.root !== undefined ? opts.root : findModeMenuRoot(doc, { isVisible });
    if (!root) return null;
    return directMenuItems(root, isVisible).find(isThinkingTrigger) || null;
  }

  const THINKING_KNOWN_LABELS = new Set([
    'thap', 'low', 'toi thieu', 'minimal',
    'trung binh', 'medium', 'vua', 'balanced', 'can bang',
    'cao', 'high', 'rat cao', 'extra high', 'xhigh', 'toi da', 'max', 'ky luong', 'deep'
  ]);

  function isKnownThinkingLabel(label) {
    const f = normalizeFold(label);
    return Boolean(f && THINKING_KNOWN_LABELS.has(f));
  }

  function isToolsLikeMenu(menu, items) {
    if (!menu) return false;
    const g = n => (menu.getAttribute && menu.getAttribute(n)) || '';
    const aria = normalizeFold(g('aria-label'));
    if (aria && /^(?:tuy chon trinh don|menu options|tools|upload)/.test(aria)) return true;
    if (safeAll(menu, 'personalization-toggle').list.length) return true;
    for (const item of items) {
      const role = (item.getAttribute && item.getAttribute('role')) || '';
      if (role === 'menuitemcheckbox') return true;
      const { label } = itemTexts(item);
      const fold = normalizeFold(label);
      if (MORE_TOOLS_RE.test(fold) || MORE_UPLOADS_RE.test(fold)) return true;
      if (Object.values(TOOL_DEFS).some(d => d.menu.includes(fold))) return true;
      if (Object.values(UPLOAD_DEFS).some(keys => keys.includes(fold))) return true;
    }
    return false;
  }

  function extractThinkingItems(menu, isVisible) {
    const items = directMenuItems(menu, isVisible).filter(i => !isThinkingTrigger(i));
    if (!items.length || isToolsLikeMenu(menu, items)) return [];
    const out = items.map(item => {
      const { label, sub } = itemTexts(item);
      return { el: item, id: label, label, description: sub, selected: isSelectedItem(item) };
    }).filter(x => x.label);
    return out.slice(0, 8);
  }

  /** Các cấp độ tư duy trong menu con đang mở: [{ el, id, label, description, selected }]. */
  function findThinkingMenuItems(doc, opts = {}) {
    const isVisible = opts.isVisible || defaultVisible;
    const root = findModeMenuRoot(doc, { isVisible });
    const trigger = findThinkingTrigger(doc, { isVisible, root });

    const seen = new Set();
    const directMenus = [];
    const addMenu = m => {
      if (!m || m === root || isOwnUi(m) || seen.has(m)) return;
      seen.add(m);
      directMenus.push(m);
    };
    const addContainerMenus = container => {
      if (!container) return;
      const tag = String(container.tagName || '').toLowerCase();
      const role = (container.getAttribute && container.getAttribute('role')) || '';
      if (tag === 'gem-menu' || role === 'menu' || role === 'listbox') addMenu(container);
      for (const m of safeAll(container, 'gem-menu, [role="menu"], [role="listbox"]').list) addMenu(m);
    };

    if (trigger) {
      // 0. Mục mở rộng tại chỗ (ảnh chụp Gemini Web 2026-12-10): gem-menu-item.expandable[aria-expanded] chứa các mức
      //    ngay trong div.expand-content của chính nó, không có gem-menu con.
      const inline = safeAll(trigger, SELECTORS.gemMenuItem.join(', ')).list
        .filter(i => i !== trigger && !isOwnUi(i) && !isThinkingTrigger(i) && isVisible(i));
      if (inline.length) {
        const out = inline.map(item => {
          const { label, sub } = itemTexts(item);
          return { el: item, id: label, label, description: sub, selected: isSelectedItem(item) };
        }).filter(x => x.label);
        if (out.length) return out.slice(0, 8);
      }
      // 1. Menu con lồng trực tiếp trong mục "Cấp độ tư duy" (ảnh chụp Gemini Web 2026-12-09).
      for (const m of safeAll(trigger, 'gem-menu, [role="menu"], [role="listbox"]').list) addMenu(m);
      // 2. Menu con liên kết qua aria-controls / aria-owns (có thể là chính menu hoặc div bọc ngoài trong overlay).
      const idSources = [trigger].concat(safeAll(trigger, '[aria-controls], [aria-owns]').list);
      for (const src of idSources) {
        for (const attr of ['aria-controls', 'aria-owns']) {
          const raw = src.getAttribute && src.getAttribute(attr);
          if (!raw) continue;
          for (const id of String(raw).split(/\s+/).filter(Boolean)) {
            const el = (typeof doc.getElementById === 'function' ? doc.getElementById(id) : null) ||
              safeAll(doc, `[id="${id.replace(/["\\]/g, '\\$&')}"]`).list[0];
            if (el) addContainerMenus(el);
          }
        }
      }
      // 3. Khối .submenu-container nằm cạnh mục trigger hoặc cạnh gem-mode-menu trong cùng popover.
      const scopes = [trigger.parentElement, root && root.parentElement].filter(Boolean);
      for (const sc of scopes) {
        for (const box of safeAll(sc, '.submenu-container, [class*="submenu"]').list) addContainerMenus(box);
      }
      for (const menu of directMenus) {
        if (!isVisible(menu)) continue;
        const out = extractThinkingItems(menu, isVisible);
        if (out.length) return out;
      }
    }

    // 4. Menu con nằm trong CDK overlay riêng (ví dụ gem-menu.submenu-gem-menu không có aria-controls).
    //    Loại tuyệt đối menu công cụ ("+") và chỉ nhận menu radio / nhãn cấp độ tư duy.
    if (trigger || opts.allowStandalone) {
      const overlayMenus = safeAll(doc, 'gem-menu, [role="menu"], [role="listbox"]').list
        .filter(m => m !== root && !isOwnUi(m) && !seen.has(m) && isVisible(m));
      const triggerOpen = Boolean(trigger && (
        (trigger.getAttribute && trigger.getAttribute('aria-expanded') === 'true') ||
        String((trigger.getAttribute && trigger.getAttribute('class')) || '').toLowerCase().includes('active')
      ));
      for (const menu of overlayMenus) {
        const rawItems = directMenuItems(menu, isVisible).filter(i => !isThinkingTrigger(i));
        if (!rawItems.length || isToolsLikeMenu(menu, rawItems)) continue;
        const out = rawItems.map(item => {
          const { label, sub } = itemTexts(item);
          return { el: item, id: label, label, description: sub, selected: isSelectedItem(item) };
        }).filter(x => x.label);
        if (!out.length) continue;
        const cls = String((menu.getAttribute && menu.getAttribute('class')) || '').toLowerCase();
        const allRadio = rawItems.every(i => {
          const r = (i.getAttribute && i.getAttribute('role')) || '';
          return r === 'menuitemradio' || r === 'option' || r === 'radio';
        });
        const thinkingHits = out.filter(x => isKnownThinkingLabel(x.label)).length;
        if (
          thinkingHits >= 2 ||
          (thinkingHits >= 1 && allRadio) ||
          (triggerOpen && allRadio && (cls.includes('submenu') || !out.some(x => /^\s*\d+(?:\.\d+)?\s+/.test(x.description))))
        ) {
          return out.slice(0, 8);
        }
      }
    }

    // 5. Bộ chọn cấp độ tư duy hiển thị trực tiếp bên trong menu chế độ (radiogroup / nút chuyển chế độ).
    const inlineScope = root || (opts.allowStandalone ? doc : null);
    if (inlineScope) {
      const candidates = safeAll(inlineScope, '[role="radio"], [role="tab"], mat-button-toggle button, button').list
        .filter(e => !isOwnUi(e) && !(e.closest && e.closest('[data-test-id="bard-mode-menu-button"]')) && isVisible(e));
      const matched = [];
      const seenLabels = new Set();
      for (const el of candidates) {
        const { label, sub } = itemTexts(el);
        const fold = normalizeFold(label);
        if (!fold || seenLabels.has(fold) || !isKnownThinkingLabel(label)) continue;
        seenLabels.add(fold);
        const pressed = el.getAttribute && el.getAttribute('aria-pressed') === 'true';
        matched.push({ el, id: label, label, description: sub, selected: isSelectedItem(el) || pressed });
      }
      if (matched.length >= 2) return matched.slice(0, 8);
    }

    // 6. Chế độ drill-down: bấm "Cấp độ tư duy" thay thế trực tiếp các mục bên trong menu chế độ.
    if (opts.allowStandalone && root) {
      const items = directMenuItems(root, isVisible).filter(i => !isThinkingTrigger(i));
      const out = items.map(item => {
        const { label, sub } = itemTexts(item);
        return { el: item, id: label, label, description: sub, selected: isSelectedItem(item) };
      }).filter(x => x.label && isKnownThinkingLabel(x.label));
      if (out.length >= 2) return out.slice(0, 8);
    }

    return [];
  }

  const THINKING_ALIASES = [
    ['thap', 'low', 'nhanh', 'fast', 'minimal', 'toi thieu'],
    ['trung binh', 'medium', 'vua', 'balanced', 'can bang'],
    ['cao', 'high', 'ky luong', 'max', 'deep', 'rat cao', 'extra high', 'xhigh', 'toi da']
  ];
  /** Khớp cấp độ tư duy theo tên (không dấu, không phân biệt hoa/thường) hoặc từ đồng nghĩa Anh/Việt. */
  function matchThinkingOption(options, target) {
    if (!Array.isArray(options) || !options.length || !target) return null;
    const t = normalizeFold(target);
    const exact = options.find(o => normalizeFold(o.label) === t || normalizeFold(o.id) === t);
    if (exact) return exact;
    const group = THINKING_ALIASES.find(g => g.includes(t));
    if (group) return options.find(o => group.includes(normalizeFold(o.label))) || null;
    return null;
  }

  function normalizeFold(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Đọc danh sách các tuỳ chọn model trong menu popup đang mở của Gemini Web.
   * Trả về mảng [{ el, id, label, description, selected, disabled, isUpgrade }].
   */
  function findModelMenuItems(doc, opts = {}) {
    const isVisible = opts.isVisible || defaultVisible;
    const root = findModeMenuRoot(doc, { isVisible });
    if (root) return findGemModeItems(doc, { root, isVisible });
    let rawEls = [];
    for (const sel of SELECTORS.modelMenuItem) {
      // Legacy overlays have no gem-menu. A modern tools or thinking menu can
      // remain visible while the mode picker closes and must never supply models.
      const list = safeAll(doc, sel).list.filter(e => !isOwnUi(e) && !e.closest?.('gem-menu')).filter(isVisible);
      if (list.length) { rawEls = list; break; }
    }
    if (!rawEls.length) return [];

    const current = opts.currentLabel || (readCurrentModel(doc, { isVisible }) || {}).label || '';
    const currentNorm = normalizeFold(current);
    const seen = new Set();
    const out = [];

    for (const item of rawEls) {
      const g = n => (item.getAttribute && item.getAttribute(n)) || '';
      const cls = g('class').toLowerCase();
      const disabled = Boolean(item.disabled) || g('aria-disabled') === 'true' || item.hasAttribute?.('disabled') || cls.includes('disabled');

      // Ưu tiên tách dòng tiêu đề và dòng mô tả phụ
      let titleText = '';
      let descText = '';
      const titleNode = item.querySelector && item.querySelector('[data-test-id*="title"], [class*="mode-title"], [class*="model-title"], [class*="item-title"], strong, b');
      const descNode = item.querySelector && item.querySelector('[data-test-id*="desc"], [data-test-id*="subtitle"], [class*="description"], [class*="subtitle"], small');
      if (titleNode && titleNode.textContent) {
        titleText = cleanModelLabel(titleNode.textContent, 60);
      }
      if (descNode && descNode.textContent) {
        descText = cleanModelLabel(descNode.textContent, 140);
      }

      const rawFull = String((item.innerText !== undefined ? item.innerText : item.textContent) || '');
      const lines = rawFull
        .split(/\r?\n/)
        .map(l => cleanModelLabel(l, 140))
        .filter(Boolean);

      if (!titleText && lines.length > 0) {
        titleText = cleanModelLabel(lines[0], 60);
        if (!descText && lines.length > 1) descText = cleanModelLabel(lines.slice(1).join(' · '), 140);
      }
      if (!titleText) {
        titleText = cleanModelLabel(g('aria-label') || g('title'), 60);
      }
      if (!titleText) continue;

      const norm = normalizeFold(titleText);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);

      const checkIcon = item.querySelector && item.querySelector('mat-icon, .google-symbols');
      const iconTxt = checkIcon ? String(checkIcon.textContent || '').trim().toLowerCase() : '';
      const selected =
        g('aria-checked') === 'true' ||
        g('aria-selected') === 'true' ||
        cls.includes('is-selected') ||
        cls.includes('mdc-list-item--selected') ||
        iconTxt === 'check' ||
        iconTxt === 'check_circle' ||
        iconTxt === 'done' ||
        iconTxt === 'radio_button_checked' ||
        Boolean(currentNorm && norm === currentNorm);

      const isUpgrade = UPGRADE_ITEM_RE.test(titleText) || UPGRADE_ITEM_RE.test(descText);
      out.push({
        el: item,
        id: titleText,
        label: titleText,
        description: descText && descText !== titleText ? descText : '',
        selected,
        disabled,
        isUpgrade
      });
      if (out.length >= 12) break;
    }
    return out;
  }

  const MODEL_PRESET_KEYWORDS = {
    'gemini-flash': ['flash', 'nhanh', 'fast', 'toc do', 'lite', 'tieu chuan', 'standard', 'low', 'thap'],
    'gemini-thinking': ['thinking', 'think', 'suy luan', 'tu duy', 'reasoning', 'deep think', 'phan tich'],
    'gemini-pro': ['pro', 'advanced', 'ultra', 'cao', 'high', 'chuyen sau', 'deep']
  };

  /**
   * Tìm mục model phù hợp nhất với yêu cầu `target` (hỗ trợ cả tên thật từ Gemini Web lẫn preset gemini-pro/flash/thinking).
   */
  function matchModelOption(options, target) {
    if (!Array.isArray(options) || !options.length || !target) return null;
    const rawTarget = String(target).replace(/^web:/i, '').trim();
    if (!rawTarget || rawTarget.toLowerCase() === 'auto') return null;
    const targetNorm = normalizeFold(rawTarget);
    const candidates = options.filter(o => o && !o.disabled && !o.isUpgrade);
    if (!candidates.length) return null;

    // 1. Khớp chính xác theo id hoặc label
    const exact = candidates.find(o => normalizeFold(o.id) === targetNorm || normalizeFold(o.label) === targetNorm);
    if (exact) return exact;

    // 2. Khớp chuỗi con trực tiếp trên tên hiển thị (ví dụ "2.5 Pro" khớp "Gemini 2.5 Pro")
    const sub = candidates.find(o => {
      const l = normalizeFold(o.label);
      return l && (l.includes(targetNorm) || (targetNorm.length >= 4 && targetNorm.includes(l)));
    });
    if (sub) return sub;

    // 3. Khớp theo họ preset ngữ nghĩa (gemini-pro / gemini-flash / gemini-thinking)
    const presetKey = Object.keys(MODEL_PRESET_KEYWORDS).find(k => k === targetNorm || targetNorm === k.replace('gemini-', ''));
    const keywords = presetKey ? MODEL_PRESET_KEYWORDS[presetKey] : null;
    if (keywords) {
      // Ưu tiên khớp trong label trước, sau đó mới xét tới description
      for (const kw of keywords) {
        const hitLabel = candidates.find(o => normalizeFold(o.label).includes(kw));
        if (hitLabel) return hitLabel;
      }
      for (const kw of keywords) {
        const hitDesc = candidates.find(o => normalizeFold(o.description).includes(kw));
        if (hitDesc) return hitDesc;
      }
    }
    return null;
  }

  function isIconSend(icon) {
    const text = (icon.textContent || '').trim().toLowerCase();
    const iconName = ((icon.getAttribute && icon.getAttribute('data-mat-icon-name')) || '').toLowerCase();
    return SELECTORS.sendIconTexts.includes(text) || (iconName && iconName.includes(SELECTORS.sendIconNameIncludes));
  }

  /**
   * Nút Gửi. Trả về { el, via, selector } hoặc null.
   * via: container:selector | container:icon | container:last-button | global:selector | global:icon
   */
  function findSendButton(doc, opts = {}) {
    const isVisible = opts.isVisible || defaultVisible;
    const notStop = el => !isStopLike(el);
    const composer = opts.composer !== undefined ? opts.composer : (findComposer(doc, { isVisible }) || {}).el || null;
    let container = null;
    if (composer) {
      try { container = composer.closest(SELECTORS.composerContainer.join(', ')); } catch (_) { container = null; }
      if (!container) container = composer.parentElement && composer.parentElement.parentElement && composer.parentElement.parentElement.parentElement;
    }

    if (container) {
      const hit = findFirst(container, SELECTORS.sendButton, { isVisible, accept: notStop });
      if (hit) return { el: hit.el, via: 'container:selector', selector: hit.selector };
      for (const icon of safeAll(container, SELECTORS.sendIconSelector).list) {
        if (isIconSend(icon)) {
          const btn = icon.closest && icon.closest('button, [role="button"]');
          if (btn && isVisible(btn) && notStop(btn)) return { el: btn, via: 'container:icon', selector: SELECTORS.sendIconSelector };
        }
      }
      // Heuristic cuối: nút có nhãn, không thuộc nhóm mic/đính kèm/công cụ/dừng. Nút KHÔNG nhãn bị bỏ qua
      // (Gemini có nhiều nút không nhãn trong vùng nhập; bấm nhầm còn tệ hơn không tìm thấy).
      const buttons = safeAll(container, 'button, [role="button"]').list.filter(e => !isOwnUi(e) && isVisible(e)).reverse();
      const cand = buttons.find(b => {
        const label = labelOf(b).trim();
        return label && !SELECTORS.sendExcludeLabels.some(x => label.includes(x));
      });
      if (cand) return { el: cand, via: 'container:last-button', selector: 'button, [role="button"]' };
    }

    const hit = findFirst(doc, SELECTORS.sendButton, { isVisible, reverse: true, accept: notStop });
    if (hit) return { el: hit.el, via: 'global:selector', selector: hit.selector };
    for (const icon of safeAll(doc, SELECTORS.sendIconSelector).list.reverse()) {
      if (isIconSend(icon)) {
        const btn = icon.closest && icon.closest('button, [role="button"]');
        if (btn && isVisible(btn) && !isOwnUi(btn) && notStop(btn)) return { el: btn, via: 'global:icon', selector: SELECTORS.sendIconSelector };
      }
    }
    return null;
  }

  // ---- Chẩn đoán -----------------------------------------------------------

  function tryAll(scope, candidates, isVisible) {
    return candidates.map(selector => {
      const { list: raw, error } = safeAll(scope, selector);
      const list = raw.filter(e => !isOwnUi(e)); // không đếm UI của chính extension
      return { selector, matches: list.length, visible: list.filter(isVisible).length, error };
    });
  }

  function targetEntry(target, tried, winner, extra = {}) {
    return Object.assign({
      key: target.key,
      label: target.label,
      ok: !!winner,
      winner: winner ? { selector: winner.selector, index: winner.index, via: winner.via || 'selector' } : null,
      candidates: tried.length,
      tried,
      note: winner ? '' : target.needs
    }, extra);
  }

  /** Chạy toàn bộ kiểm tra. doc = document (hoặc giả). Không có tác dụng phụ lên trang. */
  function diagnose(doc, opts = {}) {
    const isVisible = opts.isVisible || defaultVisible;
    const results = {};
    const by = Object.fromEntries(TARGETS.map(t => [t.key, t]));

    const composer = findComposer(doc, { isVisible });
    results.composer = targetEntry(by.composer, tryAll(doc, SELECTORS.composer, isVisible), composer);

    const send = findSendButton(doc, { isVisible, composer: composer ? composer.el : null });
    results.sendButton = targetEntry(by.sendButton, tryAll(doc, SELECTORS.sendButton, isVisible), send && { selector: send.selector, index: SELECTORS.sendButton.indexOf(send.selector), via: send.via });

    const stop = findStopButton(doc, { isVisible });
    results.stopButton = targetEntry(by.stopButton, tryAll(doc, SELECTORS.stopButton, isVisible), stop);

    const resp = findResponses(doc);
    results.response = targetEntry(by.response, tryAll(doc, SELECTORS.response, () => true), resp.els.length ? { selector: resp.selector, index: resp.index } : null, { count: resp.els.length });

    const lastResp = resp.els[resp.els.length - 1];
    const content = lastResp ? findResponseContent(lastResp) : null;
    results.responseContent = targetEntry(by.responseContent, lastResp ? tryAll(lastResp, SELECTORS.responseContent, () => true) : SELECTORS.responseContent.map(selector => ({ selector, matches: 0, visible: 0, error: '' })), content);

    const code = findCodeBlocks(doc);
    results.codeBlock = targetEntry(by.codeBlock, tryAll(doc, SELECTORS.codeBlock, () => true), code.els.length ? { selector: code.selector, index: code.index } : null, { count: code.els.length });

    const nc = findNewChat(doc, { isVisible });
    results.newChat = targetEntry(by.newChat, tryAll(doc, SELECTORS.newChat, isVisible), nc);

    const curModel = readCurrentModel(doc, { isVisible });

    return {
      version: 1,
      at: new Date().toISOString(),
      path: sanitizePath(opts.pathname),
      results,
      currentModel: curModel ? curModel.label : '',
      currentThinking: curModel ? curModel.thinking : '',
      // Mục cốt lõi để gửi tự động chạy được: ô nhập + nút Gửi (hoặc dự phòng Enter) + khối trả lời.
      coreOk: results.composer.ok
    };
  }

  function sanitizePath(p) {
    return String(p || '').replace(/\/app\/[A-Za-z0-9_-]+/, '/app/<id>').replace(/\/u\/\d+/, '/u/<n>');
  }

  /** Báo cáo dạng chữ (HUD + sao chép). Không chứa nội dung chat. */
  function formatReport(report) {
    const lines = [];
    for (const t of TARGETS) {
      const r = report.results[t.key];
      if (!r) continue;
      if (r.ok) {
        const via = r.winner.via && r.winner.via !== 'selector' ? ` (dự phòng: ${r.winner.via})` : ` (ứng viên #${r.winner.index + 1}/${r.candidates})`;
        lines.push(`✓ ${r.label}: ${r.winner.selector}${via}`);
      } else {
        const bad = r.tried.filter(x => x.error).length;
        lines.push(`✗ ${r.label}: 0/${r.candidates} ứng viên khớp${bad ? `, ${bad} selector lỗi cú pháp` : ''}${r.note ? ' — ' + r.note : ''}`);
      }
    }
    return lines.join('\n');
  }

  function scrub(s, max = 60) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    if (s.includes('@')) return '[ẩn]';
    return s.length > max ? s.slice(0, max) + '…' : s;
  }

  /**
   * "Khung xương" HTML của một khối trả lời: chỉ tag, data-test-id, role, tối đa 3 class — KHÔNG có chữ.
   * Dùng để đối chiếu md.js (chuyển DOM → Markdown) với cấu trúc Gemini thật.
   * Ưu tiên khối trả lời có khối code; anh em cùng tag lặp quá 3 lần được gộp thành "…×N".
   */
  function skeletonOf(root) {
    const lines = [];
    const MAX_LINES = 220, MAX_DEPTH = 14;
    const kidsOf = n => (n && n.children ? Array.from(n.children) : []);
    function desc(n) {
      const g = a => (n.getAttribute && n.getAttribute(a)) || '';
      let d = String(n.tagName || '?').toLowerCase();
      const id = g('data-test-id'); if (id) d += '#' + scrub(id, 40);
      const role = g('role'); if (role) d += '[role=' + scrub(role, 20) + ']';
      const cls = g('class').split(/\s+/).filter(Boolean).slice(0, 3).map(c => scrub(c, 30));
      if (cls.length) d += '.' + cls.join('.');
      return d;
    }
    function walk(n, depth) {
      if (lines.length >= MAX_LINES) return;
      lines.push('  '.repeat(depth) + desc(n));
      if (depth >= MAX_DEPTH) return;
      const kids = kidsOf(n);
      let i = 0;
      while (i < kids.length && lines.length < MAX_LINES) {
        let j = i;
        while (j < kids.length && kids[j].tagName === kids[i].tagName) j++;
        const run = j - i;
        const show = run > 3 ? 2 : run;
        for (let k = 0; k < show; k++) walk(kids[i + k], depth + 1);
        if (run > show) lines.push('  '.repeat(depth + 1) + '…×' + (run - show) + ' ' + String(kids[i].tagName || '').toLowerCase() + ' nữa');
        i = j;
      }
    }
    walk(root, 0);
    return lines;
  }

  function collectResponseSkeleton(doc) {
    const resp = findResponses(doc).els;
    if (!resp.length) return [];
    const withCode = resp.slice().reverse().find(r => safeAll(r, 'pre, code-block').list.length > 0);
    // Gốc là message-content (phần md.js đọc), không phải model-response: bọc ngoài quá sâu (>10 tầng) và không liên quan.
    const target = withCode || resp[resp.length - 1];
    const content = findResponseContent(target);
    return skeletonOf(content ? content.el : target);
  }

  /**
   * Gợi ý cấu trúc DOM khi selector thất bại: tên custom element, data-test-id, và các nút ở nửa dưới màn hình.
   * Chỉ thu thuộc tính giao diện, KHÔNG thu nội dung chat; nhãn có '@' bị ẩn.
   */
  function collectHints(doc, opts = {}) {
    const isVisible = opts.isVisible || defaultVisible;
    const vh = opts.viewportHeight || 800;
    const all = safeAll(doc, '*').list.slice(0, 4000);
    const tags = {};
    const testIds = new Set();
    for (const el of all) {
      const tag = String(el.tagName || '').toLowerCase();
      if (tag.includes('-')) tags[tag] = (tags[tag] || 0) + 1;
      const id = el.getAttribute && el.getAttribute('data-test-id');
      if (id) testIds.add(scrub(id, 80));
    }
    const buttons = safeAll(doc, 'button, [role="button"]').list.filter(b => !isOwnUi(b)).filter(isVisible).filter(b => {
      const r = b.getBoundingClientRect();
      return r.top > vh * 0.5;
    }).slice(0, 40).map(b => {
      const g = n => scrub(b.getAttribute && b.getAttribute(n));
      const icon = b.querySelector && b.querySelector('mat-icon, .google-symbols');
      return { tag: String(b.tagName || '').toLowerCase(), ariaLabel: g('aria-label'), title: g('title'), testId: g('data-test-id'), cls: scrub(b.getAttribute && b.getAttribute('class'), 80), icon: icon ? scrub(icon.textContent, 20) : '' };
    });
    const editables = safeAll(doc, '[contenteditable="true"], textarea').list.slice(0, 10).map(e => ({
      tag: String(e.tagName || '').toLowerCase(), role: scrub(e.getAttribute && e.getAttribute('role')), ariaLabel: scrub(e.getAttribute && e.getAttribute('aria-label')), cls: scrub(e.getAttribute && e.getAttribute('class'), 80), visible: isVisible(e)
    }));
    return {
      customElements: Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([tag, n]) => `${tag}×${n}`),
      testIds: Array.from(testIds).slice(0, 60),
      editables,
      bottomButtons: buttons,
      responseSkeleton: collectResponseSkeleton(doc)
    };
  }

  // ---- Menu "+" của Gemini Web: công cụ (Tạo hình ảnh/video/nhạc, Canvas, Deep Research…) và nguồn tải lên ----

  /** Công cụ Amee hỗ trợ: id ổn định ↔ nhãn trong menu (không dấu) ↔ nhãn trên nút "Bỏ chọn …" trong ô nhập. */
  const TOOL_DEFS = {
    search: { menu: ['tim kiem tren google', 'google search', 'search'], chip: ['tim kiem', 'search'] },
    image: { menu: ['tao hinh anh', 'create image', 'create images', 'images', 'image'], chip: ['hinh anh', 'image'] },
    video: { menu: ['tao video', 'create video', 'create videos', 'videos', 'video'], chip: ['video'] },
    music: { menu: ['tao nhac', 'create music', 'music'], chip: ['nhac', 'music', 'am thanh', 'audio'] },
    canvas: { menu: ['canvas'], chip: ['canvas'] },
    deep_research: { menu: ['deep research', 'nghien cuu sau'], chip: ['deep research', 'nghien cuu'] },
    guided: { menu: ['hoc co huong dan', 'guided learning'], chip: ['hoc co huong dan', 'guided learning', 'hoc tap'] }
  };
  const TOOL_IDS = Object.keys(TOOL_DEFS);
  const UPLOAD_DEFS = {
    drive: ['them tu drive', 'add from drive', 'drive'],
    photos: ['google photos', 'photos'],
    notebook: ['so ghi chu', 'notebook', 'notebooks'],
    code: ['nhap ma', 'import code']
  };
  const MORE_TOOLS_RE = /^(?:cac cong cu khac|more tools|cong cu khac)$/;
  const MORE_UPLOADS_RE = /^(?:lua chon tai len khac|more upload options|tai len khac)$/;

  function findToolsButton(doc, opts = {}) {
    return findFirst(doc, SELECTORS.toolsButton, { isVisible: opts.isVisible || defaultVisible, accept: el => (el.getAttribute && el.getAttribute('data-test-id')) !== 'bard-mode-menu-button' });
  }

  /** Mục của menu "+" và menu con đang mở (bỏ menu chọn chế độ). [{ el, label, description, role, checked, submenu: 'tools'|'uploads'|'', inSubmenu }] */
  function findToolMenuItems(doc, opts = {}) {
    const isVisible = opts.isVisible || defaultVisible;
    const modeRoot = findModeMenuRoot(doc, { isVisible });
    const menus = safeAll(doc, 'gem-menu').list.filter(m => m !== modeRoot && !isOwnUi(m) && isVisible(m) && !(m.getAttribute && m.getAttribute('data-test-id') === 'gem-mode-menu'));
    const out = [];
    for (const menu of menus) {
      const inSubmenu = String((menu.getAttribute && menu.getAttribute('class')) || '').includes('submenu-gem-menu');
      for (const item of directMenuItems(menu, isVisible)) {
        const g = n => (item.getAttribute && item.getAttribute(n)) || '';
        const { label } = itemTexts(item);
        if (!label) continue;
        const fold = normalizeFold(label);
        const submenu = g('aria-haspopup') === 'menu' || g('aria-haspopup') === 'true' ? (MORE_TOOLS_RE.test(fold) ? 'tools' : MORE_UPLOADS_RE.test(fold) ? 'uploads' : 'other') : '';
        out.push({ el: item, label, description: cleanModelLabel(g('aria-description'), 140), role: g('role'), checked: g('aria-checked') === 'true', submenu, inSubmenu });
      }
    }
    return out;
  }

  function foldMatches(label, keys) {
    const f = normalizeFold(label);
    return keys.some(k => f === k) || keys.some(k => k.length > 5 && f.includes(k));
  }

  /** Mục công cụ (menuitemcheckbox) ứng với id công cụ Amee; null nếu không có trong các menu đang mở. */
  function matchToolOption(items, toolId) {
    const def = TOOL_DEFS[toolId];
    if (!def || !Array.isArray(items)) return null;
    const cands = items.filter(i => !i.submenu && (i.role === 'menuitemcheckbox' || i.role === 'menuitem' || !i.role));
    return cands.find(i => def.menu.includes(normalizeFold(i.label))) || cands.find(i => i.role === 'menuitemcheckbox' && foldMatches(i.label, def.menu)) || null;
  }

  function matchUploadOption(items, target) {
    const keys = UPLOAD_DEFS[target];
    if (!keys || !Array.isArray(items)) return null;
    return items.find(i => !i.submenu && keys.includes(normalizeFold(i.label))) || items.find(i => !i.submenu && foldMatches(i.label, keys)) || null;
  }

  /** Nút "Bỏ chọn <công cụ>" trong ô nhập: [{ el, label }] (label đã bỏ tiền tố "Bỏ chọn"/"Deselect"). */
  function findToolChips(doc, opts = {}) {
    const isVisible = opts.isVisible || defaultVisible;
    for (const sel of SELECTORS.toolChip) {
      const list = safeAll(doc, sel).list.filter(e => !isOwnUi(e) && isVisible(e));
      if (list.length) {
        return list.map(el => {
          const aria = String((el.getAttribute && el.getAttribute('aria-label')) || '').replace(/^\s*(?:bỏ chọn|deselect|remove)\s*/i, '');
          const text = String((el.innerText !== undefined ? el.innerText : el.textContent) || '');
          return { el, label: cleanModelLabel(aria || text, 60) };
        });
      }
    }
    return [];
  }

  /** Nút công cụ trong ô nhập có ứng với id công cụ không. */
  function chipMatchesTool(label, toolId) {
    const def = TOOL_DEFS[toolId];
    return !!def && foldMatches(label, def.chip.concat(def.menu));
  }

  function findPersonalToggle(doc, opts = {}) {
    const hit = findFirst(doc, SELECTORS.personalToggle, { isVisible: opts.isVisible || defaultVisible, requireVisible: opts.requireVisible !== false });
    if (!hit) return null;
    return { el: hit.el, checked: (hit.el.getAttribute && hit.el.getAttribute('aria-checked')) === 'true' };
  }

  const MEDIA_SKIP = 'user-query, .thoughts, thinking-overlay, source-footnote, sources-list, .sources, .source-inline-chip, .avatar, [class*="favicon"], [class*="avatar"]';
  /**
   * Ảnh/video/âm thanh/tệp do Gemini tạo trong MỘT khối trả lời: [{ kind: 'image'|'video'|'audio'|'file', url, name, el }].
   * Bỏ avatar/biểu tượng nguồn/ảnh rất nhỏ; ảnh chỉ nhận khi nằm trong khối media của Gemini hoặc đủ lớn (≥ 160px).
   */
  function findResponseMedia(responseEl, opts = {}) {
    if (!responseEl) return [];
    const out = [];
    const seen = new Set();
    const add = (kind, url, name, el) => {
      const u = String(url || '').trim();
      if (!u || seen.has(u) || !/^(?:https:|blob:)/i.test(u)) return;
      seen.add(u);
      out.push({ kind, url: u, name: cleanModelLabel(name || '', 120), el });
    };
    const srcOf = el => (el.currentSrc || (el.getAttribute && (el.getAttribute('src') || '')) || (el.querySelector && el.querySelector('source') ? el.querySelector('source').getAttribute('src') : '') || '');
    const skip = el => { try { return isOwnUi(el) || !!(el.closest && el.closest(MEDIA_SKIP)); } catch (_) { return false; } };
    for (const sel of SELECTORS.responseMedia) {
      for (const el of safeAll(responseEl, sel).list) {
        if (skip(el)) continue;
        const tag = String(el.tagName || '').toLowerCase();
        if (tag === 'video') add('video', srcOf(el), 'video.mp4', el);
        else if (tag === 'audio') add('audio', srcOf(el), 'audio.mp3', el);
        else if (tag === 'img') {
          const inMedia = !!(el.closest && el.closest('generated-image, single-image, generated-video, generated-music, .attachment-container'));
          const w = Number(el.naturalWidth || el.width || 0);
          if (!inMedia && !(w >= 160)) continue;
          const gif = String((el.getAttribute && el.getAttribute('class')) || '').includes('gif');
          add('image', srcOf(el), gif ? 'gemini.gif' : (el.getAttribute && el.getAttribute('alt')) || 'gemini-image', el);
        }
      }
    }
    for (const sel of SELECTORS.responseFileLink) {
      for (const a of safeAll(responseEl, sel).list) {
        if (skip(a)) continue;
        const href = (a.getAttribute && a.getAttribute('href')) || '';
        const name = (a.getAttribute && a.getAttribute('download')) || String(a.textContent || '').trim() || 'tep-tu-gemini';
        add('file', href, name, a);
      }
    }
    return out.slice(0, opts.max || 8);
  }

  const MEDIA_CONTAINER_KIND = { 'generated-image': 'image', 'generated-video': 'video', 'generated-music': 'music' };
  /**
   * Khung media của Gemini trong câu trả lời mà CHƯA có ảnh/video/âm thanh dùng được (đang tạo): ['image'|'video'|'music', …].
   * Không phụ thuộc công cụ đã chọn: người dùng có thể nhờ "vẽ…" bằng lời mà không bật "Tạo hình ảnh".
   */
  function findPendingMedia(responseEl) {
    if (!responseEl) return [];
    const sel = SELECTORS.responseMediaContainer.join(', ');
    const out = [];
    for (const box of safeAll(responseEl, sel).list) {
      let nested = false;
      for (let p = box.parentElement; p && p !== responseEl; p = p.parentElement) {
        if (MEDIA_CONTAINER_KIND[String(p.tagName || '').toLowerCase()]) { nested = true; break; }
      }
      if (nested) continue;
      try { if (isOwnUi(box) || (box.closest && box.closest(MEDIA_SKIP))) continue; } catch (_) {}
      if (findResponseMedia(box).length) continue;
      out.push(MEDIA_CONTAINER_KIND[String(box.tagName || '').toLowerCase()] || 'image');
    }
    return out;
  }

  function cleanLine(t, max) {
    return String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  /** Bước suy nghĩ Gemini đang hiển thị trong một câu trả lời ('' nếu không có). */
  function readThinkingStep(responseEl) {
    if (!responseEl) return '';
    for (const sel of SELECTORS.thinkingStep) {
      for (const el of safeAll(responseEl, sel).list) {
        if (isOwnUi(el)) continue;
        const t = cleanLine(el.innerText != null ? el.innerText : el.textContent, 2000);
        if (t) return t;
      }
    }
    return '';
  }

  /** Khối gợi ý bước tiếp theo của Gemini: { title, items[] } hoặc null. Tối đa 6 mục, mỗi mục ≤200 ký tự. */
  function findElicitations(responseEl) {
    if (!responseEl) return null;
    for (const sel of SELECTORS.elicitations) {
      for (const box of safeAll(responseEl, sel).list) {
        if (isOwnUi(box)) continue;
        let title = '';
        for (const ts of SELECTORS.elicitationTitle) {
          const t = safeAll(box, ts).list[0];
          if (t) { title = cleanLine(t.textContent, 300); break; }
        }
        const items = [];
        for (const is of SELECTORS.elicitationItem) {
          for (const b of safeAll(box, is).list) {
            const label = cleanLine(b.textContent, 200);
            if (label && !items.includes(label)) items.push(label);
          }
          if (items.length) break;
        }
        if (items.length) return { title, items: items.slice(0, 6) };
      }
    }
    return null;
  }

  const api = {
    readThinkingStep, findElicitations,
    TOOL_DEFS, TOOL_IDS, UPLOAD_DEFS, findToolsButton, findToolMenuItems, matchToolOption, matchUploadOption, findToolChips, chipMatchesTool, findPersonalToggle, findResponseMedia, findPendingMedia,
    SELECTORS, TARGETS, findFirst, findComposer, findResponses, findResponseContent, findResponseParts, findStopButton, findNewChat,
    findCodeBlocks, findSendButton, countAttachmentPreviews, findFileInputs,
    findModelSwitcher, extractModelNameFromLabel, readCurrentModel, findModelMenuItems, matchModelOption,
    findModeMenuRoot, findGemModeItems, findThinkingTrigger, findThinkingMenuItems, matchThinkingOption, shortModelName,
    diagnose, formatReport, collectHints, collectResponseSkeleton, skeletonOf, isOwnUi, isStopLike, defaultVisible
  };
  root.__gpsSelectors = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

;(() => {
  const S = globalThis.__gpsSelectors;
  const report = S.diagnose(document, { pathname: location.pathname });
  report.hints = S.collectHints(document, { viewportHeight: window.innerHeight });
  report.userAgent = navigator.userAgent;
  report.lang = document.documentElement.lang || '';
  console.log('=== Kiểm tra bộ chọn Gemini ===\n' + S.formatReport(report));
  const json = JSON.stringify(report, null, 2);
  try { copy(json); console.log('Đã sao chép báo cáo JSON vào clipboard — dán lại cho Claude.'); }
  catch (_) { console.log(json); console.log('Không có hàm copy(): chọn JSON ở trên và sao chép thủ công.'); }
  return report;
})();
