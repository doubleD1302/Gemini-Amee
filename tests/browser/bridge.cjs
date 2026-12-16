'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, expect } = require('@playwright/test');
const { Bridge } = require('../../desktop/bridge.cjs');

// Gemini-shaped local fixture. Only the model/page is simulated; Chromium, MV3 worker,
// content script, long poll, dispatch lease and HTTP bridge all run normally.
const fixture = '<div class="input-area"><textarea aria-label="prompt"></textarea><button aria-label="Send message">Send</button></div><main></main><script>' +
  function fixturePage() {
    const key = location.pathname;
    const turns = JSON.parse(sessionStorage.getItem(key) || '[]');
    const render = prompt => {
      const q = document.createElement('user-query');
      q.textContent = prompt;
      const r = document.createElement('model-response');
      r.textContent = prompt === 'Long reply' ? 'ế'.repeat(180004) : 'Reply to ' + prompt;
      if (prompt === 'Reply with links') {
        const content = document.createElement('message-content');
        const web = document.createElement('a');
        web.href = 'https://example.org/a(b)?x=1&y=a%2Fb#step';
        web.textContent = 'Web';
        const folder = document.createElement('a');
        folder.setAttribute('href', './My Art (2)/');
        folder.textContent = 'Art';
        content.append(web, ' / ', folder);
        r.replaceChildren(content);
      }
      document.querySelector('main').append(q, r);
    };
    turns.forEach(render);
    // /app/nofile…: trang không nhận tệp dán vào. /app/stall…: bấm Gửi xong Gemini "bận" mãi, không có chữ.
    const flags = location.pathname;
    document.querySelector('textarea').addEventListener('paste', event => {
      const files = event.clipboardData && event.clipboardData.files;
      if (!files || !files.length || flags.includes('nofile')) return;
      event.preventDefault();
      const file = files[0];
      file.text().then(text => {
        const preview = document.createElement('uploader-file-preview');
        preview.dataset.chars = String(text.length);
        const close = document.createElement('button');
        close.setAttribute('aria-label', 'close ' + file.name.replace(/\.[^.]+$/, ''));
        close.onclick = () => preview.remove();
        preview.append(close);
        document.querySelector('.input-area').append(preview);
      });
    });
    const button = document.querySelector('.input-area > button');
    button.onclick = () => {
      const preview = document.querySelector('uploader-file-preview');
      const prompt = document.querySelector('textarea').value + (preview ? ' +file(' + preview.dataset.chars + ')' : '');
      if (preview) preview.remove();
      document.querySelector('textarea').value = '';
      // /app/image…: giống Gemini thật 2026-12-11 — khung generated-image (div.loader) hiện trước, không có nút Dừng, ảnh blob: tới sau 5s
      // và URL blob: bị THU HỒI ngay khi ảnh tải xong. /app/imagetext…: có thêm một câu chữ hiện ngay từ đầu.
      if (flags.includes('image')) {
        const q = document.createElement('user-query');
        q.textContent = prompt;
        const r = document.createElement('model-response');
        const content = document.createElement('message-content');
        if (flags.includes('imagetext')) { const p = document.createElement('p'); p.textContent = 'Here is your apple'; content.append(p); }
        const gen = document.createElement('generated-image');
        const loader = document.createElement('div');
        loader.className = 'loader';
        gen.append(loader);
        content.append(gen);
        r.append(content);
        document.querySelector('main').append(q, r);
        setTimeout(() => {
          const canvas = document.createElement('canvas');
          canvas.width = 320; canvas.height = 200;
          const g = canvas.getContext('2d');
          g.fillStyle = '#d22'; g.fillRect(0, 0, 320, 200);
          canvas.toBlob(blob => {
            const url = URL.createObjectURL(blob);
            const single = document.createElement('single-image');
            const img = document.createElement('img');
            img.className = 'image';
            img.onload = () => { URL.revokeObjectURL(url); img.classList.add('loaded'); };
            img.src = url;
            single.append(img);
            gen.append(single);
          }, 'image/png');
        }, 5000);
        return;
      }
      if (flags.includes('stall')) {
        const q = document.createElement('user-query');
        q.textContent = prompt;
        document.querySelector('main').append(q);
        const stop = document.createElement('div');
        stop.setAttribute('role', 'button');
        stop.setAttribute('aria-label', 'Stop response');   // trang giả không khai charset: dùng nhãn ASCII
        stop.textContent = 'Stop';
        stop.onclick = () => { window.__stopped = true; stop.replaceWith(button); };
        button.replaceWith(stop);
        return;
      }
      turns.push(prompt);
      sessionStorage.setItem(key, JSON.stringify(turns));
      render(prompt);
    };
  }.toString().replace(/^function fixturePage\(\) \{|\}$/g, '') + '</script>';

