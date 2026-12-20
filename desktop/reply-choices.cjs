'use strict';
const { topLevelFences } = require('./agent-protocol.cjs');

// Only offer short, complete answers. Never turn a code sample, checklist or ordinary summary into buttons.
const CUE = /(?:chọn|phương án|bạn muốn|bạn thích|\b(?:choose|select|pick|options?|prefer|would you like)\b)/iu;
const ITEM = /^(?:[-*+•]\s+|(?:\(?[1-9A-F][.):]|\[[1-9A-F]\])\s+)(.+)$/i;

function listChoices(text, explicit = false) {
  const { lines, blocks } = topLevelFences(text);
  // Read only the final list, optionally followed by one question.
  const start = (blocks.at(-1)?.end ?? -1) + 1;
  const tail = lines.slice(start).map((raw, i) => {
    const plain = raw.trim().replace(/\*\*([^*]+)\*\*/g, '$1');
    const match = !/^(?: {4}|\t)/.test(raw) && ITEM.exec(plain);
    return { plain, item: match ? match[1].trim() : '', index: start + i };
  }).filter(line => line.plain);
  if (!tail.length) return null;
  const after = tail.at(-1).item ? '' : tail.pop().plain;
  const items = [];
  let first;
  while (tail.at(-1)?.item) {
    first = tail.pop();
    items.unshift(first.item);
    if (items.length > 6) return null;
  }
  const before = tail.at(-1)?.plain || '';
  if (!items.length) {
    // A short binary question can be unambiguous even without a list.
    const pair = /^(?:(?:bạn )?(?:(?:muốn )?(?:chọn|dùng|sử dụng)|muốn|thích)|would you like|do you prefer|choose|use)\s+([^?,:]{1,60}?)\s+(?:hay|hoặc|or)\s+([^?,:]{1,60})\s*\?$/iu.exec(after);
    if (!pair || /\s(?:hay|hoặc|or)\s/iu.test(pair[2])) return null;
    items.push(pair[1].trim(), pair[2].trim());
  } else if (!explicit && !CUE.test(before) && !CUE.test(after)) return null;
  if (items.length < 2 || new Set(items).size !== items.length) return null;
  if (items.some(it => !it || it.length > 200 || /^\[[ x~✓]\]/i.test(it) || /[\x00-\x1f\x7f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/.test(it))) return null;
  // Keep the complete question in the conversation, display its trailing options only once.
  const prompt = explicit && first && !after ? lines.slice(0, first.index).join('\n').trim() : '';
  return prompt ? { title: '', items, prompt } : { title: '', items };
}

function agentChoices(run, steps, native) {
  if (run.status !== 'waiting_user' && run.status !== 'done') return null;
  const index = steps.findLastIndex(s => s.type !== 'info');
  const step = steps[index];
  if (!step) return null;
  let choices;
  if (run.question && step.tool === 'ask_user') {
    // Some models put the options just above the ask_user block.
    choices = listChoices(run.question, true);
    if (!choices && steps[index - 1]?.type === 'assistant') choices = listChoices(steps[index - 1].text);
  } else if (!run.question && (step.type === 'assistant' || (step.tool === 'finish' && step.status === 'done'))) {
    choices = listChoices(step.output || step.text);
  } else return null;
  choices ||= native;
  return choices ? { ...choices, replyTo: step.id } : null;
}

function cliChoices(state) {
  if (state.status !== 'done' || state.pending || state.freshNext) return null;
  const last = state.items.findLast(it => it.role !== 'info' && it.role !== 'changes');
  if (last?.role !== 'assistant' || last.status === 'failed' || last.status === 'stopped') return null;
  const choices = listChoices(last.text);
  return choices ? { ...choices, replyTo: last.id } : null;
}

function checkChoice(choices, replyTo, text) {
  if (!choices || choices.replyTo !== replyTo || !choices.items.includes(text)) {
    throw new Error('Lựa chọn này đã hết hạn. Hãy xem câu trả lời mới nhất.');
  }
}

module.exports = { listChoices, agentChoices, cliChoices, checkChoice };
