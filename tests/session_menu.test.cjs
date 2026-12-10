'use strict';
// Menu "⋯" của từng phiên ở thanh trái: chỉ gồm thao tác Amee làm được, nhãn tiếng Việt có bản dịch tiếng Anh.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loadTs(rel) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', rel), 'utf8');
  const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', 'require', out)(module, module.exports, () => ({}));
  return module.exports;
}
const M = loadTs('utils/sessionMenu.ts');
const ctx = (over = {}) => ({ pinned: false, busy: false, hasMessages: true, hasWorkspace: true, moveTargets: 2, ...over });

test('chat menu: the feasible items in order, with Vietnamese labels and shortcuts', () => {
  const items = M.chatMenuItems(ctx());
  assert.deepEqual(items.map(i => i.id), ['pin', 'rename', 'fork', 'move', 'cli', 'archive', 'delete']);
  assert.deepEqual(items.map(i => i.label), ['Ghim', 'Đổi tên', 'Nhân bản', 'Chuyển sang dự án', 'Tiếp tục bằng CLI', 'Lưu trữ', 'Xoá']);
  assert.deepEqual(items.filter(i => i.shortcut).map(i => [i.id, i.shortcut]), [['pin', 'P'], ['rename', 'R'], ['fork', 'F'], ['archive', 'A'], ['delete', 'Backspace']]);
  assert.ok(items.find(i => i.id === 'delete').danger);
  assert.ok(items.find(i => i.id === 'move').submenu);
  assert.ok(items.every(i => !i.disabled));
  assert.equal(M.chatMenuItems(ctx({ pinned: true }))[0].label, 'Bỏ ghim');
});

test('chat menu: unsafe actions are disabled while Gemini is still answering, or when there is nothing to act on', () => {
  const busy = M.chatMenuItems(ctx({ busy: true }));
  const off = id => busy.find(i => i.id === id).disabled;
  assert.equal(off('fork'), true);
  assert.equal(off('move'), true);
  assert.equal(off('archive'), true);
  assert.equal(off('delete'), true);
  assert.equal(off('pin'), undefined);
  assert.equal(off('rename'), undefined);
  const empty = M.chatMenuItems(ctx({ hasMessages: false, hasWorkspace: false, moveTargets: 0 }));
  assert.equal(empty.find(i => i.id === 'fork').disabled, true);
  assert.equal(empty.find(i => i.id === 'cli').disabled, true);
  assert.equal(empty.find(i => i.id === 'move').disabled, true);
  assert.match(empty.find(i => i.id === 'move').hint, /dự án/);
});

test('agent and CLI menus: the main agent session cannot be closed; a lone CLI session has no menu', () => {
  assert.deepEqual(M.agentMenuItems({ isMain: true, hasGoal: true, busy: false }).map(i => i.id), ['cli']);
  const s2 = M.agentMenuItems({ isMain: false, hasGoal: false, busy: true });
  assert.deepEqual(s2.map(i => i.id), ['cli', 'close']);
  assert.equal(s2[0].disabled, true);
  assert.equal(s2[1].danger, true);
  assert.deepEqual(M.cliMenuItems({ closable: false }), []);
  assert.deepEqual(M.cliMenuItems({ closable: true }).map(i => [i.id, i.label]), [['close', 'Đóng phiên']]);
});

test('project history rows (Agent/CLI) only offer open and reveal: no rename/delete the store cannot honour', () => {
  const items = M.workMenuItems();
  assert.deepEqual(items.map(i => [i.id, i.label]), [['open', 'Mở phiên'], ['reveal', 'Hiện thư mục dự án']]);
  assert.equal(M.actionForKey(items, 'o'), 'open');
});