async function openFixture(t, conversation = 'https://gemini.google.com/app/fixture', { timing } = {}) {
  const bridge = new Bridge({ port: 0 });
  await bridge.start();
  const ext = path.resolve(__dirname, '../../extension');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext]
  });
  t.after(async () => { try { await context.close(); } finally { await bridge.stop(); } });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const { url, token } = bridge.info();
  await worker.evaluate(pairing => chrome.storage.local.set({ pairing }), { url, token });
  if (timing) await worker.evaluate(gpsTestTiming => chrome.storage.local.set({ gpsTestTiming }), timing);
  await context.route('https://gemini.google.com/**', route => route.fulfill({ contentType: 'text/html', body: fixture }));
  const page = await context.newPage();
  await page.goto(conversation);
  return { page, bridge, conversation, context };
}

test('Gemini usage reads both official rows in the paired account and preserves the open chat', { timeout: 35000 }, async t => {
  const { page, bridge, conversation, context } = await openFixture(t, 'https://gemini.google.com/u/2/app/fixture');
  await page.locator('textarea').fill('private draft');
  let visits = 0;
  await context.route(/\/u\/2\/usage\?hl=(vi|en)/, route => {
    visits++;
    const vi = route.request().url().includes('hl=vi');
    const html = vi
      ? '<li><div>Mức sử dụng hiện tại</div><div>Đã sử dụng 0%</div><div>Đặt lại lúc 14:43</div></li><li><div>Hạn mức hằng tuần</div><div>Đặt lại vào 11 thg 12 lúc 3:43</div><div>Đã sử dụng 2%</div></li>'
      : '<li><div>Current usage</div><div>100% used</div><div>Resets at 2:43 PM</div></li><li><div>Weekly limit</div><div>5% used</div><div>Resets Dec 11 at 3:43 AM</div></li>';
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<main><ul>' + html + '</ul></main>' });
  });
  await expect.poll(() => bridge.isConnected()).toBe(true);
  const [vi, duplicate] = await Promise.all([bridge.checkUsage('vi'), bridge.checkUsage('vi')]);
  assert.deepEqual(vi, duplicate);
  assert.deepEqual(vi.session, { used: 0, reset: 'Đặt lại lúc 14:43' });
  assert.deepEqual(vi.week, { used: 2, reset: 'Đặt lại vào 11 thg 12 lúc 3:43' });
  const en = await bridge.checkUsage('en');
  assert.deepEqual(en.session, { used: 100, reset: 'Resets at 2:43 PM' });
  assert.deepEqual(en.week, { used: 5, reset: 'Resets Dec 11 at 3:43 AM' });
  assert.equal(visits, 2);
  assert.ok(en.zone && en.checkedAt >= vi.checkedAt);
  await expect(page).toHaveURL(conversation);
  await expect(page.locator('textarea')).toHaveValue('private draft');
  assert.ok(!context.pages().some(p => p.url().includes('/usage')));
  await page.locator('textarea').fill('');
  const job = bridge.enqueue('q', 'q', [], { expectConversation: conversation });
  await expect.poll(() => bridge.getJob(job.id).status).toBe('streaming');
  const duringReply = await bridge.checkUsage('vi');
  assert.deepEqual(duringReply.week, vi.week);
  await expect.poll(() => bridge.getJob(job.id).status, { timeout: 8000 }).toBe('final');
});

