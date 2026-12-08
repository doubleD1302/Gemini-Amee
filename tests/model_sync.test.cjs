'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../extension/selectors.js');
const { Bridge } = require('../desktop/bridge.cjs');

function el(opts = {}) {
  const attrs = opts.attrs || {};
  return {
    tagName: (opts.tag || 'button').toUpperCase(),
    textContent: opts.text || '',
    innerText: opts.innerText !== undefined ? opts.innerText : opts.text || '',
    disabled: Boolean(opts.disabled),
    _closest: opts.closest || {},
    _table: opts.table || {},
    getBoundingClientRect: () => (opts.visible === false ? { width: 0, height: 0, top: 0 } : { width: 80, height: 32, top: 720 }),
    getAttribute: n => (n in attrs ? attrs[n] : null),
    hasAttribute: n => Boolean(n in attrs),
    closest(sel) {
      const parts = sel.split(',').map(x => x.trim());
      for (const k of Object.keys(this._closest)) if (parts.includes(k)) return this._closest[k];
      return null;
    },
    querySelector(sel) {
      const parts = sel.split(',').map(x => x.trim());
      for (const p of parts) {
        if (this._table[p] && this._table[p][0]) return this._table[p][0];
      }
      return null;
    },
    querySelectorAll(sel) { return this._table[sel] || []; }
  };
}

function doc(table) {
  return {
    querySelectorAll(sel) { return table[sel] || []; }
  };
}

test('extractModelNameFromLabel parses Vietnamese and English Gemini Web labels and scrubs emails/icon noise', () => {
  assert.equal(
    S.extractModelNameFromLabel('Mở công cụ chọn chế độ, hiện tại là Hydrogen Cao', ''),
    'Hydrogen Cao'
  );
  assert.equal(
    S.extractModelNameFromLabel('Open mode picker, currently 2.5 Pro', '2.5 Pro keyboard_arrow_down'),
    '2.5 Pro'
  );
  assert.equal(
    S.extractModelNameFromLabel('', 'auto_awesome 2.5 Flash expand_more'),
    '2.5 Flash'
  );
  assert.equal(
    S.extractModelNameFromLabel('Account user@gmail.com', 'user@gmail.com'),
    '',
    'never leaks email addresses'
  );
});

test('readCurrentModel finds the active Gemini Web model passively and ignores own HUD', () => {
  const sel = S.SELECTORS.modelSwitcher[0];
  const hud = el({ tag: 'div' });
  const fakeOwn = el({ attrs: { 'aria-label': 'Mở công cụ chọn chế độ, hiện tại là Fake' }, closest: { '#gps-bridge-hud': hud } });
  const realBtn = el({ attrs: { 'aria-label': 'Mở công cụ chọn chế độ, hiện tại là 2.5 Pro' }, text: '2.5 Pro' });

  const cur = S.readCurrentModel(doc({ [sel]: [fakeOwn, realBtn] }));
  assert.ok(cur);
  assert.equal(cur.label, '2.5 Pro');
  assert.equal(cur.el, realBtn);
  assert.equal(S.diagnose(doc({ [sel]: [realBtn], [S.SELECTORS.composer[0]]: [el()] })).currentModel, '2.5 Pro');
});

