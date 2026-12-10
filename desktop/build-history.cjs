'use strict';

const path = require('node:path');
const { stripVTControlCharacters } = require('node:util');
const maxErrors = 10;
const editTools = new Set(['edit_file', 'write_file', 'delete_file']);

function parseErrors(output, root) {
  const errors = [];
  const seen = new Set();
  const lines = stripVTControlCharacters(String(output || '')).split(/\r?\n/);
  for (const raw of lines) {
    const text = raw.trim().slice(0, 2000);
    if (/^at\s+/.test(text)) continue; // Stack frames describe callers, not separate errors.
    // tsc/MSBuild use file(line,column); Go, GCC, Vite and tsc --pretty use file:line:column.
    const match = /^(.+?\.[\w+-]+)(?:\((\d+)(?:,(\d+))?\)|:(\d+)(?::(\d+))?)\s*(?:[:\-]\s*)?(?:fatal\s+)?(?:error\s*[: ]\s*)?(?:([A-Z]+\d{2,})\s*:\s*)?(.+)$/i.exec(text);
    const global = !match && /^(?:error\s+)([A-Z]+\d+)\s*:\s*(.+)$/i.exec(text);
    if ((!match && !global) || /(?:\):|:\d+:?)\s*warning\b/i.test(text)) continue;
    let file = match ? match[1].trim() : '';
    if (file && path.isAbsolute(file)) file = path.relative(root, file);
    file = file.replace(/\\/g, '/').replace(/^\.\//, '').slice(0, 300);
    const line = Number(match?.[2] || match?.[4]) || 0;
    const code = (match?.[6] || global?.[1] || '').slice(0, 32);
    const message = (match?.[7] || global?.[2] || '').trim().slice(0, 320);
    if (!message) continue;
    const key = JSON.stringify([file, line, code, message]);
    if (seen.has(key)) continue;
    seen.add(key);
    errors.push({ file, line, code, message });
    if (errors.length === maxErrors) break;
  }
  if (!errors.length) {
    const fallback = lines.map(l => l.trim()).find(l => /\b(error|failed|fatal|exception)\b/i.test(l) && !/^npm (?:err!|error)\s+(?:code|path|command|lifecycle)/i.test(l));
    if (fallback) errors.push({ file: '', line: 0, code: '', message: fallback.slice(0, 320) });
  }
  return errors;
}

function checkAttempt(steps, step, command, result, root) {
  const previous = steps.findLast(s => s !== step && s.buildCheck?.command === command);
  const edited = new Set();
  const stop = steps.indexOf(step);
  for (let i = steps.indexOf(previous) + 1; i < stop; i++) {
    const s = steps[i];
    if (s.status === 'done' && editTools.has(s.tool) && s.label) edited.add(s.label);
  }
  const old = [...(previous?.buildCheck.errors || [])];
  const errors = result.ok === false ? parseErrors(result.output, root) : [];
  for (const error of errors) {
    // Match one occurrence at a time. Inserting lines can move the same diagnostic.
    const same = e => e.file === error.file && e.code === error.code && e.message === error.message;
    let idx = old.findIndex(e => same(e) && e.line === error.line);
    if (idx < 0) idx = old.findIndex(same);
    error.streak = idx < 0 ? 1 : old.splice(idx, 1)[0].streak + 1;
  }
  return { command, attempt: (previous?.buildCheck.attempt || 0) + 1, edits: [...edited].slice(-12), errors };
}

function repeatNote(check) {
  const repeated = check?.errors.filter(e => e.streak > 1) || [];
  if (!repeated.length) return '';
  return '\nLỗi còn lặp qua các lần kiểm tra. Xem lại nguyên nhân trước khi sửa tiếp:\n' +
    repeated.map(e => '- ' + [e.file && e.file + ':' + e.line, e.code, e.message].filter(Boolean).join(' ') + ' (' + e.streak + ' lần)').join('\n');
}

// Session files are untrusted. Older sessions have no check history.
function restoreCheck(raw) {
  if (!raw || typeof raw.command !== 'string' || !Number.isSafeInteger(raw.attempt) || raw.attempt < 1) return undefined;
  const str = (v, limit) => typeof v === 'string' ? v.slice(0, limit) : '';
  return { command: raw.command.slice(0, 1000), attempt: raw.attempt,
    edits: (Array.isArray(raw.edits) ? raw.edits : []).slice(-12).map(e => str(e, 300)).filter(Boolean),
    errors: (Array.isArray(raw.errors) ? raw.errors : []).slice(0, maxErrors).filter(e => e && typeof e.message === 'string')
      .map(e => ({ file: str(e.file, 300), line: Number.isSafeInteger(e.line) && e.line > 0 ? e.line : 0, code: str(e.code, 32),
        message: str(e.message, 320), streak: Number.isSafeInteger(e.streak) && e.streak > 0 ? e.streak : 1 })) };
}
module.exports = { checkAttempt, repeatNote, restoreCheck };