test('five browser turns survive a reload, frozen tab and competing tab; an uncertain conversation stops', { timeout: 90000 }, async t => {
  const { page, bridge, conversation, context } = await openFixture(t);
  const start = prompt => bridge.enqueue(prompt, prompt, [], { session: 'main', expectConversation: conversation });
  for (let n = 1; n <= 5; n++) {
    const prompt = 'Stage ' + n;
    const job = start(prompt);
    await expect(page.locator('user-query')).toHaveCount(n);
    if (n === 1) await page.reload();
    if (n === 2) {
      const second = await context.newPage();
      await second.goto(conversation);
    }
    if (n === 3) {
      await page.bringToFront();
      await expect.poll(() => bridge.getJob(job.id).status).toBe('streaming');
      const lease = bridge.getJob(job.id).lease;
      const cdp = await context.newCDPSession(page);
      const worlds = [];
      cdp.on('Runtime.executionContextCreated', ({ context }) => worlds.push(context.id));
      await cdp.send('Runtime.enable');
      let extensionWorld;
      for (const id of worlds) {
        const probe = await cdp.send('Runtime.evaluate', { contextId: id, expression: '!!globalThis.__gpsSelectors && !!globalThis.chrome?.runtime?.id', returnByValue: true });
        if (probe.result.value) { extensionWorld = id; break; }
      }
      assert.ok(extensionWorld, 'located the isolated world of the loaded extension');
      bridge.suspend();
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
      const morning = Date.now() + 8 * 3600000;
      bridge.sweep(morning);
      assert.equal(bridge.getJob(job.id).status, 'streaming');
      bridge.resume();
      let reconnected = false;
      const observe = update => { if (update.id === job.id && update.answer?.startsWith('Đã nối lại đúng lượt')) reconnected = true; };
      bridge.on('job', observe);
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
      // Playwright's page clock only affects the main world. Advance Date.now in
      // the extension's own isolated world, leaving Chromium timers running.
      await cdp.send('Runtime.evaluate', { contextId: extensionWorld, expression: 'Date.now = (realNow => () => realNow() + 8 * 3600000)(Date.now.bind(Date))' });
      try { await expect.poll(() => reconnected, { timeout: 12000 }).toBe(true); }
      finally { bridge.off('job', observe); }
      assert.equal(bridge.getJob(job.id).lease, lease);
      await cdp.detach();
    }
    await expect.poll(() => bridge.getJob(job.id).status, { timeout: 15000 }).toBe('final');
    assert.equal(bridge.getJob(job.id).answer, 'Reply to ' + prompt);
    assert.equal(bridge.getJob(job.id).attempts, 1);
  }
  const oversized = start('Long reply');
  await expect(page.locator('user-query')).toHaveCount(6);
  await expect.poll(() => bridge.getJob(oversized.id).code, { timeout: 15000 }).toBe('response_too_long');
  assert.equal(bridge.getJob(oversized.id).status, 'error');
  assert.match(bridge.getJob(oversized.id).answer, /180.000/);
  const uncertain = start('Switch conversation');
  await expect(page.locator('user-query')).toHaveCount(7);
  await page.goto('https://gemini.google.com/app/other');
  await expect.poll(() => bridge.getJob(uncertain.id).code, { timeout: 16000 }).toBe('send_uncertain');
  for (const p of context.pages()) if (p.url().startsWith('https://gemini.google.com/')) await expect(p.locator('user-query')).toHaveCount(0);
  await context.close();
});

test('existing textarea, rich-text and attachment drafts survive new chat, navigation and delivery', { timeout: 45000 }, async t => {
  const { page, bridge, conversation } = await openFixture(t);
  const box = page.locator('textarea');
  const draft = 'Bản nháp riêng\nGiữ cả dòng thứ hai';
  await box.fill(draft);
  async function blocked(opts) {
    const job = bridge.enqueue('draft test', 'Do not send', [], opts);
    await expect.poll(() => bridge.getJob(job.id).code, { timeout: 8000 }).toBe('draft_present');
    assert.equal(bridge.getJob(job.id).answer.includes(draft), false);
    await expect(page).toHaveURL(conversation);
    await expect(page.locator('user-query')).toHaveCount(0);
  }
  await blocked({ expectConversation: conversation });
  await blocked({ newChat: true });
  await blocked({ navigate: true, expectConversation: conversation + '-other' });
  await expect(box).toHaveValue(draft);
  await page.evaluate(() => {
    const el = document.createElement('div');
    el.contentEditable = 'true';
    el.innerHTML = '<p><b>Rich draft</b></p>';
    document.querySelector('textarea').replaceWith(el);
  });
  await blocked({ expectConversation: conversation });
  await expect(page.locator('[contenteditable] b')).toHaveText('Rich draft');
  await page.evaluate(() => {
    document.querySelector('[contenteditable]').innerHTML = '<p><br></p>';
    const preview = document.createElement('uploader-file-preview');
    document.querySelector('[contenteditable]').after(preview);
  });
  await blocked({ newChat: true });
  await expect(page.locator('uploader-file-preview')).toHaveCount(1);
});

