'use strict';
// Hộp thông báo trong app: lưu bền ngoài project, chống trùng, đọc/xoá, dữ liệu trên đĩa không tin cậy; Notifier ghi vào đó.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Inbox, MAX_ITEMS } = require('../desktop/inbox.cjs');
const { Notifier } = require('../desktop/notify.cjs');

const tempDirs = [];
after(() => { for (const d of tempDirs) fs.rmSync(d, { recursive: true, force: true }); });
const tmpFile = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-inbox-')); tempDirs.push(d); return path.join(d, 'notifications.json'); };

test('add, dedupe by key, mark read, remove, clear — and it all survives a restart', () => {
  const file = tmpFile();
  let now = 1_000_000;
  const changes = [];
  const box = new Inbox(file, { now: () => now, onChange: s => changes.push(s.unread) });
  const a = box.add({ title: 'Có bản mới 0.6.0', body: 'Đang tải', kind: 'update', key: 'update:available:0.6.0', version: '0.6.0' });
  assert.ok(a && a.id);
  assert.equal(box.add({ title: 'trùng', kind: 'update', key: 'update:available:0.6.0' }), null, 'same key within 10 minutes');
  now += 11 * 60 * 1000;
  now += 1;
  const b = box.add({ title: 'Agent đã xong', kind: 'agent', key: 'agentd:1' });
  assert.deepEqual(box.snapshot().items.map(i => i.title), ['Agent đã xong', 'Có bản mới 0.6.0'], 'newest first');
  assert.equal(box.snapshot().unread, 2);
  box.markRead(a.id);
  assert.equal(box.snapshot().unread, 1);
  const reopened = new Inbox(file);
  assert.deepEqual(reopened.snapshot().items.map(i => [i.title, i.read]), [['Agent đã xong', false], ['Có bản mới 0.6.0', true]]);
  reopened.markRead();
  assert.equal(reopened.snapshot().unread, 0);
  reopened.remove(b.id);
  assert.deepEqual(reopened.snapshot().items.map(i => i.id), [a.id]);
  reopened.clear();
  assert.deepEqual(new Inbox(file).snapshot(), { items: [], unread: 0 });
  assert.deepEqual(changes, [1, 2, 1]);
});

test('keeps only the newest items and cleans hostile data from disk', () => {
  const file = tmpFile();
  const box = new Inbox(file);
  for (let i = 0; i < MAX_ITEMS + 15; i++) box.add({ title: `t${i}` });
  assert.equal(box.snapshot().items.length, MAX_ITEMS);
  assert.equal(box.snapshot().items[0].title, `t${MAX_ITEMS + 14}`);
  fs.writeFileSync(file, JSON.stringify([
    { id: 'ok_1', at: 5, title: 'Bình thường\u0007', body: 'x'.repeat(500), kind: 'virus', action: 'run', version: '1.0.0; rm -rf', read: 'yes' },
    { id: '../evil', at: 6, title: 'id lạ' },
    { id: 'no_title', at: 7, title: '' },
    'rác'
  ]));
  const items = new Inbox(file).snapshot().items;
  assert.equal(items.length, 1);
  assert.deepEqual({ ...items[0], body: items[0].body.length }, { id: 'ok_1', at: 5, title: 'Bình thường', body: 240, kind: 'info', key: '', action: '', version: '', read: false });
  fs.writeFileSync(file, '{not json');
  assert.deepEqual(new Inbox(file).snapshot().items, []);
});

test('retireUpdateActions drops stale install buttons but keeps the current one', () => {
  const box = new Inbox(tmpFile());
  box.add({ title: 'a', kind: 'update', action: 'install', version: '0.6.0', key: 'a' });
  box.add({ title: 'b', kind: 'update', action: 'install', version: '0.7.0', key: 'b' });
  box.retireUpdateActions('0.7.0');
  assert.deepEqual(box.snapshot().items.map(i => [i.version, i.action]), [['0.7.0', 'install'], ['0.6.0', '']]);
  box.retireUpdateActions();
  assert.ok(box.snapshot().items.every(i => !i.action));
});

test('Notifier records into the inbox even while the window is focused; successful chat answers are not recorded', () => {
  const recorded = [];
  const shown = [];
  class FakeNotification { constructor(o) { this.o = o; } static isSupported() { return true; } on() {} show() { shown.push(this.o.title); } }
  let focused = true;
  const n = new Notifier({ Notification: FakeNotification, getWindow: () => ({ isFocused: () => focused, isDestroyed: () => false, flashFrame() {} }), record: r => recorded.push(r) });
  n.agentAttention({ kind: 'done', id: 'r1:3', text: 'Thêm menu' }, '');
  n.agentAttention({ kind: 'cli-error', id: 'cli:s1:9' }, 'Codex');
  n.chatDone({ id: '7', status: 'final' }, 'hỏi gì đó');
  n.chatDone({ id: '8', status: 'error', answer: 'Gemini lỗi' }, 'hỏi');
  assert.deepEqual(recorded.map(r => [r.kind, r.title]), [['agent', 'Agent đã xong'], ['cli', 'Phiên CLI gặp lỗi (Codex)'], ['chat', 'Gemini không trả lời được']]);
  assert.deepEqual(shown, [], 'focused window ⇒ no system popup, but the history keeps them');
  focused = false;
  n.update({ type: 'ready', version: '0.6.0' });
  assert.deepEqual(recorded.at(-1), { title: 'Amee 0.6.0 đã sẵn sàng', body: 'Đã tải xong. Hãy lưu công việc trước khi khởi động lại Amee.', kind: 'update', key: 'update:ready:0.6.0', action: 'install', version: '0.6.0' });
  assert.deepEqual(shown, ['Amee 0.6.0 đã sẵn sàng']);
  n.update({ type: 'available', version: '0.6.0', installable: false });
  assert.equal(recorded.at(-1).action, 'release');
  assert.equal(n.update({ type: 'weird' }), false);
});

