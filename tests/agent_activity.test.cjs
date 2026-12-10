'use strict';
// Thẻ "Agent đang làm gì": nhận diện suy nghĩ / viết / đọc / sửa / kiểm tra / chạy lệnh từ câu trả lời đang stream và tool đang chạy.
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
const A = loadTs('utils/agentActivity.ts');
const F = '`'.repeat(3);
const block = body => `${F}gps-tool\n${body}\n${F}`;
const plain = v => JSON.parse(JSON.stringify(v));

test('summarizeLiveStream: tách lời văn và các tool (tên + đường dẫn/lệnh), kể cả khối chưa đóng', () => {
  const raw = [
    'Mình bắt đầu khởi tạo dự án.',
    block('tool: plan\n---\n- [ ] a'),
    '`'.repeat(4) + 'gps-tool\ntool: write_file\npath: internal/_stage/README.md\n---\n# hi\n```js\nx\n```\n' + '`'.repeat(4),
    `${F}gps-tool\ntool: run_command\ncommand: npm test`
  ].join('\n');
  const s = A.summarizeLiveStream(raw);
  assert.equal(s.prose, 'Mình bắt đầu khởi tạo dự án.');
  assert.deepEqual(plain(s.tools), [
    { tool: 'plan', detail: '' },
    { tool: 'write_file', detail: 'internal/_stage/README.md' },
    { tool: 'run_command', detail: 'npm test' }
  ]);
  assert.deepEqual(plain(A.summarizeLiveStream('')), { prose: '', tools: [] });
});

test('toolActivity: đọc / sửa / kiểm tra / chạy lệnh / kế hoạch / tổng kết', () => {
  const cases = [
    ['read_file', '', 'reading'], ['grep', '', 'reading'], ['search_code', '', 'reading'], ['git_diff', '', 'reading'],
    ['write_file', 'a.ts', 'editing'], ['edit_file', '', 'editing'], ['delete_file', '', 'editing'],
    ['run_command', 'npm test', 'checking'], ['run_command', 'npx tsc --noEmit', 'checking'], ['run_command', 'npm run lint', 'checking'],
    ['run_command', 'cargo test', 'checking'], ['run_command', 'node scripts/x.js', 'running'], ['process_start', 'npm run dev', 'running'],
    ['plan', '', 'planning'], ['finish', '', 'finishing'], ['ask_user', '', 'writing']
  ];
  for (const [tool, detail, kind] of cases) assert.equal(A.toolActivity(tool, detail), kind, `${tool} ${detail}`);
});

test('describeActivity: chờ Gemini ⇒ suy nghĩ → viết → theo tool cuối; Amee chạy tool ⇒ đọc/kiểm tra/chạy lệnh', () => {
  const d = o => plain(A.describeActivity(o));
  assert.deepEqual(d({ waitingForGemini: true, connected: false, live: null }), { kind: 'waiting', label: 'Đang chờ bạn đưa prompt sang Gemini', detail: '' });
  assert.deepEqual(d({ waitingForGemini: true, connected: true, live: null }), { kind: 'thinking', label: 'Đang suy nghĩ', detail: '' });
  assert.deepEqual(d({ waitingForGemini: true, connected: true, live: { prose: 'Mình sẽ…', tools: [] } }), { kind: 'writing', label: 'Đang viết', detail: '' });
  assert.deepEqual(d({ waitingForGemini: true, connected: true, live: { prose: 'x', tools: [{ tool: 'plan', detail: '' }, { tool: 'write_file', detail: 'CLAUDE.md' }] } }), { kind: 'editing', label: 'Đang viết mã', detail: 'CLAUDE.md' });
  assert.deepEqual(d({ waitingForGemini: true, connected: true, live: { prose: '', tools: [{ tool: 'read_file', detail: 'src/a.ts' }] } }), { kind: 'reading', label: 'Chuẩn bị đọc', detail: 'src/a.ts' });
  assert.deepEqual(d({ waitingForGemini: false, connected: true, live: null, runningStep: { tool: 'read_file', label: 'src/a.ts' } }), { kind: 'reading', label: 'Đang đọc', detail: 'src/a.ts' });
  assert.deepEqual(d({ waitingForGemini: false, connected: true, live: null, runningStep: { tool: 'run_command', label: 'npm test' } }), { kind: 'checking', label: 'Đang kiểm tra', detail: 'npm test' });
  assert.deepEqual(d({ waitingForGemini: false, connected: true, live: null, runningStep: { tool: 'run_command', label: 'node scripts/seed.js' } }), { kind: 'running', label: 'Đang chạy lệnh', detail: 'node scripts/seed.js' });
  assert.deepEqual(d({ waitingForGemini: false, connected: true, live: null, runningStep: { tool: 'process_start', label: 'npm run dev' } }), { kind: 'running', label: 'Đang chạy lệnh', detail: 'npm run dev' });
  assert.deepEqual(d({ waitingForGemini: false, connected: true, live: null, runningStep: null }), { kind: 'thinking', label: 'Đang xử lý', detail: '' });
});

