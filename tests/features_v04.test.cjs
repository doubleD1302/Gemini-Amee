'use strict';
// Tính năng v0.4: ghim file bằng @path, thông báo hệ thống, tiện ích @mention của UI, định dạng thời gian trả lời.
const {test, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');
const {buildContext, pinnedPaths, clearScanCache} = require('../desktop/workspace.cjs');
const {Notifier, clip} = require('../desktop/notify.cjs');

const roots = [];
after(() => { for (const r of roots) fs.rmSync(r, {recursive: true, force: true}); });

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-v04-'));
  roots.push(dir);
  fs.mkdirSync(path.join(dir, 'src', 'deep', 'er'), {recursive: true});
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"demo"}');
  fs.writeFileSync(path.join(dir, 'src', 'app.ts'), 'export function loginUser() { return "ok"; }\n');
  fs.writeFileSync(path.join(dir, 'src', 'deep', 'er', 'unrelated.ts'), 'export const zzz = 1;\n');
  for (let i = 0; i < 6; i++) fs.writeFileSync(path.join(dir, 'src', `login${i}.ts`), `// loginUser helper ${i}\nexport const login${i} = 1;\n`);
  clearScanCache();
  return dir;
}

function loadTs(rel) {
  const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const out = ts.transpileModule(src, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  const mod = {exports: {}};
  const store = new Map();
  const localStorage = {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k)};
  new Function('module', 'exports', 'localStorage', 'console', out)(mod, mod.exports, localStorage, console);
  return mod.exports;
}

// ---------- Backend: @path ----------
test('pinnedPaths matches exact project paths only, ignores e-mails, accepts Windows slashes and trailing punctuation', () => {
  const files = [{path: 'src/app.ts', name: 'app.ts'}, {path: 'README.md', name: 'README.md'}];
  assert.deepEqual(pinnedPaths('xem @src/app.ts, rồi @readme.md.', files), ['src/app.ts', 'README.md']);
  assert.deepEqual(pinnedPaths('mail a@src/app.ts và @src\\app.ts', files), ['src/app.ts']);
  assert.deepEqual(pinnedPaths('@./README.md @README.md @nope.ts', files), ['README.md']);
});

test('a pinned file is always included first — even if unrelated to the question and even in a follow-up', () => {
  const dir = project();
  const first = buildContext(dir, 'Explain loginUser @src/deep/er/unrelated.ts', {maxFiles: 3, maxCharacters: 20000});
  assert.equal(first.included[0], 'src/deep/er/unrelated.ts');
  assert.deepEqual(first.pinned, ['src/deep/er/unrelated.ts']);
  const follow = buildContext(dir, 'and this? @src/deep/er/unrelated.ts', {isFollowUp: true});
  assert.ok(follow.included.includes('src/deep/er/unrelated.ts'), 'follow-ups normally skip low-score files, but not pinned ones');
  // Không ghim: file không liên quan không lọt vào câu hỏi nối tiếp.
  const plain = buildContext(dir, 'and this?', {isFollowUp: true});
  assert.ok(!plain.included.includes('src/deep/er/unrelated.ts'));
});

test('pinning more files than the limit raises the file limit up to the number pinned', () => {
  const dir = project();
  const q = 'so sánh @src/login0.ts @src/login1.ts @src/login2.ts @src/login3.ts @src/login4.ts';
  const r = buildContext(dir, q, {isFollowUp: true}); // giới hạn câu hỏi nối tiếp thường là 4
  for (let i = 0; i < 5; i++) assert.ok(r.included.includes(`src/login${i}.ts`));
  assert.deepEqual(r.included.slice(0, 5), ['src/login0.ts', 'src/login1.ts', 'src/login2.ts', 'src/login3.ts', 'src/login4.ts'], 'pinned order follows the question');
});

// ---------- Notifier ----------
function fakeEnv({focused = false} = {}) {
  const shown = [];
  class FakeNotification {
    static isSupported() { return true; }
    constructor(opts) { this.opts = opts; this.handlers = {}; }
    on(evt, fn) { this.handlers[evt] = fn; }
    show() { shown.push(this); }
  }
  const win = {focused, flashed: 0, shown: 0, focusedCalls: 0,
    isDestroyed: () => false, isFocused() { return this.focused; }, flashFrame() { this.flashed++; },
    isMinimized: () => false, restore() {}, show() { this.shown++; }, focus() { this.focusedCalls++; }};
  let t = 1000;
  const n = new Notifier({Notification: FakeNotification, getWindow: () => win, cooldownMs: 4000, now: () => t});
  return {n, shown, win, advance: ms => { t += ms; }};
}

