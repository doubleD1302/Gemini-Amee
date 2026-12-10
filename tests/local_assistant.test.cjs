'use strict';
const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { LocalAssistant, AssistantStats, profileProject, buildSuggestions, projectKey, timeSlot, MAX_SUGGESTIONS } = require('../desktop/local-assistant.cjs');
const workspace = require('../desktop/workspace.cjs');

const tempDirs = [];
after(() => { for (const d of tempDirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* bị khoá tạm */ } } });
function tmp(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-assist-'));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}
const noGit = { status: async () => ({ repo: false, files: [] }) };
const at = h => new Date(2026, 11, 10, h, 0, 0);

test('profileProject nhận ra stack, test, README, TODO trong chú thích và file lớn', () => {
  const root = tmp({
    'package.json': JSON.stringify({ description: 'Ứng dụng thử', scripts: { test: 'node --test' }, dependencies: { react: '1', express: '1' }, devDependencies: { typescript: '1', electron: '1' } }),
    'src/app.ts': 'const a = 1; // TODO: sửa\n/* FIXME tràn */\nconst s = "TODO trong chuỗi không tính";\n' + 'x();\n'.repeat(700),
    'src/b.ts': 'export {}\n',
    'tests/a.test.js': 'test()\n',
    'README.md': '# Thử\n',
    '.env': 'SECRET=1\n'
  });
  const p = profileProject(root, workspace.scanProject(root, true));
  const ids = p.stack.map(s => s.id);
  for (const id of ['electron', 'react', 'express', 'typescript']) assert.ok(ids.includes(id), id);
  assert.equal(p.hasTests, true);
  assert.equal(p.testCmd, 'npm test');
  assert.equal(p.hasReadme, true);
  assert.equal(p.ci, false);
  assert.equal(p.todoCount, 2, 'chỉ ghi chú trong chú thích');
  assert.equal(p.todoTop.path, 'src/app.ts');
  assert.equal(p.big[0].path, 'src/app.ts');
  assert.ok(p.big[0].lines > 600);
  assert.equal(p.description, 'Ứng dụng thử');
  assert.ok(p.languages.includes('TypeScript'));
});

test('buildSuggestions: dự án trống chỉ có gợi ý chung, không vượt giới hạn, có prompt', () => {
  const profile = { name: 'x', fileCount: 0, sourceCount: 0, languages: [], stack: [], hasReadme: false, hasTests: false, testCmd: '', ci: false, big: [], todoCount: 0, todoTop: null };
  const r = buildSuggestions(profile, {}, {}, { now: at(9) });
  assert.ok(r.suggestions.length >= 2 && r.suggestions.length <= MAX_SUGGESTIONS);
  assert.ok(r.suggestions.every(s => s.prompt && s.label && (s.mode === 'chat' || s.mode === 'agent')));
  assert.match(r.greeting.title, /sáng/);
  assert.match(r.greeting.subtitle, /Lần đầu với x/);
});

test('buildSuggestions ưu tiên kế hoạch dở, rồi thay đổi chưa commit; mỗi loại tín hiệu một gợi ý', () => {
  const profile = { name: 'app', fileCount: 50, sourceCount: 40, languages: ['TypeScript'], stack: [{ id: 'react', label: 'React' }, { id: 'typescript', label: 'TypeScript' }, { id: 'electron', label: 'Electron' }],
    hasReadme: true, hasTests: true, testCmd: 'npm test', ci: true, big: [{ path: 'src/App.tsx', lines: 3000 }], todoCount: 4, todoTop: { path: 'src/a.ts', count: 3 } };
  const r = buildSuggestions(profile, { plan: { goal: 'Thêm đăng nhập', items: ['Viết form', 'Nối API'] }, dirty: ['src/a.ts', 'src/b.ts'], recentQuestions: ['hỏi gì đó'] }, {}, { now: at(20) });
  assert.equal(r.suggestions[0].id, 'resume-plan');
  assert.equal(r.suggestions[0].mode, 'agent');
  assert.match(r.suggestions[0].prompt, /Viết form[\s\S]*Nối API/);
  assert.equal(r.suggestions[1].id, 'review-changes');
  assert.match(r.suggestions[1].prompt, /@src\/a\.ts/);
  const whys = r.suggestions.map(s => s.why);
  assert.equal(new Set(whys.filter(w => w !== 'generic')).size, whys.filter(w => w !== 'generic').length);
  assert.match(r.greeting.subtitle, /Kế hoạch Agent còn 2/);
  assert.match(r.greeting.title, /tối/i);
});

test('buildSuggestions bằng tiếng Anh', () => {
  const profile = { name: 'app', fileCount: 5, sourceCount: 5, languages: ['Go'], stack: [{ id: 'go', label: 'Go' }], hasReadme: false, hasTests: false, testCmd: '', ci: false, big: [], todoCount: 0, todoTop: null };
  const r = buildSuggestions(profile, {}, {}, { lang: 'en', now: at(15) });
  assert.match(r.greeting.title, /afternoon/i);
  assert.ok(r.suggestions.some(s => s.id === 'stack:go' && /Go code/.test(s.prompt)));
  assert.ok(r.suggestions.every(s => !/[ạảãáàâầấậẫẩăằắặẵẳđơờớợỡởưừứựữửêềếệễể]/.test(s.label)));
});

test('học từ lượt bấm: loại hay bấm được đẩy lên, câu vừa hỏi bị đẩy xuống', () => {
  const profile = { name: 'app', fileCount: 5, sourceCount: 5, languages: [], stack: [], hasReadme: true, hasTests: false, testCmd: '', ci: false, big: [], todoCount: 0, todoTop: null };
  const base = buildSuggestions(profile, { recentQuestions: ['x'] }, {}, { now: at(10) }).suggestions.map(s => s.id);
  assert.ok(base.indexOf('setup') > 0);
  const learned = buildSuggestions(profile, { recentQuestions: ['x'] }, { project: { setup: { shown: 6, picked: 6 } } }, { now: at(10) }).suggestions.map(s => s.id);
  assert.ok(learned.indexOf('setup') < base.indexOf('setup'), 'setup lên trên');
  const asked = buildSuggestions(profile, { recentQuestions: ['Hãy hướng dẫn tôi cách cài đặt môi trường và các lệnh chạy thử, kiểm thử dự án này từng bước.'] }, {}, { now: at(10) }).suggestions.map(s => s.id);
  assert.ok(!asked.includes('setup') || asked.indexOf('setup') > base.indexOf('setup'));
});

test('timeSlot và lời chào ổn định trong ngày', () => {
  assert.equal(timeSlot(6), 'morning'); assert.equal(timeSlot(12), 'noon'); assert.equal(timeSlot(15), 'afternoon'); assert.equal(timeSlot(21), 'evening'); assert.equal(timeSlot(2), 'late');
  const profile = { name: 'a', fileCount: 0, sourceCount: 0, languages: [], stack: [], hasReadme: true, hasTests: false, testCmd: '', ci: false, big: [], todoCount: 0, todoTop: null };
  const a = buildSuggestions(profile, {}, {}, { now: at(9), key: 'k' }).greeting.title;
  const b = buildSuggestions(profile, {}, {}, { now: new Date(2026, 11, 10, 10, 30), key: 'k' }).greeting.title;
  assert.equal(a, b);
});

test('AssistantStats lưu ngoài project, chống đếm "đã hiện" lặp, bỏ dữ liệu đĩa sai', () => {
  const dir = tmp({});
  const file = path.join(dir, 'assistant.json');
  let t = 1000;
  const s = new AssistantStats(file, { now: () => t });
  const pk = projectKey('C:/x');
  assert.match(pk, /^[0-9a-f]{16}$/);
  assert.equal(s.shown(pk, ['overview', 'setup']), true);
  assert.equal(s.shown(pk, ['overview']), false, 'trong 10 phút');
  t += 11 * 60 * 1000;
  assert.equal(s.shown(pk, ['overview']), true);
  assert.equal(s.picked(pk, 'overview'), true);
  assert.equal(s.picked(pk, 'BAD KIND'), false);
  assert.equal(s.picked('../x', 'overview'), false);
  const again = new AssistantStats(file);
  assert.deepEqual(again.forProject(pk).project.overview, { shown: 2, picked: 1 });
  assert.equal(again.forProject(pk).global.overview.picked, 1);
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes('C:/x'), 'không lưu đường dẫn');
  fs.writeFileSync(file, JSON.stringify({ projects: { 'not-a-key': {}, [pk]: { overview: { shown: -5, picked: 'x' }, 'Bad Key': { shown: 1 } } }, global: 7 }));
  const bad = new AssistantStats(file);
  assert.deepEqual(bad.forProject(pk).project, { overview: { shown: 0, picked: 0 } });
  assert.deepEqual(bad.data.global, {});
  fs.writeFileSync(file, '{hỏng');
  assert.deepEqual(new AssistantStats(file).data.projects, {});
});