test('formatElapsed', () => {
  assert.equal(A.formatElapsed(0), '0 giây');
  assert.equal(A.formatElapsed(12_400), '12 giây');
  assert.equal(A.formatElapsed(185_000), '3 phút 05 giây');
  assert.equal(A.formatElapsed(-5), '0 giây');
});

test('UI: AgentPanel dùng thẻ hoạt động; mỗi hoạt động có animation riêng; tắt chuyển động khi người dùng chọn giảm chuyển động; có bản dịch', () => {
  const panel = fs.readFileSync(path.join(__dirname, '../src/components/AgentPanel.tsx'), 'utf8');
  assert.match(panel, /<AgentActivity\s/);
  assert.doesNotMatch(panel, /agent-live-tool-chip|⚡ \{t\}/, 'chip ⚡ cũ đã bỏ');
  assert.doesNotMatch(panel, /function summarizeLiveStream/, 'dùng chung hàm trong utils');
  assert.match(panel, /describeActivity\(\{ waitingForGemini, connected, live: liveSummary, runningStep \}\)/);
  const css = fs.readFileSync(path.join(__dirname, '../src/components/AgentActivity.css'), 'utf8');
  for (const k of ['thinking', 'writing', 'reading', 'editing', 'checking', 'running']) assert.match(css, new RegExp(`\\.aa-${k}\\b`), k);
  for (const anim of ['aa-dot', 'aa-write', 'aa-scan', 'aa-spin', 'aa-blink', 'aa-shimmer']) assert.match(css, new RegExp(`@keyframes ${anim}\\b`), anim);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/);
  const comp = fs.readFileSync(path.join(__dirname, '../src/components/AgentActivity.tsx'), 'utf8');
  assert.match(comp, /role="status" aria-live="polite"/);
  const en = fs.readFileSync(path.join(__dirname, '../src/i18n.en.ts'), 'utf8');
  const labels = new Set();
  for (const o of [
    { waitingForGemini: true, connected: false, live: null }, { waitingForGemini: true, connected: true, live: null },
    { waitingForGemini: false, connected: true, live: null, runningStep: null }
  ]) labels.add(A.describeActivity(o).label);
  for (const tool of ['read_file', 'write_file', 'plan', 'finish', 'process_start']) {
    labels.add(A.describeActivity({ waitingForGemini: true, connected: true, live: { prose: '', tools: [{ tool, detail: '' }] } }).label);
    labels.add(A.describeActivity({ waitingForGemini: false, connected: true, live: null, runningStep: { tool, label: '' } }).label);
  }
  labels.add(A.describeActivity({ waitingForGemini: false, connected: true, live: null, runningStep: { tool: 'run_command', label: 'npm test' } }).label);
  for (const l of labels) assert.ok(en.includes(`"${l}":`), `thiếu bản dịch: ${l}`);
});