test('notifications only appear while the window is unfocused; clicking focuses Studio', () => {
  const env = fakeEnv({focused: true});
  assert.equal(env.n.chatDone({id: '1', status: 'final'}, 'Hỏi gì đó'), false);
  env.win.focused = false;
  assert.equal(env.n.chatDone({id: '2', status: 'final'}, 'Giải thích kiến trúc'), true);
  assert.equal(env.shown.length, 1);
  assert.equal(env.shown[0].opts.title, 'Gemini đã trả lời');
  assert.match(env.shown[0].opts.body, /Giải thích kiến trúc/);
  assert.equal(env.win.flashed, 1);
  env.shown[0].handlers.click();
  assert.equal(env.win.focusedCalls, 1);
});

test('notifications are de-duplicated per key, sanitized and length-limited; unsupported platforms are a no-op', () => {
  const env = fakeEnv();
  assert.equal(env.n.agentAttention({kind: 'proposal', id: 'a1', path: 'src/x.ts'}, 'Phiên 2'), true);
  assert.equal(env.n.agentAttention({kind: 'proposal', id: 'a1', path: 'src/x.ts'}, 'Phiên 2'), false, 'same key within cooldown');
  env.advance(5000);
  assert.equal(env.n.agentAttention({kind: 'proposal', id: 'a1', path: 'src/x.ts'}), true);
  assert.match(env.shown[0].opts.title, /Phiên 2/);
  assert.equal(env.n.agentAttention({kind: 'question', id: 'q', text: 'dòng1\n\u0007dòng2 ' + 'x'.repeat(500)}), true);
  const body = env.shown.at(-1).opts.body;
  assert.ok(body.length <= 180 && !/[\x00-\x1f]/.test(body));
  assert.equal(clip('  a \n b  ', 10), 'a b');
  assert.equal(new Notifier({Notification: undefined, getWindow: () => null}).notify({title: 'x'}), false);
  env.n.enabled = false;
  assert.equal(env.n.notify({title: 'off', key: 'k'}), false);
});

test('chat errors notify with the error text; non-terminal statuses never notify', () => {
  const env = fakeEnv();
  assert.equal(env.n.chatDone({id: '9', status: 'streaming'}, 'q'), false);
  assert.equal(env.n.chatDone({id: '9', status: 'error', answer: 'Gemini không trả lời trong thời gian cho phép.'}, 'q'), true);
  assert.equal(env.shown[0].opts.title, 'Gemini không trả lời được');
});

// ---------- UI: src/utils/mentions.ts ----------
const M = loadTs('src/utils/mentions.ts');

test('findMentionAt detects the @query at the caret but not e-mails or finished words', () => {
  assert.deepEqual({...M.findMentionAt('xem @src/ap', 11)}, {start: 4, query: 'src/ap'});
  assert.deepEqual({...M.findMentionAt('@', 1)}, {start: 0, query: ''});
  assert.equal(M.findMentionAt('mail a@b.com', 12), null);
  assert.equal(M.findMentionAt('@src/app.ts xong', 16), null);
  assert.deepEqual({...M.findMentionAt('(@READ', 6)}, {start: 1, query: 'READ'});
});

test('rankMentionFiles prefers exact/name-prefix matches, supports fuzzy and Windows slashes', () => {
  const paths = ['src/app.ts', 'src/auth/login.ts', 'tests/login.test.ts', 'README.md', 'src/utils/applyPatch.ts'];
  assert.equal(M.rankMentionFiles(paths, 'login')[0], 'src/auth/login.ts');
  assert.equal(M.rankMentionFiles(paths, 'src\\auth\\login.ts')[0], 'src/auth/login.ts');
  assert.ok(M.rankMentionFiles(paths, 'sapts').includes('src/app.ts'), 'fuzzy subsequence');
  assert.deepEqual(M.rankMentionFiles(paths, 'zzzz'), []);
  assert.equal(M.rankMentionFiles(paths, '', 3).length, 3);
});

test('applyMention / extractMentions / removeMention round-trip like the backend parser', () => {
  const text = 'giải thích @lo hộ';
  const r = M.applyMention(text, {start: 11, query: 'lo'}, 14, 'src/auth/login.ts');
  assert.equal(r.text, 'giải thích @src/auth/login.ts hộ');
  assert.equal(r.text.slice(0, r.caret), 'giải thích @src/auth/login.ts ');
  const end = M.applyMention('@ap', {start: 0, query: 'ap'}, 3, 'src/app.ts');
  assert.equal(end.text, '@src/app.ts ');
  const paths = ['src/auth/login.ts', 'src/app.ts'];
  assert.deepEqual(M.extractMentions('a @src/app.ts, @SRC/AUTH/LOGIN.TS và x@src/app.ts', paths), ['src/app.ts', 'src/auth/login.ts']);
  const files = paths.map(p => ({path: p, name: p.split('/').pop()}));
  assert.deepEqual(M.extractMentions(r.text, paths), pinnedPaths(r.text, files), 'UI and backend agree');
  assert.equal(M.removeMention('xem @src/app.ts và @src/auth/login.ts.', 'src/app.ts'), 'xem và @src/auth/login.ts.');
  assert.equal(M.removeMention('dòng 1\n@src/app.ts\ndòng 3', 'src/app.ts'), 'dòng 1\ndòng 3');
});