test('a deferred Quill paste inserts a multiline prompt once and preserves user edits while pending', { timeout: 30000 }, async t => {
  const { page, bridge, conversation } = await openFixture(t);
  await page.evaluate(() => {
    const editor = document.createElement('div');
    editor.contentEditable = 'true';
    editor.innerHTML = '<p><br></p>';
    document.querySelector('textarea').replaceWith(editor);
    editor.addEventListener('paste', event => {
      event.preventDefault();
      editor.dataset.pasting = 'true';
      if (editor.dataset.pause) return;
      const lines = event.clipboardData.getData('text/plain').split('\n');
      setTimeout(() => {
        if (!editor.textContent) editor.replaceChildren();
        for (const line of lines) {
          const p = document.createElement('p');
          p.append(line || document.createElement('br'));
          editor.append(p);
        }
      }, 100);
    });
    document.querySelector('button').onclick = () => {
      const query = document.createElement('user-query');
      query.textContent = [...editor.children].map(p => p.textContent).join('\n');
      const response = document.createElement('model-response');
      response.textContent = 'OK';
      document.querySelector('main').append(query, response);
      editor.replaceChildren();
      delete editor.dataset.pasting;
    };
  });
  const prompt = 'Hỏi Gemini\n\n  giữ thụt dòng';
  const start = () => bridge.enqueue('deferred paste', prompt, [], { expectConversation: conversation });
  const job = start();
  await expect.poll(() => bridge.getJob(job.id).status, { timeout: 12000 }).toBe('final');
  assert.deepEqual(await page.locator('user-query').allTextContents(), [prompt]);
  const editor = page.locator('[contenteditable="true"]');
  await editor.evaluate(el => { el.dataset.pause = 'true'; });
  const interrupted = start();
  await expect(editor).toHaveAttribute('data-pasting', 'true');
  await editor.pressSequentially('my draft');
  await expect.poll(() => bridge.getJob(interrupted.id).code).toBe('draft_present');
  await expect(editor).toHaveText('my draft');
  await expect(page.locator('user-query')).toHaveCount(1);
});

test('Amee stop clicks the owning Gemini turn during silent thinking, streaming and delayed Stop rendering', { timeout: 40000 }, async t => {
  const { page, context, bridge, conversation } = await openFixture(t);
  const other = await context.newPage();
  for (const phase of ['thinking', 'streaming', 'starting']) {
    await page.evaluate(phase => {
      const button = document.querySelector('button[aria-label="Send message"]');
      button.onclick = () => {
        const box = document.querySelector('textarea');
        const q = document.createElement('user-query');
        q.textContent = box.value;
        box.value = '';
        const r = document.createElement('model-response');
        if (phase === 'streaming') r.textContent = 'Partial reply';
        document.querySelector('main').append(q, r);
        const stop = document.createElement('div');
        stop.setAttribute('role', 'button');
        stop.setAttribute('aria-label', 'Ngừng tạo câu trả lời');
        stop.textContent = 'Stop';
        stop.onclick = () => { stop.replaceWith(button); r.dataset.stopped = 'yes'; };
        if (phase === 'starting') setTimeout(() => button.replaceWith(stop), 900);
        else button.replaceWith(stop);
      };
    }, phase);
    const job = bridge.enqueue(phase, phase, [], { expectConversation: conversation });
    await expect(page.locator('user-query').last()).toHaveText(phase);
    if (phase === 'thinking') {
      await other.goto(conversation + '-manual');
      await other.locator('button[aria-label="Send message"]').evaluate(el => {
        el.setAttribute('aria-label', 'Stop response');
        el.onclick = () => { el.dataset.stopped = 'yes'; };
      });
    }
    if (phase === 'streaming') await expect.poll(() => bridge.getJob(job.id).status).toBe('streaming');
    assert.equal(bridge.cancel(job.id), true);
    await expect(page.locator('model-response').last()).toHaveAttribute('data-stopped', 'yes', { timeout: 2500 });
    assert.equal(bridge.getJob(job.id).status, 'cancelled');
    assert.equal(await other.locator('[aria-label="Stop response"]').getAttribute('data-stopped'), null);
  }
});

test('cancelling while Send is disabled prevents a late submission', { timeout: 12000 }, async t => {
  const { page, bridge, conversation } = await openFixture(t);
  const button = page.locator('button[aria-label="Send message"]');
  await button.evaluate(el => { el.disabled = true; });
  const job = bridge.enqueue('prep', 'Waiting to send', [], { expectConversation: conversation });
  await expect(page.locator('textarea')).toHaveValue('Waiting to send');
  bridge.cancel(job.id);
  await button.evaluate(el => { el.disabled = false; });
  await expect(page.locator('#gps-bridge-hud')).toContainText('huỷ');
  await expect(page.locator('user-query')).toHaveCount(0);
});

