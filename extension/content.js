'use strict';
/* DOM adapter for Gemini Web: best effort, no private endpoints and no credential access. */
(() => {
  if (window.__gpsBridgeInjected) return;
  window.__gpsBridgeInjected = true;
  // Sau khi Reload extension mà chưa tải lại tab, HUD của bản cũ còn sót trên trang (script cũ không gọi được extension nữa).
  // Xoá nó để HUD của bản này được dựng lại thay vì bị bỏ qua.
  try { document.getElementById('gps-bridge-hud')?.remove(); document.getElementById('gps-bridge-diag')?.remove(); } catch (_) { /* bỏ qua */ }
  let active = null;
  let seenCount = 0;
  // Các khối trả lời đã có trên trang lúc gửi prompt: không bao giờ coi là câu trả lời của job hiện tại (chống bắt nhầm câu cũ).
  let preSendEls = new WeakSet();
  let lastText = '';
  let lastTextChangedAt = 0;
  let polling = false;
  let capturing = false;
  let lastPassiveModel = '';
  let lastPollOk = false;
  // Thời gian (ms) — tinh chỉnh độ trễ phản hồi.
  const T = {
    longPoll: 15000,        // giữ kết nối chờ việc từ Amee (long-poll)
    captureEvery: 300,      // chu kỳ đọc câu trả lời đang stream
    streamEvery: 400,       // gửi bản stream về Amee tối đa mỗi 400ms
    settleAfterStop: 600,   // đã thấy nút Dừng biến mất: chữ đứng yên 600ms là xong
    settleNoSignal: 2000,   // không bao giờ thấy nút Dừng (bộ chọn hỏng): giữ quy tắc cũ 2s
    minRun: 1200,           // tối thiểu kể từ lúc gửi trước khi chốt câu trả lời
    emptyAfterBusy: 15000,  // nút Dừng đã tắt 15s mà vẫn không có chữ/tệp: Gemini trả về khung trống
    giveUpNoText: 300000    // 5 phút không chữ, không "đang trả lời": bỏ job để tab nhận việc mới (Amee đã báo hết giờ)
  };
  let hudText;
  let hudDot;

  const S = globalThis.__gpsSelectors;
  if (!S) { console.warn('[GPS] selectors.js chưa được nạp'); return; }

  function visible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function getComposer() {
    const hit = S.findComposer(document, { isVisible: visible });
    return hit ? hit.el : null;
  }

  function responses() {
    return S.findResponses(document).els;
  }

  function latestResponse() {
    const last = lastResponseEl();
    if (!last) return '';
    const parts = S.findResponseParts(last);
    return (parts.length ? parts : [last]).map(readResponsePart).filter(Boolean).join('\n\n');
  }

  function readResponsePart(content) {
    // Giữ nguyên rào chắn ``` của gps-tool. Markdown rỗng là hợp lệ khi Gemini mới chỉ hiện suy nghĩ.
    if (typeof globalThis.__gpsHtmlToMarkdown === 'function') {
      try { return globalThis.__gpsHtmlToMarkdown(content); } catch (_) { /* dùng chữ thuần nếu bộ chuyển Markdown lỗi */ }
    }
    const auxiliary = 'thinking-overlay, model-thoughts, .thoughts-container, elicitations, .model-response-label-announcer, .screen-reader-model-response-label';
    if (!content.querySelector(auxiliary)) return (content.innerText || content.textContent || '').trim();
    const answer = content.cloneNode(true);
    answer.querySelectorAll(auxiliary).forEach(el => el.remove());
    return (answer.textContent || '').trim();
  }

  function busyGenerating() {
    return !!S.findStopButton(document, { isVisible: visible });
  }

  function isButtonDisabled(el) {
    if (!el) return true;
    if (el.disabled) return true;
    if (el.getAttribute('aria-disabled') === 'true') return true;
    if (el.hasAttribute('disabled')) return true;
    if (el.classList.contains('mat-mdc-button-disabled') || el.classList.contains('disabled')) return true;
    return false;
  }

  function findSendButton() {
    const hit = S.findSendButton(document, { isVisible: visible });
    return hit ? hit.el : null;
  }

  async function waitForSendButton(timeoutMs = 6000) {
    const start = Date.now();
    let bestCandidate = null;
    while (Date.now() - start < timeoutMs) {
      const btn = findSendButton();
      if (btn) {
        bestCandidate = btn;
        if (!isButtonDisabled(btn)) {
          return btn;
        }
      }
      // Re-trigger input event on composer in case Angular was slow to detect changes
      const composer = getComposer();
      if (composer) {
        composer.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      }
      await new Promise(r => setTimeout(r, 120));
    }
    return bestCandidate;
  }

  function clickButton(btn) {
    if (!btn) return false;
    try {
      btn.focus();
      const opts = { bubbles: true, cancelable: true, view: window };
      btn.dispatchEvent(new PointerEvent('pointerdown', opts));
      btn.dispatchEvent(new MouseEvent('mousedown', opts));
      btn.dispatchEvent(new PointerEvent('pointerup', opts));
      btn.dispatchEvent(new MouseEvent('mouseup', opts));
      btn.click();
      return true;
    } catch (_) {
      try { btn.click(); return true; } catch (__) {}
      return false;
    }
  }

  function triggerEnter(composer) {
    if (!composer) return false;
    try {
      composer.focus();
      const opts = {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window
      };
      composer.dispatchEvent(new KeyboardEvent('keydown', opts));
      composer.dispatchEvent(new KeyboardEvent('keypress', opts));
      composer.dispatchEvent(new KeyboardEvent('keyup', opts));
      return true;
    } catch (_) {
      return false;
    }
  }

  async function checkGenerationStarted(prevCount, waitMs = 2500) {
    const start = Date.now();
    while (Date.now() - start < waitMs) {
      if (busyGenerating() || responses().length > prevCount) {
        return true;
      }
      await new Promise(r => setTimeout(r, 150));
    }
    return false;
  }

  async function api(message) {
    return await chrome.runtime.sendMessage(message);
  }

  function appPath() {
    return location.pathname.replace(/^\/u\/\d+/, '');
  }
  function isFreshChat() {
    return /^\/app\/?$/.test(appPath()) && responses().length === 0;
  }
  function findNewChatButton() {
    const hit = S.findNewChat(document, { isVisible: visible });
    return hit ? (hit.el.closest('a, button, [role="button"]') || hit.el) : null;
  }
  /** Trang ở chat mới trống và GIỮ nguyên như vậy (lúc chuyển trang DOM có thể rỗng thoáng qua rồi vẽ lại hội thoại cũ). */
  async function freshAndSettled() {
    if (!isFreshChat()) return false;
    await new Promise(r => setTimeout(r, 450));
    return isFreshChat();
  }
  async function ensureNewChat() {
    if (await freshAndSettled()) return true;
    const btn = findNewChatButton();
    if (btn) {
      clickButton(btn);
      const start = Date.now();
      while (Date.now() - start < 5000) {
        await new Promise(r => setTimeout(r, 150));
        if (await freshAndSettled()) return true;
      }
    }
    return freshAndSettled();
  }
  function conversationUrlNow() {
    return /\/app\/[A-Za-z0-9_-]+/.test(location.pathname) ? location.href.split(/[?#]/)[0] : '';
  }
  function sameConversation(expectedUrl) {
    try { return new URL(expectedUrl).pathname.replace(/^\/u\/\d+/, '') === appPath(); } catch (_) { return true; }
  }

  function currentModelOnPage() {
    try {
      const hit = S.readCurrentModel(document, { isVisible: visible });
      return hit && hit.label ? hit.label : '';
    } catch (_) {
      return '';
    }
  }

  /** Cấp độ tư duy đang hiển thị trên nút chọn chế độ ("Cao"), '' nếu model hiện tại không có. */
  function currentThinkingOnPage() {
    try {
      const hit = S.readCurrentModel(document, { isVisible: visible });
      return hit && hit.thinking ? hit.thinking : '';
    } catch (_) {
      return '';
    }
  }

  const pause = ms => new Promise(r => setTimeout(r, ms));
  async function waitFor(fn, timeoutMs, stepMs = 90) {
    const start = Date.now();
    let v = fn();
    while (!(Array.isArray(v) ? v.length : v) && Date.now() - start < timeoutMs) {
      await pause(stepMs);
      v = fn();
    }
    return v;
  }

  async function closeOpenModelMenu(switcherEl) {
    const escOpts = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true, view: window };
    for (let i = 0; i < 2 && S.findModelMenuItems(document, { isVisible: visible }).length > 0; i++) {
      try {
        const target = document.activeElement || document.body;
        target.dispatchEvent(new KeyboardEvent('keydown', escOpts));
        target.dispatchEvent(new KeyboardEvent('keyup', escOpts));
        document.body.dispatchEvent(new KeyboardEvent('keydown', escOpts));
      } catch (_) {}
      await pause(120);
    }
    if (switcherEl && S.findModelMenuItems(document, { isVisible: visible }).length > 0) {
      clickButton(switcherEl);
      await pause(120);
    }
  }

  async function waitForModelMenuItems(timeoutMs = 1400) {
    return await waitFor(() => S.findModelMenuItems(document, { isVisible: visible }), timeoutMs);
  }

  /** Mở menu con "Cấp độ tư duy" (khi menu chế độ đang mở) và trả về các cấp độ; [] nếu model hiện tại không có. */
  async function openThinkingSubmenu() {
    const trigger = S.findThinkingTrigger(document, { isVisible: visible });
    if (!trigger) return [];
    let items = S.findThinkingMenuItems(document, { isVisible: visible });
    if (items.length) return items;
    try {
      for (const type of ['pointerenter', 'mouseenter', 'mouseover']) trigger.dispatchEvent(new MouseEvent(type, { bubbles: type === 'mouseover', cancelable: true, view: window }));
    } catch (_) {}
    items = await waitFor(() => S.findThinkingMenuItems(document, { isVisible: visible }), 400);
    if (items.length) return items;
    clickButton(trigger);
    return await waitFor(() => S.findThinkingMenuItems(document, { isVisible: visible }), 1200);
  }

  const publicModels = list => list.filter(x => !x.isUpgrade).map(x => ({ id: x.id, label: x.label, description: x.description || '', selected: Boolean(x.selected) }));
  const publicLevels = list => list.map(x => ({ id: x.id, label: x.label, description: x.description || '', selected: Boolean(x.selected) }));

  /**
   * Quét / đổi model / đổi cấp độ tư duy trên Gemini Web.
   * action.type: 'scan' | 'switch' (target = tên model, ví dụ "Carbon") | 'thinking' (target = "Thấp" | "Trung bình" | "Cao").
   * Kết quả: { ok, current, thinking, available, thinkingLevels, error }.
   */
  async function scanOrSwitchModel(action) {
    const type = (action && action.type) || 'scan';
    const target = String((action && action.target) || '').trim();
    const switcher = S.findModelSwitcher(document, { isVisible: visible });
    const fail = (error, extra = {}) => ({ ok: false, current: currentModelOnPage(), thinking: currentThinkingOnPage(), available: [], thinkingLevels: [], error, ...extra });
    if (!switcher || !switcher.el) return fail('Không tìm thấy nút chọn model trên trang Gemini Web. Hãy mở tab gemini.google.com/app.');

    const openMenu = async () => {
      if (!S.findModelMenuItems(document, { isVisible: visible }).length) clickButton(switcher.el);
      return await waitForModelMenuItems(1400);
    };
    // Đọc lại toàn bộ (model + cấp độ tư duy) rồi đóng menu.
    const readAll = async () => {
      const items = await openMenu();
      const levels = items.length ? await openThinkingSubmenu() : [];
      const res = { available: publicModels(items), thinkingLevels: publicLevels(levels) };
      await closeOpenModelMenu(switcher.el);
      res.current = currentModelOnPage() || (res.available.find(x => x.selected) || {}).id || '';
      res.thinking = currentThinkingOnPage() || (res.thinkingLevels.find(x => x.selected) || {}).label || '';
      return res;
    };

    if (type === 'scan' || !target || (type === 'switch' && target.toLowerCase() === 'auto')) {
      const all = await readAll();
      if (!all.available.length) return fail('Không mở được danh sách model trên trang Gemini Web.');
      return { ok: true, ...all };
    }

    if (type === 'thinking') {
      const items = await openMenu();
      if (!items.length) { await closeOpenModelMenu(switcher.el); return fail('Không mở được menu chế độ trên Gemini Web.'); }
      const levels = await openThinkingSubmenu();
      const available = publicModels(items);
      if (!levels.length) {
        await closeOpenModelMenu(switcher.el);
        return fail('Model đang chọn trên Gemini Web không có "Cấp độ tư duy".', { available });
      }
      const matched = S.matchThinkingOption(levels, target);
      if (!matched) {
        await closeOpenModelMenu(switcher.el);
        return fail(`Không có cấp độ tư duy "${target}" (hiện có: ${levels.map(l => l.label).join(', ')}).`, { available, thinkingLevels: publicLevels(levels) });
      }
      if (!matched.selected) {
        clickButton(matched.el);
        await waitFor(() => S.matchThinkingOption([{ id: currentThinkingOnPage(), label: currentThinkingOnPage() }], matched.label), 1500, 100);
      }
      const after = await readAll();
      return { ok: true, ...after };
    }

    // type === 'switch'
    const rawItems = await openMenu();
    const matched = S.matchModelOption(rawItems, target);
    if (!matched) {
      const available = publicModels(rawItems);
      await closeOpenModelMenu(switcher.el);
      return fail(available.length
        ? `Không tìm thấy model "${target}" trong menu Gemini Web (hiện có: ${available.map(a => a.id).join(', ')}).`
        : 'Không mở được danh sách model trên trang Gemini Web.', { available });
    }
    if (!matched.selected) {
      const before = currentModelOnPage();
      clickButton(matched.el);
      await waitFor(() => { const cur = currentModelOnPage(); return cur && cur !== before && !S.findModelMenuItems(document, { isVisible: visible }).length; }, 1500, 100);
    }
    // Model mới có thể có bộ cấp độ tư duy khác → đọc lại cả hai.
    const after = await readAll();
    return { ok: true, ...after };
  }

  // ---- Công cụ của menu "+" (Tạo hình ảnh/video/nhạc, Canvas, Deep Research, …) và nguồn tải lên (Drive, Photos…) ----
  // Cấu trúc menu đã đọc trên Gemini thật 2026-12-09 (tests/fixtures/gemini-tools-menu-2026-12.json). Bấm thật bằng extension CHƯA kiểm chứng.
  const TOOL_LABELS = { search: 'Tìm kiếm trên Google', image: 'Tạo hình ảnh', video: 'Tạo video', music: 'Tạo nhạc', canvas: 'Canvas', deep_research: 'Deep Research', guided: 'Học có hướng dẫn' };
  const MEDIA_WAIT_MS = { image: 90000, video: 360000, music: 180000 };
  const toolItems = () => S.findToolMenuItems(document, { isVisible: visible });
  const toolChips = () => S.findToolChips(document, { isVisible: visible });

  function hoverOpen(el) {
    if (!el) return;
    try {
      const r = el.getBoundingClientRect();
      const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + 20, clientY: r.top + r.height / 2 };
      for (const t of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointermove', 'mousemove']) {
        el.dispatchEvent(t.startsWith('pointer') ? new PointerEvent(t, { ...o, pointerType: 'mouse' }) : new MouseEvent(t, o));
      }
    } catch (_) {}
  }

  async function openToolsMenu() {
    if (toolItems().length) return toolItems();
    const btn = S.findToolsButton(document, { isVisible: visible });
    if (!btn) return [];
    clickButton(btn.el);
    return await waitFor(toolItems, 1500);
  }

  async function openToolsSubmenu(kind) {
    const parent = toolItems().find(i => i.submenu === kind);
    if (!parent) return toolItems();
    hoverOpen(parent.el);
    await waitFor(() => toolItems().some(i => i.inSubmenu), 900);
    if (!toolItems().some(i => i.inSubmenu)) { clickButton(parent.el); await waitFor(() => toolItems().some(i => i.inSubmenu), 900); }
    return toolItems();
  }

  async function closeToolsMenu() {
    const escOpts = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true, view: window };
    for (let i = 0; i < 3 && toolItems().length; i++) {
      try { (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', escOpts)); document.body.dispatchEvent(new KeyboardEvent('keydown', escOpts)); } catch (_) {}
      await pause(120);
    }
  }

  function toolError(message, code) { const e = new Error(message); e.code = code; return e; }

  /**
   * Đặt công cụ của ô nhập đúng như Amee yêu cầu. tool không phải chuỗi (Amee cũ) → không đụng tới.
   * '' → bỏ mọi công cụ đang chọn (cố gắng, không chặn gửi). Có tên → phải bật được, không thì báo lỗi (KHÔNG gửi thiếu công cụ).
   */
  async function ensureTool(tool) {
    if (typeof tool !== 'string') return;
    let chips = toolChips();
    if (!tool) { for (const c of chips) clickButton(c.el); if (chips.length) await pause(250); return; }
    if (!TOOL_LABELS[tool]) throw toolError(`Công cụ không hợp lệ: ${tool}`, 'tool_unavailable');
    if (chips.length === 1 && S.chipMatchesTool(chips[0].label, tool)) return;
    for (const c of chips) clickButton(c.el);
    if (chips.length) { await pause(300); chips = toolChips(); }
    let items = await openToolsMenu();
    if (!items.length) throw toolError('Không mở được menu "+" (công cụ) trên Gemini Web.', 'tool_failed');
    let opt = S.matchToolOption(items, tool);
    if (!opt) { items = await openToolsSubmenu('tools'); opt = S.matchToolOption(items, tool); }
    if (!opt) {
      await closeToolsMenu();
      throw toolError(`Không thấy công cụ "${TOOL_LABELS[tool]}" trong menu "+" của Gemini Web (tài khoản hoặc khu vực có thể chưa có).`, 'tool_unavailable');
    }
    clickButton(opt.el);
    const ok = await waitFor(() => toolChips().some(c => S.chipMatchesTool(c.label, tool)) || toolChips().length > 0, 2500);
    await closeToolsMenu();
    if (!ok) throw toolError(`Đã bấm "${TOOL_LABELS[tool]}" nhưng Gemini Web không hiện công cụ này trong ô nhập.`, 'tool_failed');
  }

  /** Bật/tắt "Trí thông minh cá nhân" (Labs). Không phải boolean → giữ nguyên. Thất bại chỉ báo trên HUD, không chặn gửi. */
  async function ensurePersonal(want) {
    if (typeof want !== 'boolean') return;
    try {
      const items = await openToolsMenu();
      if (!items.length) return;
      await openToolsSubmenu('tools');
      const t = await waitFor(() => S.findPersonalToggle(document, { isVisible: visible }), 900);
      if (t && t.checked !== want) {
        clickButton(t.el);
        await waitFor(() => { const x = S.findPersonalToggle(document, { isVisible: visible }); return x && x.checked === want; }, 1500);
      }
      if (!t) setBadge('Không thấy công tắc "Trí thông minh cá nhân" trên Gemini Web', 'error');
    } finally {
      await closeToolsMenu();
    }
  }

  /** Mở bộ chọn nguồn tải lên trong tab Gemini (Drive/Photos/Sổ ghi chú/Nhập mã); người dùng tự chọn tệp ở đó. */
  async function openUploadSource(target) {
    if (!S.UPLOAD_DEFS[target]) return { ok: false, error: 'Nguồn tải lên không hợp lệ.' };
    let items = await openToolsMenu();
    if (!items.length) return { ok: false, error: 'Không mở được menu "+" trên Gemini Web.' };
    let opt = S.matchUploadOption(items, target);
    if (!opt) { items = await openToolsSubmenu('uploads'); opt = S.matchUploadOption(items, target); }
    if (!opt) { await closeToolsMenu(); return { ok: false, error: 'Không thấy mục này trong menu "+" của Gemini Web.' }; }
    clickButton(opt.el);
    await pause(300);
    if (toolItems().length) await closeToolsMenu();
    try { await api({ type: 'GPS_FOCUS_TAB' }); } catch (_) {}
    return { ok: true };
  }

  function lastResponseEl() {
    const els = responses();
    if (els.length <= seenCount) return null;
    const last = els[els.length - 1];
    return preSendEls.has(last) ? null : last;
  }

  function bytesToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /** Gửi các tệp media của câu trả lời về Amee (qua background). Trả { sent, failed }. */
  async function uploadMedia(jobId, media) {
    let sent = 0, failed = 0;
    for (const m of media) {
      try {
        let msg;
        if (/^blob:/i.test(m.url)) {
          // blob: chỉ đọc được trong trang → đọc ở đây rồi chuyển cho background (giới hạn 40MB vì tin nhắn extension có trần).
          const res = await fetch(m.url);
          const buf = await res.arrayBuffer();
          if (buf.byteLength > 40 * 1024 * 1024) throw new Error('Tệp quá lớn để chuyển từ trang (> 40MB).');
          msg = { type: 'GPS_FILE', id: jobId, lease: active?.lease || '', name: m.name, kind: m.kind, data: bytesToBase64(buf) };
        } else {
          msg = { type: 'GPS_FILE', id: jobId, lease: active?.lease || '', name: m.name, kind: m.kind, url: m.url };
        }
        const r = await api(msg);
        if (r && r.error) throw new Error(r.error);
        sent++;
      } catch (_) { failed++; }
    }
    return { sent, failed };
  }

  function setBadge(message, status = 'idle') {
    if (!hudText) return;
    hudText.textContent = message;
    hudText.dataset.status = status;
    if (hudDot) {
      const colors = { ready: '#10b981', done: '#34d399', working: '#38bdf8', error: '#f59e0b', idle: '#94a3b8' };
      const c = colors[status] || colors.idle;
      hudDot.style.background = c;
      hudDot.style.boxShadow = status === 'idle' ? 'none' : `0 0 8px ${c}`;
    }
  }

  function formatToSafeQuillHtml(text) {
    const escapeLine = s => {
      let escaped = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      escaped = escaped.replace(/\t/g, '  ').replace(/^ +/, m => '&nbsp;'.repeat(m.length)).replace(/  /g, ' &nbsp;');
      return escaped;
    };
    const rawLines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    const blocks = [];
    const CHUNK = 40;
    for (let i = 0; i < rawLines.length; i += CHUNK) {
      const slice = rawLines.slice(i, i + CHUNK);
      const inner = slice.map(escapeLine).join('<br>');
      blocks.push(`<p>${inner || '<br>'}</p>`);
    }
    return blocks.join('') || '<p><br></p>';
  }

  function insertPrompt(text) {
    const composer = getComposer();
    if (!composer) throw new Error('Không tìm thấy ô nhập Gemini. Hãy mở chat mới trên tab gemini.google.com hoặc dùng copy/paste thủ công.');
    composer.focus();

    if (composer.tagName === 'TEXTAREA') {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
      descriptor?.set?.call(composer, text);
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      composer.dispatchEvent(new Event('change', { bubbles: true }));
      return composer;
    }

    // Contenteditable / Quill rich-text editor
    const safeHtml = formatToSafeQuillHtml(text);

    // Clear previous contents cleanly
    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(composer);
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand('delete', false, null);
    } catch (_) {}

    let injected = false;

    // Method 1: Synthetic ClipboardEvent text/plain paste (Quill preserves exact newlines, blank lines & indentation)
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const pasteEvt = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      });
      composer.dispatchEvent(pasteEvt);
      if (composer.textContent && composer.textContent.trim().length > 0) {
        injected = true;
      }
    } catch (_) {}

    // Method 2: document.execCommand('insertHTML') fallback with preserved indentation & blank lines
    if (!injected || !composer.textContent.trim()) {
      try {
        injected = document.execCommand('insertHTML', false, safeHtml);
        if (composer.textContent && composer.textContent.trim().length > 0) {
          injected = true;
        }
      } catch (_) {}
    }

    // Method 3: Trusted-Types-safe DOM node injection fallback (zero innerHTML)
    if (!injected || !composer.textContent.trim()) {
      const frag = document.createDocumentFragment();
      const rawLines = String(text || '').replace(/\r\n/g, '\n').split('\n');
      const CHUNK = 40;
      for (let i = 0; i < rawLines.length; i += CHUNK) {
        const p = document.createElement('p');
        const slice = rawLines.slice(i, i + CHUNK);
        slice.forEach((line, idx) => {
          if (idx > 0) p.appendChild(document.createElement('br'));
          if (line) p.appendChild(document.createTextNode(line));
        });
        if (!p.hasChildNodes()) p.appendChild(document.createElement('br'));
        frag.appendChild(p);
      }
      composer.replaceChildren(frag);
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertFromPaste', composed: true }));
    }

    composer.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    composer.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    return composer;
  }

  // ---- Đính kèm ảnh (Giai đoạn 2, mục 7) — CHƯA kiểm chứng trên Gemini thật ----
  // Thử lần lượt: dán (paste) vào ô nhập → thả (drop) → <input type=file>. Thành công = số "xem trước tệp" tăng lên.
  // Không xác nhận được thì báo lỗi code 'attachment_failed' (Amee sẽ hướng dẫn gửi chỉ chữ hoặc đính kèm thủ công);
  // KHÔNG bao giờ lặng lẽ gửi tin nhắn thiếu ảnh.
  function b64ToFile(a) {
    const bin = atob(String(a.data || ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], String(a.name || 'image.png'), { type: String(a.mime || 'image/png') });
  }
  async function previewsIncreased(before, ms) {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (S.countAttachmentPreviews(document) > before) return true;
      await new Promise(r => setTimeout(r, 200));
    }
    return false;
  }
  async function attachImages(list, composer) {
    const files = list.slice(0, 3).map(b64ToFile);
    const before = S.countAttachmentPreviews(document);
    const dt = new DataTransfer();
    files.forEach(f => dt.items.add(f));
    const attempts = [
      () => { composer.focus(); composer.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt })); },
      () => { composer.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); },
      () => {
        const input = S.findFileInputs(document)[0];
        if (!input) return;
        input.files = dt.files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    ];
    for (const attempt of attempts) {
      try { attempt(); } catch (_) { continue; }
      if (await previewsIncreased(before, 5000)) return true;
    }
    const err = new Error('Không đính kèm được ảnh vào Gemini (không thấy ảnh xem trước sau khi dán/thả/chọn tệp). Gửi chỉ phần chữ hoặc đính kèm ảnh thủ công trong tab Gemini.');
    err.code = 'attachment_failed';
    throw err;
  }

  async function report(status, text, extra = {}) {
    if (!active) return;
    const result = await api({ type: 'GPS_REPORT', id: active.id, ...(active.lease ? { lease: active.lease } : {}), status, text, conversationUrl: conversationUrlNow(), ...extra });
    if (result?.error) throw new Error(result.error);
    // Job đã được Amee giao lại cho tab Gemini khác (tab này từng bị đóng băng/nằm nền): dừng hẳn, không báo gì thêm.
    if (result?.data?.stale) {
      active = null;
      setBadge('Việc này đã được giao cho tab Gemini khác', 'ready');
      return 'stale';
    }
    // Amee đã huỷ job này: dừng tạo trên Gemini (nếu đang chạy) và ngừng chờ câu trả lời.
    if (result?.data?.cancelled) {
      active = null;
      const stopHit = S.findStopButton(document, { isVisible: visible });
      if (stopHit && stopHit.el) clickButton(stopHit.el);
      setBadge('Amee đã huỷ yêu cầu này', 'ready');
      return 'cancelled';
    }
  }

  async function waitUntilIdle(maxMs) {
    const start = Date.now();
    while (busyGenerating() && Date.now() - start < maxMs) await new Promise(r => setTimeout(r, 250));
  }

  async function processJob(job) {
    active = { id: job.id, lease: typeof job.lease === 'string' ? job.lease : '', started: Date.now(), completed: false, ready: false, lastReportedStreaming: 0, lastKeepAlive: Date.now(), sawBusy: false };
    { const now = responses(); seenCount = now.length; preSendEls = new WeakSet(now); }
    try {
      // Long-poll có thể trả job đúng lúc người dùng đang tự chat trên Gemini: đợi lượt đó xong rồi mới điền prompt.
      if (busyGenerating()) {
        setBadge('Đang chờ Gemini xong lượt trước…', 'working');
        await waitUntilIdle(90000);
      }
      if (job.newChat) {
        setBadge('Đang mở cuộc trò chuyện mới…', 'working');
        const ok = await ensureNewChat();
        if (!ok) setBadge('Không tự mở được chat mới · vẫn gửi trong chat hiện tại', 'error');
      } else if (job.expectConversation && !sameConversation(job.expectConversation)) {
        // Nhiều phiên song song (job.navigate): tự chuyển tab sang cuộc trò chuyện của phiên này. Báo 'navigating' để Amee
        // xếp job vào hàng đợi lại ngay; trang tải lại, content script mới sẽ nhận lại job. CHƯA kiểm chứng trên Gemini thật.
        if (job.navigate && /^https:\/\/gemini\.google\.com\//.test(job.expectConversation)) {
          setBadge('Đang chuyển sang cuộc trò chuyện của phiên này…', 'working');
          await report('error', 'Đang chuyển tab Gemini sang cuộc trò chuyện của phiên này.', { code: 'navigating' });
          active = null;
          location.href = job.expectConversation;
          return;
        }
        setBadge('Tab Gemini đang ở cuộc trò chuyện khác', 'error');
        await report('error', 'Tab Gemini đang ở cuộc trò chuyện khác với phiên làm việc này.', { code: 'conversation_mismatch' });
        active = null;
        return;
      }
      // Đồng bộ model + cấp độ tư duy mà Amee chọn trước khi gửi (chỉ khi khác với trang).
      if (job.model && job.model !== 'auto') {
        const curModel = currentModelOnPage();
        const alreadyMatches = curModel && S.matchModelOption([{ id: curModel, label: curModel, description: '', disabled: false }], job.model);
        if (!alreadyMatches) {
          setBadge(`Đang đồng bộ model (${job.model})…`, 'working');
          await reportModel('', await scanOrSwitchModel({ type: 'switch', target: job.model }));
        }
      }
      if (job.thinking) {
        const curThinking = currentThinkingOnPage();
        if (curThinking && !S.matchThinkingOption([{ id: curThinking, label: curThinking }], job.thinking)) {
          setBadge(`Đang đặt cấp độ tư duy (${job.thinking})…`, 'working');
          await reportModel('', await scanOrSwitchModel({ type: 'thinking', target: job.thinking }));
        }
      }
      // Công cụ của menu "+" (Tạo hình ảnh/video…) và "Trí thông minh cá nhân" theo lựa chọn trong Amee.
      if (typeof job.tool === 'string') {
        if (job.tool) setBadge(`Đang bật công cụ: ${TOOL_LABELS[job.tool] || job.tool}…`, 'working');
        await ensureTool(job.tool);
      }
      if (typeof job.personal === 'boolean') await ensurePersonal(job.personal);
      active.tool = typeof job.tool === 'string' ? job.tool : '';
      // Hỏi lại Amee ngay trước khi điền prompt: nếu tab này nằm nền quá lâu, job có thể đã được giao cho tab khác.
      // Không bao giờ gửi cùng một prompt từ hai tab (sẽ sinh hai câu trả lời và thao tác bị chạy hai lần).
      if (active.lease) {
        try { await report('claim', ''); } catch (_) { /* Amee cũ không hiểu "claim": vẫn gửi như trước */ }
        if (!active) return;
      }
      const before = responses();
      seenCount = before.length;
      preSendEls = new WeakSet(before);
      lastText = '';
      lastTextChangedAt = Date.now();
      active.started = Date.now();
      active.ready = true;
      const composer = insertPrompt(job.prompt);
      const hasImages = Array.isArray(job.attachments) && job.attachments.length > 0;
      if (hasImages) {
        setBadge('Đang đính kèm ảnh…', 'working');
        await attachImages(job.attachments, composer);
      }

      // Wait for Send button to appear and enable (handles large prompts up to 6 seconds; ảnh cần thời gian tải lên)
      const button = await waitForSendButton(hasImages ? 15000 : 6000);
      let sent = false;

      if (button && !isButtonDisabled(button)) {
        clickButton(button);
        sent = await checkGenerationStarted(seenCount, 2800);
      }

      // If button didn't start generation or button was disabled, try Enter key on composer
      if (!sent && composer) {
        triggerEnter(composer);
        sent = await checkGenerationStarted(seenCount, 2200);
      }

      // If still not sent, retry clicking candidate button
      if (!sent && button) {
        button.removeAttribute('disabled');
        button.setAttribute('aria-disabled', 'false');
        clickButton(button);
        sent = await checkGenerationStarted(seenCount, 2000);
      }

      if (!sent) {
        setBadge('Chưa bấm được Gửi · bấm Gửi trên tab Gemini', 'error');
        await report('sent', 'Prompt đã được điền vào Gemini Web. Vui lòng bấm nút Gửi trên tab Gemini nếu câu hỏi chưa tự động gửi.');
      } else {
        await report('sent', 'Đã gửi prompt. Đang chờ Gemini phản hồi…');
        if (active) setBadge('Đang đợi Gemini trả lời…', 'working');
      }
    } catch (err) {
      await report('error', String(err.message || err), err && err.code ? { code: String(err.code).slice(0, 40) } : {}).catch(() => {});
      setBadge('Không gửi được · kiểm tra Gemini tab', 'error');
      active = null;
    }
  }

  async function capture(force = false) {
    // Chỉ đọc câu trả lời khi job này đã gửi prompt (active.ready). Trước đó trang còn câu trả lời của lượt TRƯỚC
    // (nhất là lúc đang mở chat mới), đọc vào sẽ báo nhầm chữ cũ thành câu trả lời mới.
    if (!active || !active.ready || active.completed || capturing) return;
    capturing = true;
    try { await captureOnce(force); } finally { capturing = false; }
  }

  /** Ghi lại bước suy nghĩ Gemini đang hiện (mỗi bước một dòng, đổi theo thời gian). Trả true nếu có bước mới. */
  function trackThinking() {
    const step = S.readThinkingStep(lastResponseEl()).slice(0, 600);
    if (!step) return false;
    if (!active.thoughts) active.thoughts = [];
    if (!active.thinkStart) active.thinkStart = Date.now();
    if (active.thoughts[active.thoughts.length - 1] === step) return false;
    active.thoughts.push(step);
    if (active.thoughts.length > 40) active.thoughts.shift();
    return true;
  }

  /** Phần đi kèm mọi báo cáo: các bước suy nghĩ + thời gian suy nghĩ (đến khi có chữ đầu tiên). */
  function thinkingExtra() {
    if (!active || !active.thoughts || !active.thoughts.length) return {};
    const end = active.firstTextAt || Date.now();
    return { thoughts: active.thoughts.slice(), thinkingMs: Math.max(0, end - active.thinkStart) };
  }

  async function captureOnce(force) {
    if (!active || !active.ready || active.completed) return;
    const text = latestResponse();
    const isBusy = busyGenerating();
    if (isBusy) active.sawBusy = true;
    const newStep = trackThinking();
    if (text && !active.firstTextAt) active.firstTextAt = Date.now();
    const mediaTool = MEDIA_WAIT_MS[active.tool] ? active.tool : '';
    if (!text && (isBusy || !S.findResponseMedia(lastResponseEl()).length)) {
      if (isBusy) active.lastBusyAt = Date.now();
      // Gemini đã thôi trả lời mà không có chữ/tệp nào (khung trống). Trước đây job bị giữ mãi: tab ngừng hỏi việc,
      // Amee báo mất kết nối và mọi lần "Thử lại" đều treo. Báo lỗi rõ ràng rồi nhả job.
      if (!isBusy && !mediaTool) {
        const quietFor = Date.now() - (active.lastBusyAt || active.started);
        if ((active.sawBusy && quietFor > T.emptyAfterBusy) || Date.now() - active.started > T.giveUpNoText) {
          await report('error', 'Gemini trả về câu trả lời trống (không có chữ nào).', { code: 'empty_response' }).catch(() => {});
          setBadge('Gemini trả về câu trả lời trống', 'error');
          active = null;
          return;
        }
      }
      // Gemini đang "suy nghĩ"/đang tạo media chưa có chữ: gửi ngay bước suy nghĩ mới, hoặc tín hiệu sống để Amee không coi là treo.
      if (newStep || ((isBusy || mediaTool) && Date.now() - (active.lastKeepAlive || 0) > 20000)) {
        active.lastKeepAlive = Date.now();
        const rep = await report('sent', mediaTool ? 'Gemini đang tạo nội dung…' : 'Gemini đang suy nghĩ…', thinkingExtra()).catch(() => null);
        if (rep === 'cancelled' || !active) return;
        if (newStep) setBadge('Gemini đang suy nghĩ: ' + active.thoughts[active.thoughts.length - 1].slice(0, 60), 'working');
      }
      return;
    }

    if (text !== lastText) {
      lastText = text;
      lastTextChangedAt = Date.now();
      // Gửi bản stream về Amee (tối đa mỗi T.streamEvery ms)
      if (Date.now() - (active.lastReportedStreaming || 0) > T.streamEvery) {
        active.lastReportedStreaming = Date.now();
        const rep = await report('streaming', text, thinkingExtra()).catch(() => null);
        if (rep === 'cancelled' || !active) return;
        setBadge(`Gemini đang viết… (${text.length} ký tự)`, 'working');
      }
      return;
    }

    // Chữ không đổi. Điều kiện hoàn tất: nếu đã thấy nút Dừng rồi nó biến mất thì chốt nhanh (T.settleAfterStop);
    // nếu chưa từng thấy (bộ chọn nút Dừng không khớp) thì dùng ngưỡng an toàn cũ (T.settleNoSignal).
    const settle = active.sawBusy ? T.settleAfterStop : T.settleNoSignal;
    const isStable = Date.now() - lastTextChangedAt >= settle;
    const hasRanMinTime = Date.now() - active.started >= (active.sawBusy ? T.minRun : 3000);

    if (!force) {
      if (isBusy) {
        return; // Still generating
      }
      if (!isStable || !hasRanMinTime) {
        return;
      }
    }

    // Công cụ tạo ảnh/video/nhạc: nút Dừng có thể tắt trước khi media xuất hiện → chờ thêm (giữ tín hiệu sống cho Amee).
    if (!force && mediaTool && !S.findResponseMedia(lastResponseEl()).length && Date.now() - active.started < MEDIA_WAIT_MS[mediaTool]) {
      if (Date.now() - (active.lastKeepAlive || 0) > 20000) {
        active.lastKeepAlive = Date.now();
        await report('streaming', text).catch(() => {});
      }
      setBadge(mediaTool === 'video' ? 'Đang chờ Gemini tạo xong video…' : mediaTool === 'music' ? 'Đang chờ Gemini tạo xong bản nhạc…' : 'Đang chờ Gemini tạo xong ảnh…', 'working');
      return;
    }

    active.completed = true;
    try {
      const media = S.findResponseMedia(lastResponseEl());
      let up = { sent: 0, failed: 0 };
      if (media.length) {
        setBadge(`Đang chuyển ${media.length} tệp về Amee…`, 'working');
        up = await uploadMedia(active.id, media);
      }
      // Khối gợi ý có thể hiện chậm hơn chữ một chút.
      let suggestions = S.findElicitations(lastResponseEl());
      if (!suggestions) { await pause(800); suggestions = S.findElicitations(lastResponseEl()); }
      await report('final', text, { ...thinkingExtra(), ...(up.failed ? { fileErrors: up.failed } : {}), ...(suggestions ? { suggestions } : {}) });
      setBadge(up.sent ? `Đã chuyển câu trả lời + ${up.sent} tệp về Amee ✓` : 'Đã chuyển câu trả lời về Amee ✓', 'done');
      active = null;
    } catch (err) {
      active.completed = false;
      setBadge('Lỗi chuyển phản hồi: ' + String(err.message || err), 'error');
    }
  }

  /** Một vòng long-poll. Trả 'ok' (đã hỏi Amee xong), 'busy' (chưa hỏi vì đang bận) hoặc 'error' / 'stale'. */
  async function poll() {
    if (active || polling) return 'busy';
    if (busyGenerating()) {
      setBadge('Đang chờ Gemini xong lượt trước…', 'working');
      return 'busy';
    }
    polling = true;
    let outcome = 'ok';
    try {
      const curModel = currentModelOnPage();
      const curThinking = currentThinkingOnPage();
      lastPassiveModel = curModel ? `${curModel}|${curThinking}` : lastPassiveModel;
      if (lastPollOk) setBadge(`Sẵn sàng${curModel ? ` · ${curModel}${curThinking ? ' ' + curThinking : ''}` : ''}`, 'ready');
      const result = await api({ type: 'GPS_POLL', currentModel: curModel, currentThinking: curThinking, wait: T.longPoll });
      lastPollOk = !result?.error;
      if (result?.error) outcome = 'error';
      if (result?.data?.modelAction) {
        const ma = result.data.modelAction;
        setBadge(ma.type === 'switch' ? `Đang chuyển model sang ${ma.target}…` : ma.type === 'thinking' ? `Đang đặt cấp độ tư duy: ${ma.target}…` : 'Đang quét danh sách model…', 'working');
        const sw = await scanOrSwitchModel(ma);
        await reportModel(ma.id || '', sw);
        if (sw.ok) {
          setBadge(`Đã đồng bộ: ${sw.current || ma.target || 'Gemini Web'}${sw.thinking ? ' · ' + sw.thinking : ''} ✓`, 'ready');
        } else {
          setBadge(sw.error || 'Không đổi được model trên Gemini Web', 'error');
        }
      }
      if (result?.data?.uiAction) {
        // Amee bấm "Thêm từ Drive" / Photos / …: mở bộ chọn trong tab Gemini, người dùng tự chọn tệp ở đó.
        const ua = result.data.uiAction;
        const r = ua.type === 'upload' ? await openUploadSource(String(ua.target || '')) : { ok: false, error: 'Lệnh không hỗ trợ.' };
        await api({ type: 'GPS_UI_REPORT', actionId: String(ua.id || ''), ok: !!r.ok, error: r.error || '' }).catch(() => {});
        setBadge(r.ok ? 'Chọn tệp trong tab Gemini · tệp sẽ đi kèm câu hỏi kế tiếp từ Amee' : (r.error || 'Không mở được bộ chọn tệp'), r.ok ? 'ready' : 'error');
      }
      if (result?.data?.job) await processJob(result.data.job);
      else if (result?.error && result.error.includes('Chưa ghép nối')) setBadge(result.error.slice(0, 110), 'error');
      else if (result?.error && result.error.includes('tự cập nhật')) setBadge(result.error.slice(0, 110), 'working');
      else if (result?.error && !result.error.includes('Chưa cấu hình')) setBadge('Bridge chưa kết nối', 'error');
      else if (!result?.error && !result?.data?.modelAction && !result?.data?.uiAction) {
        const modelSuffix = curModel ? ` · ${curModel}` : '';
        setBadge(`Sẵn sàng${modelSuffix}`, 'ready');
      }
    } catch {
      lastPollOk = false;
      // Extension vừa được Reload/cập nhật: script cũ trên trang mất liên lạc với extension → cần tải lại tab.
      const stale = !(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
      setBadge(stale ? 'Extension vừa được cập nhật · nhấn F5 để tải lại tab Gemini' : 'Bridge chưa sẵn sàng', 'error');
      outcome = stale ? 'stale' : 'error';
    } finally {
      polling = false;
    }
    return outcome;
  }

  // Vòng poll tự nối tiếp: long-poll xong là hỏi lại NGAY (không chờ nhịp setInterval). Khi tab Gemini nằm nền,
  // Chrome bóp bộ hẹn giờ (có khi ~1 lần/phút) nên poll theo nhịp interval để hở hàng chục giây → Amee tưởng mất kết nối.
  // Lời gọi tiếp theo xuất phát từ phản hồi tin nhắn của extension (không phải timer lồng nhau) nên không bị bóp.
  let wakeLoop = null;
  function loopSleep(ms) {
    return new Promise(resolve => {
      const t = setTimeout(() => { wakeLoop = null; resolve(); }, ms);
      wakeLoop = () => { clearTimeout(t); wakeLoop = null; resolve(); };
    });
  }
  // Extension vừa tự cập nhật/được Reload: script này mồ côi. Tự F5 tab để nạp bản mới, nhưng CHỈ khi không có việc
  // đang chạy, Gemini không đang trả lời và ô nhập trống (không làm mất chữ người dùng đang gõ).
  async function refreshWhenIdle() {
    for (let i = 0; i < 240; i++) {
      const composer = getComposer();
      const typed = composer ? (composer.innerText || composer.textContent || '').trim() : '';
      if (!active && !busyGenerating() && !typed) {
        setBadge('Extension đã cập nhật · đang tải lại tab…', 'working');
        await loopSleep(800);
        location.reload();
        return;
      }
      setBadge('Extension đã cập nhật · nhấn F5 khi rảnh để dùng bản mới', 'error');
      await loopSleep(5000);
    }
  }
  async function pollLoop() {
    for (;;) {
      const started = Date.now();
      let outcome;
      try { outcome = await poll(); } catch { outcome = 'error'; }
      if (outcome === 'stale') { await refreshWhenIdle(); return; }   // extension đã được tải lại: script cũ dừng hẳn
      if (outcome === 'ok') {
        if (Date.now() - started < 250) await loopSleep(250);   // Amee cũ trả ngay (không long-poll): tránh vòng lặp nóng
        continue;
      }
      await loopSleep(outcome === 'error' ? 1500 : 400);
    }
  }
  // Quay lại tab / có mạng lại: hỏi Amee ngay thay vì chờ hết lượt nghỉ.
  const kick = () => { if (wakeLoop) wakeLoop(); };
  document.addEventListener('visibilitychange', kick);
  window.addEventListener('focus', kick);
  window.addEventListener('online', kick);
  // Giữ một Web Lock suốt vòng đời trang: Chrome không "đóng băng" tab nền đang giữ lock (tab đóng băng không poll được).
  try { navigator.locks?.request('gps-bridge-keepalive-' + Math.random().toString(36).slice(2), () => new Promise(() => {})).catch(() => {}); } catch { /* trình duyệt không hỗ trợ */ }

  function addHud() {
    if (document.getElementById('gps-bridge-hud')) return;
    const div = document.createElement('div');
    div.id = 'gps-bridge-hud';
    Object.assign(div.style, {
      position: 'fixed',
      right: '16px',
      bottom: '16px',
      zIndex: '999999',
      display: 'flex',
      alignItems: 'center',
      gap: '9px',
      padding: '9px 12px',
      borderRadius: '12px',
      background: '#161c2b',
      border: '1px solid #6a65a3',
      color: '#e5e7f3',
      font: '11px system-ui,sans-serif',
      boxShadow: '0 9px 34px #0005',
      maxWidth: '390px'
    });
    hudDot = document.createElement('span');
    Object.assign(hudDot.style, {
      width: '8px',
      height: '8px',
      borderRadius: '50%',
      background: '#94a3b8',
      flexShrink: '0',
      transition: 'all 0.2s ease'
    });
    hudText = document.createElement('span');
    hudText.textContent = 'Amee · chưa ghép nối';
    const button = document.createElement('button');
    button.textContent = 'Gửi phản hồi';
    button.title = 'Gửi câu trả lời Gemini gần nhất về Amee';
    Object.assign(button.style, {
      color: 'white',
      background: '#655ed5',
      border: '0',
      borderRadius: '6px',
      padding: '7px 9px',
      cursor: 'pointer',
      font: '11px system-ui,sans-serif',
      whiteSpace: 'nowrap'
    });
    button.addEventListener('click', () => capture(true));
    const diagBtn = document.createElement('button');
    diagBtn.textContent = 'Kiểm tra bộ chọn';
    diagBtn.title = 'Kiểm tra các bộ chọn DOM của Gemini (không gửi gì, không đọc nội dung chat)';
    Object.assign(diagBtn.style, {
      color: '#e5e7f3',
      background: '#2b3350',
      border: '1px solid #6a65a3',
      borderRadius: '6px',
      padding: '7px 9px',
      cursor: 'pointer',
      font: '11px system-ui,sans-serif',
      whiteSpace: 'nowrap'
    });
    diagBtn.addEventListener('click', () => toggleDiagnostics(div));
    div.append(hudDot, hudText, button, diagBtn);
    document.body.append(div);
  }

  // ---- Chẩn đoán bộ chọn (Giai đoạn 2, mục 1) ----
  let lastDiagnostics = null;
  function runDiagnostics() {
    const report = S.diagnose(document, { isVisible: visible, pathname: location.pathname });
    report.hints = S.collectHints(document, { isVisible: visible, viewportHeight: window.innerHeight });
    report.userAgent = navigator.userAgent;
    report.lang = document.documentElement.lang || '';
    lastDiagnostics = report;
    return report;
  }
  function toggleDiagnostics(hud) {
    let panel = document.getElementById('gps-bridge-diag');
    if (panel) { panel.remove(); return; }
    const report = runDiagnostics();
    panel = document.createElement('div');
    panel.id = 'gps-bridge-diag';
    Object.assign(panel.style, {
      position: 'fixed', right: '16px', bottom: '72px', zIndex: '999999', width: '460px', maxWidth: 'calc(100vw - 32px)',
      maxHeight: '60vh', overflow: 'auto', padding: '10px 12px', borderRadius: '12px', background: '#161c2b',
      border: '1px solid #6a65a3', color: '#e5e7f3', font: '11px/1.5 system-ui,sans-serif', boxShadow: '0 9px 34px #0005'
    });
    const title = document.createElement('div');
    title.textContent = 'Kiểm tra bộ chọn Gemini (' + (report.coreOk ? 'ô nhập OK' : 'KHÔNG tìm thấy ô nhập') + ')';
    title.style.fontWeight = '700';
    title.style.marginBottom = '6px';
    const pre = document.createElement('pre');
    pre.textContent = S.formatReport(report);
    Object.assign(pre.style, { whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: '0 0 8px', font: '11px/1.5 ui-monospace,monospace' });
    const note = document.createElement('div');
    note.textContent = 'Báo cáo chỉ gồm tên selector/thuộc tính giao diện, không có nội dung chat. Nhãn chứa "@" bị ẩn.';
    note.style.opacity = '0.7';
    note.style.marginBottom = '8px';
    const copy = document.createElement('button');
    copy.textContent = 'Sao chép báo cáo (JSON)';
    Object.assign(copy.style, { color: 'white', background: '#655ed5', border: '0', borderRadius: '6px', padding: '7px 9px', cursor: 'pointer', font: '11px system-ui,sans-serif', marginRight: '6px' });
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(JSON.stringify(lastDiagnostics, null, 2)); copy.textContent = 'Đã sao chép ✓'; }
      catch (_) {
        // Content script chạy trong "isolated world" nên Console của trang không thấy biến; hiện JSON để chọn + Ctrl+C.
        copy.textContent = 'Không tự sao chép được · chọn hết ô bên dưới rồi Ctrl+C';
        const ta = document.createElement('textarea');
        ta.value = JSON.stringify(lastDiagnostics, null, 2);
        ta.readOnly = true;
        Object.assign(ta.style, { display: 'block', width: '100%', height: '120px', marginTop: '8px', background: '#0e1320', color: '#e5e7f3', font: '10px ui-monospace,monospace' });
        panel.append(ta);
        ta.focus();
        ta.select();
      }
    });
    const rerun = document.createElement('button');
    rerun.textContent = 'Chạy lại';
    Object.assign(rerun.style, { color: '#e5e7f3', background: '#2b3350', border: '1px solid #6a65a3', borderRadius: '6px', padding: '7px 9px', cursor: 'pointer', font: '11px system-ui,sans-serif' });
    rerun.addEventListener('click', () => { panel.remove(); toggleDiagnostics(hud); });
    panel.append(title, pre, note, copy, rerun);
    document.body.append(panel);
  }

  function sanitizeTargetPath(raw) {
    const clean = String(raw || '').trim().replace(/^['"`]+|['"`]+$/g, '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (!clean || clean.length > 200) return '';
    if (/[<>:"|?*\x00-\x1f]/.test(clean)) return '';
    if (clean.startsWith('/') || /^[a-zA-Z]:/.test(clean) || clean.split('/').includes('..')) return '';
    return clean;
  }

  function extractTargetFile(code, preEl) {
    const lines = code.split('\n');
    for (let j = 0; j < Math.min(lines.length, 5); j++) {
      const line = lines[j].trim();
      const match = line.match(/^(?:\/\/|#|\/\*|--)\s*(?:FILE|File|file|ĐƯỜNG DẪN|Đường dẫn|filepath):\s*([^\r\n*]+?)(?:\*\/)?$/i);
      if (match && match[1]) {
        const safe = sanitizeTargetPath(match[1]);
        if (safe) return safe;
      }
    }
    // Check preceding text elements
    let prev = preEl.previousElementSibling;
    let attempts = 0;
    while (prev && attempts < 3) {
      const text = prev.textContent || '';
      const match = text.match(/`([a-zA-Z0-9_./\\-]+\.[a-zA-Z0-9]{1,10})`/) || text.match(/(?:file|tệp|tạo|sửa)\s*[:`'"]*([a-zA-Z0-9_./\\-]+\.[a-zA-Z0-9]{1,10})/i);
      if (match && match[1]) {
        const safe = sanitizeTargetPath(match[1]);
        if (safe) return safe;
      }
      prev = prev.previousElementSibling;
      attempts++;
    }
    return '';
  }

  function setVibeButtonLabel(btn, prefix, boldText = '', suffix = '') {
    btn.textContent = '';
    btn.appendChild(document.createTextNode(prefix));
    if (boldText) {
      const b = document.createElement('b');
      b.textContent = boldText;
      btn.appendChild(b);
    }
    if (suffix) btn.appendChild(document.createTextNode(suffix));
  }

  function injectVibeCodeButtons() {
    const codeBlocks = S.findCodeBlocks(document).els;
    codeBlocks.forEach(block => {
      if (block.querySelector('.gps-vibe-btn') || block.classList.contains('gps-vibe-injected')) return;

      const codeEl = block.querySelector('code') || block;
      const fullCode = (codeEl.innerText || codeEl.textContent || '').trim();
      if (!fullCode || fullCode.length < 10) return;
      // Không chèn nút Vibe vào khối gps-tool của Agent
      if (/^\s*tool:\s*[a-z][a-z0-9_]*\s*$/im.test(fullCode.split('\n')[0] || '')) return;

      const targetFile = extractTargetFile(fullCode, block);
      block.classList.add('gps-vibe-injected');

      const btn = document.createElement('button');
      btn.className = 'gps-vibe-btn';
      const targetBasename = targetFile ? (targetFile.split('/').pop() || '') : '';
      const restoreDefaultLabel = () => {
        if (targetFile) setVibeButtonLabel(btn, '⚡ Đề xuất ghi vào ', targetBasename);
        else setVibeButtonLabel(btn, '⚡ Đề xuất ghi vào Project');
      };
      restoreDefaultLabel();
      btn.title = targetFile ? `Gửi đề xuất ghi ${targetFile} sang Amee (bạn xem diff và duyệt trước khi ghi)` : `Gửi đề xuất ghi file sang Amee (bạn xem diff và duyệt trước khi ghi)`;

      Object.assign(btn.style, {
        position: 'absolute',
        top: '6px',
        right: '48px',
        zIndex: '15',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        background: '#4f46e5',
        color: '#ffffff',
        border: '1px solid rgba(255,255,255,0.25)',
        borderRadius: '6px',
        padding: '3px 8px',
        fontSize: '11px',
        fontWeight: '600',
        cursor: 'pointer',
        boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
        transition: 'all 0.15s ease',
        lineHeight: '1.4'
      });

      // Ensure container has relative positioning
      const computedPos = window.getComputedStyle(block).position;
      if (computedPos === 'static') {
        block.style.position = 'relative';
      }

      btn.addEventListener('mouseenter', () => {
        btn.style.background = '#4338ca';
        btn.style.transform = 'scale(1.02)';
      });
      btn.addEventListener('mouseleave', () => {
        if (!btn.disabled) btn.style.background = '#4f46e5';
        btn.style.transform = 'scale(1)';
      });

      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();

        let dest = targetFile;
        if (!dest) {
          const entered = prompt('Nhập đường dẫn file trong project (ví dụ: src/App.tsx):', '');
          if (!entered || !entered.trim()) return;
          dest = sanitizeTargetPath(entered);
          if (!dest) {
            setBadge('Đường dẫn file không hợp lệ (phải là đường dẫn tương đối trong project)', 'error');
            return;
          }
        }

        let cleanCode = fullCode;
        const lines = cleanCode.split('\n');
        if (lines[0]?.trim().match(/^(?:\/\/|#|\/\*|--)\s*(?:FILE|File|file|ĐƯỜNG DẪN|filepath):\s*[^\r\n*]+/i)) {
          cleanCode = lines.slice(1).join('\n');
        }

        btn.disabled = true;
        btn.textContent = '⏳ Đang gửi đề xuất...';
        btn.style.background = '#d97706';

        try {
          const resp = await api({ type: 'GPS_WRITE_FILE', path: dest, content: cleanCode });
          if (resp?.error) throw new Error(resp.error);
          // Không ghi trực tiếp: Amee hiện diff và chờ bạn bấm Duyệt.
          setVibeButtonLabel(btn, '✓ Đã gửi đề xuất cho ', dest.split('/').pop() || dest, ' · duyệt trong Amee');
          btn.style.background = '#059669';
          setBadge('Đề xuất ghi file đang chờ bạn duyệt trong Amee', 'ready');
          setTimeout(() => {
            btn.disabled = false;
            restoreDefaultLabel();
            btn.style.background = '#4f46e5';
          }, 3500);
        } catch (err) {
          setBadge('Không gửi được đề xuất: ' + (err.message || String(err)), 'error');
          btn.disabled = false;
          btn.textContent = '❌ Lỗi';
          btn.style.background = '#dc2626';
          setTimeout(() => {
            restoreDefaultLabel();
            btn.style.background = '#4f46e5';
          }, 3000);
        }
      });

      block.appendChild(btn);
    });
  }

  /** Gửi kết quả quét/đổi model về Amee (gồm cấp độ tư duy). */
  async function reportModel(actionId, sw) {
    await api({
      type: 'GPS_MODEL_REPORT',
      actionId,
      ok: sw.ok,
      current: sw.current || currentModelOnPage(),
      thinking: sw.thinking !== undefined ? sw.thinking : currentThinkingOnPage(),
      available: sw.available && sw.available.length ? sw.available : undefined,
      thinkingLevels: Array.isArray(sw.thinkingLevels) ? sw.thinkingLevels : undefined,
      error: sw.error || ''
    }).catch(() => {});
  }

  // Trong lúc long-poll đang chờ, model/cấp độ tư duy đổi tay trên Gemini được báo riêng để Amee cập nhật ngay.
  async function reportPassiveModel() {
    if (active || !polling) return;
    const cur = currentModelOnPage();
    const thinking = currentThinkingOnPage();
    const key = `${cur}|${thinking}`;
    if (!cur || key === lastPassiveModel) return;
    lastPassiveModel = key;
    await api({ type: 'GPS_MODEL_PASSIVE', current: cur, thinking }).catch(() => {});
  }

  addHud();
  setInterval(() => { capture(false).catch(() => {}); }, T.captureEvery);
  setInterval(() => { reportPassiveModel().catch(() => {}); }, 1500);
  setInterval(injectVibeCodeButtons, 1200);
  void pollLoop();
})();
