'use strict';
// Đồng bộ model + cấp độ tư duy với Gemini Web. Phần DOM chạy trên ẢNH CHỤP THẬT của menu (tests/fixtures/gemini-mode-menu-2026-12.json).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../extension/selectors.js');
const { Bridge } = require('../desktop/bridge.cjs');
const { documentFrom, remove } = require('./helpers/minidom.cjs');
const fx = require('./fixtures/gemini-mode-menu-2026-12.json');

const realDoc = () => documentFrom(fx.button, fx.menu);

test('real Gemini picker: reads model and thinking level from the two text spans', () => {
  const cur = S.readCurrentModel(realDoc());
  assert.equal(cur.label, 'Carbon');
  assert.equal(cur.thinking, 'Cao');
  // Nút không có dòng phụ (chế độ Tự động / giao diện cũ) → thinking rỗng, label theo aria-label.
  const old = documentFrom(['button', { 'aria-label': 'Mở công cụ chọn chế độ, hiện tại là 2.5 Pro' }, '2.5 Pro']);
  assert.deepEqual([S.readCurrentModel(old).label, S.readCurrentModel(old).thinking], ['2.5 Pro', '']);
});

test('real Gemini menu: lists exactly the web models (id = short name) and skips the "Cấp độ tư duy" entry', () => {
  const items = S.findModelMenuItems(realDoc());
  assert.deepEqual(items.map(i => i.id), ['Tự động', 'Hydrogen', 'Neon', 'Carbon']);
  assert.deepEqual(items.map(i => i.label), ['Tự động', 'Trợ giúp hằng ngày', 'Phân tích sâu hơn', 'Lập trình và xử lý công việc phức tạp']);
  assert.equal(items.find(i => i.selected).id, 'Carbon');
  assert.equal(items[1].description, '4 Hydrogen');
  assert.equal(S.matchModelOption(items, 'Neon').label, 'Phân tích sâu hơn');
  assert.equal(S.matchModelOption(items, 'hydrogen').id, 'Hydrogen');
});

test('real Gemini menu: finds the thinking trigger and the nested submenu levels (not mixed into the model list)', () => {
  const doc = realDoc();
  assert.ok(S.findThinkingTrigger(doc));
  const levels = S.findThinkingMenuItems(doc);
  assert.deepEqual(levels.map(l => l.label), ['Thấp', 'Trung bình', 'Cao']);
  assert.equal(levels.find(l => l.selected).label, 'Cao');
  assert.equal(levels[0].description, 'Nhanh và hiệu quả');
  assert.equal(S.matchThinkingOption(levels, 'medium').label, 'Trung bình');
  assert.equal(S.matchThinkingOption(levels, 'thap').label, 'Thấp');
  assert.equal(S.matchThinkingOption(levels, 'HIGH').label, 'Cao');
  assert.equal(S.matchThinkingOption(levels, 'siêu cao'), null);
  // Menu con đóng → không còn cấp độ nào, danh sách model vẫn nguyên.
  remove(doc.querySelector('.submenu-container'));
  assert.equal(S.findThinkingMenuItems(doc).length, 0);
  assert.equal(S.findModelMenuItems(doc).length, 4);
});

test('shortModelName strips the version prefix of the sublabel only when present', () => {
  assert.equal(S.shortModelName('4 Carbon', 'Lập trình'), 'Carbon');
  assert.equal(S.shortModelName('4.5 Neon', 'x'), 'Neon');
  assert.equal(S.shortModelName('Thích ứng với nhu cầu của bạn', 'Tự động'), 'Tự động');
});

test('a visible thinking submenu cannot become the model list while the model rows are hidden', () => {
  const doc = realDoc();
  const root = doc.querySelector('[data-test-id="gem-mode-menu"]');
  for (const item of S.findModelMenuItems(doc)) item.el._hidden = true;
  assert.deepEqual(S.findModelMenuItems(doc), []);
  root._hidden = true;
  assert.deepEqual(S.findModelMenuItems(doc), []);
});