test('a user edit during the wait for Send is not submitted', { timeout: 20000 }, async t => {
  const { page, bridge, conversation } = await openFixture(t);
  await page.locator('button[aria-label="Send message"]').evaluate(el => { el.disabled = true; });
  const job = bridge.enqueue('send race', 'Text from Amee', [], { expectConversation: conversation });
  await expect(page.locator('textarea')).toHaveValue('Text from Amee');
  await page.locator('textarea').fill('User edited this before Send');
  await page.locator('button[aria-label="Send message"]').evaluate(el => { el.disabled = false; });
  await expect.poll(() => bridge.getJob(job.id).code).toBe('draft_present');
  await expect(page.locator('textarea')).toHaveValue('User edited this before Send');
  await expect(page.locator('user-query')).toHaveCount(0);
});

test('navigation stays put on cancellation, stale lease, or refused requeue; an acknowledged switch sends once', { timeout: 60000 }, async t => {
  const { page, bridge, conversation } = await openFixture(t);
  const target = conversation + '-other';
  const handle = bridge.handle.bind(bridge);
  for (const outcome of ['cancelled', 'stale', 'limit', 'draft while awaiting acknowledgement']) {
    const end = Promise.withResolvers();
    let intercepted = false;
    let job;
    bridge.handle = async (req, res) => {
      if (job && !intercepted && req.url.startsWith('/v1/result') && req.method === 'POST') {
        intercepted = true;
        const current = bridge.getJob(job.id);
        if (outcome === 'cancelled') bridge.cancel(job.id);
        if (outcome === 'stale') current.lease = 'another-dispatch';
        if (outcome === 'limit') current.navigations = 3;
        if (outcome.startsWith('draft')) await page.locator('textarea').fill('typed during acknowledgement');
      } else if (intercepted && req.url.startsWith('/v1/next')) end.resolve();
      return handle(req, res);
    };
    job = bridge.enqueue(outcome, 'Blocked navigation', [], { navigate: true, expectConversation: target });
    await end.promise;
    await expect(page).toHaveURL(conversation);
    if (outcome.startsWith('draft')) {
      await expect.poll(() => bridge.getJob(job.id).code).toBe('draft_present');
      await expect(page.locator('textarea')).toHaveValue('typed during acknowledgement');
      await page.locator('textarea').fill('');
    }
    if (outcome === 'stale') bridge.cancel(job.id);
    await expect(page.locator('user-query')).toHaveCount(0);
  }
  bridge.handle = handle;
  const allowed = bridge.enqueue('switch', 'Correct destination', [], { navigate: true, expectConversation: target });
  await expect(page).toHaveURL(target);
  await expect(page.locator('user-query')).toHaveText('Correct destination');
  await expect.poll(() => bridge.getJob(allowed.id).status, { timeout: 15000 }).toBe('final');
  assert.equal(bridge.getJob(allowed.id).navigations, 1);
});

test('new chat opens the current account only after requeue and sends once', {timeout:25000}, async t => {
  const {page, bridge} = await openFixture(t, 'https://gemini.google.com/u/2/app/old');
  const job = bridge.enqueue('new chat', 'New request', [], {newChat:true});
  await expect(page).toHaveURL('https://gemini.google.com/u/2/app');
  await expect(page.locator('user-query')).toHaveText('New request');
  await expect.poll(() => bridge.getJob(job.id).status, {timeout:15000}).toBe('final');
  assert.equal(bridge.getJob(job.id).navigations, 1);
});

