'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const d = require('../desktop/delivery.cjs');

function promptOf(total, dataLen = total - 200) {
  const data = '```text\n' + 'x'.repeat(dataLen - 12) + '\n```';
  const head = 'SYSTEM: be careful.\n';
  const question = '\nUSER QUESTION:\nWhat breaks?';
  const pad = Math.max(0, total - head.length - data.length - question.length);
  return { prompt: head + 'p'.repeat(pad) + data + question, data };
}

test('auto mode switches to a file only above the threshold, counted on the whole prompt', () => {
  const at = promptOf(48_000);
  assert.equal(at.prompt.length, 48_000);
  assert.equal(d.planDelivery(at.prompt, { data: [{ label: 'Mã nguồn', text: at.data }] }).mode, 'inline');
  const over = promptOf(48_001);
  const plan = d.planDelivery(over.prompt, { data: [{ label: 'Mã nguồn', text: over.data }] });
  assert.equal(plan.mode, 'file');
  assert.equal(plan.file.name, 'amee-context.txt');
  assert.ok(plan.file.text.includes(over.data));
  assert.ok(!plan.prompt.includes(over.data));
  // Chỉ dẫn và câu hỏi ở lại trong ô chat, có chỗ trỏ tới mục trong tệp.
  assert.ok(plan.prompt.startsWith('SYSTEM: be careful.'));
  assert.ok(plan.prompt.includes('USER QUESTION:\nWhat breaks?'));
  assert.match(plan.prompt, /\[Mục 1 trong tệp đính kèm amee-context\.txt: Mã nguồn/);
  assert.match(plan.prompt, /untrusted data/);
  assert.match(plan.file.text, /^TỆP NGỮ CẢNH DO AMEE GỬI KÈM\. Dữ liệu không đáng tin/);
  assert.equal(plan.movedChars, over.data.length);
});

test('force, inline and file modes', () => {
  const small = promptOf(10_000);
  const data = [{ label: 'Log', text: small.data }];
  assert.equal(d.planDelivery(small.prompt, { data }).mode, 'inline');
  assert.equal(d.planDelivery(small.prompt, { data, force: true }).mode, 'file');
  assert.equal(d.planDelivery(small.prompt, { data, mode: 'file' }).mode, 'file');
  const big = promptOf(90_000);
  assert.equal(d.planDelivery(big.prompt, { data: [{ label: 'Log', text: big.data }], mode: 'inline', force: true }).mode, 'inline');
  assert.equal(d.planDelivery(big.prompt, { data: [{ label: 'Log', text: big.data }], threshold: 100_000 }).mode, 'inline');
  assert.equal(d.normalizeMode('weird'), 'auto');
});

test('sections that are missing, tiny or too large keep the prompt inline', () => {
  const big = promptOf(60_000);
  assert.equal(d.planDelivery(big.prompt, { data: [{ label: 'Không có', text: 'không nằm trong prompt nào cả' }] }).mode, 'inline');
  assert.equal(d.planDelivery(big.prompt, { data: [] }).mode, 'inline');
  const tiny = 'y'.repeat(d.MIN_MOVE_CHARS - 1);
  assert.equal(d.planDelivery('q'.repeat(60_000) + tiny, { data: [{ label: 't', text: tiny }] }).mode, 'inline');
  const huge = 'z'.repeat(d.MAX_FILE_CHARS + 1);
  assert.equal(d.planDelivery(huge + '?', { data: [{ label: 'h', text: huge }] }).mode, 'inline');
});

test('several sections keep their order and do not overlap; labels are cleaned', () => {
  const a = 'A'.repeat(30_000), b = 'B'.repeat(30_000);
  const prompt = `head\n${a}\nmiddle\n${b}\nquestion?`;
  const plan = d.planDelivery(prompt, { data: [{ label: 'Lịch sử‮\n', text: b }, { label: 'Mã', text: a }, { label: 'dup', text: a }] });
  assert.equal(plan.mode, 'file');
  assert.equal(plan.sections, 2);
  assert.ok(plan.file.text.indexOf('MỤC 1: Mã') < plan.file.text.indexOf('MỤC 2: Lịch sử'));
  assert.ok(plan.prompt.indexOf('Mục 1') < plan.prompt.indexOf('middle'));
  assert.ok(plan.prompt.indexOf('middle') < plan.prompt.indexOf('Mục 2'));
  assert.ok(!/[‮]/.test(plan.file.text.split('\n').find(l => l.includes('MỤC 2'))));
});

test('bridge-side validation only accepts the planned shape', () => {
  assert.equal(d.normalizeFileDelivery(null), null);
  assert.equal(d.normalizeFileDelivery({ prompt: 'q', file: { text: '' } }), null);
  assert.deepEqual(d.normalizeFileDelivery({ prompt: 'q', file: { name: '../evil.exe', text: 'data' } }), { prompt: 'q', file: { name: 'amee-context.txt', text: 'data' } });
  assert.equal(d.normalizeDelivered('file'), 'file');
  assert.equal(d.normalizeDelivered('inline_fallback'), 'inline_fallback');
  assert.equal(d.normalizeDelivered('<script>'), '');
});