test('Windows shows a single illustrated update toast and opens the exact release without installing', () => {
  const shown = [], recorded = [], opened = [];
  const artDir = path.resolve(__dirname, '../build/notices');
  class Toast extends require('node:events').EventEmitter {
    constructor(opts) { super(); this.opts = opts; }
    show() { shown.push(this); }
  }
  const win = { isMinimized: () => true, restore() { this.restored = true; }, show() {}, focus() {} };
  const notifier = new Notifier({ Notification: Toast, artDir, getWindow: () => win,
    record: item => recorded.push(item), onOpenUpdate: key => opened.push(key) });
  notifier.update({ type: 'available', installable: true, version: '2.0.0' });
  assert.equal(shown.length, 0);
  notifier.update({ type: 'ready', version: '2.0.0' });
  assert.equal(shown.length, 1);
  assert.equal(recorded.length, 1);
  const { toastXml } = shown[0].opts;
  assert.match(toastXml, /placement="hero" src="file:\/\/\/.*flight\.png"/);
  assert.match(toastXml, /Xem bản cập nhật/);
  assert.ok(fs.existsSync(path.join(artDir, 'flight.png')));
  shown[0].emit('click');
  assert.equal(win.restored, true);
  assert.deepEqual(opened, ['update:ready:2.0.0']);
  notifier.agentAttention({ kind: 'question', id: 'q', text: '<action/> & "hi"\ud800' });
  assert.match(shown[1].opts.toastXml, /&lt;action\/&gt; &amp; &quot;hi&quot;\ufffd/);
  assert.match(shown[1].opts.toastXml, /question\.png/);
  assert.doesNotMatch(shown[1].opts.toastXml, /<action/);
  shown[1].emit('failed');
  assert.equal(shown[2].opts.toastXml, undefined);
  assert.equal(shown[2].opts.title, shown[1].opts.title);
  assert.equal(recorded.length, 2, 'fallback does not duplicate inbox entries');
});

test('Windows uses the installer identity and packages toast artwork outside app.asar', () => {
  const { build } = require('../package.json');
  const main = fs.readFileSync(path.join(__dirname, '../desktop/main.cjs'), 'utf8');
  assert.ok(main.includes("app.setAppUserModelId('" + build.appId + "')"));
  assert.ok(build.extraResources.some(r => r.from === 'build/notices' && r.to === 'notices'));
});

test('an update keeps its own release notes and publication time after relaunch', () => {
  const file = tmpFile();
  const box = new Inbox(file);
  const notifier = new Notifier({ record: item => box.add(item) });
  const release = { notes: '## Mới\r\n- Tính năng A', publishedAt: '2026-12-10T07:00:00Z', url: 'https://example.org' };
  for (const type of ['available', 'ready', 'error']) notifier.update({ type, version: '1.0.0', release });
  box.add({ title: 'Older release', kind: 'update', version: '0.6.0' });
  const { items } = new Inbox(file).snapshot();
  const older = items.find(item => item.version === '0.6.0');
  assert.match(older.release.notes, /Graphite \+ Iris/);
  assert.equal(older.release.publishedAt, '2026-12-10T06:18:39.000Z');
  for (const item of items.filter(item => item.version === '1.0.0')) {
    assert.equal(item.release.notes, '## Mới\n- Tính năng A');
    assert.equal(item.release.publishedAt, '2026-12-10T07:00:00.000Z');
    assert.equal(item.release.url, 'https://github.com/doubleD1302/Gemini-Amee/releases/tag/v1.0.0');
  }
});

test('manual installs show notes once and upgrades enrich the old notification in place', () => {
  for (const upgrading of [false, true]) {
    const file = tmpFile();
    const box = new Inbox(file);
    if (upgrading) box.add({ kind: 'update', version: '0.9.0', title: 'Bản mới 0.9.0 đã sẵn sàng' });
    box.noteInstalled('0.9.0');
    assert.equal(box.items.length, 1);
    assert.match(box.items[0].release.notes, /Trung tâm thông báo/);
    box.fillPublicationTime('0.9.0', '2026-12-10T09:00:00Z');
    assert.equal(new Inbox(file).items[0].release.publishedAt, '2026-12-10T09:00:00.000Z');
    box.clear();
    const reopened = new Inbox(file);
    reopened.noteInstalled('0.9.0');
    assert.equal(reopened.items.length, 0);
  }
});