test('extension scans and switches thinking levels across nested, CDK overlay, and drill-down Gemini mode menus', { timeout: 45000 }, async t => {
  const modeHtml = `<!doctype html><html><head><style>
    gem-menu, gem-menu-item, gem-menu-item-content { display: block; }
    .popover-menu, .cdk-overlay-pane { position: fixed; left: 40px; top: 40px; width: 260px; background: #222; color: #fff; }
    .submenu-container, .cdk-overlay-pane.sub { left: 310px; }
    gem-menu-item-content { padding: 8px 12px; cursor: pointer; }
  </style></head><body>
    <div class="input-area">
      <textarea aria-label="prompt"></textarea>
      <button aria-label="Send message">Send</button>
      <button type="button" data-test-id="bard-mode-menu-button" aria-haspopup="true" aria-label="Mở công cụ chọn chế độ, hiện tại là Carbon Cao">
        <span class="picker-primary-text">Carbon</span>
        <span class="picker-secondary-text">Cao</span>
      </button>
    </div>
    <div id="overlay-root"></div>
    <script>
      window.__mode = 'nested';
      let currentModel = 'Carbon';
      let currentThinking = 'Cao';
      let menuEl = null;
      let subEl = null;
      let closingTimer = null;
      const btn = document.querySelector('[data-test-id="bard-mode-menu-button"]');
      const overlay = document.getElementById('overlay-root');
      const syncBtn = () => {
        btn.querySelector('.picker-primary-text').textContent = currentModel;
        btn.querySelector('.picker-secondary-text').textContent = currentThinking;
        btn.setAttribute('aria-label', 'Mở công cụ chọn chế độ, hiện tại là ' + currentModel + (currentThinking ? ' ' + currentThinking : ''));
      };
      const closeMenus = (delayMs = 0) => {
        clearTimeout(closingTimer);
        const doRemove = () => { if (menuEl) { menuEl.remove(); menuEl = null; } if (subEl) { subEl.remove(); subEl = null; } };
        if (delayMs > 0) closingTimer = setTimeout(doRemove, delayMs); else doRemove();
      };
      const makeItem = (role, label, sublabel, selected, onSelect) => {
        const item = document.createElement('gem-menu-item');
        item.setAttribute('role', role);
        item.setAttribute('aria-haspopup', 'false');
        if (role === 'menuitemradio') item.setAttribute('aria-checked', String(selected));
        if (selected) item.classList.add('selected');
        const content = document.createElement('gem-menu-item-content');
        content.innerHTML = '<span class="label"> ' + label + ' </span>' + (sublabel ? '<div class="sublabel">' + sublabel + '</div>' : '');
        // Only listen on gem-menu-item-content AND require non-zero coordinates (like real Angular/Lumi listeners).
        content.addEventListener('click', e => {
          e.stopPropagation();
          if (e.clientX === 0 && e.clientY === 0) return;
          onSelect();
        });
        item.append(content);
        return { item, content };
      };
      const openSubmenu = (trigger, modeMenu) => {
        if (subEl) return;
        trigger.setAttribute('aria-expanded', 'true');
        trigger.classList.add('active');
        const levels = [['Thấp', 'Nhanh và hiệu quả'], ['Trung bình', 'Độ sâu cân bằng'], ['Cao', 'Cực kỳ kỹ lưỡng']];
        if (window.__mode === 'drilldown') {
          modeMenu.innerHTML = '';
          for (const [lvl, desc] of levels) {
            const { item } = makeItem('menuitemradio', lvl, desc, currentThinking === lvl, () => {
              currentThinking = lvl; syncBtn(); closeMenus(150);
            });
            modeMenu.append(item);
          }
          return;
        }
        const gm = document.createElement('gem-menu');
        gm.setAttribute('role', 'menu');
        if (window.__mode === 'overlay') gm.className = 'gem-menu submenu-gem-menu';
        for (const [lvl, desc] of levels) {
          const { item } = makeItem('menuitemradio', lvl, desc, currentThinking === lvl, () => {
            currentThinking = lvl; syncBtn(); closeMenus(180);
          });
          gm.append(item);
        }
        if (window.__mode === 'overlay') {
          const pane = document.createElement('div');
          pane.className = 'cdk-overlay-pane sub';
          pane.append(gm);
          overlay.append(pane);
          subEl = pane;
        } else {
          const box = document.createElement('div');
          box.className = 'submenu-container';
          box.append(gm);
          trigger.append(box);
          subEl = box;
        }
      };
      btn.addEventListener('click', () => {
        if (menuEl) { closeMenus(); return; }
        const pop = document.createElement('div');
        pop.setAttribute('data-test-id', 'bard-mode-desktop-gem-menu');
        pop.className = 'popover-menu';
        const gm = document.createElement('gem-menu');
        gm.setAttribute('role', 'menu');
        gm.setAttribute('data-test-id', 'gem-mode-menu');
        for (const [id, label, sub] of [['Neon', 'Phân tích sâu hơn', '4 Neon'], ['Carbon', 'Lập trình', '4 Carbon']]) {
          const { item } = makeItem('menuitemradio', label, sub, currentModel === id, () => {
            currentModel = id; syncBtn(); closeMenus(120);
          });
          gm.append(item);
        }
        const trigger = document.createElement('gem-menu-item');
        trigger.setAttribute('role', 'menuitem');
        trigger.setAttribute('aria-haspopup', window.__mode === 'overlay' ? 'menu' : 'true');
        const tc = document.createElement('gem-menu-item-content');
        tc.innerHTML = '<span class="label"> Cấp độ tư duy </span>';
        if (window.__mode === 'drilldown') {
          tc.addEventListener('click', e => { e.stopPropagation(); openSubmenu(trigger, gm); });
        } else {
          tc.addEventListener('mouseenter', () => { setTimeout(() => openSubmenu(trigger, gm), 120); });
        }
        trigger.append(tc);
        gm.append(trigger);
        pop.append(gm);
        overlay.append(pop);
        menuEl = pop;
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenus(); });
    </script>
  </body></html>`;

  const bridge = new Bridge({ port: 0 });
  await bridge.start();
  const ext = path.resolve(__dirname, '../../extension');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext]
  });
  t.after(async () => { try { await context.close(); } finally { await bridge.stop(); } });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const { url, token } = bridge.info();
  await worker.evaluate(pairing => chrome.storage.local.set({ pairing }), { url, token });
  await context.route('https://gemini.google.com/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: modeHtml }));
  const page = await context.newPage();
  await page.goto('https://gemini.google.com/app');
  await expect.poll(() => bridge.modelState().current, { timeout: 10000 }).toBe('Carbon');
  assert.equal(bridge.modelState().thinkingCurrent, 'Cao');

  // 1. Nested submenu (hover on gem-menu-item-content + 180ms close animation).
  bridge.requestModelScan();
  await expect.poll(() => bridge.modelState().thinkingLevels.map(l => l.label), { timeout: 10000 }).toEqual(['Thấp', 'Trung bình', 'Cao']);
  bridge.requestThinking('Thấp');
  await expect.poll(() => bridge.modelState().thinkingCurrent, { timeout: 10000 }).toBe('Thấp');
  assert.equal(bridge.modelState().syncStatus, 'synced');
  assert.deepEqual(bridge.modelState().thinkingLevels.map(l => [l.label, l.selected]), [['Thấp', true], ['Trung bình', false], ['Cao', false]]);

  // 2. Separate CDK overlay without aria-controls (with a stray tools menu also open).
  await page.evaluate(() => {
    window.__mode = 'overlay';
    const toolsPane = document.createElement('div');
    toolsPane.className = 'cdk-overlay-pane';
    toolsPane.innerHTML = '<gem-menu role="menu" aria-label="Tuỳ chọn trình đơn"><gem-menu-item role="menuitemcheckbox"><gem-menu-item-content><span class="label">Tạo hình ảnh</span></gem-menu-item-content></gem-menu-item></gem-menu>';
    document.body.append(toolsPane);
  });
  bridge.requestThinking('Trung bình');
  await expect.poll(() => bridge.modelState().thinkingCurrent, { timeout: 10000 }).toBe('Trung bình');
  assert.equal(bridge.modelState().syncStatus, 'synced');
  assert.deepEqual(bridge.modelState().thinkingLevels.map(l => l.label), ['Thấp', 'Trung bình', 'Cao']);

  // 3. Drill-down submenu (click replaces items inside gem-mode-menu).
  await page.evaluate(() => { window.__mode = 'drilldown'; });
  bridge.requestThinking('Cao');
  await expect.poll(() => bridge.modelState().thinkingCurrent, { timeout: 10000 }).toBe('Cao');
  assert.equal(bridge.modelState().syncStatus, 'synced');
  assert.deepEqual(bridge.modelState().thinkingLevels.map(l => [l.label, l.selected]), [['Thấp', false], ['Trung bình', false], ['Cao', true]]);
});

