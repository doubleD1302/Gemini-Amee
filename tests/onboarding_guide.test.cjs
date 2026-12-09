'use strict';
// Hướng dẫn Amee: đủ mục, bám đúng hành vi thật (tự ghép nối, phím tắt có thật), không còn khối minh hoạ trình duyệt giả.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'src/components/OnboardingModal.tsx'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');

test('guide: six sections with a live 3-step checklist and its own stylesheet', () => {
  for (const label of ['Bắt đầu', 'Cài extension', 'Chat, Agent & CLI', 'Phím tắt & mẹo', 'Không dùng extension', 'An toàn & dữ liệu']) {
    assert.ok(src.includes(`label: '${label}'`), label);
  }
  assert.match(src, /done=\{hasWorkspace\}/);
  assert.match(src, /done=\{isConnected\}/);
  assert.match(src, /import '\.\/OnboardingModal\.css'/);
  assert.ok(fs.existsSync(path.join(root, 'src/components/OnboardingModal.css')));
  assert.doesNotMatch(src, /browser-mockup|pinBoxEdge|CHAT ON STEROIDS/i, 'no fake browser diagrams or slogans');
});

test('guide: describes auto-pairing (Cho phép) rather than pasting a code, keeps the manual code only for custom ports', () => {
  assert.match(src, /Ghép nối extension/);
  assert.match(src, /Cho phép/);
  assert.match(src, /Với cổng khác, chép mã/);
});

test('guide: every listed shortcut exists in App.tsx', () => {
  const keys = [...src.matchAll(/<KeyRow keys=\{\['Ctrl', '([A-Z])'\]\}/g)].map(m => m[1].toLowerCase());
  assert.ok(keys.length >= 3);
  for (const k of keys) {
    if (k === 'v') continue; // dán: trình duyệt xử lý, khung nhập nhận ảnh/tệp
    assert.match(app, new RegExp(`key === '${k}'`), 'Ctrl+' + k.toUpperCase() + ' is handled in App.tsx');
  }
});
