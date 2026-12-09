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
