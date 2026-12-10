'use strict';
// HUD "Amee · …" của extension: viên nhỏ, kéo thả được, tự chọn chỗ không che nút/ô nhập/chữ của Gemini.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../extension/hud.js');
const { documentFrom } = require('./helpers/minidom.cjs');

test('clampPosition keeps the HUD fully inside the viewport with a margin', () => {
  assert.deepEqual(H.clampPosition({ left: -50, top: 9999 }, 1000, 700, 200, 24, 8), { left: 8, top: 668 });
  assert.deepEqual(H.clampPosition({ left: 990, top: -3 }, 1000, 700, 200, 24, 8), { left: 792, top: 8 });
  assert.deepEqual(H.clampPosition({ left: 300.4, top: 200.6 }, 1000, 700, 200, 24, 8), { left: 300, top: 201 });
  // Khung nhìn nhỏ hơn HUD: dính mép trái/trên chứ không ra số âm.
  assert.deepEqual(H.clampPosition({ left: 50, top: 50 }, 100, 20, 200, 24, 8), { left: 8, top: 8 });
});

test('candidatePositions lists every spot inside the viewport, bottom-right first', () => {
  const c = H.candidatePositions(1000, 700, 200, 24, 8);
  assert.equal(c.length, H.CANDIDATES.length);
  assert.deepEqual(c[0], { name: 'bottom-right', left: 792, top: 668 });
  assert.deepEqual(c.find(x => x.name === 'top-center'), { name: 'top-center', left: 400, top: 8 });
  for (const p of c) {
    assert.ok(p.left >= 8 && p.left + 200 <= 992 && p.top >= 8 && p.top + 24 <= 692, p.name);
  }
});

test('choosePosition skips spots that cover page controls and keeps the first free one', () => {
  // Ô nhập + nút Gửi chiếm cả dải dưới; góc trên phải có ảnh đại diện.
  const blocked = [{ left: 0, top: 600, right: 1000, bottom: 700 }, { left: 900, top: 0, right: 1000, bottom: 60 }];
  const score = pos => H.samplePoints({ left: pos.left, top: pos.top, width: 200, height: 24 })
    .filter(p => blocked.some(b => p.x >= b.left && p.x < b.right && p.y >= b.top && p.y < b.bottom)).length;
  const best = H.choosePosition({ vw: 1000, vh: 700, w: 200, h: 24, margin: 8, score });
  assert.equal(best.name, 'top-center');
  assert.equal(best.score, 0);
  // Không còn chỗ trống: lấy chỗ ít che nhất, hoà thì chỗ đứng trước.
  const partial = H.choosePosition({ vw: 1000, vh: 700, w: 200, h: 24, score: pos => (pos.top < 100 ? 3 : 5) });
  assert.equal(partial.name, 'top-center');
  assert.equal(partial.score, 3);
});

test('samplePoints covers the rectangle corners-in and the centre row', () => {
  const pts = H.samplePoints({ left: 10, top: 20, width: 100, height: 30 }, 4, 2);
  assert.equal(pts.length, 8);
  assert.deepEqual(pts[0], { x: 12, y: 22 });
  assert.deepEqual(pts[7], { x: 108, y: 48 });
  assert.deepEqual(H.samplePoints({ left: 0, top: 0, width: 10, height: 10 }, 1, 1), [{ x: 5, y: 5 }]);
});

test('isBlockingElement: buttons, inputs and visible text block; empty layout boxes and own UI do not', () => {
  const doc = documentFrom(
    ['div', { id: 'layout' }, ['div', { id: 'empty' }]],
    ['button', { id: 'send' }, ['span', { id: 'icon' }]],
    ['rich-textarea', {}, ['div', { id: 'editor', contenteditable: 'true' }]],
    ['p', { id: 'text' }, 'Câu trả lời của Gemini'],
    ['div', { id: 'gps-bridge-hud' }, ['span', { id: 'own' }, 'Amee']]
  );
  const $ = id => doc.querySelector('[id="' + id + '"]');
  const own = el => Boolean(el.closest && el.closest('[id="gps-bridge-hud"]'));
  assert.equal(H.isBlockingElement($('layout'), own), false);
  assert.equal(H.isBlockingElement($('empty'), own), false);
  assert.equal(H.isBlockingElement($('icon'), own), true, 'inside a button');
  assert.equal(H.isBlockingElement($('editor'), own), true);
  assert.equal(H.isBlockingElement($('text'), own), true);
  assert.equal(H.isBlockingElement($('own'), own), false);
  assert.equal(H.isBlockingElement(null, own), false);
});

test('sanitizeSaved accepts only finite numbers', () => {
  assert.deepEqual(H.sanitizeSaved({ left: 12.6, top: '40' }), { left: 13, top: 40 });
  assert.equal(H.sanitizeSaved({ left: 'x', top: 1 }), null);
  assert.equal(H.sanitizeSaved(null), null);
  assert.equal(H.sanitizeSaved({ left: Infinity, top: 0 }), null);
});

test('manifest loads hud.js before content.js, and the HUD is compact and draggable', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/manifest.json'), 'utf8'));
  const js = manifest.content_scripts[0].js;
  assert.ok(js.includes('hud.js') && js.indexOf('hud.js') < js.indexOf('content.js'));
  const src = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  const hud = src.slice(src.indexOf('function addHud()'), src.indexOf('// ---- Chẩn đoán bộ chọn'));
  assert.match(hud, /pointerdown/);
  assert.match(hud, /maxWidth: '230px'/);
  assert.match(hud, /hudMenu\.append\(button, diagBtn, autoBtn\)/, 'actions live in the ⋯ menu, not on the pill');
  assert.match(src, /chrome\.storage\?\.local\?\.set\(\{ \[HUD_POS_KEY\]/, 'dragged position is kept in extension storage, not page localStorage');
});
