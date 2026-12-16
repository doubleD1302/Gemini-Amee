'use strict';
/* DOM adapter for Gemini Web: best effort, no private endpoints and no credential access. */
(() => {
  if (/^\/(?:u\/\d+\/)?usage\/?$/.test(location.pathname) || location.hash === '#amee-usage') return;
  if (window.__gpsBridgeInjected) return;
  window.__gpsBridgeInjected = true;
  // Sau khi Reload extension mà chưa tải lại tab, HUD của bản cũ còn sót trên trang (script cũ không gọi được extension nữa).
  // Xoá nó để HUD của bản này được dựng lại thay vì bị bỏ qua.
  try { document.getElementById('gps-bridge-hud')?.remove(); document.getElementById('gps-bridge-diag')?.remove(); } catch (_) { /* bỏ qua */ }
  let active = null;
  let CLIENT_ID = '';
  let seenCount = 0;
  // Các khối trả lời đã có trên trang lúc gửi prompt: không bao giờ coi là câu trả lời của job hiện tại (chống bắt nhầm câu cũ).
  let preSendEls = new WeakSet();
  let lastText = '';
  let lastTextChangedAt = 0;
  let polling = false;
  let modelBusy = false;
  let navigatingUntil = 0;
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
    emptyAfterBusy: 15000,  // nút Dừng hoặc bước suy nghĩ đã tắt 15s mà vẫn không có chữ/tệp: Gemini trả về khung trống
    // Chờ KHÔNG giới hạn thời gian (quyết định của người dùng 2026-12-10): không tự bỏ cuộc khi im lặng lâu và không tự
    // dừng lượt khi Gemini lâu không có chữ/bước suy nghĩ mới — người dùng tự bấm Dừng trong Amee hoặc trên Gemini.
    // (Nhánh 'stalled' vẫn còn: test Chromium rút ngắn stallNoProgress qua gpsTestTiming.)
    giveUpNoText: Infinity,
    stallNoProgress: Infinity
  };
  // Chỉ test (Chromium + extension thật) mới rút ngắn được thời gian, qua chrome.storage.local của extension (trang web không đụng tới được).
  try {
    chrome.storage.local.get('gpsTestTiming', r => {
      const v = r && r.gpsTestTiming && r.gpsTestTiming.stallNoProgress;
      if (Number.isInteger(v) && v >= 2000 && v <= T.stallNoProgress) T.stallNoProgress = v;
    });
  } catch (_) { /* không có chrome.storage (trang thử nghiệm) */ }
  let hudText;
  let hudDot;

  const S = globalThis.__gpsSelectors;
  if (!S) { console.warn('[GPS] selectors.js chưa được nạp'); return; }

  function visible(el) {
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

  function getComposer() {
    const hit = S.findComposer(document, { isVisible: visible });
    return hit ? hit.el : null;
  }

  function composerText(el) {
    return el?.tagName === 'TEXTAREA' ? el.value : (el?.innerText ?? el?.textContent ?? '');
  }
  function hasDraft(el = getComposer()) {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA' ? !!el.value : !!composerText(el).replace(/[\n\r\u200b]/g, '')) return true;
    const scope = el.closest('form, input-area-v2, .chat-input-container, .input-area-container, .input-area') ||
      (el.parentElement !== document.body ? el.parentElement : null);
    return !!el.querySelector('img, [contenteditable="false"]') || (!!scope && S.countAttachmentPreviews(document, { scope }) > 0);
  }
  const DRAFT_MESSAGE = 'Tab Gemini đang có bản nháp. Hãy xử lý bản nháp trong tab rồi thử lại từ Amee.';
  function requireEmptyComposer(el = getComposer()) {
    if (hasDraft(el)) throw toolError(DRAFT_MESSAGE, 'draft_present');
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

  function menuItemTarget(el) {
    if (!el || !el.children) return el;
    const tag = String(el.tagName || '').toLowerCase();
    if (tag === 'button' || tag === 'a') return el;
    for (const child of Array.from(el.children)) {
      const ctag = String(child.tagName || '').toLowerCase();
      const role = (child.getAttribute && child.getAttribute('role')) || '';
      if (ctag === 'gem-menu-item-content' || ctag === 'button' || role === 'menuitem' || role === 'menuitemradio') {
        return child;
      }
    }
    return el;
  }

  function clickButton(btn) {
    if (!btn) return false;
    const target = menuItemTarget(btn);
    try {
      if (typeof btn.focus === 'function') btn.focus({ preventScroll: true });
    } catch (_) {
      try { btn.focus(); } catch (__) {}
    }
    try {
      const r = typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
      const cx = r.width > 0 ? r.left + r.width / 2 : 0;
      const cy = r.height > 0 ? r.top + r.height / 2 : 0;
      const opts = { bubbles: true, cancelable: true, composed: true, view: window, clientX: cx, clientY: cy, button: 0 };
      const pOpts = { ...opts, pointerId: 1, isPrimary: true, pointerType: 'mouse' };
      target.dispatchEvent(new PointerEvent('pointerdown', { ...pOpts, buttons: 1 }));
      target.dispatchEvent(new MouseEvent('mousedown', { ...opts, buttons: 1 }));
      target.dispatchEvent(new PointerEvent('pointerup', { ...pOpts, buttons: 0 }));
      target.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
      // Dùng MouseEvent('click') kèm toạ độ thật thay vì target.click() (vốn luôn gửi clientX=0, clientY=0).
      target.dispatchEvent(new MouseEvent('click', { ...opts, detail: 1 }));
      return true;
    } catch (_) {
      try { (target.click || btn.click).call(target.click ? target : btn); return true; } catch (__) {}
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
      const qs = userQueries();
      if (busyGenerating() || responses().length > prevCount || (active && qs.length === active.priorQueries + 1 && queryText(qs.at(-1)) === active.expectedText)) {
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
  /** Trang ở chat mới trống và GIỮ nguyên như vậy (lúc chuyển trang DOM có thể rỗng thoáng qua rồi vẽ lại hội thoại cũ). */
  async function freshAndSettled() {
    if (!isFreshChat()) return false;
    await new Promise(r => setTimeout(r, 450));
    return isFreshChat();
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

  // Giao diện Gemini 2026-12-10 không còn hiện cấp độ tư duy trên nút: nhớ cấp độ đọc được trong menu cho đúng model đó.
  let menuThinking = { model: '', label: '' };
  function rememberMenuThinking(model, label) {
    if (model) menuThinking = { model, label: label || '' };
  }

  /** Cấp độ tư duy in trên nút chọn chế độ ("Cao"); '' nếu nút không hiện. */
  function pillThinking() {
    try {
      const hit = S.readCurrentModel(document, { isVisible: visible });
      return hit && hit.thinking ? hit.thinking : '';
    } catch (_) {
      return '';
    }
  }

  /** Cấp độ tư duy hiện tại: trên nút nếu có, nếu nút không hiện thì lấy cấp độ đã đọc trong menu cho model đang chọn. */
  function currentThinkingOnPage() {
    try {
      const hit = S.readCurrentModel(document, { isVisible: visible });
      if (!hit) return '';
      if (hit.thinking || hit.thinkingShown !== false) return hit.thinking || '';
      return menuThinking.model && menuThinking.model === hit.label ? menuThinking.label : '';
    } catch (_) {
      return '';
    }
  }

  /** Cấp độ để báo Amee: undefined khi không biết (nút không hiện và chưa đọc menu cho model này), '' = model không có cấp độ. */
  function thinkingForReport() {
    try {
      const hit = S.readCurrentModel(document, { isVisible: visible });
      if (!hit) return undefined;
      if (hit.thinking || hit.thinkingShown !== false) return hit.thinking || '';
      return menuThinking.model && menuThinking.model === hit.label ? menuThinking.label : undefined;
    } catch (_) {
      return undefined;
    }
  }

  const pause = ms => new Promise(r => setTimeout(r, ms));
  async function waitFor(fn, timeoutMs, stepMs = 90) {
    const ok = v => Boolean(Array.isArray(v) ? v.length : v);
    let v = fn();
    if (ok(v)) return v;
    return await new Promise(resolve => {
      let settled = false;
      let mo = null;
      let iv = null;
      let to = null;
      const finish = val => {
        if (settled) return;
        settled = true;
        if (mo) { try { mo.disconnect(); } catch (_) {} }
        if (iv) clearInterval(iv);
        if (to) clearTimeout(to);
        resolve(val);
      };
      const check = () => {
        try {
          v = fn();
          if (ok(v)) finish(v);
        } catch (_) {}
      };
      try {
        // MutationObserver chạy ngay cả khi tab nền bị Chrome bóp timer setTimeout/setInterval.
        if (typeof MutationObserver === 'function' && document.documentElement) {
          mo = new MutationObserver(check);
          mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
        }
      } catch (_) {}
      iv = setInterval(check, stepMs);
      to = setTimeout(() => {
        try { v = fn(); } catch (_) {}
        finish(v);
      }, timeoutMs);
    });
  }

  function isModeMenuOpen() {
    return S.findModelMenuItems(document, { isVisible: visible }).length > 0 ||
      S.findThinkingMenuItems(document, { isVisible: visible, allowStandalone: true }).length > 0;
  }

  async function closeOpenModelMenu(switcherEl) {
    const escOpts = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true, view: window };
    for (let i = 0; i < 3 && isModeMenuOpen(); i++) {
      try {
        const target = document.activeElement || document.body;
        target.dispatchEvent(new KeyboardEvent('keydown', escOpts));
        target.dispatchEvent(new KeyboardEvent('keyup', escOpts));
        document.body.dispatchEvent(new KeyboardEvent('keydown', escOpts));
      } catch (_) {}
      await waitFor(() => !isModeMenuOpen(), 150, 50);
    }
    if (switcherEl && isModeMenuOpen()) {
      clickButton(switcherEl);
      await waitFor(() => !isModeMenuOpen(), 500, 60);
    }
  }

  async function waitForModelMenuItems(timeoutMs = 1400) {
    return await waitFor(() => S.findModelMenuItems(document, { isVisible: visible }), timeoutMs);
  }

  /** Mở menu con "Cấp độ tư duy" (khi menu chế độ đang mở) và trả về các cấp độ; [] nếu model hiện tại không có. */
  async function openThinkingSubmenu() {
    let items = S.findThinkingMenuItems(document, { isVisible: visible });
    if (items.length) return items;
    const trigger = S.findThinkingTrigger(document, { isVisible: visible });
    if (!trigger) return [];
    // Mục mở rộng tại chỗ (Gemini 2026-12-10): bấm một lần để mở, không di chuột (bấm khi đang mở sẽ thu lại).
    const ga = n => (trigger.getAttribute && trigger.getAttribute(n)) || '';
    const expandable = /\bexpandable\b/.test(ga('class')) || (ga('aria-expanded') !== '' && ga('aria-haspopup') !== 'true' && ga('aria-haspopup') !== 'menu');
    if (expandable) {
      if (ga('aria-expanded') !== 'true') clickButton(trigger);
      items = await waitFor(() => S.findThinkingMenuItems(document, { isVisible: visible }), 1000);
      if (items.length) return items;
      // Đã mở mà vẫn không có mức nào: bấm tiếp chỉ làm thu lại.
      if (ga('aria-expanded') === 'true') return [];
    }
    await pause(60);
    items = S.findThinkingMenuItems(document, { isVisible: visible });
    if (items.length) return items;
    hoverOpen(trigger);
    items = await waitFor(() => S.findThinkingMenuItems(document, { isVisible: visible }), 750);
    if (items.length) return items;
    if (trigger.getAttribute?.('aria-expanded') === 'true') {
      items = await waitFor(() => S.findThinkingMenuItems(document, { isVisible: visible }), 600);
      if (items.length) return items;
    }
    const liveTrigger = S.findThinkingTrigger(document, { isVisible: visible }) || trigger;
    clickButton(liveTrigger);
    items = await waitFor(() => S.findThinkingMenuItems(document, { isVisible: visible, allowStandalone: true }), 1100);
    if (items.length) return items;
    try {
      const kbTarget = S.findThinkingTrigger(document, { isVisible: visible });
      if (kbTarget) {
        try { kbTarget.focus({ preventScroll: true }); } catch (_) { kbTarget.focus?.(); }
        for (const [key, keyCode] of [['ArrowRight', 39], ['Enter', 13]]) {
          const opts = { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true, composed: true, view: window };
          kbTarget.dispatchEvent(new KeyboardEvent('keydown', opts));
          kbTarget.dispatchEvent(new KeyboardEvent('keyup', opts));
          items = await waitFor(() => S.findThinkingMenuItems(document, { isVisible: visible, allowStandalone: true }), 500);
          if (items.length) return items;
        }
      }
    } catch (_) {}
    return [];
  }

  const publicModels = list => list.filter(x => !x.isUpgrade).map(x => ({ id: x.id, label: x.label, description: x.description || '', selected: Boolean(x.selected) }));
  const publicLevels = list => list.map(x => ({ id: x.id, label: x.label, description: x.description || '', selected: Boolean(x.selected) }));

  /**
   * Quét / đổi model / đổi cấp độ tư duy trên Gemini Web.
   * action.type: 'scan' | 'switch' (target = tên model, ví dụ "Carbon") | 'thinking' (target = "Thấp" | "Trung bình" | "Cao").
   * Kết quả: { ok, current, thinking, available, thinkingLevels, error }.
   */
  async function scanOrSwitchModel(action) {
    modelBusy = true;
    try {
      const type = (action && action.type) || 'scan';
      const target = String((action && action.target) || '').trim();
      const switcher = S.findModelSwitcher(document, { isVisible: visible });
      const fail = (error, extra = {}) => ({ ok: false, current: currentModelOnPage(), thinking: currentThinkingOnPage(), available: [], error, ...extra });
      if (!switcher || !switcher.el) return fail('Không tìm thấy nút chọn model trên trang Gemini Web. Hãy mở tab gemini.google.com/app.');

      const openMenu = async () => {
        if (!S.findModelMenuItems(document, { isVisible: visible }).length) clickButton(switcher.el);
        return await waitForModelMenuItems(1600);
      };
      // Đọc lại toàn bộ (model + cấp độ tư duy) rồi đóng menu.
      const readAll = async () => {
        const items = await openMenu();
        const sawTrigger = Boolean(items.length && S.findThinkingTrigger(document, { isVisible: visible }));
        const levels = items.length ? await openThinkingSubmenu() : [];
        const res = { available: publicModels(items), thinkingLevels: publicLevels(levels), sawTrigger };
        await closeOpenModelMenu(switcher.el);
        res.current = currentModelOnPage() || (res.available.find(x => x.selected) || {}).id || '';
        res.thinking = pillThinking() || (res.thinkingLevels.find(x => x.selected) || {}).label || '';
        // Không có mục "Cấp độ tư duy" = model không có cấp độ; có mục mà không đọc được thì đừng nhớ sai.
        if (!res.sawTrigger || res.thinkingLevels.length) rememberMenuThinking(res.current, res.thinking);
        return res;
      };

      if (type === 'scan' || !target || (type === 'switch' && target.toLowerCase() === 'auto')) {
        let all = await readAll();
        if (!all.available.length) return fail('Không mở được danh sách model trên trang Gemini Web.');
        // Nếu đã thấy mục "Cấp độ tư duy" trong menu mà lần quét đầu chưa đọc được menu con → thử lại 1 lần.
        if (all.sawTrigger && !all.thinkingLevels.length) {
          await pause(150);
          all = await readAll();
        }
        if (all.sawTrigger && !all.thinkingLevels.length) {
          return fail('Đã thấy mục "Cấp độ tư duy" nhưng không mở được menu con trên Gemini Web. Hãy thử lại hoặc tải lại tab Gemini.', {
            available: all.available, current: all.current, thinking: all.thinking
          });
        }
        return { ok: true, current: all.current, thinking: all.thinking, available: all.available, thinkingLevels: all.thinkingLevels };
      }

      if (type === 'thinking') {
        const items = await openMenu();
        if (!items.length) { await closeOpenModelMenu(switcher.el); return fail('Không mở được menu chế độ trên Gemini Web.'); }
        const sawTrigger = Boolean(S.findThinkingTrigger(document, { isVisible: visible }));
        const levels = await openThinkingSubmenu();
        const available = publicModels(items);
        if (!levels.length) {
          await closeOpenModelMenu(switcher.el);
          const hasThinkingUi = sawTrigger || Boolean(pillThinking());
          return fail(
            hasThinkingUi
              ? 'Không mở được menu con "Cấp độ tư duy" trên Gemini Web. Hãy thử lại hoặc tải lại tab Gemini.'
              : 'Model đang chọn trên Gemini Web không có "Cấp độ tư duy".',
            { available, ...(hasThinkingUi ? {} : { thinkingLevels: [] }) }
          );
        }
        const matched = S.matchThinkingOption(levels, target);
        if (!matched) {
          await closeOpenModelMenu(switcher.el);
          return fail(`Không có cấp độ tư duy "${target}" (hiện có: ${levels.map(l => l.label).join(', ')}).`, { available, thinkingLevels: publicLevels(levels) });
        }
        const initialLevels = publicLevels(levels);
        if (matched.selected) {
          // Đã đúng cấp độ: đóng menu là xong, không mở lại để kiểm tra.
          await closeOpenModelMenu(switcher.el);
          const curModel = currentModelOnPage() || (available.find(x => x.selected) || {}).id || '';
          rememberMenuThinking(curModel, matched.label);
          return { ok: true, current: curModel, thinking: matched.label, available, thinkingLevels: initialLevels };
        }
        {
          clickButton(matched.el);
          const confirmed = await waitFor(() => {
            const pill = pillThinking();
            if (pill && S.matchThinkingOption([{ id: pill, label: pill }], matched.label)) return true;
            const liveLevels = S.findThinkingMenuItems(document, { isVisible: visible, allowStandalone: true });
            const sel = liveLevels.find(x => x.selected);
            if (sel) return Boolean(S.matchThinkingOption([sel], matched.label));
            // Menu tự đóng sau khi bấm = Gemini đã nhận lựa chọn; readAll bên dưới sẽ xác nhận lại.
            return !isModeMenuOpen();
          }, 1500, 90);
          if (!confirmed) {
            try {
              matched.el.focus?.();
              const ko = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true, view: window };
              matched.el.dispatchEvent(new KeyboardEvent('keydown', ko));
              matched.el.dispatchEvent(new KeyboardEvent('keyup', ko));
              await waitFor(() => {
                const pill = pillThinking();
                return Boolean(pill && S.matchThinkingOption([{ id: pill, label: pill }], matched.label));
              }, 800, 90);
            } catch (_) {}
          }
          // Chờ menu tự đóng hoàn tất trước khi đọc lại (tránh đọc nhầm menu đang đóng dở làm mất danh sách cấp độ).
          await waitFor(() => !isModeMenuOpen(), 600, 60);
        }
        await closeOpenModelMenu(switcher.el);
        const curModel = currentModelOnPage() || (available.find(x => x.selected) || {}).id || '';
        const curThinking = pillThinking();
        if (curThinking && S.matchThinkingOption([{ label: curThinking }], target)) {
          const updatedLevels = initialLevels.map(l => ({ ...l, selected: Boolean(S.matchThinkingOption([l], curThinking)) }));
          return { ok: true, current: curModel, thinking: curThinking, available, thinkingLevels: updatedLevels };
        }
        const after = await readAll();
        const keptLevels = after.thinkingLevels.length ? after.thinkingLevels : initialLevels;
        if (!S.matchThinkingOption([{ label: after.thinking }], target)) {
          return fail(`Gemini chưa xác nhận cấp độ tư duy "${matched.label}". Hãy mở menu cấp độ và thử lại.`, { ...after, thinkingLevels: keptLevels });
        }
        return { ok: true, ...after, thinkingLevels: keptLevels };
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
        await waitFor(() => { const cur = currentModelOnPage(); return cur && cur !== before && !isModeMenuOpen(); }, 1500, 90);
        await waitFor(() => !isModeMenuOpen(), 500, 60);
      }
      await closeOpenModelMenu(switcher.el);
      // Model mới có thể có bộ cấp độ tư duy khác → đọc lại cả hai.
      const after = await readAll();
      return { ok: true, ...after };
    } finally {
      modelBusy = false;
      const cur = currentModelOnPage();
      const th = currentThinkingOnPage();
      if (cur) lastPassiveModel = `${cur}|${th}`;
    }
  }

  // ---- Công cụ của menu "+" (Tạo hình ảnh/video/nhạc, Canvas, Deep Research, …) và nguồn tải lên (Drive, Photos…) ----
  // Cấu trúc menu đã đọc trên Gemini thật 2026-12-09 (tests/fixtures/gemini-tools-menu-2026-12.json). Bấm thật bằng extension CHƯA kiểm chứng.
  const TOOL_LABELS = { search: 'Tìm kiếm trên Google', image: 'Tạo hình ảnh', video: 'Tạo video', music: 'Tạo nhạc', canvas: 'Canvas', deep_research: 'Deep Research', guided: 'Học có hướng dẫn' };
  const MEDIA_WAIT_MS = { image: 90000, video: 360000, music: 180000 };
  const mediaWaitBadge = kind => kind === 'video' ? 'Đang chờ Gemini tạo xong video…' : kind === 'music' ? 'Đang chờ Gemini tạo xong bản nhạc…' : 'Đang chờ Gemini tạo xong ảnh…';
  const toolItems = () => S.findToolMenuItems(document, { isVisible: visible });
  const toolChips = () => S.findToolChips(document, { isVisible: visible });

  function hoverOpen(el) {
    if (!el) return;
    const inner = menuItemTarget(el);
    try {
      const r = typeof inner.getBoundingClientRect === 'function' ? inner.getBoundingClientRect() : el.getBoundingClientRect();
      const cx = r.width > 0 ? r.left + r.width / 2 : r.left + 20;
      const cy = r.height > 0 ? r.top + r.height / 2 : r.top + 12;
      const o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: cx, clientY: cy };
      const po = { ...o, pointerId: 1, isPrimary: true, pointerType: 'mouse' };
      inner.dispatchEvent(new PointerEvent('pointerover', po));
      inner.dispatchEvent(new MouseEvent('mouseover', o));
      for (const node of inner === el ? [el] : [el, inner]) {
        node.dispatchEvent(new PointerEvent('pointerenter', { ...po, bubbles: false }));
        node.dispatchEvent(new MouseEvent('mouseenter', { ...o, bubbles: false }));
      }
      inner.dispatchEvent(new PointerEvent('pointermove', po));
      inner.dispatchEvent(new MouseEvent('mousemove', o));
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
    if (active?.recoveredQuery) {
      const query = active.recoveredQuery;
      if (!query.isConnected || userQueries().at(-1) !== query) return null;
      const replies = els.filter(el => query.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      return replies.length === 1 ? replies[0] : null;
    }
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

  /**
   * Ảnh đang HIỂN THỊ trên trang → PNG qua canvas. Gemini thu hồi URL blob: ngay sau khi ảnh tải xong
   * (ĐÃ thấy thật 2026-12-11: fetch/XHR đều "Failed to fetch") nhưng <img> vẫn vẽ được; blob cùng nguồn nên canvas không bị "taint".
   */
  async function imageElementBytes(img) {
    if (!img || String(img.tagName || '').toLowerCase() !== 'img') throw new Error('Không có phần tử ảnh.');
    if (!img.complete || !img.naturalWidth) { try { await Promise.race([img.decode(), pause(5000)]); } catch (_) {} }
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) throw new Error('Ảnh chưa tải xong.');
    if (w * h > 50e6) throw new Error('Ảnh quá lớn.');
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Không chụp được ảnh.');
    return await blob.arrayBuffer();
  }

  async function blobUrlBytes(m) {
    try {
      const res = await fetch(m.url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.arrayBuffer();
    } catch (err) {
      if (m.kind === 'image') return await imageElementBytes(m.el);
      throw err;
    }
  }

  /** Gửi các tệp media của câu trả lời về Amee (qua background). Trả { sent, failed }. */
  async function uploadMedia(jobId, media) {
    let sent = 0, failed = 0;
    for (const m of media) {
      try {
        let msg;
        if (/^blob:/i.test(m.url)) {
          // blob: chỉ đọc được trong trang → đọc ở đây rồi chuyển cho background (giới hạn 40MB vì tin nhắn extension có trần).
          const buf = await blobUrlBytes(m);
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
    if (hudEl) {
      hudEl.title = `${message}\nKéo để di chuyển · nhấp đúp để tự tìm chỗ trống`;
      // Chữ dài hơn làm viên tràn mép phải/dưới → đặt lại ngay.
      const r = hudEl.getBoundingClientRect();
      if (r.right > window.innerWidth - HUD_MARGIN || r.bottom > window.innerHeight - HUD_MARGIN) placeHud(false);
    }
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

  // replace = thay chữ CHÍNH Amee vừa điền (đã kiểm tra người dùng chưa sửa), giữ nguyên tệp/ảnh đã đính kèm.
  async function insertPrompt(text, { replace = false } = {}) {
    const composer = getComposer();
    if (!composer) throw new Error('Không tìm thấy ô nhập Gemini. Hãy mở chat mới trên tab gemini.google.com hoặc dùng copy/paste thủ công.');
    composer.focus();
    if (!replace) requireEmptyComposer(composer);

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
    let pasteHandled = false;

    // Method 1: Synthetic ClipboardEvent text/plain paste (Quill preserves exact newlines, blank lines & indentation)
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const pasteEvt = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      });
      pasteHandled = !composer.dispatchEvent(pasteEvt);
      if (composer.textContent && composer.textContent.trim().length > 0) {
        injected = true;
      }
    } catch (_) {}

    // Quill cancels the paste event and can render its paragraphs on a later turn.
    // A second insertion here would append the same prompt to the pending paste.
    if (pasteHandled) {
      let userEdited = false;
      const onEdit = event => { if (event.isTrusted) userEdited = true; };
      composer.addEventListener('beforeinput', onEdit);
      composer.addEventListener('input', onEdit);
      try {
        const deadline = Date.now() + 6000;
        while (!composer.textContent.trim() && !userEdited && composer.isConnected && Date.now() < deadline) {
          await new Promise(resolve => setTimeout(resolve, 40));
        }
        if (userEdited || getComposer() !== composer) throw toolError(DRAFT_MESSAGE, 'draft_present');
        if (!composer.textContent.trim()) throw toolError('Gemini chưa điền xong prompt. Hãy kiểm tra ô nhập trước khi thử lại.', 'paste_timeout');
        return composer;
      } finally {
        composer.removeEventListener('beforeinput', onEdit);
        composer.removeEventListener('input', onEdit);
      }
    }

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
    // Tệp ngữ cảnh .txt của Amee đến dưới dạng chữ (không base64).
    if (typeof a.text === 'string') return new File([a.text], String(a.name || 'amee-context.txt'), { type: 'text/plain' });
    const bin = atob(String(a.data || ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], String(a.name || 'image.png'), { type: String(a.mime || 'image/png') });
  }
  /** Đính kèm và xác nhận bằng số ô xem trước. Trả true/false, KHÔNG ném lỗi. */
  async function tryAttach(list, composer) {
    const files = list.slice(0, 3).map(b64ToFile);
    const before = S.countAttachmentPreviews(document);
    const make = () => { const dt = new DataTransfer(); files.forEach(f => dt.items.add(f)); return dt; };
    const attempts = [
      () => { composer.focus(); composer.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: make() })); },
      () => { composer.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: make() })); },
      () => {
        const input = S.findFileInputs(document)[0];
        if (!input) return;
        input.files = make().files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    ];
    // Dán (paste) là cách đã thấy chạy trên Gemini thật (10/12/2026): chờ lâu nhất; thả/chọn tệp là dự phòng, chờ ngắn hơn.
    for (const [i, attempt] of attempts.entries()) {
      // Một lần thử trước có thể hiện xem trước muộn: không thử tiếp để tránh đính kèm hai lần.
      if (S.countAttachmentPreviews(document) > before) return true;
      try { attempt(); } catch (_) { continue; }
      if (await previewsIncreased(before, i === 0 ? 5000 : 2500)) return true;
    }
    return false;
  }
  /** Gỡ ô xem trước của tệp ngữ cảnh nếu nó hiện muộn sau khi đã quay về gửi thẳng (nút "close amee-context" trên Gemini thật). */
  async function removeContextPreview(baseName) {
    for (let i = 0; i < 10; i++) {
      const btn = Array.from(document.querySelectorAll('uploader-file-preview button[aria-label]'))
        .find(b => !S.isOwnUi(b) && (b.getAttribute('aria-label') || '').toLowerCase().includes(baseName));
      if (!btn) return true;
      clickButton(btn);
      await pause(300);
    }
    return false;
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

  /** Bấm Dừng tới khi Gemini thôi tạo (tối đa 5s). Dùng khi lượt bị treo; không đánh dấu huỷ. */
  async function stopGenerating(turn) {
    const deadline = Date.now() + 5000;
    let lastClick = 0;
    while (active === turn && Date.now() < deadline) {
      const button = S.findStopButton(document, { isVisible: visible })?.el;
      if (!button) break;
      if (!isButtonDisabled(button) && Date.now() - lastClick >= 500) {
        clickButton(button);
        lastClick = Date.now();
      }
      await pause(100);
    }
  }

  async function stopCancelledTurn(turn) {
    if (active !== turn || turn.cancelled) return;
    turn.cancelled = true;
    const deadline = Date.now() + 5000;
    let lastClick = 0;
    while (turn.submitted && active === turn && Date.now() < deadline) {
      if (turn.submittedUrl && !sameConversation(turn.submittedUrl)) break;
      const queries = userQueries();
      if ((turn.recoveredQuery && queries.at(-1) !== turn.recoveredQuery) || queries.length > turn.priorQueries + 1) break;
      const button = S.findStopButton(document, { isVisible: visible })?.el;
      if (!button && lastClick) break;
      if (button && !isButtonDisabled(button) && Date.now() - lastClick >= 500) {
        clickButton(button);
        lastClick = Date.now();
      }
      await pause(100);
    }
    if (active === turn) {
      active = null;
      setBadge('Amee đã huỷ yêu cầu này', 'done');
    }
  }

  async function watchCancellation(turn) {
    while (turn.lease && active === turn && !turn.cancelled) {
      const reply = await api({ type: 'GPS_WATCH_JOB', id: turn.id, lease: turn.lease }).catch(() => null);
      if (active !== turn) return;
      const state = reply?.data?.state;
      if (state === 'cancelled') return stopCancelledTurn(turn);
      if (state && !['sent', 'streaming', 'dispatched'].includes(state)) return;
      if (!state) await pause(1000);
    }
  }

  async function report(status, text, extra = {}) {
    if (!active) return;
    const turn = active;
    const result = await api({ type: 'GPS_REPORT', id: active.id, ...(active.lease ? { lease: active.lease } : {}), status, text, ...(status === 'claim' ? { queries: userQueries().length } : {}), conversationUrl: conversationUrlNow(), clientId: CLIENT_ID, ...(active.delivery && status !== 'claim' ? { delivery: active.delivery } : {}), ...extra });
    if (active !== turn || turn.cancelled) return 'cancelled';
    if (result?.error) throw new Error(result.error);
    // Job đã được Amee giao lại cho tab Gemini khác (tab này từng bị đóng băng/nằm nền): dừng hẳn, không báo gì thêm.
    if (result?.data?.stale) {
      active = null;
      setBadge('Việc này đã được giao cho tab Gemini khác', 'ready');
      return 'stale';
    }
    // Amee đã huỷ job này: dừng tạo trên Gemini (nếu đang chạy) và ngừng chờ câu trả lời.
    if (result?.data?.cancelled) {
      await stopCancelledTurn(turn);
      return 'cancelled';
    }
    return result?.data;
  }

  async function waitUntilIdle(maxMs) {
    const start = Date.now();
    while (busyGenerating() && Date.now() - start < maxMs) await new Promise(r => setTimeout(r, 250));
  }

  async function navigateAfterRequeue(url, message) {
    requireEmptyComposer();
    const previous = active;
    const ack = await report('error', message, { code: 'navigating' });
    if (active !== previous) return;
    active = null;
    if (ack?.requeued !== true) {
      setBadge('Amee chưa xác nhận chuyển hội thoại', 'error');
      return;
    }
    if (hasDraft()) {
      setBadge(DRAFT_MESSAGE, 'error');
      return;
    }
    // The old document can still run before its navigation commits. Let the
    // destination poll the requeued job; recover if the browser blocks navigation.
    navigatingUntil = Date.now() + 15000;
    location.assign(url);
  }

  async function processJob(job) {
    active = { id: job.id, lease: typeof job.lease === 'string' ? job.lease : '', started: Date.now(), completed: false, ready: false, lastReportedStreaming: 0, lastKeepAlive: Date.now(), sawBusy: false };
    { const now = responses(); seenCount = now.length; preSendEls = new WeakSet(now); }
    try {
      // Long-poll có thể trả job đúng lúc người dùng đang tự chat trên Gemini: đợi lượt đó xong rồi mới điền prompt.
      if (busyGenerating()) {
        setBadge('Đang chờ Gemini xong lượt trước…', 'working');
        await waitUntilIdle(90000);
        if (busyGenerating()) throw toolError('Gemini vẫn đang trả lời. Hãy chờ lượt hiện tại hoàn tất rồi thử lại.', 'gemini_busy');
      }
      requireEmptyComposer();
      if (job.newChat) {
        setBadge('Đang mở cuộc trò chuyện mới…', 'working');
        if (!await freshAndSettled()) {
          if (job.navigations) throw toolError('Chưa mở được chat mới. Kiểm tra tab Gemini trước khi tiếp tục.', 'new_chat_failed');
          const account = location.pathname.match(/^\/u\/\d+/)?.[0] || '';
          await navigateAfterRequeue(location.origin + account + '/app', 'Đang mở trang chat mới.');
          return;
        }
      } else if (job.expectConversation && !sameConversation(job.expectConversation)) {
        // Nhiều phiên song song (job.navigate): tự chuyển tab sang cuộc trò chuyện của phiên này. Báo 'navigating' để Amee
        // xếp job vào hàng đợi lại ngay; trang tải lại, content script mới sẽ nhận lại job. CHƯA kiểm chứng trên Gemini thật.
        if (job.navigate && /^https:\/\/gemini\.google\.com\//.test(job.expectConversation)) {
          setBadge('Đang chuyển sang cuộc trò chuyện của phiên này…', 'working');
          await navigateAfterRequeue(job.expectConversation, 'Đang chuyển tab Gemini sang cuộc trò chuyện của phiên này.');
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
        if (!S.matchThinkingOption([{ label: curThinking }], job.thinking)) {
          setBadge(`Đang đặt cấp độ tư duy (${job.thinking})…`, 'working');
          const result = await scanOrSwitchModel({ type: 'thinking', target: job.thinking });
          await reportModel('', result);
          if (!result.ok) throw toolError(result.error, 'thinking_sync_failed');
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
        active.priorQueries = userQueries().length;
        await report('claim', '');
        if (!active) return;
      }
      const before = responses();
      // Dữ liệu dài: Amee đã tách sẵn prompt ngắn (chỉ dẫn + câu hỏi) và tệp .txt chứa phần dữ liệu.
      const fd = job.fileDelivery && typeof job.fileDelivery.prompt === 'string' && job.fileDelivery.prompt.trim() &&
        job.fileDelivery.file && typeof job.fileDelivery.file.text === 'string' && job.fileDelivery.file.text ? job.fileDelivery : null;
      let promptText = fd ? fd.prompt : job.prompt;
      active.delivery = 'inline';
      active.expectedText = promptText.replace(/\s+/g, ' ').trim();
      seenCount = before.length;
      preSendEls = new WeakSet(before);
      lastText = '';
      lastTextChangedAt = Date.now();
      active.started = Date.now();
      let composer = await insertPrompt(promptText);
      let inserted = composerText(composer);
      const hasImages = Array.isArray(job.attachments) && job.attachments.length > 0;
      if (hasImages) {
        setBadge('Đang đính kèm ảnh…', 'working');
        await attachImages(job.attachments, composer);
      }
      if (fd) {
        setBadge('Đang đính kèm tệp ngữ cảnh…', 'working');
        const withImages = S.countAttachmentPreviews(document);
        if (await tryAttach([{ name: fd.file.name, text: fd.file.text }], composer)) {
          active.delivery = 'file';
        } else {
          // Không đính kèm được: gửi thẳng bản đầy đủ (không mất dữ liệu, khác với ảnh). Chỉ khi ô nhập vẫn đúng chữ Amee đã điền.
          if (getComposer() !== composer || composerText(composer) !== inserted) throw toolError(DRAFT_MESSAGE, 'draft_present');
          setBadge('Không đính kèm được tệp · gửi thẳng', 'working');
          promptText = job.prompt;
          active.expectedText = promptText.replace(/\s+/g, ' ').trim();
          composer = await insertPrompt(promptText, { replace: true });
          inserted = composerText(composer);
          active.delivery = 'inline_fallback';
          if (S.countAttachmentPreviews(document) > withImages) {
            const base = String(fd.file.name).replace(/\.[^.]+$/, '').toLowerCase();
            if (!await removeContextPreview(base) || S.countAttachmentPreviews(document) > withImages) {
              throw toolError('Tệp ngữ cảnh hiện muộn sau khi Amee đã chuyển sang gửi thẳng. Hãy xoá tệp đính kèm trong ô nhập Gemini rồi thử lại.', 'attachment_failed');
            }
          }
        }
      }

      // Wait for Send button to appear and enable (handles large prompts up to 6 seconds; ảnh/tệp cần thời gian tải lên)
      const button = await waitForSendButton(hasImages || active.delivery === 'file' ? 15000 : 6000);
      // A stop may arrive while the composer is pasting or uploading attachments.
      if (active.lease) {
        await report('claim', '');
        if (!active) return;
      }
      if (getComposer() !== composer || composerText(composer) !== inserted) throw toolError(DRAFT_MESSAGE, 'draft_present');
      // A click can reach Gemini before its DOM changes. Dispatch one submission only.
      active.submitted = true;
      active.submittedUrl = conversationUrlNow();
      if (button && !isButtonDisabled(button)) {
        clickButton(button);
      } else if (composer) {
        triggerEnter(composer);
      }
      void watchCancellation(active);
      const sent = await checkGenerationStarted(seenCount, 5000);
      if (!active || active.cancelled) return;
      active.ready = true;
      if (!sent) {
        const dialog = Array.from(document.querySelectorAll('dialog[open], [role="dialog"], mat-dialog-container')).find(visible);
        const message = dialog && /log in|sign in|đăng nhập/i.test(dialog.innerText)
          ? 'Gemini đang hiện hộp thoại đăng nhập. Hãy xử lý trên tab rồi kiểm tra prompt trước khi tiếp tục.'
          : 'Chưa xác nhận Gemini đã nhận prompt. Hãy kiểm tra cuộc trò chuyện trước khi gửi lại.';
        setBadge(message, 'error');
        await report('error', message, { code: 'send_uncertain' });
        active = null;
      } else {
        await report('sent', 'Đã gửi prompt. Đang chờ Gemini phản hồi…');
        if (active) setBadge('Đang đợi Gemini trả lời…', 'working');
      }
    } catch (err) {
      await report('error', String(err.message || err), err && err.code ? { code: String(err.code).slice(0, 40) } : {}).catch(() => {});
      setBadge(err?.code === 'draft_present' ? DRAFT_MESSAGE : 'Không gửi được · kiểm tra Gemini tab', 'error');
      active = null;
    }
  }

  async function capture(force = false) {
    // Chỉ đọc câu trả lời khi job này đã gửi prompt (active.ready). Trước đó trang còn câu trả lời của lượt TRƯỚC
    // (nhất là lúc đang mở chat mới), đọc vào sẽ báo nhầm chữ cũ thành câu trả lời mới.
    if (!active || active.cancelled || !active.ready || active.completed || capturing) return;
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
    const observedAt = Date.now();
    if (observedAt - (active.lastCaptureAt || observedAt) > 90000) {
      // The DOM may have rehydrated during sleep. Verify the existing turn before
      // interpreting an old response node or the elapsed empty-response timeout.
      active = null;
      CLIENT_ID = '';
      kick();
      return;
    }
    active.lastCaptureAt = observedAt;
    if (active.recoveredQuery && (!active.recoveredQuery.isConnected || userQueries().at(-1) !== active.recoveredQuery)) {
      await report('error', 'Cuộc trò chuyện đã thay đổi sau khi khôi phục. Kiểm tra lượt đang mở trước khi tiếp tục.', { code: 'send_uncertain' });
      active = null;
      return;
    }
    const text = latestResponse();
    const isBusy = busyGenerating();
    if (isBusy) active.sawBusy = true;
    const curThought = S.readThinkingStep(lastResponseEl());
    if (curThought) active.lastThinkingAt = Date.now();
    const newStep = trackThinking();
    if (text && !active.firstTextAt) active.firstTextAt = Date.now();
    const mediaTool = MEDIA_WAIT_MS[active.tool] ? active.tool : '';
    // Khung ảnh/video/nhạc Gemini đang tạo (có cả khi người dùng chỉ nhờ "vẽ…" bằng lời, không bật công cụ).
    const pendingMedia = S.findPendingMedia(lastResponseEl());
    const mediaKind = mediaTool || (MEDIA_WAIT_MS[pendingMedia[0]] ? pendingMedia[0] : '');
    if (newStep || text) active.lastProgressAt = Date.now();
    // Gemini đã thôi trả lời chữ nhưng media còn đang tạo: chờ tối đa MEDIA_WAIT_MS kể từ lúc bắt đầu chờ, hết hạn thì chốt với phần đã có.
    const mediaWaiting = !isBusy && !!mediaKind && (pendingMedia.length > 0 || !S.findResponseMedia(lastResponseEl()).length);
    if (mediaWaiting) active.mediaWaitSince ||= Date.now();
    const mediaExpired = mediaWaiting && Date.now() - active.mediaWaitSince > MEDIA_WAIT_MS[mediaKind];
    if (!text && !mediaExpired && (isBusy || pendingMedia.length || !S.findResponseMedia(lastResponseEl()).length)) {
      if (isBusy) active.lastBusyAt = Date.now();
      // Treo: nút Dừng vẫn hiện nhưng lâu không có chữ lẫn bước suy nghĩ mới. Tín hiệu sống bên dưới làm bridge không bao giờ hết giờ,
      // nên extension tự dừng lượt này và báo 'stalled' (Amee mở chat mới, gửi lại bằng tệp).
      if (isBusy && !mediaKind && Date.now() - (active.lastProgressAt || active.started) > T.stallNoProgress) {
        const turn = active;
        setBadge('Gemini bị treo · đang dừng lượt này', 'error');
        await stopGenerating(turn);
        if (active !== turn) return;
        await report('error', 'Gemini không có tiến triển (không có chữ hay bước suy nghĩ mới) nên Amee đã dừng lượt này.', { code: 'stalled' }).catch(() => {});
        active = null;
        return;
      }
      // Gemini đã thôi trả lời mà không có chữ/tệp nào (khung trống). Trước đây job bị giữ mãi: tab ngừng hỏi việc,
      // Amee báo mất kết nối và mọi lần "Thử lại" đều treo. Báo lỗi rõ ràng rồi nhả job (kể cả khi chỉ thấy khung suy nghĩ rồi tắt).
      if (!isBusy && !mediaKind) {
        const lastActiveAt = Math.max(active.lastBusyAt || 0, active.lastThinkingAt || 0) || active.started;
        const quietFor = Date.now() - lastActiveAt;
        const thoughtDone = Boolean(active.thoughts && active.thoughts.length && !curThought);
        if ((active.sawBusy && quietFor > T.emptyAfterBusy) || (thoughtDone && quietFor > T.emptyAfterBusy) || quietFor > T.giveUpNoText) {
          await report('error', 'Gemini trả về câu trả lời trống (không có chữ nào).', { code: 'empty_response' }).catch(() => {});
          setBadge('Gemini trả về câu trả lời trống', 'error');
          active = null;
          return;
        }
      }
      // Gemini đang "suy nghĩ"/đang tạo media chưa có chữ: gửi ngay bước suy nghĩ mới, hoặc tín hiệu sống để Amee không coi là treo.
      if (newStep || ((isBusy || mediaKind) && Date.now() - (active.lastKeepAlive || 0) > 20000)) {
        active.lastKeepAlive = Date.now();
        const rep = await report('sent', mediaKind ? 'Gemini đang tạo nội dung…' : 'Gemini đang suy nghĩ…', thinkingExtra()).catch(() => null);
        if (rep === 'cancelled' || !active) return;
        if (newStep) setBadge('Gemini đang suy nghĩ: ' + active.thoughts[active.thoughts.length - 1].slice(0, 60), 'working');
      }
      if (mediaWaiting && !newStep) setBadge(mediaWaitBadge(mediaKind), 'working');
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

    // Ảnh/video/nhạc: nút Dừng có thể tắt trước khi media xuất hiện (khung vẫn đang tạo) → chờ thêm (giữ tín hiệu sống cho Amee).
    if (!force && mediaWaiting && !mediaExpired) {
      if (Date.now() - (active.lastKeepAlive || 0) > 20000) {
        active.lastKeepAlive = Date.now();
        await report('streaming', text).catch(() => {});
      }
      setBadge(mediaWaitBadge(mediaKind), 'working');
      return;
    }

    const media = S.findResponseMedia(lastResponseEl());
    if (!text && !media.length && mediaExpired) {
      // Hết hạn chờ mà vẫn chưa có ảnh/video/nhạc lẫn chữ: báo lỗi rõ ràng thay vì chốt một câu trả lời trống.
      await report('error', 'Gemini chưa tạo xong ảnh/video/nhạc trong thời gian chờ. Mở tab Gemini để xem.', { code: 'media_timeout' }).catch(() => {});
      setBadge('Gemini chưa tạo xong media', 'error');
      active = null;
      return;
    }
    active.completed = true;
    try {
      let up = { sent: 0, failed: 0 };
      if (media.length) {
        setBadge(`Đang chuyển ${media.length} tệp về Amee…`, 'working');
        up = await uploadMedia(active.id, media);
      }
      // Khối gợi ý có thể hiện chậm hơn chữ một chút.
      let suggestions = S.findElicitations(lastResponseEl());
      if (!suggestions) { await pause(800); suggestions = S.findElicitations(lastResponseEl()); }
      const result = await report('final', text, { ...thinkingExtra(), ...(up.failed ? { fileErrors: up.failed } : {}), ...(suggestions ? { suggestions } : {}) });
      if (result === 'cancelled' || !active || active.cancelled) return;
      if (result?.oversized) setBadge('Phản hồi quá dài. Cần chia thành nhiều lượt ngắn.', 'error');
      else if (active) setBadge(up.sent ? `Đã chuyển câu trả lời + ${up.sent} tệp về Amee ✓` : 'Đã chuyển câu trả lời về Amee ✓', 'done');
      active = null;
    } catch (err) {
      if (!active || active.cancelled) return;
      active.completed = false;
      setBadge('Lỗi chuyển phản hồi: ' + String(err.message || err), 'error');
    }
  }

  /** Một vòng long-poll. Trả 'ok' (đã hỏi Amee xong), 'busy' (chưa hỏi vì đang bận) hoặc 'error' / 'stale'. */
  function userQueries() { return Array.from(document.querySelectorAll('user-query')); }
  function queryText(query) {
    const body = query?.querySelector('.query-text') || query;
    return (body?.innerText || body?.textContent || '').replace(/\s+/g, ' ').trim();
  }
  async function reconnect() {
    const reply = await api({ type: 'GPS_RECOVER' });
    if (!reply?.data?.clientId) throw new Error(reply?.error || 'Bridge chưa kết nối');
    CLIENT_ID = reply.data.clientId;
    const job = reply.data.recovery;
    if (!job) return;
    active = { id: job.id, lease: job.lease, tool: job.tool, started: Date.now(), lastKeepAlive: Date.now(), ready: false };
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline && !job.hasFiles) {
      const qs = userQueries();
      const q = qs.at(-1);
      if (q && Number.isInteger(job.queries) && qs.length === job.queries + 1 && (!job.url || sameConversation(job.url))) {
        const value = queryText(q);
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
        if (Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('') === job.digest) {
          lastText = '';
          lastTextChangedAt = Date.now();
          active.recoveredQuery = q;
          active.priorQueries = job.queries;
          active.submitted = true;
          active.submittedUrl = conversationUrlNow();
          active.ready = true;
          void watchCancellation(active);
          await report('sent', 'Đã nối lại đúng lượt Gemini. Đang nhận câu trả lời.');
          return;
        }
      }
      await pause(200);
    }
    await report('error', 'Tab vừa tải lại. Chưa đối chiếu được lượt trả lời hoặc tệp đã nhận. Hãy kiểm tra Gemini trước khi gửi lại.', { code: 'send_uncertain' });
    active = null;
  }
  async function poll() {
    if (/^\/(?:u\/\d+\/)?usage\/?$/.test(location.pathname)) return 'busy';
    if (active || polling || capturing || Date.now() < navigatingUntil) return 'busy';
    globalThis.__ameeSelectorRepair?.syncWhenIdle();
    if (!CLIENT_ID) {
      polling = true;
      try { await reconnect(); }
      catch (error) {
        CLIENT_ID = '';
        active = null;
        setBadge(String(error.message || error).slice(0, 110), 'error');
        return chrome.runtime?.id ? 'error' : 'stale';
      } finally { polling = false; }
      if (active) return 'busy';
    }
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
      // The next long poll starts immediately. Keep the previous result visible until it returns.
      if (lastPollOk && hudText?.dataset.status !== 'done') setBadge(`Sẵn sàng${curModel ? ` · ${curModel}${curThinking ? ' ' + curThinking : ''}` : ''}`, 'ready');
      const result = await api({ type: 'GPS_POLL', currentModel: curModel, currentThinking: curThinking, clientId: CLIENT_ID, wait: T.longPoll });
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
        if (ua.type === 'selectors') {
          let report;
          try { report = { ok: true, details: await globalThis.__ameeSelectorRepair.run(ua.target, ua.id) }; }
          catch (err) { report = { ok: false, error: String(err.message || err) }; }
          await api({ type: 'GPS_UI_REPORT', actionId: ua.id, ...report });
        } else {
          const r = ua.type === 'upload' ? await openUploadSource(String(ua.target || '')) : { ok: false, error: 'Lệnh không hỗ trợ.' };
          await api({ type: 'GPS_UI_REPORT', actionId: String(ua.id || ''), ok: !!r.ok, error: r.error || '' }).catch(() => {});
          setBadge(r.ok ? 'Chọn tệp trong tab Gemini · tệp sẽ đi kèm câu hỏi kế tiếp từ Amee' : (r.error || 'Không mở được bộ chọn tệp'), r.ok ? 'ready' : 'error');
        }
      }
      if (result?.data?.job) {
        globalThis.__ameeSelectorRepair?.syncWhenIdle();
        await processJob(result.data.job);
      }
      else if (result?.error && result.error.includes('Chưa ghép nối')) setBadge(result.error.slice(0, 110), 'error');
      else if (result?.error && result.error.includes('tự cập nhật')) setBadge(result.error.slice(0, 110), 'working');
      else if (result?.error && !result.error.includes('Chưa cấu hình')) setBadge('Bridge chưa kết nối', 'error');
      else if (!result?.error && !result?.data?.modelAction && !result?.data?.uiAction) {
        const modelSuffix = curModel ? ` · ${curModel}${curThinking ? ' ' + curThinking : ''}` : '';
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
      if (!active && !busyGenerating() && !hasDraft()) {
        setBadge('Extension đã cập nhật · đang tải lại tab…', 'working');
        await loopSleep(800);
        if (active || busyGenerating() || hasDraft()) continue;
        location.reload();
        return;
      }
      setBadge('Extension đã cập nhật · nhấn F5 khi rảnh để dùng bản mới', 'error');
      await loopSleep(5000);
    }
  }
  async function pollLoop() {
    await globalThis.__ameeSelectorRepair?.ready;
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

  // ---- HUD "Amee · …": viên nhỏ, kéo thả được, tự tránh che nút/ô nhập/chữ của Gemini ----
  const H = globalThis.__gpsHud;
  const HUD_POS_KEY = 'gpsHudPos';
  const HUD_MARGIN = 8;
  let hudEl = null;
  let hudMenu = null;
  let hudSavedPos = null;      // vị trí người dùng kéo tới (null = tự chọn chỗ trống)
  let hudDragging = false;

  function hudIsOwn(el) {
    try { return Boolean(el && el.closest && el.closest('#gps-bridge-hud, #gps-bridge-diag')); } catch (_) { return false; }
  }

  /** Số điểm mẫu mà HUD đặt ở `pos` sẽ che lên nút/ô nhập/chữ của trang. */
  function hudCoverScore(pos, w, h) {
    if (typeof document.elementsFromPoint !== 'function') return 0;
    let hits = 0;
    for (const pt of H.samplePoints({ left: pos.left, top: pos.top, width: w, height: h })) {
      if (pt.x < 0 || pt.y < 0 || pt.x >= window.innerWidth || pt.y >= window.innerHeight) continue;
      const under = document.elementsFromPoint(pt.x, pt.y).find(e => !hudIsOwn(e));
      if (under && H.isBlockingElement(under, S.isOwnUi)) hits++;
    }
    return hits;
  }

  function applyHudPos(pos) {
    if (!hudEl) return;
    hudEl.style.left = pos.left + 'px';
    hudEl.style.top = pos.top + 'px';
    hudEl.style.right = 'auto';
    hudEl.style.bottom = 'auto';
    // Menu "⋯" mở về phía còn chỗ.
    if (hudMenu) {
      const below = pos.top < window.innerHeight / 2;
      const alignLeft = pos.left < window.innerWidth / 2;
      Object.assign(hudMenu.style, below ? { top: 'calc(100% + 6px)', bottom: 'auto' } : { bottom: 'calc(100% + 6px)', top: 'auto' });
      Object.assign(hudMenu.style, alignLeft ? { left: '0', right: 'auto' } : { right: '0', left: 'auto' });
    }
  }

  /** Đặt HUD: theo vị trí đã kéo (giữ trong màn hình) hoặc chọn chỗ ít che nhất. force = chọn lại kể cả khi chỗ hiện tại vẫn trống. */
  function placeHud(force = false) {
    if (!hudEl || hudDragging || !H) return;
    const r = hudEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    const vw = window.innerWidth, vh = window.innerHeight;
    if (hudSavedPos) { applyHudPos(H.clampPosition(hudSavedPos, vw, vh, w, h, HUD_MARGIN)); return; }
    if (hudMenu && hudMenu.style.display !== 'none') return;
    const cur = H.clampPosition({ left: r.left, top: r.top }, vw, vh, w, h, HUD_MARGIN);
    const placed = hudEl.dataset.placed === '1';
    const curScore = placed ? hudCoverScore(cur, w, h) : Infinity;
    if (!force && placed && curScore === 0 && cur.left === Math.round(r.left) && cur.top === Math.round(r.top)) return;
    const best = H.choosePosition({ vw, vh, w, h, margin: HUD_MARGIN, score: pos => hudCoverScore(pos, w, h) });
    if (!best) return;
    // Chỉ dời khi chỗ mới thật sự ít che hơn (tránh nhảy qua lại).
    if (placed && !force && best.score >= curScore) { applyHudPos(cur); return; }
    applyHudPos(best);
    hudEl.dataset.placed = '1';
  }

  function saveHudPos(pos) {
    hudSavedPos = pos;
    try { chrome.storage?.local?.set({ [HUD_POS_KEY]: pos || null }); } catch (_) { /* extension vừa nạp lại */ }
  }

  function enableHudDrag(div) {
    let start = null;
    const move = e => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!hudDragging && Math.abs(dx) + Math.abs(dy) < 4) return;
      if (!hudDragging) {
        hudDragging = true;
        div.style.cursor = 'grabbing';
        if (hudMenu) hudMenu.style.display = 'none';
      }
      const r = div.getBoundingClientRect();
      applyHudPos(H.clampPosition({ left: start.left + dx, top: start.top + dy }, window.innerWidth, window.innerHeight, r.width, r.height, HUD_MARGIN));
      e.preventDefault();
    };
    const end = e => {
      if (!start || (e && e.pointerId !== start.id)) return;
      start = null;
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      if (!hudDragging) return;
      hudDragging = false;
      div.style.cursor = 'grab';
      const r = div.getBoundingClientRect();
      saveHudPos({ left: Math.round(r.left), top: Math.round(r.top) });
    };
    div.addEventListener('pointerdown', e => {
      if (e.button !== 0 || (e.target && e.target.closest && e.target.closest('button'))) return;
      const r = div.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, id: e.pointerId };
      // Bắt con trỏ ngay khi nhấn: chuột kéo nhanh ra khỏi viên vẫn theo kịp.
      try { div.setPointerCapture(e.pointerId); } catch (_) {}
      window.addEventListener('pointermove', move, true);
      window.addEventListener('pointerup', end, true);
      window.addEventListener('pointercancel', end, true);
      e.preventDefault();
    });
    // Nhấp đúp vào viên = bỏ vị trí đã kéo, quay về tự chọn chỗ trống.
    div.addEventListener('dblclick', e => {
      if (e.target && e.target.closest && e.target.closest('button')) return;
      saveHudPos(null);
      placeHud(true);
    });
  }

  function hudButton(text, title, primary) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.title = title;
    Object.assign(b.style, {
      display: 'block', width: '100%', textAlign: 'left', color: '#e5e7f3', background: primary ? '#655ed5' : '#2b3350',
      border: primary ? '0' : '1px solid #6a65a3', borderRadius: '6px', padding: '6px 9px', cursor: 'pointer',
      font: '11px system-ui,sans-serif', whiteSpace: 'nowrap'
    });
    return b;
  }

  function addHud() {
    if (document.getElementById('gps-bridge-hud')) return;
    const div = document.createElement('div');
    div.id = 'gps-bridge-hud';
    div.title = 'Amee · kéo để di chuyển, nhấp đúp để tự tìm chỗ trống';
    Object.assign(div.style, {
      position: 'fixed', right: '8px', bottom: '8px', zIndex: '999999',
      display: 'flex', alignItems: 'center', gap: '5px', padding: '3px 3px 3px 8px',
      borderRadius: '999px', background: 'rgba(22,28,43,0.92)', border: '1px solid #6a65a3',
      color: '#e5e7f3', font: '11px/16px system-ui,sans-serif', boxShadow: '0 3px 12px #0004',
      maxWidth: '230px', cursor: 'grab', userSelect: 'none', touchAction: 'none'
    });
    hudDot = document.createElement('span');
    Object.assign(hudDot.style, { width: '7px', height: '7px', borderRadius: '50%', background: '#94a3b8', flexShrink: '0', transition: 'all 0.2s ease' });
    hudText = document.createElement('span');
    hudText.textContent = 'Amee · chưa ghép nối';
    Object.assign(hudText.style, { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: '0' });
    const more = document.createElement('button');
    more.type = 'button';
    more.textContent = '⋯';
    more.title = 'Tuỳ chọn Amee';
    more.setAttribute('aria-label', 'Tuỳ chọn Amee');
    Object.assign(more.style, {
      flexShrink: '0', width: '20px', height: '20px', padding: '0', border: '0', borderRadius: '50%',
      background: 'transparent', color: '#c7c9e8', cursor: 'pointer', font: '13px/20px system-ui,sans-serif'
    });
    hudMenu = document.createElement('div');
    Object.assign(hudMenu.style, {
      position: 'absolute', display: 'none', flexDirection: 'column', gap: '5px', padding: '6px', minWidth: '150px',
      borderRadius: '10px', background: '#161c2b', border: '1px solid #6a65a3', boxShadow: '0 9px 28px #0005', cursor: 'default'
    });
    const button = hudButton('Gửi phản hồi', 'Gửi câu trả lời Gemini gần nhất về Amee', true);
    button.addEventListener('click', () => { hudMenu.style.display = 'none'; capture(true); });
    const diagBtn = hudButton('Kiểm tra bộ chọn', 'Kiểm tra các bộ chọn DOM của Gemini (không gửi gì, không đọc nội dung chat)', false);
    diagBtn.addEventListener('click', () => { hudMenu.style.display = 'none'; toggleDiagnostics(div); });
    const autoBtn = hudButton('Tự tìm chỗ trống', 'Bỏ vị trí đã kéo, đặt HUD vào chỗ không che nút hay chữ của Gemini', false);
    autoBtn.addEventListener('click', () => { hudMenu.style.display = 'none'; saveHudPos(null); placeHud(true); });
    hudMenu.append(button, diagBtn, autoBtn);
    more.addEventListener('click', e => {
      e.stopPropagation();
      hudMenu.style.display = hudMenu.style.display === 'none' ? 'flex' : 'none';
    });
    document.addEventListener('pointerdown', e => {
      if (hudMenu && hudMenu.style.display !== 'none' && !(hudEl && hudEl.contains(e.target))) hudMenu.style.display = 'none';
    }, true);
    div.append(hudDot, hudText, more, hudMenu);
    document.body.append(div);
    hudEl = div;
    enableHudDrag(div);
    const ready = saved => {
      hudSavedPos = H ? H.sanitizeSaved(saved) : null;
      requestAnimationFrame(() => placeHud(true));
    };
    try {
      if (chrome.storage?.local) chrome.storage.local.get(HUD_POS_KEY, v => ready(v && v[HUD_POS_KEY]));
      else ready(null);
    } catch (_) { ready(null); }
    let resizeTimer = 0;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => placeHud(false), 200); });
    // Bố cục Gemini đổi theo lúc (mở chat, thanh bên…): kiểm tra lại định kỳ, chỉ dời khi đang che thứ gì đó.
    setInterval(() => { if (!document.hidden) placeHud(false); }, 2500);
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
    if (active || modelBusy || !polling) return;
    const cur = currentModelOnPage();
    const thinking = thinkingForReport();
    const key = `${cur}|${thinking || ''}`;
    if (!cur || key === lastPassiveModel) return;
    lastPassiveModel = key;
    await api({ type: 'GPS_MODEL_PASSIVE', current: cur, ...(thinking === undefined ? {} : { thinking }), clientId: CLIENT_ID }).catch(() => {});
  }

  addHud();
  setInterval(() => { capture(false).catch(() => {}); }, T.captureEvery);
  setInterval(() => { reportPassiveModel().catch(() => {}); }, 1500);
  setInterval(injectVibeCodeButtons, 1200);
  void pollLoop();
})();
