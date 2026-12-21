'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require('@playwright/test');
const { ChatHistory } = require('../../desktop/work-history.cjs');

test('scroll the inbox, read two historical releases, and cancel or confirm deletion', { timeout: 60000 }, async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-notifications-'));
  let app;
  t.after(async () => {
    if (app) await app.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });
  const at = Date.now();
  const notices = Array.from({ length: 24 }, (_, i) => ({ id: 'n' + i, at: at - i, title: 'Notice ' + i, kind: 'info' }));
  for (const [i, version] of ['0.7.0', '0.6.0'].entries()) {
    Object.assign(notices[20 + i], { kind: 'update', version, title: 'Amee ' + version, key: 'update:ready:' + version });
  }
  fs.writeFileSync(path.join(profile, 'notifications.json'), JSON.stringify(notices));
  new ChatHistory(profile).save(['chat'], [{ id: 'chat', title: 'Test delete', updatedAt: at, messages: [{ id: 'msg', role: 'user', text: 'Test' }] }]);
  const packaged = process.env.AMEE_TEST_EXE;
  const args = ['--user-data-dir=' + profile];
  if (!packaged) args.unshift(path.resolve('.'));
  app = await _electron.launch({ executablePath: packaged || require('electron'), args });
  const page = await app.firstWindow();
  await page.locator('.notif-bell').waitFor();
  await page.evaluate(() => { localStorage.setItem('gps_seen_onboarding', 'true'); localStorage.setItem('gps.uiLang', 'vi'); });
  await page.reload();
  const nativeDialogs = [];
  page.on('dialog', async dialog => { nativeDialogs.push(dialog.type()); await dialog.dismiss(); });
  await page.locator('.notif-badge').waitFor();
  const unread = await page.locator('.notif-badge').innerText();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('studio:open-update', 'update:ready:0.7.0'));
  await expect(page.locator('.notif-version')).toContainText('Phiên bản 0.7.0');
  await expect(page.locator('.notif-detail .update-restart')).toHaveCount(0);
  await expect.poll(() => page.locator('.notif-version img').evaluate(el => el.naturalWidth)).toBe(960);
  const showUpdate = version => app.evaluate(({ BrowserWindow }, version) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents;
    wc.send('studio:update', { status: 'ready', canInstall: true, latest: version, current: '0.5.0' });
    wc.send('studio:inbox', {
      items: [{ id: 'ready', kind: 'update', action: 'install', key: 'update:ready:' + version, version,
        release: { url: 'https://github.com/doubleD1302/Gemini-Amee/releases/tag/v' + version, notes: '### Test' },
        read: true, title: 'Amee ' + version, at: Date.now() }], unread: 0
    });
  }, version);
  await page.locator('.notif-bell').click();
  await expect(page.locator('.notif-badge')).toHaveText(String(Number(unread) - 1));
  const original = await page.evaluate(() => window.studio.inbox.get());
  await showUpdate('0.8.0');
  await expect(page.locator('.notif-badge')).toHaveCount(0);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('studio:open-update', 'update:ready:0.8.0'));
  await expect(page.locator('.notif-detail .update-restart')).toBeVisible();
  await page.locator('.notif-bell').click();
  await app.evaluate(({ BrowserWindow }, snap) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents;
    wc.send('studio:update', { status: 'idle' });
    wc.send('studio:inbox', snap);
  }, original);
  await page.locator('.notif-bell').click();
  const list = page.locator('.notif-list');
  if (packaged) {
    const version = require('../../package.json').version;
    await list.getByRole('button', { name: 'Có gì mới trong Amee ' + version + '?' }).click();
    const release = require('../../desktop/release-history.json')[version];
    const heading = release.notes.match(/^### (.+)$/m)?.[1];
    assert.ok(heading, 'Expected a feature heading in the current release notes');
    await expect(page.locator('.notif-detail')).toContainText(heading);
    if (process.env.AMEE_NOTICE_PREVIEW) await page.locator('.notif-panel').screenshot({ path: process.env.AMEE_NOTICE_PREVIEW });
    await page.keyboard.press('Escape');
  }
  assert.equal(await list.evaluate(el => getComputedStyle(el).scrollbarWidth), 'none');
  await list.hover();
  await page.mouse.wheel(0, 1100);
  await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  for (const [version, feature] of [['0.7.0', 'Gợi ý riêng cho từng thư mục'], ['0.6.0', 'Graphite + Iris']]) {
    const row = list.getByRole('button', { name: 'Amee ' + version });
    await row.click();
    const detail = page.locator('.notif-detail');
    await expect(detail).toContainText('Phiên bản ' + version);
    await expect(detail).toContainText(feature);
    await expect(detail.locator('time')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(row).toBeFocused();
  }
  const clear = page.getByTitle('Xoá tất cả thông báo');
  await clear.click();
  let modal = page.getByRole('alertdialog');
  await expect(modal.getByRole('button', { name: 'Hủy' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(list.locator('.notif-item')).toHaveCount(packaged ? 25 : 24);
  await clear.click();
  await modal.getByRole('button', { name: 'Xoá tất cả thông báo' }).click();
  await expect(list).toContainText('Chưa có thông báo nào.');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Phiên', exact: true }).click();
  const options = page.getByRole('button', { name: 'Tuỳ chọn cho "Test delete"' });
  for (const answer of ['Hủy', 'Xoá cuộc trò chuyện']) {
    await options.click();
    await page.getByRole('menuitem', { name: /^Xoá/ }).click();
    modal = page.getByRole('alertdialog');
    await expect(modal).toContainText('Test delete');
    await modal.getByRole('button', { name: answer, exact: true }).click();
  }
  await expect(options).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Đã xoá cuộc trò chuyện' })).toBeVisible();
  assert.deepEqual(nativeDialogs, []);
});
