'use strict';
// Tiến trình suy nghĩ + gợi ý bước tiếp theo của Gemini. Phần DOM chạy trên ẢNH CHỤP THẬT (tests/fixtures/gemini-thinking-2026-12.json).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../extension/selectors.js');
const { htmlToMarkdown } = require('../extension/md.js');
const { documentFrom, build } = require('./helpers/minidom.cjs');
const { cleanThoughts, cleanSuggestions, Bridge } = require('../desktop/bridge.cjs');
const fx = require('./fixtures/gemini-thinking-2026-12.json');

const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('selectors: reads the thinking step Gemini shows while answering, and nothing once it is done', () => {
  const live = build(fx.thinking);
  assert.equal(S.readThinkingStep(live), 'Calculating whether 391 is prime using a difference of squares method');
  assert.equal(S.readThinkingStep(build(fx.thinkingDone)), '', 'empty overlay after the answer');
  assert.equal(S.readThinkingStep(null), '');
});

test('selectors: finds the follow-up suggestions (title + buttons) inside the answer', () => {
  const doc = documentFrom(['model-response', {}, ['div', { class: 'markdown' }, ['p', {}, 'Trả lời.'], fx.elicitations]]);
  const r = S.findElicitations(doc);
  assert.equal(r.title, 'Từ phép phân tích 391 = 17 x 23, bạn có thể tìm hiểu tiếp theo 3 hướng sau:');
  assert.deepEqual(r.items, ['Tìm hiểu phương pháp phân tích thừa số Fermat', 'Khám phá cách kiểm tra nhanh số nguyên tố', 'Khám phá số nửa nguyên tố trong RSA']);
  assert.equal(S.findElicitations(build(fx.thinkingDone)), null);
});

test('Markdown stays empty during thinking and leaves suggestions and accessibility labels out of the answer', () => {
  assert.equal(htmlToMarkdown(build(fx.thinking)), '');
  assert.equal(htmlToMarkdown(build(['model-response', {}, ['p', {}, 'Trả lời.'], fx.elicitations])), 'Trả lời.');
  assert.equal(htmlToMarkdown(build(fx.thinkingDone)), '391 = 17 × 23 nên không phải số nguyên tố.');
});

test('bridge sanitises thoughts and suggestions (plain text, bounded, de-duplicated)', () => {
  assert.equal(cleanThoughts('x'), null);
  const t = cleanThoughts(['  Bước 1 ', 'Bước 1', 'Bước\u0000 2‮', 7, '', ...Array.from({ length: 60 }, (_, i) => `b${i}`)]);
  assert.equal(t.length, 40, 'keeps the last 40 steps');
  assert.equal(t[t.length - 1], 'b59');
  assert.deepEqual(cleanThoughts(['A', 'A', 'B']), ['A', 'B']);
  assert.equal(cleanThoughts(['x'.repeat(900)])[0].length, 600);
  assert.equal(cleanSuggestions(null), null);
  assert.equal(cleanSuggestions({ items: [] }), null);
  const s = cleanSuggestions({ title: 'Tiếp theo:', items: ['a', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'y'.repeat(500)] });
  assert.deepEqual(s.items.slice(0, 2), ['a', 'b']);
  assert.equal(s.items.length, 6);
  assert.equal(s.title, 'Tiếp theo:');
});

test('bridge /v1/result keeps thoughts on every update and suggestions only on the final answer', async () => {
  const b = new Bridge({ port: 0 });
  await b.start();
  const { url, token } = b.info();
  const send = body => fetch(url + '/v1/result', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }).then(r => r.json());
  const events = [];
  b.on('job', j => events.push(j));
  try {
    const job = b.enqueue('q', 'p', []);
    await send({ id: job.id, status: 'sent', text: 'Gemini đang suy nghĩ…', thoughts: ['Đọc câu hỏi'], thinkingMs: 900, suggestions: { items: ['bỏ qua khi chưa xong'] } });
    let j = b.getJob(job.id);
    assert.deepEqual(j.thoughts, ['Đọc câu hỏi']);
    assert.equal(j.thinkingMs, 900);
    assert.equal(j.suggestions, undefined, 'suggestions only on final');
    await send({ id: job.id, status: 'final', text: 'Xong.', thoughts: ['Đọc câu hỏi', 'Soạn trả lời'], suggestions: { title: 'Tiếp:', items: ['Hỏi thêm'] } });
    j = b.getJob(job.id);
    assert.deepEqual(j.thoughts, ['Đọc câu hỏi', 'Soạn trả lời']);
    assert.deepEqual(j.suggestions, { title: 'Tiếp:', items: ['Hỏi thêm'] });
    assert.ok(events.some(e => e.suggestions && e.suggestions.items[0] === 'Hỏi thêm'), 'job event carries the suggestions');
  } finally {
    await b.stop();
  }
});

test('content.js reports thinking steps as they appear and sends suggestions with the final answer', () => {
  const src = read('extension/content.js');
  assert.match(src, /S\.readThinkingStep\(lastResponseEl\(\)\)/);
  assert.match(src, /report\('sent', [^;]*thinkingExtra\(\)\)/);
  assert.match(src, /report\('streaming', text, thinkingExtra\(\)\)/);
  assert.match(src, /S\.findElicitations\(lastResponseEl\(\)\)/);
  assert.match(src, /report\('final', text, \{ \.\.\.thinkingExtra\(\)/);
});

test('only short, distinct alternatives in a choice prompt are offered as replies', () => {
  const { listChoices, agentChoices } = require('../desktop/reply-choices.cjs');
  assert.deepEqual(listChoices('**Chọn một phương án**\n\n- **Tối**\n- Sáng').items, ['Tối', 'Sáng']);
  assert.deepEqual(listChoices('A. One\nB. Two\n\nWhich do you prefer?').items, ['One', 'Two']);
  assert.deepEqual(listChoices('Bạn muốn dùng React hay Vue?').items, ['React', 'Vue']);
  const steps = [{ type: 'assistant', text: 'Chọn giao diện?\n1. Tối\n2. Sáng' }, { type: 'tool', tool: 'ask_user', id: 'ask' }];
  assert.deepEqual(agentChoices({ status: 'waiting_user', question: 'Bạn thích kiểu nào?' }, steps).items, ['Tối', 'Sáng']);
  assert.equal(agentChoices({ status: 'waiting_approval' }, steps), null);
  for (const text of [
    'Hoàn thành\n1. Giao diện\n2. Kiểm thử',
    'Chọn nội dung\n- [ ] Viết tài liệu\n- [x] Kiểm thử',
    'Chọn gì?\n```txt\n1. Một\n2. Hai\n```',
    'Choose\n- Same\n- Same',
    'Choose\n- Only one',
    'Choose\n- A\n- ' + 'x'.repeat(201),
    'Choose\n- A\n- B\n- C\n- D\n- E\n- F\n- G',
    'Choose\n- A\n- B\n- C\u202e'
  ]) assert.equal(listChoices(text), null, text);
});

test('UI: thinking timeline + clickable suggestions are rendered as plain text and only on the latest answer', () => {
  const ui = read('src/components/ResponseExtras.tsx');
  assert.doesNotMatch(ui, /dangerouslySetInnerHTML|innerHTML/);
  const app = read('src/App.tsx');
  assert.match(app, /<ThinkingSteps steps=\{msg\.thoughts\}/);
  assert.match(app, /msg\.id === messages\[messages\.length - 1\]\?\.id/);
  assert.match(app, /onPick=\{text => \{ setAgentMode\(false\); void sendMessage\(text\); \}\}/);
});