test('a tools menu beside the mode picker cannot supply thinking options', () => {
  const tools = require('./fixtures/gemini-tools-menu-2026-12.json');
  const doc = documentFrom(fx.button, tools.menu, fx.menu);
  assert.deepEqual(S.findThinkingMenuItems(doc).map(item => item.label), ['Thấp', 'Trung bình', 'Cao']);
  remove(doc.querySelector('.submenu-container'));
  assert.deepEqual(S.findThinkingMenuItems(doc), []);
  assert.deepEqual(S.findModelMenuItems(documentFrom(fx.button, tools.menu)), []);
  // Even with open toolsSubmenu / uploadSubmenu overlays, none of them can supply thinking levels.
  const docWithSubs = documentFrom(fx.button, tools.menu, tools.toolsSubmenu, tools.uploadSubmenu, fx.menu);
  remove(docWithSubs.querySelector('.submenu-container'));
  assert.deepEqual(S.findThinkingMenuItems(docWithSubs), []);
});

test('thinking submenu in a separate CDK overlay (with or without aria-controls wrapper) is discovered cleanly', () => {
  const tools = require('./fixtures/gemini-tools-menu-2026-12.json');
  const separateOverlay = ['div', { class: 'cdk-overlay-pane', id: 'cdk-overlay-7' },
    ['div', { class: 'container' },
      ['gem-menu', { role: 'menu', class: 'gem-menu submenu-gem-menu' },
        ['gem-menu-item', { role: 'menuitemradio', 'aria-checked': 'false' }, ['gem-menu-item-content', {}, ['span', { class: 'label' }, 'Thấp'], ['div', { class: 'sublabel' }, 'Nhanh']]],
        ['gem-menu-item', { role: 'menuitemradio', 'aria-checked': 'true' }, ['gem-menu-item-content', {}, ['span', { class: 'label' }, 'Cao'], ['div', { class: 'sublabel' }, 'Kỹ lưỡng']]]
      ]
    ]
  ];
  // Case 1: separate CDK overlay WITHOUT aria-controls, even with tools menu also present.
  const docNoAria = documentFrom(fx.button, tools.menu, fx.menu, separateOverlay);
  remove(docNoAria.querySelector('.submenu-container'));
  const trigger = S.findThinkingTrigger(docNoAria);
  trigger.setAttribute('aria-haspopup', 'menu');
  assert.deepEqual(S.findThinkingMenuItems(docNoAria).map(i => i.label), ['Thấp', 'Cao']);

  // Case 2: aria-controls pointing to a wrapper <div> around <gem-menu> (not the <gem-menu> itself).
  const docWrapped = documentFrom(fx.button, fx.menu, separateOverlay);
  remove(docWrapped.querySelector('.submenu-container'));
  S.findThinkingTrigger(docWrapped).setAttribute('aria-controls', 'cdk-overlay-7');
  assert.deepEqual(S.findThinkingMenuItems(docWrapped).map(i => [i.label, i.selected]), [['Thấp', false], ['Cao', true]]);
});