test('findModelMenuItems & matchModelOption extract menu options and match exact names + presets', () => {
  const itemSel = S.SELECTORS.modelMenuItem[0];
  const flash = el({
    attrs: { role: 'menuitemradio', 'aria-checked': 'false' },
    innerText: '2.5 Flash\nTrả lời nhanh cho tác vụ hằng ngày'
  });
  const pro = el({
    attrs: { role: 'menuitemradio', 'aria-checked': 'true' },
    innerText: '2.5 Pro\nSuy luận sâu cho code & toán học'
  });
  const thinking = el({
    attrs: { role: 'menuitemradio', 'aria-checked': 'false' },
    innerText: 'Suy luận (Thinking)\nPhân tích từng bước'
  });
  const upgrade = el({
    attrs: { role: 'menuitemradio' },
    innerText: 'Nâng cấp lên Gemini Advanced\nDùng thử miễn phí'
  });
  const locked = el({
    attrs: { role: 'menuitemradio', 'aria-disabled': 'true' },
    innerText: 'Ultra Locked\nChưa khả dụng'
  });

  const items = S.findModelMenuItems(doc({ [itemSel]: [flash, pro, thinking, upgrade, locked] }));
  assert.equal(items.length, 5);
  assert.equal(items[0].label, '2.5 Flash');
  assert.equal(items[0].description, 'Trả lời nhanh cho tác vụ hằng ngày');
  assert.equal(items[1].selected, true);
  assert.equal(items[3].isUpgrade, true);
  assert.equal(items[4].disabled, true);

  // Exact match & preset family matching
  assert.equal(S.matchModelOption(items, '2.5 Flash').el, flash);
  assert.equal(S.matchModelOption(items, 'gemini-flash').el, flash);
  assert.equal(S.matchModelOption(items, 'gemini-pro').el, pro);
  assert.equal(S.matchModelOption(items, 'gemini-thinking').el, thinking);
  assert.equal(S.matchModelOption(items, 'Ultra Locked'), null, 'disabled items are never clicked');
  assert.equal(S.matchModelOption(items, 'Nâng cấp lên Gemini Advanced'), null, 'upgrade links are never clicked');
  assert.equal(S.matchModelOption(items, 'auto'), null);
});

test('Bridge 2-way model sync: passive Web detection, active switch/scan, sanitization, timeout and job delivery', async () => {
  const bridge = new Bridge({ modelActionTimeoutMs: 80 });
  await bridge.start();
  const { url, token } = bridge.info();
  const events = [];
  bridge.on('model', st => events.push(st));

  const call = async (route, method = 'GET', body) => {
    const res = await fetch(url + route, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: res.status, data: await res.json() };
  };

  try {
    // 1. Pre-selecting a model while offline queues auto-switch once Gemini Web connects with a different model
    bridge.requestModelSwitch('gemini-pro');
    assert.equal(bridge.modelState().desired, 'gemini-pro');
    assert.equal(bridge.modelState().syncStatus, 'idle');

    const poll1 = await call('/v1/next?currentModel=' + encodeURIComponent('2.5 Flash'));
    assert.equal(poll1.data.job, null);
    assert.ok(poll1.data.modelAction, 'auto-dispatches switch to desired model on first connect');
    assert.equal(poll1.data.modelAction.type, 'switch');
    assert.equal(poll1.data.modelAction.target, 'gemini-pro');

    // Extension completes switch and reports available models (including hostile/email strings to test sanitization)
    const rep = await call('/v1/model', 'POST', {
      actionId: poll1.data.modelAction.id,
      ok: true,
      current: '2.5 Pro',
      available: [
        { id: '2.5 Flash', label: '2.5 Flash', description: 'Nhanh', selected: false },
        { id: '2.5 Pro', label: '2.5 Pro', description: 'Sâu', selected: true },
        { id: 'leak@gmail.com', label: 'leak@gmail.com', description: 'must drop', selected: false }
      ]
    });
    assert.equal(rep.status, 200);
    assert.equal(bridge.modelState().current, '2.5 Pro');
    assert.equal(bridge.modelState().syncStatus, 'synced');
    assert.equal(bridge.modelState().available.length, 2, 'email-bearing item was scrubbed');

    // 2. User manually switches model on Gemini Web tab -> Studio desired updates to follow Web
    await call('/v1/next?currentModel=' + encodeURIComponent('2.5 Flash'));
    assert.equal(bridge.modelState().current, '2.5 Flash');
    assert.equal(bridge.modelState().desired, '2.5 Flash', '2-way sync updates Studio when user switches on Gemini Web');

    // 3. Enqueued jobs carry the selected model
    const job = bridge.enqueue('q', 'prompt', []);
    const dispatched = await call('/v1/next');
    assert.equal(dispatched.data.job.id, job.id);
    assert.equal(dispatched.data.job.model, '2.5 Flash');

    // 4. Scan request timeout sweeps cleanly into error state instead of hanging forever
    bridge.requestModelScan();
    assert.equal(bridge.modelState().syncStatus, 'syncing');
    await new Promise(r => setTimeout(r, 120));
    bridge.sweep();
    assert.equal(bridge.modelState().syncStatus, 'error');
    assert.ok(events.length >= 4);
  } finally {
    await bridge.stop();
  }
});
