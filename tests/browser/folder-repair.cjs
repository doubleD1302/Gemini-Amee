const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium, _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('desktop folder preview and selector repair through real preload, bridge and extension', { timeout: 65000 }, async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-folder-repair-'));
  const profile = path.join(temp, 'profile'), project = path.join(temp, 'project');
  fs.mkdirSync(path.join(project, 'UI kit'), { recursive: true });
  fs.writeFileSync(path.join(project, 'UI kit', 'button.ts'), 'export const button = 1;');
  new ProjectStore(path.join(profile, 'projects.json')).openFolder(project);
  const app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve('.'), '--user-data-dir=' + profile] });
  let browser;
  t.after(async () => {
    try { await browser?.close(); } finally { await app.close(); }
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });
  const page = await app.firstWindow();
  await page.evaluate(() => { localStorage.setItem('gps.uiLang', 'vi'); localStorage.setItem('gps_seen_onboarding', 'true'); });
  await page.reload();
  const composer = page.getByRole('textbox', { name: 'Câu hỏi cho Gemini' });
  await composer.fill('@UI');
  await page.getByRole('option', { name: 'UI kit/' }).click();
  await expect(composer).toHaveValue('@"UI kit/" ');
  await expect(page.getByText('Thư mục ghim · 1 file chọn · 0 file lược · 24 ký tự')).toBeVisible();
  const pairing = await page.evaluate(async () => JSON.parse(await window.studio.pairInfo()));
  const ext = path.resolve('extension');
  browser = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true,
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext] });
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  await worker.evaluate(pairing => chrome.storage.local.set({ pairing }), pairing);
  await browser.route('https://gemini.google.com/**', route => route.fulfill({ contentType: 'text/html', body:
    '<textarea class="new-composer"></textarea><button aria-label="Send message">Send</button><script>document.querySelector("button").onclick = () => { const q = document.createElement("user-query"); q.textContent = document.querySelector("textarea").value; document.body.append(q); const r = document.createElement("model-response"); r.textContent = "Completed folder review"; document.body.append(r); document.querySelector("textarea").value = ""; }</script>' }));
  const gemini = await browser.newPage();
  await gemini.goto('https://gemini.google.com/app');
  await page.locator('.status-pill.connected').click();
  const card = page.locator('.selector-repair');
  await card.getByRole('button', { name: 'Kiểm tra tab' }).click();
  await expect(card).toContainText('Ô nhập · Chưa tìm thấy');
  await card.locator('input[type=file]').setInputFiles({ name: 'selectors.json', mimeType: 'application/json', buffer: Buffer.from('{"composer":".new-composer"}') });
  await expect(card.getByRole('button', { name: 'Áp dụng bộ chọn' })).toBeDisabled();
  await card.getByRole('button', { name: 'Thử bộ chọn' }).click();
  await expect(card).toContainText('Quy tắc thử đã khớp.');
  await card.getByRole('button', { name: 'Áp dụng bộ chọn' }).click();
  await expect(card).toContainText('Đã lưu bộ chọn vào extension.');
  await composer.press('Enter');
  await expect(gemini.locator('user-query')).toContainText('export const button = 1;', {timeout: 15000});
  await expect(page.locator('.chat-scroll')).toContainText('Completed folder review', { timeout: 12000 });
  await card.getByRole('button', { name: 'Hoàn tác bộ chọn' }).click();
  await expect(card).toContainText('Ô nhập · Chưa tìm thấy');
  assert.equal(await gemini.locator('user-query').count(), 1);
});