test('repair renamed Gemini composer: diagnose, dry run, apply, send after reload and undo', { timeout: 60000 }, async t => {
  const { page, bridge, conversation } = await openFixture(t);
  async function repair(mode, rules) {
    try { return await bridge.repairSelectors(mode, rules); }
    catch (error) { throw new Error(mode + ' ' + JSON.stringify(rules || {}) + ': ' + error.message, { cause: error }); }
  }
  const rename = () => page.locator('textarea').evaluate(el => {
    el.removeAttribute('aria-label');
    el.className = 'gemini-composer-v2';
  });
  await rename();
  await expect.poll(() => bridge.isConnected()).toBe(true);
  const rules = { composer: 'textarea.gemini-composer-v2' };
  await page.locator('textarea').fill('private draft');
  assert.equal((await repair('inspect')).matched.composer, false);
  assert.equal((await repair('test', rules)).valid, true);
  assert.equal((await repair('inspect')).matched.composer, false);
  await assert.rejects(repair('apply', { composer: '#missing' }), /chưa khớp/);
  await assert.rejects(repair('test', { composer: '[' }), /CSS/);
  await expect(page.locator('textarea')).toHaveValue('private draft');
  await expect(page.locator('user-query')).toHaveCount(0);
  assert.deepEqual((await repair('apply', rules)).current, rules);
  await page.reload();
  await rename();
  const report = await repair('inspect');
  assert.equal(report.matched.composer, true);
  assert.equal(report.canUndo, true);
  assert.equal((await repair('apply', rules)).canUndo, true, 'applying the same rules preserves the undo target');
  const job = bridge.enqueue('hello', 'hello', [], { expectConversation: conversation });
  await expect.poll(() => bridge.getJob(job.id).status, { timeout: 10000 }).toBe('final');
  assert.equal(bridge.getJob(job.id).answer, 'Reply to hello');
  assert.deepEqual((await repair('undo')).current, {});
  assert.equal((await repair('inspect')).matched.composer, false);
});