// ---------- UI: thời gian trả lời ----------
test('formatDuration shows ms, seconds with a Vietnamese decimal comma, and minutes', () => {
  const H = loadTs('src/utils/historyStorage.ts');
  assert.equal(H.formatDuration(850), '850ms');
  assert.equal(H.formatDuration(8420), '8,4s');
  assert.equal(H.formatDuration(65_000), '1ph 05s');
  assert.equal(H.formatDuration(-1), '');
});

// ---------- Cài đặt: Agent tự ghi/tạo file ----------
test('autoApplyEdits defaults to ON, persists, rejects non-booleans, and a corrupt value falls back to the default', () => {
  const {SettingsStore, sanitize} = require('../desktop/settings.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-set-'));
  roots.push(dir);
  const file = path.join(dir, 'settings.json');
  const s = new SettingsStore(file);
  assert.equal(s.get().autoApplyEdits, true);
  s.set({autoApplyEdits: false});
  assert.equal(new SettingsStore(file).get().autoApplyEdits, false, 'persisted');
  assert.throws(() => s.set({autoApplyEdits: 'yes'}), /bật\/tắt/);
  assert.equal(sanitize({autoApplyEdits: 'true'}).autoApplyEdits, true, 'non-boolean on disk → default');
});

test('AgentRunner starts with the configured auto-edit default and keeps it after a project switch', () => {
  const {AgentRunner} = require('../desktop/agent.cjs');
  const {EventEmitter} = require('node:events');
  const bridge = Object.assign(new EventEmitter(), {cancel() {}, enqueue() { return {id: '1'}; }, getJob() { return null; }});
  const deps = {bridge, workspace: {}, tools: require('../desktop/tools.cjs'), checkpoints: null, getRoot: () => null};
  const on = new AgentRunner({...deps, defaultAutoEdits: true});
  assert.equal(on.policy.autoEdits, true);
  on.resetForWorkspaceChange();
  assert.equal(on.policy.autoEdits, true);
  on.setDefaultAutoEdits(false);
  assert.equal(on.policy.autoEdits, false);
  assert.equal(new AgentRunner(deps).policy.autoEdits, false, 'no setting passed → off (library default)');
});

test('folder suggestions and quoted pins round-trip, including Windows separators', () => {
  const paths = M.mentionChoices(['src/UI kit/button.ts', 'src/UI kit/menu.ts']);
  assert.equal(paths.filter(p => p === 'src/UI kit/').length, 1);
  const typed = 'xem @"src/UI k';
  const at = M.findMentionAt(typed, typed.length);
  const choice = M.rankMentionFiles(paths, at.query)[0];
  assert.equal(choice, 'src/UI kit/');
  const inserted = M.applyMention(typed, at, typed.length, choice).text;
  assert.equal(inserted, 'xem @"src/UI kit/" ');
  assert.deepEqual(M.extractMentions(inserted, paths), [choice]);
  assert.equal(M.removeMention('xem @src/ @"SRC\\UI KIT/" tiếp', choice), 'xem @src/ tiếp');
});

test('folder pins select indexed descendants under both budgets and keep explicit files first', () => {
  const root = project();
  fs.mkdirSync(path.join(root, 'src', 'UI kit'));
  fs.writeFileSync(path.join(root, 'src', 'UI kit', 'button.ts'), 'b'.repeat(4000));
  fs.writeFileSync(path.join(root, 'src', 'private.ts'), 'OMITTED_PRIVATE');
  fs.writeFileSync(path.join(root, '.gitignore'), 'src/private.ts\n');
  fs.mkdirSync(path.join(root, 'src-old'));
  fs.writeFileSync(path.join(root, 'src-old', 'a.ts'), 'OMITTED_SIBLING');
  clearScanCache();
  const ctx = buildContext(root, '@SRC/ @src/deep/ @package.json', { maxFiles: 3 });
  assert.equal(ctx.included[0], 'package.json');
  assert.equal(ctx.included.length, 3);
  assert.deepEqual(ctx.pinned, ctx.included);
  assert.equal(ctx.folderStats.included, 2);
  assert.equal(ctx.folderStats.omitted, 7);
  assert.ok(ctx.folderStats.characters > 0);
  assert.doesNotMatch(ctx.prompt, /OMITTED_PRIVATE|OMITTED_SIBLING/);
  const single = buildContext(root, '@"src\\UI kit/"', { pinsOnly: true, maxCharacters: 600 });
  assert.deepEqual(single.included, ['src/UI kit/button.ts']);
  assert.equal(single.folderStats.characters, 600);
  assert.match(single.prompt, /TRUNCATED/);
  const follow = buildContext(root, '@src/', { isFollowUp: true });
  assert.equal(follow.included.length, 4);
  assert.ok(follow.included.every(p => p.startsWith('src/')));
  assert.equal(buildContext(root, '@../', { pinsOnly: true }).prompt, '');
});