test('thinking discovery handles inline radiogroup, drill-down menu, aria-label fallback, and model named Thinking', () => {
  // 1. Inline radiogroup inside mode menu (no submenu trigger).
  const inlineMenu = ['div', { 'data-test-id': 'bard-mode-desktop-gem-menu' },
    ['div', { class: 'container' },
      ['gem-menu', { role: 'menu' },
        ['gem-menu-item', { role: 'menuitemradio', 'aria-checked': 'true', 'data-test-id': 'bard-mode-option-1' }, ['span', { class: 'label' }, 'Thinking'], ['div', { class: 'sublabel' }, '4 Neon']],
        ['div', { role: 'radiogroup', 'aria-label': 'Cấp độ tư duy' },
          ['button', { role: 'radio', 'aria-checked': 'false' }, 'Thấp'],
          ['button', { role: 'radio', 'aria-checked': 'true' }, 'Trung bình'],
          ['button', { role: 'radio', 'aria-checked': 'false' }, 'Cao']
        ]
      ]
    ]
  ];
  const docInline = documentFrom(fx.button, inlineMenu);
  assert.deepEqual(S.findModelMenuItems(docInline).map(m => m.id), ['Neon'], 'menuitemradio named Thinking stays in model list');
  assert.deepEqual(S.findThinkingMenuItems(docInline).map(l => [l.label, l.selected]), [['Thấp', false], ['Trung bình', true], ['Cao', false]]);

  // 2. Drill-down menu (allowStandalone: true) after clicking trigger replaced root menu items.
  const drillDoc = documentFrom(fx.button, ['div', { 'data-test-id': 'bard-mode-desktop-gem-menu' },
    ['gem-menu', { role: 'menu', 'data-test-id': 'gem-mode-menu' },
      ['gem-menu-item', { role: 'menuitemradio', 'aria-checked': 'false' }, ['span', { class: 'label' }, 'Thấp']],
      ['gem-menu-item', { role: 'menuitemradio', 'aria-checked': 'true' }, ['span', { class: 'label' }, 'Trung bình']],
      ['gem-menu-item', { role: 'menuitemradio', 'aria-checked': 'false' }, ['span', { class: 'label' }, 'Cao']]
    ]
  ]);
  assert.deepEqual(S.findThinkingMenuItems(drillDoc, { allowStandalone: true }).map(l => l.label), ['Thấp', 'Trung bình', 'Cao']);

  // 3. readCurrentModel extracts thinking suffix from aria-label if .picker-secondary-text is absent.
  const noSecondary = documentFrom(['button', { 'aria-label': 'Mở công cụ chọn chế độ, hiện tại là Carbon Trung bình', 'data-test-id': 'bard-mode-menu-button' },
    ['span', { class: 'picker-primary-text' }, 'Carbon']
  ]);
  assert.deepEqual([S.readCurrentModel(noSecondary).label, S.readCurrentModel(noSecondary).thinking], ['Carbon', 'Trung bình']);
});

// ---------- Bridge ----------
function connected() {
  const b = new Bridge({ port: 0 });
  b.lastSeen = Date.now();
  return b;
}

test('bridge: passive report stores model + thinking, and Studio follows a manual change on the web', () => {
  const b = connected();
  b.notePassiveModel('Carbon', 'Cao');
  assert.equal(b.modelState().thinkingCurrent, 'Cao');
  b.requestThinking('Cao');                 // đã khớp → không có lệnh
  assert.equal(b.model.pendingAction, null);
  b.notePassiveModel('Carbon', 'Thấp');     // người dùng tự đổi trên web
  assert.equal(b.modelState().thinkingDesired, 'Thấp', 'Studio follows the web');
  assert.equal(b.model.pendingAction, null);
});

test('bridge: choosing a thinking level in Studio queues a "thinking" action for the extension and the job carries it', () => {
  const b = connected();
  b.notePassiveModel('Carbon', 'Cao');
  b.requestThinking('Trung bình');
  assert.deepEqual([b.model.pendingAction.type, b.model.pendingAction.target], ['thinking', 'Trung bình']);
  const next = b.takeNext();
  assert.equal(next.modelAction.type, 'thinking');
  b.applyModelReport({ actionId: next.modelAction.id, ok: true, current: 'Carbon', thinking: 'Trung bình', thinkingLevels: [{ label: 'Thấp' }, { label: 'Trung bình' }, { label: 'Cao' }] });
  const st = b.modelState();
  assert.equal(st.thinkingCurrent, 'Trung bình');
  assert.deepEqual(st.thinkingLevels.map(l => [l.label, l.selected]), [['Thấp', false], ['Trung bình', true], ['Cao', false]]);
  b.enqueue('q', 'p', []);
  assert.equal(b.takeNext().job.thinking, 'Trung bình');
});

test('bridge: switching model first, then the desired thinking level is applied after the switch completes', () => {
  const b = connected();
  b.notePassiveModel('Carbon', 'Cao');
  b.requestModelSwitch('Neon');
  b.requestThinking('Thấp');                // đang chờ đổi model → chưa ghi đè lệnh switch
  assert.equal(b.model.pendingAction.type, 'switch');
  const sw = b.takeNext().modelAction;
  b.applyModelReport({ actionId: sw.id, ok: true, current: 'Neon', thinking: 'Cao', available: [{ id: 'Neon', label: 'Phân tích sâu hơn' }, { id: 'Carbon', label: 'Lập trình' }], thinkingLevels: [{ label: 'Thấp' }, { label: 'Cao' }] });
  assert.equal(b.modelState().desired, 'Neon');
  assert.equal(b.modelState().available.find(m => m.selected).id, 'Neon', 'selection matches by id');
  assert.deepEqual([b.model.pendingAction.type, b.model.pendingAction.target], ['thinking', 'Thấp']);
});