test('the extension sends both labelled web and local destinations to Amee', { timeout: 30000 }, async t => {
  const { bridge, conversation } = await openFixture(t);
  const job = bridge.enqueue('links', 'Reply with links', [], { expectConversation: conversation });
  await expect.poll(() => bridge.getJob(job.id).status, { timeout: 15000 }).toBe('final');
  assert.equal(bridge.getJob(job.id).answer, '[Web](<https://example.org/a(b)?x=1&y=a%2Fb#step>) / [Art](<./My Art (2)/>)');
});

test('long prompts attach their data as a .txt file and keep the question in the chat box', { timeout: 45000 }, async t => {
  const { page, bridge, conversation } = await openFixture(t);
  const fileText = 'DATA-LINE\n'.repeat(400);
  const job = bridge.enqueue('q', 'FULL PROMPT', [], { expectConversation: conversation, fileDelivery: { prompt: 'Short question', file: { name: 'amee-context.txt', text: fileText } } });
  await expect.poll(() => bridge.getJob(job.id).status, { timeout: 15000 }).toBe('final');
  assert.equal(bridge.getJob(job.id).answer, 'Reply to Short question +file(' + fileText.length + ')');
  assert.equal(bridge.getJob(job.id).delivery, 'file');
  await expect(page.locator('uploader-file-preview')).toHaveCount(0);
});

test('a page that refuses the .txt file gets the full prompt, sent once', { timeout: 45000 }, async t => {
  const other = 'https://gemini.google.com/app/nofile1';
  const { page, bridge } = await openFixture(t, other);
  const fileText = 'DATA-LINE\n'.repeat(400);
  const fallback = bridge.enqueue('q', 'FULL PROMPT', [], { expectConversation: other, fileDelivery: { prompt: 'Short question', file: { name: 'amee-context.txt', text: fileText } } });
  await expect.poll(() => bridge.getJob(fallback.id).status, { timeout: 30000 }).toBe('final');
  assert.equal(bridge.getJob(fallback.id).answer, 'Reply to FULL PROMPT');
  assert.equal(bridge.getJob(fallback.id).delivery, 'inline_fallback');
  await expect(page.locator('user-query')).toHaveCount(1);
});

for (const [slug, text] of [['image1', ''], ['imagetext1', 'Here is your apple']]) {
  test(`an image Gemini is still generating is awaited and delivered even after its blob: URL is revoked (${slug})`, { timeout: 45000 }, async t => {
    const conversation = 'https://gemini.google.com/app/' + slug;
    const { bridge } = await openFixture(t, conversation);
    const received = [];
    bridge.onReceiveFile = async ({ name, kind, data }) => {
      received.push({ name, kind, data });
      return { id: 'f' + received.length, name, mime: 'image/png', size: data.length, kind };
    };
    // Không bật công cụ "Tạo hình ảnh": người dùng chỉ nhờ vẽ bằng lời.
    const job = bridge.enqueue('q', 'Draw an apple', [], { expectConversation: conversation });
    await expect.poll(() => bridge.getJob(job.id).status, { timeout: 30000 }).toBe('final');
    const done = bridge.getJob(job.id);
    assert.equal(done.answer, text);
    assert.equal(done.fileErrors, 0);
    assert.equal(done.files.length, 1);
    assert.equal(received.length, 1);
    assert.equal(received[0].kind, 'image');
    assert.deepEqual([...received[0].data.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG chụp từ ảnh đang hiển thị');
  });
}

test('a turn that stays busy without text or new thinking steps is stopped and reported as stalled', { timeout: 45000 }, async t => {
  const conversation = 'https://gemini.google.com/app/stall1';
  const { page, bridge } = await openFixture(t, conversation, { timing: { stallNoProgress: 3000 } });
  const job = bridge.enqueue('q', 'Hang please', [], { expectConversation: conversation });
  await expect.poll(() => bridge.getJob(job.id).code, { timeout: 25000 }).toBe('stalled');
  assert.equal(bridge.getJob(job.id).status, 'error');
  assert.equal(await page.evaluate(() => window.__stopped === true), true, 'the stop button was pressed');
});
