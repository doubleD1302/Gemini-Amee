'use strict';
// Hướng dẫn cài đặt + kết nối CLI (tự mở lần đầu mỗi loại, xem lại trong Hướng dẫn) và nhóm lệnh thu gọn trong khung CLI.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const ts = require('typescript');
const { CliProfileStore } = require('../desktop/cli-profiles.cjs');
const cliLib = require('../desktop/cli-runner.cjs');

let cleanup = [];
afterEach(() => { for (const p of cleanup) fs.rmSync(p, { recursive: true, force: true }); cleanup = []; });
const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
function loadTs(rel) {
  const out = ts.transpileModule(read(rel), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', 'require', out)(module, module.exports, () => ({}));
  return module.exports;
}
const G = loadTs('src/utils/cliGuide.ts');
const T = loadTs('src/utils/cliTranscript.ts');

/* ---------- nội dung hướng dẫn ---------- */
test('every CLI has a complete guide in Vietnamese and English', () => {
  for (const kind of G.GUIDE_KINDS) {
    const vi = G.cliGuide(kind, 'vi'), en = G.cliGuide(kind, 'en');
    for (const g of [vi, en]) {
      assert.equal(g.kind, kind);
      assert.match(g.docsUrl, /^https:\/\//);
      assert.ok(g.install.length >= 1 && g.install.every(m => m.command.trim()), kind);
      assert.match(g.verify, /--version$/);
      assert.equal(g.loginSteps.length, 3, kind);
      assert.ok(g.faq.length >= 3, kind);
      assert.ok(g.tagline && g.account && g.installNote);
    }
    assert.notEqual(en.tagline, vi.tagline, `${kind}: English text`);
    assert.ok(!/[ạảấầẩậắằẳặẹẻẽếềểệỉịọỏốồổộớờởợụủứừửựỳỷỹđ]/i.test(en.tagline + en.account + en.installNote + en.loginSteps.join('') + en.faq.map(f => f.q + f.a).join('')), `${kind}: no Vietnamese left in English`);
    assert.deepEqual(en.install, vi.install, 'same commands in both languages');
  }
  assert.equal(G.cliGuide('opencode').loginOptional, true, 'OpenCode free models work without signing in');
  assert.equal(G.cliGuide('codex').needsNode, true);
  assert.equal(G.cliGuide('agy').needsNode, false);
});

test('install commands put the CLI where Amee looks for it', () => {
  const runner = read('desktop/cli-runner.cjs');
  assert.equal(G.cliGuide('codex').install[0].command, 'npm i -g @openai/codex');
  assert.match(runner, /'@openai', 'codex'/, 'Codex found in the global npm folder');
  assert.equal(G.cliGuide('opencode').install[0].command, 'npm i -g @opencode/cli');
  assert.match(runner, /'@opencode', 'cli', 'bin'/);
  assert.equal(G.cliGuide('agy').install[0].command, 'irm https://antigravity.google/cli/install.ps1 | iex');
  assert.match(runner, /LOCALAPPDATA, 'agy', 'bin', 'agy\.exe'/, 'agy found in %LOCALAPPDATA%\\agy\\bin');
  assert.match(G.cliGuide('agy').installNote, /%LOCALAPPDATA%\\agy\\bin/);
  // Lệnh đăng nhập trong hướng dẫn khớp với lệnh Amee mở thật
  assert.match(runner, /`"\$\{exe\}" login`/);
  assert.match(runner, /`"\$\{exe\}" auth login --standalone`/);
});

/* ---------- tự mở lần đầu ---------- */
test('the guide opens automatically only the first time each CLI is shown', () => {
  const mem = new Map();
  const storage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  assert.equal(G.takeFirstGuide('opencode', storage), 'opencode');
  assert.equal(G.takeFirstGuide('opencode', storage), null, 'second time: no popup');
  assert.equal(G.takeFirstGuide('codex', storage), 'codex', 'each CLI has its own first time');
  assert.equal(G.takeFirstGuide('agy', storage), 'agy');
  assert.equal(G.takeFirstGuide('agy', storage), null);
  assert.deepEqual(JSON.parse(mem.get(G.GUIDE_SEEN_KEY)), ['codex', 'agy', 'opencode']);
  assert.equal(G.takeFirstGuide('gemini', storage), null, 'unknown kind');
  assert.equal(G.takeFirstGuide('codex', null), null, 'no storage');
  mem.set(G.GUIDE_SEEN_KEY, '{oops');
  assert.deepEqual(G.parseSeen(mem.get(G.GUIDE_SEEN_KEY)), []);
  assert.deepEqual(G.parseSeen('["codex","evil",1]'), ['codex']);
});

test('guide progress reflects install and sign-in state', () => {
  const profiles = [{ kind: 'codex', loggedIn: false }, { kind: 'codex', loggedIn: true }, { kind: 'opencode', loggedIn: false }];
  assert.deepEqual(G.guideProgress('codex', { codex: true }, profiles), { installed: true, profiles: 2, loggedIn: 1, ready: true });
  assert.equal(G.guideProgress('codex', { codex: false }, profiles).ready, false);
  assert.equal(G.guideProgress('codex', null, profiles).installed, false, 'unknown yet');
  assert.equal(G.guideProgress('opencode', { opencode: true }, profiles).ready, true, 'OpenCode is ready without signing in');
  assert.equal(G.guideProgress('agy', { agy: true }, profiles).ready, false);
});

/* ---------- desktop: kiểm tra đã cài ---------- */
test('CliService.installed reports which CLIs are installed, without paths', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-inst-'));
  cleanup.push(home);
  const codexExe = path.join(home, 'codex.exe');
  fs.writeFileSync(codexExe, '');
  const store = new CliProfileStore(path.join(home, 'ud', 'cli.json'), { home });
  const svc = new cliLib.CliService({ profiles: store, getRoot: () => home, env: { PATH: '', GPS_CODEX_EXE: codexExe } });
  assert.deepEqual(svc.installed(), { codex: true, agy: false, opencode: false });
  const main = read('desktop/main.cjs'), preload = read('desktop/preload.cjs');
  assert.match(main, /ipcMain\.handle\('cli:installed', \(\) => cli\.installed\(\)\)/);
  assert.match(preload, /installed: \(\) => invoke\('cli:installed'\)/);
});

/* ---------- UI nối dây ---------- */
test('UI: auto-shows on first use of each CLI, reachable again from the Guide and the Profile dashboard', () => {
  const ws = read('src/components/CliWorkspace.tsx');
  assert.match(ws, /const first = takeFirstGuide\(shownKind\);/, 'first time a CLI kind shows in the CLI view');
  assert.match(ws, /const first = takeFirstGuide\(kind\);/, 'also when picking a CLI that has no profile yet');
  assert.match(ws, /<CliSetupGuideModal kind=\{guideKind\}/);
  assert.match(ws, /onOpenGuide=\{setGuideKind\}/, 'the Profile dashboard opens it for a CLI that is not installed');
  assert.match(read('src/components/CliProfilesDashboard.tsx'), /onClick=\{\(\) => onOpenGuide\(k\)\}/);
  const ob = read('src/components/OnboardingModal.tsx');
  assert.match(ob, /\{ id: 'cli', label: 'Cài & kết nối CLI', icon: TerminalSquare \}/);
  assert.match(ob, /section === 'cli' && \([\s\S]*<CliSetupGuide kind=\{cliKind\} onKindChange=\{setCliKind\} \/>/);
  assert.match(ob, /if \(tab === 'cli'\) return 'cli';/);
  const guide = read('src/components/CliSetupGuide.tsx');
  assert.match(guide, /api\.login\(loginId\)/, 'Sign in opens the same login window as the Profile panel');
  assert.match(guide, /disabled=\{!st\.installed \|\| !loginId\}/, 'cannot sign in before installing');
  assert.ok(!/dangerouslySetInnerHTML/.test(guide));
  // mọi chuỗi t('…') có bản dịch tiếng Anh
  const en = read('src/i18n.en.ts');
  for (const file of ['src/components/CliSetupGuide.tsx', 'src/components/CliWorkspace.tsx', 'src/components/CliProfilesDashboard.tsx', 'src/components/CliDashCharts.tsx']) {
    const src = read(file);
    for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)) {
      const key = m[1].replace(/\\'/g, "'");
      if (file.endsWith('CliWorkspace.tsx') && !/Hướng dẫn|lệnh|lỗi|Phiên/.test(key)) continue;
      assert.ok(en.includes(JSON.stringify(key) + ':'), `${file}: missing English for ${key}`);
    }
  }
});

test('the Guide scrolls without showing a scrollbar', () => {
  const css = read('src/components/OnboardingModal.css');
  assert.match(css, /\.guide-main, \.guide-nav \{ scrollbar-width: none;/);
  assert.match(css, /\.guide-main::-webkit-scrollbar, \.guide-nav::-webkit-scrollbar \{ display: none;/);
  assert.match(css, /\.guide-main \{ position: relative; overflow-y: auto;/, 'still scrollable');
  assert.match(read('src/components/CliSetupGuide.css'), /\.cliguide-dialog \{[^}]*overflow-y: auto;[^}]*scrollbar-width: none;/);
});

/* ---------- nhóm lệnh thu gọn ---------- */
test('consecutive command / web search / thinking steps fold into one group; text and file changes stay visible', () => {
  const it = (id, role, title = '', status = 'done') => ({ id, role, title, status });
  const items = [
    it('u1', 'user'), it('t1', 'tool', 'git status'), it('t2', 'tool', 'rg foo', 'failed'), it('k1', 'thinking'),
    it('s1', 'tool', 'Tìm web: abc'), it('a1', 'assistant'), it('t3', 'tool', 'ls'), it('f1', 'file'), it('t4', 'tool', 'npm test', 'running'), it('t5', 'tool', 'tsc', 'running'),
  ];
  const g = T.groupTranscript(items);
  assert.deepEqual(g.map(e => e.type === 'group' ? `G(${e.items.map(x => x.id).join(',')})` : e.item.id),
    ['u1', 'G(t1,t2,k1,s1)', 'a1', 't3', 'f1', 'G(t4,t5)'], 'a single command stays a plain row');
  assert.equal(g[1].id, 'g_t1', 'group id is stable while it grows');
  const s = T.summarizeGroup(g[1].items);
  assert.deepEqual(s, { commands: 2, searches: 1, thoughts: 1, failed: 1, running: false, last: 'Tìm web: abc' });
  assert.equal(T.groupLabel(s), 'Đã chạy 2 lệnh · tìm web 1 lần · suy nghĩ 1 lần');
  assert.equal(T.groupLabel(s, 'en'), 'Ran 2 commands · searched the web 1× · thought 1×');
  const r = T.summarizeGroup(g[5].items);
  assert.equal(r.running, true);
  assert.equal(T.groupLabel(r), 'Đang chạy 2 lệnh');
  assert.deepEqual(T.groupTranscript([]), []);
});

test('shortCommand drops the PowerShell / cmd / bash wrapper the CLIs add on Windows', () => {
  assert.equal(T.shortCommand('"C:\\\\Program Files\\\\PowerShell\\\\7\\\\pwsh.exe" -Command \'git status --short --branch\''), 'git status --short --branch');
  assert.equal(T.shortCommand('"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command "Get-ChildItem -Force .gps"'), 'Get-ChildItem -Force .gps');
  assert.equal(T.shortCommand('powershell.exe -NoProfile -Command "Get-Content -Raw a.txt"'), 'Get-Content -Raw a.txt');
  assert.equal(T.shortCommand('"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command "python -c \\"print(1)\\""'), 'python -c "print(1)"');
  assert.equal(T.shortCommand("pwsh -Command 'it''s'"), "it's");
  assert.equal(T.shortCommand('cmd.exe /d /c "npm test"'), 'npm test');
  assert.equal(T.shortCommand('/bin/bash -lc "ls -la"'), 'ls -la');
  assert.equal(T.shortCommand('npm test'), 'npm test', 'plain commands unchanged');
  assert.equal(T.shortCommand('"C:\\x\\pwsh.exe" -Command "rg --files -g'), 'rg --files -g', 'truncated title: keep what is there');
  assert.equal(T.shortCommand(''), '');
});

test('UI: command groups start collapsed and can be expanded/collapsed one by one', () => {
  const ws = read('src/components/CliWorkspace.tsx');
  assert.match(ws, /const \[open, setOpen\] = useState\(false\);\s*const s = summarizeGroup/, 'collapsed by default');
  assert.match(ws, /onClick=\{\(\) => setOpen\(v => !v\)\} aria-expanded=\{open\}/);
  assert.match(ws, /<code className="cli-cmd" title=\{item\.title\}>\{shortCommand\(item\.title \|\| ''\)\}<\/code>/, 'full command in the tooltip');
  assert.match(ws, /grouped\.map\(e => e\.type === 'group'/);
});
