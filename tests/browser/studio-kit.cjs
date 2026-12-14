'use strict';
const { test } = require('node:test');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('Game Kit · prototype, play, edit, audit, export and undo a linked level', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-kit-'));
  const profile = path.join(dir, 'profile'),
    project = path.join(dir, 'Starfall');
  fs.mkdirSync(project);
  fs.writeFileSync(
    path.join(project, 'project.godot'),
    '[display]\nwindow/size/viewport_width=960\nwindow/size/viewport_height=540',
  );
  new ProjectStore(path.join(profile, 'projects.json')).openFolder(project);
  const args = ['--user-data-dir=' + profile];
  if (!process.env.AMEE_SPRITE_EXE) args.unshift(path.resolve('.'));
  const app = await _electron.launch({ executablePath: process.env.AMEE_SPRITE_EXE || require('electron'), args });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const capture = async (name) => {
    if (process.env.AMEE_SPRITE_PREVIEW)
      await page.screenshot({ path: path.join(process.env.AMEE_SPRITE_PREVIEW, 'kit-' + name + '.png') });
  };
  t.after(async () => {
    await capture('end');
    await app.close();
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });
  await page.evaluate(() => {
    localStorage.setItem('gps_seen_onboarding', 'true');
    localStorage.setItem('gps.workspace', 'studio');
  });
  await page.reload();
  await page.setViewportSize({ width: 1366, height: 768 });
  page.setDefaultTimeout(10000);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const dialog = page.locator('dialog.lab');
  const state = () =>
    page.evaluate(async () => (await window.studio.asset.open(localStorage.getItem('gps.studio.open'))).doc);
  await button('Game Kit').click();
  await expect(button('Chơi thử map')).toBeVisible();
  await capture('map');
  await button('Kỹ năng').click();
  await dialog.getByLabel('Sức mạnh').fill('48');
  await dialog.getByLabel('Tên nội dung').fill('Blue Star');
  await capture('skill');
  await button('Tạo asset & liên kết').click();
  await expect(page.locator('.st-strip > button')).toHaveCount(12);
  expect((await state()).kit.stats.power).toBe(48);
  await button('Game Kit').click();
  await dialog.getByLabel('Sức mạnh').fill('55');
  await button('Lưu thay đổi').click();
  await expect(dialog).not.toBeVisible();
  expect((await state()).kit.stats.power).toBe(55);
  await button('Game Kit').click();
  await button('Âm thanh').click();
  await dialog.getByRole('button', { name: /Nghe thử/ }).click();
  await button('Bản đồ').click();
  const canvas = dialog.locator('canvas');
  await button('Đá').click();
  await canvas.click({ position: { x: 43, y: 42 } });
  await button('Lùi nét').click();
  await button('Tạo bộ 12 asset').click();
  await expect(dialog).not.toBeVisible();
  expect((await state()).kit.kind).toBe('map');
  await button('Game Kit').click();
  await dialog.getByRole('button', { name: /Liên kết map/ }).click();
  await dialog.getByLabel('Kỹ năng', { exact: true }).selectOption({ label: 'Blue Star' });
  await button('Lưu thay đổi').click();
  await expect(dialog).not.toBeVisible();
  await button('Game Kit').click();
  await button('Chơi thử map').click();
  await expect(canvas).toBeFocused();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(dialog.locator('.gk-stats')).toContainText('MP 48');
  await capture('play');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowUp');
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight');
  await expect(dialog.getByText('Đã qua màn!')).toBeVisible();
  await button('Dừng thử').click();
  await page.setViewportSize({ width: 920, height: 650 });
  await capture('compact');
  await page.setViewportSize({ width: 1366, height: 768 });
  await dialog.locator('header button').click();
  await button('Dự án game').click();
  await button('Kiểm tra cả bộ').click();
  await dialog.getByRole('button', { name: /Kiểm tra asset liên kết/ }).click();
  await expect(dialog.locator('.gp-review')).toHaveCount(13);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.locator('.gp-tabs').getByRole('button', { name: 'Kiểm thử & xuất' }).click();
  await button('Kiểm thử asset').click();
  const html = path.join(dir, 'Starfall.html');
  await app.evaluate(({ dialog }, dest) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest });
  }, html);
  await button('Lưu bản chơi thử HTML').click();
  await expect(dialog.getByText('✓ Đã lưu bản chơi thử HTML')).toBeVisible();
  const next = app.waitForEvent('window');
  await app.evaluate(({ BrowserWindow }, dest) => {
    const preview = new BrowserWindow({
      show: false,
      width: 1040,
      height: 840,
      webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true },
    });
    void preview.loadFile(dest);
  }, html);
  const preview = await next;
  preview.on('pageerror', (e) => errors.push(e.message));
  await expect(preview.locator('h1')).toHaveText('Starfall Vale');
  await expect(preview.locator('button[data-key=cast]')).toContainText('Blue Star');
  if (process.env.AMEE_SPRITE_PREVIEW)
    await preview.screenshot({ path: path.join(process.env.AMEE_SPRITE_PREVIEW, 'kit-html.png') });
  for (let i = 0; i < 5; i++) await preview.keyboard.press('ArrowRight');
  await preview.keyboard.press('Space');
  await expect(preview.locator('#mana')).toHaveText('MP 48');
  for (let i = 0; i < 3; i++) await preview.keyboard.press('ArrowRight');
  for (let i = 0; i < 7; i++) await preview.keyboard.press('ArrowUp');
  for (let i = 0; i < 7; i++) await preview.keyboard.press('ArrowRight');
  await expect(preview.locator('#status')).toHaveText('Đã qua màn!');
  await preview.getByRole('button', { name: /Chơi lại/ }).click();
  await expect(preview.locator('#mana')).toHaveText('MP 60');
  await preview.close();
  if (process.env.AMEE_SPRITE_PREVIEW)
    fs.copyFileSync(html, path.join(process.env.AMEE_SPRITE_PREVIEW, 'Starfall.html'));
  await button('Xuất vào game').click();
  const file = path.join(project, 'assets/amee/starfall-vale.level.json');
  await expect.poll(() => fs.existsSync(file)).toBe(true);
  expect(JSON.parse(fs.readFileSync(file)).assets.skill.kit.stats.power).toBe(55);
  await button('Đã xuất · Hoàn tác lần xuất').click();
  await expect.poll(() => fs.existsSync(file)).toBe(false);
  expect(errors).toEqual([]);
});