test('project sidebar rows get the same menu button and inline rename slot', () => {
  const panel = fs.readFileSync(path.join(__dirname, '../src/components/ProjectsPanel.tsx'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '../src/App.tsx'), 'utf8');
  assert.match(panel, /className=\{'project-session-menu'/);
  assert.match(panel, /renameField\?\.\(row\.id\)/);
  assert.match(app, /onRowMenu=\{openProjectRowMenu\}/);
  assert.equal((app.match(/\{renderSessionMenu\(\)\}/g) || []).length, 2, 'menu renders in both the Sessions and the Projects tab');
  // "Hiển thị thêm" keeps its own class: the menu button must not reuse it.
  assert.doesNotMatch(panel, /className=\{'project-session-more' \+/);
});

test('actionForKey maps menu shortcuts and ignores disabled items', () => {
  const items = M.chatMenuItems(ctx());
  assert.equal(M.actionForKey(items, 'p'), 'pin');
  assert.equal(M.actionForKey(items, 'R'), 'rename');
  assert.equal(M.actionForKey(items, 'Backspace'), 'delete');
  assert.equal(M.actionForKey(items, 'Delete'), 'delete');
  assert.equal(M.actionForKey(items, 'x'), null);
  assert.equal(M.actionForKey(M.chatMenuItems(ctx({ busy: true })), 'Backspace'), null);
});

test('forkChatSession makes an independent copy: new id, unpinned, no job ids or built prompts', () => {
  const original = {
    id: 'sess_1', title: 'Sửa lỗi model', createdAt: 1, updatedAt: 2, workspaceRoot: 'C:/p', pinned: true, archived: false,
    messages: [
      { id: 'm1', role: 'user', text: 'hỏi', preparedPrompt: 'PROMPT', included: ['a.ts'] },
      { id: 'm2', role: 'assistant', text: 'đáp', jobId: '7', status: 'final' }
    ]
  };
  const copy = M.forkChatSession(original, 'sess_2', 100, ' (bản sao)');
  assert.equal(copy.id, 'sess_2');
  assert.equal(copy.title, 'Sửa lỗi model (bản sao)');
  assert.deepEqual([copy.createdAt, copy.updatedAt, copy.pinned, copy.archived, copy.workspaceRoot], [100, 100, false, false, 'C:/p']);
  assert.equal(copy.messages[0].preparedPrompt, undefined);
  assert.deepEqual(copy.messages[0].included, ['a.ts']);
  assert.equal(copy.messages[1].jobId, undefined);
  assert.equal(copy.messages[1].text, 'đáp');
  // Bản gốc không bị đổi.
  assert.equal(original.messages[1].jobId, '7');
  assert.equal(original.pinned, true);
  assert.notEqual(copy.messages, original.messages);
});

test('chatHandoffText fences the newest messages as reference data and stays within the size limit', () => {
  const big = 'x'.repeat(5000);
  const session = { id: 's', title: 't', createdAt: 0, updatedAt: 0, messages: [
    { id: '1', role: 'user', text: 'câu cũ nhất' },
    { id: '2', role: 'assistant', text: big },
    { id: '3', role: 'system', text: 'bỏ qua' },
    { id: '4', role: 'user', text: 'dùng ```code``` nhé' },
    { id: '5', role: 'assistant', text: '' }
  ] };
  const out = M.chatHandoffText(session);
  assert.match(out, /dữ liệu tham khảo/);
  assert.match(out, /^~~~~text$/m, 'switches the fence when the chat already contains ```');
  assert.match(out, /Người dùng:\ncâu cũ nhất/);
  assert.match(out, /…\[đã cắt bớt\]/);
  assert.doesNotMatch(out, /bỏ qua/);
  const small = M.chatHandoffText(session, 4060);
  assert.match(small, /\[bỏ 1 tin nhắn cũ hơn\]/);
  assert.doesNotMatch(small, /câu cũ nhất/);
  assert.match(small, /dùng ```code``` nhé/);
});

test('agentHandoffText carries the goal, pinned requirements, plan split and touched files', () => {
  const out = M.agentHandoffText({
    goal: 'Thêm menu phiên', requirements: 'Tiếng Việt',
    plan: { items: [{ text: 'Đọc code', status: 'done' }, { text: 'Viết test', status: 'todo' }] },
    steps: [
      { id: '1', at: 0, type: 'tool', tool: 'edit_file', status: 'done', label: 'src/App.tsx' },
      { id: '2', at: 0, type: 'tool', tool: 'edit_file', status: 'done', label: 'src/App.tsx' },
      { id: '3', at: 0, type: 'tool', tool: 'read_file', status: 'done', label: 'x.ts' }
    ]
  });
  assert.match(out, /Thêm menu phiên/);
  assert.match(out, /Tiếng Việt/);
  assert.match(out, /- \[x\] Đọc code/);
  assert.match(out, /- \[ \] Viết test/);
  assert.match(out, /File đã đụng tới trong phiên này: src\/App\.tsx\n/);
  assert.doesNotMatch(out, /x\.ts/);
});

test('every menu label and hint has an English translation', () => {
  const en = fs.readFileSync(path.join(__dirname, '../src/i18n.en.ts'), 'utf8');
  const all = [
    ...M.chatMenuItems(ctx()), ...M.chatMenuItems(ctx({ pinned: true, busy: true, hasMessages: false, hasWorkspace: false, moveTargets: 0 })),
    ...M.chatMenuItems(ctx({ busy: false, hasMessages: false })),
    ...M.agentMenuItems({ isMain: false, hasGoal: true, busy: false }), ...M.agentMenuItems({ isMain: false, hasGoal: false, busy: true }),
    ...M.agentMenuItems({ isMain: false, hasGoal: false, busy: false }), ...M.cliMenuItems({ closable: true }), ...M.workMenuItems()
  ];
  for (const s of new Set(all.flatMap(i => [i.label, i.hint]).filter(Boolean))) {
    assert.ok(en.includes(JSON.stringify(s) + ':'), `missing English for: ${s}`);
  }
});
