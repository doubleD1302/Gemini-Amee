'use strict';
// content.js: vòng poll phải tự nối tiếp (không phụ thuộc setInterval) để tab Gemini nằm nền không bị Studio coi là mất kết nối.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'extension', 'content.js'), 'utf8');

test('content.js drives long-polling with a self-chaining loop, not setInterval(poll)', () => {
  assert.doesNotMatch(src, /setInterval\(\s*poll\b/, 'setInterval(poll) leaves gaps of up to a minute in throttled background tabs');
  assert.match(src, /async function pollLoop\(\)/);
  assert.match(src, /void pollLoop\(\);/);
  // sau một long-poll thành công phải hỏi lại ngay (continue), chỉ nghỉ khi Studio trả quá nhanh
  const loop = src.slice(src.indexOf('async function pollLoop()'), src.indexOf("const kick ="));
  assert.match(loop, /outcome === 'ok'/);
  assert.match(loop, /continue;/);
  assert.match(loop, /outcome === 'stale'\) \{ await refreshWhenIdle\(\); return; \}/, 'a stale script (extension reloaded) stops instead of spinning');
  // tự F5 chỉ khi rảnh: không có job, Gemini không đang trả lời, ô nhập trống
  const refresh = src.slice(src.indexOf('async function refreshWhenIdle()'), src.indexOf('async function pollLoop()'));
  assert.match(refresh, /!active && !busyGenerating\(\) && !hasDraft\(\)/);
  assert.match(refresh, /location\.reload\(\)/);
});

test('poll() reports an outcome and the page wakes the loop on focus/visibility and holds a keep-alive Web Lock', () => {
  const pollFn = src.slice(src.indexOf('async function poll()'), src.indexOf('let wakeLoop'));
  for (const v of ["'busy'", "'error'", "'stale'", 'return outcome;']) assert(pollFn.includes(v), v);
  assert.match(src, /addEventListener\('visibilitychange', kick\)/);
  assert.match(src, /addEventListener\('focus', kick\)/);
  assert.match(src, /navigator\.locks\?\.request\(/);
});