test('LocalAssistant.welcome ghép git + kế hoạch đã lưu; related tìm file theo câu đang gõ', async () => {
  const root = tmp({
    'package.json': JSON.stringify({ dependencies: { express: '1' } }),
    'src/server.js': 'function handleLogin(req) { return checkPassword(req.body) }\n',
    'src/upload.js': 'function uploadAvatar(file) { return resize(file) }\n',
    'src/other.js': 'module.exports = 1\n'
  });
  const sessions = { load: () => ({ run: { status: 'waiting_user', goal: 'Đăng nhập' }, plan: { items: [{ text: 'Viết route', status: 'done' }, { text: 'Thêm test', status: 'pending' }] } }) };
  const git = { status: async () => ({ repo: true, files: [{ path: 'src/server.js' }, { path: 'secret.key', blocked: true }] }) };
  const a = new LocalAssistant({ workspace, git, sessions, statsFile: path.join(tmp({}), 'a.json'), now: () => at(13) });
  const r = await a.welcome(root, { recentQuestions: ['hi'] });
  assert.equal(r.local, true);
  assert.equal(r.suggestions[0].id, 'resume-plan');
  assert.match(r.suggestions[0].prompt, /Thêm test/);
  assert.doesNotMatch(r.suggestions[0].prompt, /Viết route/);
  assert.match(r.suggestions[0].prompt, /Đăng nhập/);
  const review = r.suggestions.find(s => s.id === 'review-changes');
  assert.ok(review && !review.prompt.includes('secret.key'));
  assert.ok(r.stack.includes('Express'));
  assert.ok(a.picked(root, 'resume-plan'));
  assert.deepEqual(a.related(root, 'ngắn'), []);
  const rel = a.related(root, 'sửa lỗi handleLogin checkPassword');
  assert.equal(rel[0], 'src/server.js');
  assert.deepEqual(a.related(root, 'sửa lỗi handleLogin checkPassword', ['src/server.js']).includes('src/server.js'), false);
  assert.equal(await a.welcome(null), null);
});

test('LocalAssistant: phiên đã xong không gợi ý tiếp tục; git treo không chặn', async () => {
  const root = tmp({ 'a.py': 'print(1)\n' });
  const sessions = { load: () => ({ run: { status: 'done' }, plan: { items: [{ text: 'Còn', status: 'pending' }] } }) };
  const hang = { status: () => new Promise(() => {}) };
  const a = new LocalAssistant({ workspace, git: hang, sessions, statsFile: path.join(tmp({}), 'a.json') });
  const t = Date.now();
  const r = await a.welcome(root);
  assert.ok(Date.now() - t < 5000);
  assert.ok(!r.suggestions.some(s => s.id === 'resume-plan'));
  const noRepo = new LocalAssistant({ workspace, git: noGit, sessions: null, statsFile: path.join(tmp({}), 'b.json') });
  assert.ok((await noRepo.welcome(root)).suggestions.length >= 2);
});

test('mã trợ lý không gọi mạng/tiến trình', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'local-assistant.cjs'), 'utf8');
  for (const bad of ["require('http", "require('https", "require('net", "require('child_process", 'fetch(']) assert.ok(!src.includes(bad), bad);
});
