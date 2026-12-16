'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { htmlToMarkdown } = require('../extension/md.js');
const { findResponseParts } = require('../extension/selectors.js');
const { build } = require('./helpers/minidom.cjs');

let vite, MarkdownRenderer, replyPaths;
before(async () => {
  const { createServer } = await import('vite');
  vite = await createServer({
    root: path.resolve(__dirname, '..'),
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    esbuild: { jsx: 'automatic' }
  });
  ({ default: MarkdownRenderer } = await vite.ssrLoadModule('/src/components/MarkdownDocument.tsx'));
  const { indexReplyPaths } = await vite.ssrLoadModule('/src/utils/replyLinks.ts');
  replyPaths = indexReplyPaths({ root: 'C:/demo', files: [{ path: 'src/demo.ts' }], folders: [{ alias: 'lib' }] });
});
after(async () => vite?.close());

const render = (content, props = {}) => renderToStaticMarkup(createElement(MarkdownRenderer, { content, ...props }));

test('Gemini DOM preserves labels, spaces, parentheses, encoded separators, queries and fragments', () => {
  const response = build(['message-content', {}, ['p', {},
    ['a', { href: 'https://example.com/doc_(2)?x=%2F&y=2#test' }, 'Tài liệu [2]'], ' ',
    ['a', { href: './Đồ họa (2)/' }, 'Ảnh mẫu'], ' ',
    ['a', { href: 'file:///C:/My%20Project/demo.ts#L12' }, 'Mở mã'], ' ',
    ['a', { href: 'https://example.org/path' }], ' ',
    ['a', { href: 'javascript:alert(1)' }, 'Chặn']
  ]]);
  const answer = render(htmlToMarkdown(response), { replyPaths });
  assert.match(answer, /href="https:\/\/example\.com\/doc_\(2\)\?x=%2F&amp;y=2#test"[^>]*>Tài liệu \[2\]<\/a>/);
  assert.match(answer, /title="Mở \.\/Đồ họa \(2\)\/"[^>]*>.*Ảnh mẫu<\/button>/);
  assert.match(answer, /title="Mở C:\/My Project\/demo\.ts#L12"/);
  assert.match(answer, /href="https:\/\/example.org\/path"/);
  assert.doesNotMatch(answer, /href="(?:file:|javascript:|\.\/)/);
});

test('agent links support bare, code, quoted and Markdown paths without swallowing nearby prose', () => {
  const answer = render([
    'Mở C:\\Users\\An\\Máy tính\\Amee và src/demo.ts:42.',
    'Xem "C:\\My Project\\Art (2)" hoặc [Thư mục](C:\\My Project\\Art (2)).',
    '\x60lib:/mẫu.ts:5:2\x60, \x60src\x60, [\x60src/demo.ts\x60](src/demo.ts#L8).',
    'file:///C:/Users/An%20Bo/out/ và [ảnh](./art%20files/hero.png).',
    '\x60C:\\100%\\Bản cài.exe\x60 và \x60./100%2520/\x60',
    'Xem \x60https://example.com/?id=2&mode=test#x\x60, localhost:5173/demo và https://example.com/a_(b).'
  ].join('\n'), { replyPaths, availableFiles: [{ path: 'src/demo.ts' }], onOpenFile() {} });
  const local = [...answer.matchAll(/class="md-link md-local" title="Mở ([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(local, ['C:\\Users\\An\\Máy tính\\Amee', 'src/demo.ts:42', 'C:\\My Project\\Art (2)', 'C:\\My Project\\Art (2)',
    'lib:/mẫu.ts:5:2', 'src', 'src/demo.ts#L8', 'C:/Users/An Bo/out/', './art files/hero.png',
    'C:\\100%\\Bản cài.exe', './100%20/']);
  assert.doesNotMatch(answer, /clickable-file|href="file:/);
  assert.match(answer, /href="https:\/\/example.com\/\?id=2&amp;mode=test#x"[^>]*target="_blank"/);
  assert.match(answer, /href="http:\/\/localhost:5173\/demo"/);
  assert.match(answer, /href="https:\/\/example.com\/a_\(b\)"/);
});

test('unsafe links, code samples and expressions never gain active targets in replies', () => {
  const answer = render([
    '[a](javascript:alert%281%29) [b](data:text/html,hi) [c](//host/share) [d](file://host/share) [e](%2E%2E/secret)',
    '[f](file:///C:/a%00.txt) [g](vscode://file/demo) [h](https://name:secret@example.com)',
    '\x60a / b\x60, \x60JSON.stringify(x/y)\x60 et \x60\\\\share\\file.txt\x60',
    '\x60npm run ./build\x60, \x60git status src/demo.ts\x60',
    '~~~js', 'const url = "https://example.org"; // src/demo.ts', '~~~'
  ].join('\n'), { replyPaths });
  assert.doesNotMatch(answer, /class="md-link|<a |href=|<img /);
  assert.match(answer, /<pre[^>]*><code>const url = .*src\/demo\.ts<\/code>/);
});

test('renders GFM tables with optional outside pipes, alignment and formatted multiline cells', () => {
  const answer = render([
    'Hạng mục | Điểm | Ghi chú',
    ':--- | ---: | :---:',
    '**Quartz** | 90 | Hai \\| ba<br>Tiếp tục',
    'Jade | 75 | \x60a\\|b\x60',
    '',
    '| Chỉ một dòng |'
  ].join('\n'));
  assert.match(answer, /<table\b[^>]*>[\s\S]*<th style="text-align:right">Điểm<\/th>/);
  assert.match(answer, /<td style="text-align:right">90<\/td>/);
  assert.match(answer, /<strong>Quartz<\/strong>/);
  assert.match(answer, /Hai \| ba<br\/>\s*Tiếp tục/);
  assert.match(answer, /<code[^>]*>a\|b<\/code>/);
  assert.match(answer, /<p>\| Chỉ một dòng \|<\/p>/);
});

test('renders the Gemini list as one numbered list with its nested bullets and original start value', () => {
  const response = build(['model-response', {},
    ['message-content', {}, ['div', { class: 'markdown' },
      ['h3', {}, 'Kiến trúc'],
      ['ol', { start: '5' },
        ['li', {}, ['p', {}, ['strong', {}, 'Thành chính']], ['ul', {}, ['li', {}, 'Giao dịch']]],
        ['li', {}, ['p', {}, ['strong', {}, 'Khu vực']], ['ul', {}, ['li', {}, 'Khám phá']],
          ['ol', { start: '3' }, ['li', {}, 'Bước thứ ba']]],
        ['li', {}, ['p', {}, ['strong', {}, 'Cân bằng']], ['ul', {}, ['li', {}, 'Điều chỉnh']]]]]]
  ]);
  const markdown = findResponseParts(response).map(htmlToMarkdown).join('\n\n');
  const answer = render(markdown);
  assert.equal((answer.match(/<ol\b/g) || []).length, 2);
  assert.match(answer, /<ol start="5">\s*<li>\s*<p><strong>Thành chính<\/strong><\/p>\s*<ul>\s*<li>Giao dịch<\/li>\s*<\/ul>\s*<\/li>/);
  assert.equal((answer.match(/<ul>/g) || []).length, 3);
  assert.match(answer, /<ol start="3">\s*<li>Bước thứ ba<\/li>\s*<\/ol>\s*<\/li>/);
  assert.match(answer, /<li>\s*<p><strong>Cân bằng<\/strong><\/p>[\s\S]*Điều chỉnh[\s\S]*<\/ol>/);
});

test('picks later response fragments and standalone tables once in DOM order', () => {
  const model = build(['model-response', {},
    ['message-content', {}, ['div', { class: 'markdown' }, ['p', {}, 'Trước']]],
    ['table-block', {}, ['div', { class: 'table-content' }, ['table', {},
      ['thead', {}, ['tr', {}, ['th', {}, 'Bảng'], ['th', {}, 'Số']]],
      ['tbody', {}, ['tr', {}, ['td', {}, 'Quartz'], ['td', {}, '42']]]]]],
    ['message-content', {}, ['div', { class: 'markdown' }, ['p', {}, 'Sau']]],
    ['div', { class: 'model-response-label-announcer' }, 'Gemini đã nói']
  ]);
  const parts = findResponseParts(model);
  assert.deepEqual(parts.map(part => part.tagName), ['MESSAGE-CONTENT', 'TABLE-BLOCK', 'MESSAGE-CONTENT']);
  const answer = render(parts.map(htmlToMarkdown).join('\n\n'));
  assert.equal((answer.match(/<table\b/g) || []).length, 1);
  assert.match(answer, /<p>Trước<\/p>[\s\S]*<td>42<\/td>[\s\S]*<p>Sau<\/p>/);
  assert.doesNotMatch(answer, /Gemini đã nói/);
});

test('renders quotes, a checklist, formatted links, footnotes, equations and code actions', () => {
  const answer = render([
    'Xem \x60src/demo.ts\x60 và [**Hướng dẫn**](https://example.com/demo).',
    '',
    '> Trích dẫn[^note]',
    '',
    '- [x] Một mục xong',
    '- [ ] Một mục chờ',
    '',
    '$x^2$',
    '',
    '$$',
    '\\frac{1}{2}',
    '$$',
    '',
    '~~~typescript:src/demo.ts',
    'const x = "<b>safe</b>";',
    '~~~',
    '',
    '[^note]: Ghi chú.'
  ].join('\n'), { allowApply: true, availableFiles: [{ path: 'src/demo.ts' }], onOpenFile() {} });
  assert.match(answer, /<button[^>]*clickable-file[^>]*>src\/demo\.ts<\/button>/);
  assert.match(answer, /<a[^>]*href="https:\/\/example\.com\/demo"[^>]*><strong>Hướng dẫn<\/strong><\/a>/);
  assert.match(answer, /<blockquote>[\s\S]*Trích dẫn[\s\S]*<\/blockquote>/);
  assert.match(answer, /<input[^>]*type="checkbox"[^>]*disabled=""[^>]*checked=""/);
  assert.match(answer, /class="katex"/);
  assert.match(answer, /class="katex-display"/);
  assert.match(answer, /<a[^>]*href="#amee-[^"]+-fn-note"/);
  assert.match(answer, /code-copy-btn/);
  assert.match(answer, /Đề xuất ghi demo\.ts/);
  assert.match(answer, /&lt;b&gt;safe&lt;\/b&gt;/);
});

test('does not render executable HTML, unsafe URLs or automatic remote images', () => {
  const answer = render([
    '<script>window.bad = true</script>',
    '',
    '<img src="https://example.com/html.png" onerror="bad()">',
    '',
    '[Phím](javascript:alert%281%29) ![Minh họa](https://example.com/image.png) [File](file:///C:/dummy.txt)'
  ].join('\n'));
  assert.doesNotMatch(answer, /<script|<img|onerror|javascript:|file:|html\.png/);
  assert.match(answer, /<a[^>]*href="https:\/\/example\.com\/image\.png"[^>]*>Ảnh: Minh họa<\/a>/);
});
