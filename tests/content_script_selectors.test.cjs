'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('extension content.js contains multi-language send selectors including Vietnamese', () => {
  // Selector đã chuyển sang extension/selectors.js (Giai đoạn 2 mục 1); kiểm tra trên cả hai file.
  const contentScript = ['selectors.js', 'content.js'].map(f => fs.readFileSync(path.join(__dirname, '../extension', f), 'utf8')).join('\n');

  // Multi-language send selectors
  assert.ok(contentScript.includes('button[aria-label*="Gửi" i]'), 'Must support Vietnamese aria-label="Gửi"');
  assert.ok(contentScript.includes('button[aria-label*="Send" i]'), 'Must support English aria-label="Send"');
  assert.ok(contentScript.includes('div[class*="send-button-container"] button'), 'Must support send-button-container wrapper');
  assert.ok(contentScript.includes('data-test-id="send-button"') || contentScript.includes('data-testid="send-button"'), 'Must support test IDs');

  // Retry polling & fallback mechanism
  assert.ok(contentScript.includes('waitForSendButton'), 'Must wait for button asynchronously');
  assert.ok(contentScript.includes('triggerEnter'), 'Must have Enter key trigger fallback');
  assert.ok(contentScript.includes('ClipboardEvent'), 'Must support synthetic clipboard paste for Quill');

  // Multi-language stop generating selectors
  assert.ok(contentScript.includes('button[aria-label*="Dừng" i]'), 'Must detect Vietnamese Stop button');
});

test('extension content.js avoids innerHTML XSS, sanitizes FILE paths, preserves Quill indentation/newlines, and styles.css has no external font leak', () => {
  const raw = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  assert.equal(/\.innerHTML\s*=/.test(raw), false, 'content.js must never assign untrusted strings to innerHTML');
  assert.ok(raw.includes('sanitizeTargetPath'), 'content.js must sanitize FILE comment paths');
  assert.ok(raw.includes('S.findStopButton(document'), 'cancelled jobs should trigger Gemini Stop button');

  // Extract and execute pure helpers sanitizeTargetPath and formatToSafeQuillHtml in a sandbox
  const vm = require('node:vm');
  const sanitizeMatch = raw.match(/function sanitizeTargetPath\(raw\)\s*\{[\s\S]*?\r?\n  \}/);
  const quillMatch = raw.match(/function formatToSafeQuillHtml\(text\)\s*\{[\s\S]*?\r?\n  \}/);
  assert.ok(sanitizeMatch && quillMatch, 'helpers should be extractable');
  const ctx = {};
  vm.runInNewContext(`${sanitizeMatch[0]}\n${quillMatch[0]}\nthis.sanitizeTargetPath = sanitizeTargetPath; this.formatToSafeQuillHtml = formatToSafeQuillHtml;`, ctx);

  assert.equal(ctx.sanitizeTargetPath('src/components/App.tsx'), 'src/components/App.tsx');
  assert.equal(ctx.sanitizeTargetPath('<img src=x onerror=alert(1)>'), '');
  assert.equal(ctx.sanitizeTargetPath('../../etc/passwd'), '');
  assert.equal(ctx.sanitizeTargetPath('/abs/path.ts'), '');

  const html = ctx.formatToSafeQuillHtml('line1\n\n    indented <tag>');
  assert.equal(html, '<p>line1<br><br>&nbsp;&nbsp;&nbsp;&nbsp;indented &lt;tag&gt;</p>');

  const css = fs.readFileSync(path.join(__dirname, '../src/styles.css'), 'utf8');
  assert.equal(/fonts\.googleapis\.com/i.test(css), false, 'styles.css must not leak startup requests to Google Fonts');
});