test('bridge: a model without the requested level fails once and stops forcing it (no retry loop)', () => {
  const b = connected();
  b.notePassiveModel('Hydrogen', 'Cao');
  b.requestThinking('Thấp');
  const a = b.takeNext().modelAction;
  b.applyModelReport({ actionId: a.id, ok: false, current: 'Hydrogen', thinking: '', error: 'Model đang chọn trên Gemini Web không có "Cấp độ tư duy".' });
  const st = b.modelState();
  assert.equal(st.syncStatus, 'error');
  assert.equal(st.thinkingDesired, '');
  assert.equal(b.model.pendingAction, null);
  // Danh sách cấp độ đã biết mà không có mức yêu cầu → không xếp lệnh vô ích.
  b.model.thinkingCurrent = 'Cao';
  b.model.thinkingLevels = [{ label: 'Cao', description: '', selected: true }];
  b.requestThinking('Thấp');
  b.applyModelReport({ ok: true, current: 'Hydrogen', thinking: 'Cao' });
  assert.equal(b.model.pendingAction, null);
});

test('bridge: thinking text is sanitized (control chars, e-mails, length) and "auto" follows the web', () => {
  const b = connected();
  b.applyModelReport({ ok: true, current: 'Carbon', thinking: 'Ca\u0000o', thinkingLevels: [{ label: 'x@y.com' }, { label: 'Cao', description: 'd'.repeat(500) }, { label: 'Cao' }] });
  const st = b.modelState();
  assert.equal(st.thinkingCurrent, 'Ca o');
  assert.deepEqual(st.thinkingLevels.map(l => l.label), ['Cao']);
  assert.ok(st.thinkingLevels[0].description.length <= 120);
  b.requestThinking('Thấp');
  b.requestThinking('auto');
  assert.equal(b.modelState().thinkingDesired, '');
  assert.ok(!b.model.pendingAction || b.model.pendingAction.type !== 'thinking');
});

