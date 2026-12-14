'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../desktop/studio/images.cjs');

const noise = (w, h, alpha) => { const m = I.create(w, h); let s = 7; for (let i = 0; i < m.data.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; m.data[i] = i % 4 === 3 && !alpha ? 255 : s >> 16; } return m; };

test('PNG ghi rồi đọc lại giữ nguyên từng điểm (có và không có trong suốt)', () => {
  for (const a of [true, false]) { const m = noise(37, 21, a), r = I.decodePng(I.encodePng(m)); assert.deepEqual([r.w, r.h], [37, 21]); assert.ok(I.compare(m, r).changed === 0); assert.deepEqual(Buffer.from(r.data), Buffer.from(m.data)); }
});
test('từ chối tệp không phải PNG, ảnh khai kích thước quá lớn và ảnh cụt', () => {
  assert.throws(() => I.decodePng(Buffer.from('hello world, not a png at all.......')), /PNG/);
  const big = I.encodePng(I.create(2, 2)); big.writeUInt32BE(100_000, 16); big.writeUInt32BE(100_000, 20);
  assert.throws(() => I.decodePng(big), /quá lớn/);
  const cut = I.encodePng(noise(40, 40)); cut.writeUInt32BE(4000, 20);
  assert.throws(() => I.decodePng(cut));
});
test('thu phóng: nearest giữ đúng màu pixel art; thu nhỏ không kéo màu nền trong suốt vào viền', () => {
  const m = I.create(2, 1); m.data.set([255, 0, 0, 255, 0, 0, 255, 255]);
  const up = I.resize(m, 8, 4, { nearest: true });
  assert.deepEqual([...up.data.slice(0, 4), ...up.data.slice(28, 32)], [255, 0, 0, 255, 0, 0, 255, 255]);
  const e = I.create(4, 4); for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) e.data.set([200, 100, 50, 255], (y * 4 + x) * 4);
  const s = I.resize(e, 2, 2);
  assert.ok(s.data[0] === 200 && s.data[4] === 200 && s.data[7] < 255, 'màu không bị pha đen');
});
test('so ảnh chỉ đúng vùng đổi; bảng ảnh có nhãn đúng cỡ', () => {
  const a = noise(20, 20), b = { ...a, data: a.data.slice() };
  I.rect(b, 5, 6, 3, 2, [1, 2, 3]);
  assert.deepEqual(I.compare(a, b).box, { x: 5, y: 6, w: 3, h: 2 });
  const sheet = I.contactSheet([{ img: a, label: 'Trước' }, { img: b, label: 'Sau' }, { img: a, label: 'Mặt bên' }], { cols: 2, cell: 100, title: 'Rương' });
  assert.deepEqual([sheet.w, sheet.h], [200, 26 + 2 * 122]);
  assert.ok(I.decodePng(I.encodePng(sheet)));
});
