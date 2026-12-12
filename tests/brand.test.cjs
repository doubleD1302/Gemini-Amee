'use strict';
// Thương hiệu Amee: tên hiển thị, logo đồng bộ giữa React/SVG/PNG, lớp giao diện nạp sau cùng.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('Amee: theme-amee.css is imported last and the old quiet theme is gone', () => {
  const main = read('src/main.tsx');
  const imports = [...main.matchAll(/import '\.\/([\w-]+\.css)'/g)].map(m => m[1]);
  assert.equal(imports[imports.length - 1], 'theme-amee.css');
  assert.ok(!fs.existsSync(path.join(root, 'src/theme-quiet.css')));
  const css = read('src/theme-amee.css');
  assert.match(css, /--brand:\s*#c8f169/i);
  assert.match(css, /--accent:\s*#c8f169/i);
  // Ngoại lệ duy nhất (yêu cầu của người dùng 2026-12-12): viền sáng của khung nhập.
  const frame = /\/\* Khung nhập: viền \+ ánh sáng[\s\S]*?\/\* hết khối viền \+ ánh sáng \*\//;
  assert.match(css, frame);
  assert.doesNotMatch(css.replace(frame, ''), /(linear|radial|conic)-gradient/, 'no gradients in the Amee theme outside the composer frame');
  assert.match(css, /\.cli-composer textarea:focus-visible \{ box-shadow: none; \}/, 'the text box does not draw its own square ring');
});

test('Amee: user-facing names use Amee, while the package name (userData path) is unchanged', () => {
  assert.match(read('index.html'), /<title>Amee/);
  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.equal(manifest.name, 'Amee Bridge');
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name, 'gemini-project-studio', 'renaming the package would move settings/token/trusted extensions');
  for (const f of ['src/App.tsx', 'desktop/main.cjs', 'desktop/notify.cjs', 'extension/content.js', 'extension/popup.html', 'desktop/agent-protocol.cjs']) {
    assert.doesNotMatch(read(f), /Gemini Project Studio/, f);
  }
  assert.match(read('src/App.tsx'), /<AmeeLogo size=\{22\} \/>\s*<span className="brand-text">Amee<\/span>/);
});

test('Amee: the React logo, generated SVG and icon generator draw the same mark', () => {
  const shapes = ['rx="28" fill="#111113"', 'fill="#C8F169"', 'M30 96 V58 A34 34 0 0 1 98 58 V96 H82 V58 A18 18 0 0 0 46 58 V96 Z', 'x="46" y="66" width="36" height="12"'];
  for (const cliche of ['M98 20 Q', 'Q100 32', '#7366F0', '#A5A3F2']) assert.ok(!read('src/components/AmeeLogo.tsx').includes(cliche), 'no sparkle / purple tile: ' + cliche);
  const react = read('src/components/AmeeLogo.tsx');
  const svg = read('public/favicon.svg');
  const gen = read('scripts/generate-icons.mjs');
  for (const s of shapes) {
    assert.ok(react.includes(s), 'AmeeLogo.tsx: ' + s);
    assert.ok(svg.includes(s), 'favicon.svg: ' + s);
    assert.ok(gen.includes(s), 'generate-icons.mjs: ' + s);
  }
  assert.equal(read('extension/icons/icon.svg'), svg);
  // PNG có thật và đúng chữ ký
  const png = fs.readFileSync(path.join(root, 'extension/icons/icon128.png'));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
});
