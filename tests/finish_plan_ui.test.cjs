'use strict';
// Tin nhắn hoàn thành (finish) và kế hoạch luôn hiện ở tab Agent: kiểm tra mã giao diện + prompt.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('finish renders as an in-chat completion message (desktop + phone), not a collapsed tool card', () => {
  const panel = read('src/components/AgentPanel.tsx');
  assert.match(panel, /step\.tool === 'finish' && step\.status === 'done'\) return <FinishMessage/);
  assert.match(panel, /Đã hoàn thành/);
  assert.match(panel, /changedFilesBefore\(stepList, i\)/);
  const phone = read('desktop/remote-ui/app.js');
  assert.match(phone, /s\.tool === 'finish' && s\.status === 'done'/);
  const { buildSystemPrompt } = require('../desktop/agent-protocol.cjs');
  assert.equal(typeof buildSystemPrompt, 'function');
});

test('the system prompt asks for the finish body to be the user-facing completion message', () => {
  const src = read('desktop/agent-protocol.cjs');
  assert.match(src, /phần thân của `finish` là TIN NHẮN HOÀN THÀNH/);
});

test('plan is always shown in the right-hand Agent tab and not duplicated in the transcript while that tab is open', () => {
  const panel = read('src/components/AgentPanel.tsx');
  const tools = panel.slice(panel.indexOf('if (isTools) {'), panel.indexOf('return (', panel.indexOf('if (isTools) {') + 200));
  assert.match(tools, /agent-plan-dock/);
  assert.match(tools, /<PlanChecklist plan=\{state\.plan\} \/>/);
  assert.match(tools, /Kế hoạch của Agent sẽ hiện ở đây/);
  assert.match(panel, /hasRun && !hidePlan && state\.plan/);
  const app = read('src/App.tsx');
  assert.match(app, /hidePlan=\{rightInspectorOpen && inspectorTab === 'agent'\}/);
  assert.match(app, /planAutoOpenedRef\.current !== planKey/);
});

test('agent intro matches the "run commands" switch, and an unresponsive extension shows a notice with an "open Gemini" button', () => {
  const panel = read('src/components/AgentPanel.tsx');
  assert.doesNotMatch(panel, /hoàn tác được<\/b>; lệnh terminal luôn hỏi bạn trước\.<\/p>/, 'the intro must not claim commands always ask while full-auto is on');
  assert.match(panel, /state\.policy\.autoExec \? 'lệnh terminal tự chạy, lệnh nguy hiểm vẫn hỏi bạn trước\.' : 'lệnh terminal luôn hỏi bạn trước\.'/);
  // Thông báo nằm trong thẻ hoạt động của Agent (AgentActivity) khi đang chờ Gemini.
  const live = panel.slice(panel.indexOf('<AgentActivity'), panel.indexOf('</AgentActivity>'));
  assert.match(live, /\{waitingForGemini && !connected && \(/);
  assert.match(live, /Extension không phản hồi/);
  assert.match(live, /window\.studio\.openGemini\('default'\)/);
});
