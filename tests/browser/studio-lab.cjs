'use strict';
const { test } = require('node:test');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('Studio 1.0 · recipes, rig, game, animation, particles and terrain', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-sprite-'));
  const profile = path.join(dir, 'profile'),
    project = path.join(dir, 'game');
  fs.mkdirSync(project);
  fs.writeFileSync(
    path.join(project, 'project.godot'),
    '[display]\nwindow/size/viewport_width=960\nwindow/size/viewport_height=540',
  );
  fs.mkdirSync(path.join(project, 'web'));
  fs.writeFileSync(path.join(project, 'web', 'package.json'), '{"dependencies":{"phaser":"3"}}');
  const projects = new ProjectStore(path.join(profile, 'projects.json'));
  const second = path.join(dir, 'Game khác');
  fs.mkdirSync(second);
  fs.writeFileSync(path.join(second, 'test.uproject'), '{}');
  projects.openFolder(second);
  projects.openFolder(project);
  const args = ['--user-data-dir=' + profile];
  if (!process.env.AMEE_SPRITE_EXE) args.unshift(path.resolve('.'));
  const app = await _electron.launch({ executablePath: process.env.AMEE_SPRITE_EXE || require('electron'), args });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const capture = async (name) => {
    if (process.env.AMEE_SPRITE_PREVIEW)
      await page.screenshot({ path: path.join(process.env.AMEE_SPRITE_PREVIEW, name + '.png') });
  };
  t.after(async () => {
    await capture('lab-end');
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });
  await page.evaluate(() => {
    localStorage.setItem('gps_seen_onboarding', 'true');
    localStorage.setItem('gps.workspace', 'studio');
  });
  await page.reload();
  await page.setViewportSize({ width: 1366, height: 768 });
  const libraryButton = page.locator('.gp-workspace button');
  await expect(libraryButton).toBeVisible();
  expect(await libraryButton.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.locator('.st-composer-bar').getByText('2D', { exact: true }).click();
  await capture('library');
  await require('../helpers/studio-courier.cjs')(page);
  const frames = page.locator('.st-strip > button');
  await expect(frames).toHaveCount(24);
  await page.waitForFunction(() =>
    document
      .querySelector('.st-paper canvas')
      ?.getContext('2d')
      .getImageData(0, 0, 48, 48)
      .data.some((v) => v > 0),
  );
  await capture('sprite');
  const state = () =>
    page.evaluate(async () => (await window.studio.asset.open(localStorage.getItem('gps.studio.open'))).doc);
  const dialog = page.locator('dialog.lab');
  const close = () => dialog.locator('header button').first().click();
  await button('Pose Studio').click();
  await dialog.getByLabel('Tên tư thế').fill('Standing');
  await button('Lưu khung nguồn').click();
  await expect(dialog.getByText('Standing', { exact: true }).first()).toBeVisible();
  await dialog.getByLabel('Khung nguồn', { exact: true }).press('ArrowRight');
  await button('Đoạn mới').click();
  await dialog.getByLabel('Tên đoạn', { exact: true }).fill('Return');
  await button('Tạo đoạn chuyển động').click();
  await expect.poll(async () => (await state()).frames.length).toBe(36);
  expect((await state()).tags.at(-1).name).toBe('Return');
  await button('Hoàn tác').click();
  await expect(frames).toHaveCount(24);
  await button('Hoàn tác').click();
  await expect.poll(async () => (await state()).poses?.length || 0).toBe(0);
  await button('Rig & Mesh').click();
  await button('Khớp').click();
  await capture('rig');
  await button('Mesh').click();
  await expect(dialog.locator('svg circle')).toHaveCount(25);
  await close();
  await button('Studio Ops').click();
  await expect(dialog.getByLabel('JSON')).toHaveValue(/"set_meta"/);
  await dialog.getByLabel('JSON').fill(JSON.stringify([{op:'auto_rig',frame:'f1'},{op:'motion_2d',frame:'f1',motion:'Walk',count:12,fps:16}]));
  await capture('ops');
  await button('Chạy thử').click();
  await expect(page.locator('.st-draft.ready')).toBeVisible();
  await page.locator('.st-draft .cta').click();
  await expect(frames).toHaveCount(36);
  await button('Hoàn tác').click();
  await expect(frames).toHaveCount(24);
  await button('Game Preview').click();
  await dialog.locator('canvas').focus();
  await page.keyboard.down('d');
  await expect(dialog.locator('.lab-stack b')).toContainText('walk');
  await page.keyboard.down('Shift');
  await expect(dialog.locator('.lab-stack b')).toContainText('run');
  await page.keyboard.press('Space');
  await expect(dialog.locator('.lab-stack b')).toContainText('jump');
  await page.keyboard.up('d');
  await page.keyboard.up('Shift');
  await capture('game');
  await button('Lưu trạng thái').click();
  await button('AI Director').click();
  await capture('director');
  await dialog.getByRole('button', { name: /Tạo bản nháp game/ }).click();
  await expect(page.locator('.st-draft.ready')).toBeVisible();
  await page.locator('.st-draft').getByRole('button', { name: 'Bỏ', exact: true }).click();
  await expect(frames).toHaveCount(24);
  await button('AI Director').click();
  await button('Thêm đoạn từ mẫu').click();
  await expect(frames).toHaveCount(32);
  expect((await state()).tags.at(-1).name).toMatch(/Run/);
  await button('VFX').click();
  await button('Portal').click();
  await capture('vfx');
  const webm = path.join(dir, 'preview.webm');
  await app.evaluate(({ dialog }, dest) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest });
  }, webm);
  await button('WebM').click();
  await expect(dialog.getByText('Đã lưu video').or(dialog.getByRole('alert'))).toBeVisible({ timeout: 25000 });
  expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
  expect(fs.readFileSync(webm).subarray(0, 4).toString('hex')).toBe('1a45dfa3');
  await button('Tạo sprite mới').click();
  await expect.poll(async () => (await state()).type).toBe('vfx');
  await expect(frames).toHaveCount(24);
  expect(new Set((await state()).frames.map((f) => f.cels['lop-1'])).size).toBeGreaterThan(20);
  await button('World').click();
  await button('Cây').click();
  await dialog.locator('canvas').click({ position: { x: 10, y: 10 } });
  await capture('world');
  await button('2D · Tạo bản đồ').click();
  await expect.poll(async () => (await state()).type).toBe('background');
  const map = await state();
  expect(map.world.cells[0]).toBe(3);
  expect(map.layers).toHaveLength(4);
  await button('World').click();
  if (await button('3D · Dựng cảnh').isEnabled()) {
    await button('3D · Dựng cảnh').click();
    await expect.poll(async () => (await state()).kind).toBe('model');
    expect((await state()).parts.length).toBeGreaterThan(8);
    await button('Motion Lab').click();
    await expect(dialog).toBeVisible();
    await close();
  }
  if (await dialog.isVisible()) await close();
  await button('Dự án game').click();
  await expect(dialog.getByText(/960 × 540/)).toBeVisible();
  await dialog.getByLabel('Game đang chọn').selectOption('web');
  await expect(dialog.getByText(/web\/assets\/amee/)).toBeVisible();
  await dialog.getByLabel('Game đang chọn').selectOption('');
  await expect(dialog.getByText(/960 × 540/)).toBeVisible();
  await button('Tạo & nhập').click();
  await button('Tạo và liên kết').click();
  await expect(frames).toHaveCount(17);
  await button('Dự án game').click();
  await expect(button('Bỏ liên kết')).toBeVisible();
  await dialog.getByLabel('Cạnh atlas tối đa (px)').fill('128');
  await button('Lưu cấu hình').click();
  await button('Kiểm tra cả bộ').click();
  await dialog.getByRole('button', { name: /Kiểm tra asset liên kết/ }).click();
  await expect(dialog.locator('.gp-review .gp-meter.over')).toHaveCount(1);
  await capture('game-audit');
  await dialog.locator('.gp-review button').click();
  await button('Kiểm thử asset').click();
  await expect(button('Xuất vào game')).toHaveCount(0);
  await dialog.getByRole('button', { name: /Tạo nháp tối ưu/ }).click();
  await expect(page.locator('.st-draft.ready')).toBeVisible();
  await page.locator('.st-draft .cta').click();
  await expect.poll(async () => (await state()).w).toBe(25);
  await button('Dự án game').click();
  await expect(dialog.getByLabel('Cạnh atlas tối đa (px)')).toHaveValue('128');
  await button('Kiểm thử asset').click();
  await expect(dialog.locator('.gp-meter.over')).toHaveCount(0);
  await capture('game-export');
  await button('Xuất vào game').click();
  await expect(button('Đã xuất · Hoàn tác lần xuất')).toBeVisible();
  const atlas = path.join(project, 'assets/amee/scout.png');
  expect(fs.existsSync(atlas)).toBe(true);
  await button('Đã xuất · Hoàn tác lần xuất').click();
  await expect.poll(() => fs.existsSync(atlas)).toBe(false);
  await close();
  const workspace = page.getByLabel('Dự án Amee');
  await workspace.selectOption({ label: 'Game khác' });
  await expect(frames).toHaveCount(0);
  await button('Dự án game').click();
  await expect(dialog.getByText(/Content\/Amee/)).toBeVisible();
  await expect(dialog.getByLabel('Cạnh atlas tối đa (px)')).toHaveValue('2048');
  await expect(dialog.locator('.lab-side > button.st-tool')).toHaveCount(0);
  await close();
  await workspace.selectOption({ label: 'game' });
  await expect(workspace.locator('option:checked')).toHaveText('game');
  await button('Dự án game').click();
  await expect(dialog.getByLabel('Cạnh atlas tối đa (px)')).toHaveValue('128');
  await button('2D · Scout').click();
  await expect(frames).toHaveCount(17);
  expect((await state()).w).toBe(25);
  expect(errors).toEqual([]);
});