test('bridge: preserves thinkingLevels on transient failure, clears stale levels on model change, and syncs offline choice on reconnect', async () => {
  const b = connected();
  b.applyModelReport({
    ok: true,
    current: 'Carbon',
    thinking: 'Cao',
    thinkingLevels: [{ label: 'Thấp' }, { label: 'Trung bình' }, { label: 'Cao', selected: true }]
  });
  // Transient error while pill still reports 'Cao' must NOT wipe thinkingLevels.
  b.applyModelReport({ ok: false, current: 'Carbon', thinking: 'Cao', thinkingLevels: [], error: 'Tạm thời chưa mở được menu con.' });
  assert.deepEqual(b.modelState().thinkingLevels.map(l => l.label), ['Thấp', 'Trung bình', 'Cao']);

  // Switching passively to another model (e.g. Tự động with no thinking) clears stale levels.
  b.notePassiveModel('Tự động', '');
  assert.deepEqual(b.modelState().thinkingLevels, []);

  // maybeQueueThinking works when thinkingLevels are known even if thinkingCurrent is empty.
  b.model.thinkingCurrent = '';
  b.model.thinkingLevels = [{ label: 'Thấp', description: '', selected: false }, { label: 'Cao', description: '', selected: true }];
  b.model.thinkingDesired = 'Thấp';
  assert.equal(b.maybeQueueThinking(), true);
  assert.deepEqual([b.model.pendingAction.type, b.model.pendingAction.target], ['thinking', 'Thấp']);

  // Offline thinking preference syncs when the extension reconnects via /v1/next.
  const srv = new Bridge({ port: 0, connectGraceMs: 50 });
  await srv.start();
  try {
    srv.notePassiveModel('Carbon', 'Cao');
    srv.lastSeen = 0; // simulate disconnected
    srv.requestThinking('Thấp');
    assert.equal(srv.model.pendingAction, null);
    const { url, token } = srv.info();
    const res = await fetch(`${url}/v1/next?currentModel=Carbon&currentThinking=Cao`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    assert.equal(data.modelAction?.type, 'thinking');
    assert.equal(data.modelAction?.target, 'Thấp');
  } finally {
    await srv.stop();
  }
});

// Giao diện Gemini 2026-12-10 (ảnh chụp thật tests/fixtures/gemini-mode-menu-2026-12-10.json):
// nút ghi "Gemini" + tên model, cấp độ tư duy là mục mở rộng tại chỗ trong menu.
const fx10 = require('./fixtures/gemini-mode-menu-2026-12-10.json');

test('Gemini 2026-12-10 pill: "Gemini" is the brand, the model is the second line, thinking is not shown', () => {
  const cur = S.readCurrentModel(documentFrom(fx10.button));
  assert.deepEqual([cur.label, cur.thinking, cur.thinkingShown], ['Carbon', '', false]);
  // Không có dòng phụ: lấy tên model từ aria-label và bỏ chữ "Gemini".
  const ariaOnly = documentFrom(['button', { 'aria-label': 'Mở công cụ chọn chế độ, hiện tại là Gemini Neon' },
    ['span', { class: 'picker-primary-text' }, 'Gemini']]);
  assert.equal(S.readCurrentModel(ariaOnly).label, 'Neon');
  // Nếu Gemini in cả cấp độ sau tên model thì tách ra.
  const withLevel = documentFrom(['button', { 'aria-label': 'Mở công cụ chọn chế độ, hiện tại là Gemini Carbon Trung bình' },
    ['span', { class: 'picker-primary-text' }, 'Gemini'], ['span', { class: 'picker-secondary-text' }, 'Carbon Trung bình']]);
  assert.deepEqual([S.readCurrentModel(withLevel).label, S.readCurrentModel(withLevel).thinking, S.readCurrentModel(withLevel).thinkingShown], ['Carbon', 'Trung bình', true]);
  // Giao diện 2026-12-09 vẫn đọc như cũ.
  assert.deepEqual([S.readCurrentModel(realDoc()).label, S.readCurrentModel(realDoc()).thinking], ['Carbon', 'Cao']);
});

test('Gemini 2026-12-10 menu: models stay clean and the inline "Cấp độ tư duy" levels are found inside the item', () => {
  const doc = documentFrom(fx10.button, fx10.menu);
  const items = S.findModelMenuItems(doc);
  assert.deepEqual(items.map(i => i.id), ['Tự động', 'Hydrogen', 'Neon', 'Carbon']);
  assert.equal(items.find(i => i.selected).id, 'Carbon');
  assert.equal(S.matchModelOption(items, S.readCurrentModel(doc).label).id, 'Carbon', 'the pill name matches a menu id');
  assert.equal(S.matchModelOption(items, 'Neon').label, 'Phân tích sâu hơn');
  const trigger = S.findThinkingTrigger(doc);
  assert.ok(trigger && trigger.getAttribute('aria-expanded') === 'true');
  const levels = S.findThinkingMenuItems(doc);
  assert.deepEqual(levels.map(l => l.label), ['Thấp', 'Trung bình', 'Cao']);
  assert.equal(levels.find(l => l.selected).label, 'Thấp');
  assert.equal(levels[2].description, 'Cực kỳ kỹ lưỡng');
  // Thu gọn mục → không còn cấp độ, danh sách model không đổi.
  remove(doc.querySelector('.expand-content'));
  assert.deepEqual(S.findThinkingMenuItems(doc, { allowStandalone: true }), []);
  assert.equal(S.findModelMenuItems(doc).length, 4);
});

test('bridge: a poll/passive report without thinking keeps the known level for the same model and clears it on a model change', () => {
  const b = connected();
  b.notePassiveModel('Carbon', undefined);
  b.applyModelReport({ ok: true, current: 'Carbon', thinking: 'Thấp', thinkingLevels: [{ label: 'Thấp' }, { label: 'Trung bình' }, { label: 'Cao' }] });
  b.requestThinking('Thấp');
  b.notePassiveModel('Carbon', undefined);
  assert.equal(b.modelState().thinkingCurrent, 'Thấp', 'unknown thinking on the pill does not wipe the level read from the menu');
  assert.equal(b.modelState().thinkingDesired, 'Thấp');
  assert.equal(b.model.pendingAction, null);
  b.notePassiveModel('Neon', undefined);
  assert.equal(b.modelState().thinkingCurrent, '', 'another model: the old level no longer applies');
});
