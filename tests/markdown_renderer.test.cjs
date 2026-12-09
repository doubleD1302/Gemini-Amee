'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { htmlToMarkdown } = require('../extension/md.js');
const { findResponseParts } = require('../extension/selectors.js');
const { build } = require('./helpers/minidom.cjs');

let vite, MarkdownRenderer;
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
});
after(async () => vite?.close());

const render = (content, props = {}) => renderToStaticMarkup(createElement(MarkdownRenderer, { content, ...props }));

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
