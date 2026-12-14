'use strict';
const { test } = require('node:test');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('Studio workspace · asset creation, focus, responsive controls and large library', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-workspace-'));
  const profile = path.join(dir, 'profile');
  const root = path.join(dir, 'Aurora');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'project.godot'), '[application]\nconfig/name="Aurora"');
  new ProjectStore(path.join(profile, 'projects.json')).openFolder(root);
  const args = ['--user-data-dir=' + profile];
  if (!process.env.AMEE_SPRITE_EXE) args.unshift(path.resolve('.'));
  const app = await _electron.launch({ executablePath: process.env.AMEE_SPRITE_EXE || require('electron'), args });
  const page = await app.firstWindow();
  page.setDefaultTimeout(16000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const capture = async (name) => {
    if (process.env.AMEE_SPRITE_PREVIEW)
      await page.screenshot({ path: path.join(process.env.AMEE_SPRITE_PREVIEW, name + '.png') });
  };
  t.after(async () => {
    await capture('workspace-end');
    await app.close();
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });
  await page.evaluate(() => {
    localStorage.setItem('gps_seen_onboarding', 'true');
    localStorage.setItem('gps.workspace', 'studio');
    localStorage.setItem('gps.uiLang', 'vi');
  });
  await page.reload();
  const button = (name) => page.getByRole('button', { name, exact: true });
  const size = async (width, height) => page.setViewportSize({ width, height });
  const home = page.locator('.st-library');
  await expect(page.locator('.draft-board')).toBeVisible();
  await expect(page.locator('.st-vista,.st-templates,.st-sample')).toHaveCount(0);
  for (const w of [760, 920, 1280]) {
    await size(w, 720);
    await expect.poll(() => home.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(2);
    await expect
      .poll(() =>
        page
          .locator('.draft-scroll')
          .evaluate((e) => Math.max(e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth)),
      )
      .toBeLessThan(2);
    if (w === 920) await capture('home-small');
  }
  await page.getByLabel('Chiều rộng', { exact: true }).fill('192');
  await page.getByLabel('Chiều cao', { exact: true }).fill('96');
  await button('Đổi chiều rộng và chiều cao').click();
  await expect(page.getByLabel('Chiều cao', { exact: true })).toHaveValue('192');
  await page.locator('.draft-handle').press('ArrowRight');
  await expect(page.getByLabel('Chiều rộng', { exact: true })).toHaveValue('97');
  await button('Loại asset').click();
  await expect(page.locator('.draft-inspector .st-grid-menu')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await button('Tạo bằng AI').click();
  await page.getByLabel('Mô tả asset').fill('Garden');
  await button('Tạo mới').click();
  await button('Tạo bằng AI').click();
  await expect(page.getByLabel('Mô tả asset')).toHaveValue('Garden');
  await button('Tạo mới').click();
  await button('Game Kit').click();
  await expect(page.locator('dialog .gk-kind')).toHaveCount(12);
  await button('Kỹ năng').click();
  const dialog = page.locator('dialog.lab');
  const scrub = dialog.getByLabel('Khung xem thử');
  await expect(dialog.locator('.gk-kind[aria-pressed=true]')).toHaveText('Kỹ năng');
  await expect.poll(() => scrub.inputValue()).not.toBe('0');
  await button('Tạm dừng').click();
  await scrub.press('Home');
  await expect(scrub).toHaveValue('0');
  await button('Phát').click();
  await expect.poll(() => scrub.inputValue()).not.toBe('0');
  await button('Bản đồ').click();
  await size(920, 650);
  await expect(button('Chơi thử map')).toBeInViewport({ ratio: 1 });
  const canvas = page.locator('.gk-map');
  const area = await canvas.boundingBox();
  const drag = async () => {
    await page.mouse.move(area.x + area.width * 0.2, area.y + area.height * 0.37);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * 0.65, area.y + area.height * 0.37);
    await page.mouse.up();
  };
  await drag();
  await expect(button('Lùi nét')).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect(button('Lùi nét')).toBeDisabled();
  await page.keyboard.press('Control+y');
  await expect(button('Lùi nét')).toBeEnabled();
  await page.keyboard.press('Escape');
  await size(1366, 768);
  await require('../helpers/studio-courier.cjs')(page);
  await expect(page.locator('.st-strip > button')).toHaveCount(24);
  const stage = page.locator('.st-center');
  await expect(page.locator('.st-left')).toBeHidden();
  await button('Khung chat AI').click();
  const before = (await stage.boundingBox()).width;
  const divider = page.getByRole('separator', { name: 'Chiều rộng khung chat' });
  await divider.press('ArrowLeft');
  await expect(divider).toHaveAttribute('aria-valuenow', '288');
  await page.keyboard.press('F8');
  await expect(page.locator('.st-left')).toBeHidden();
  expect((await stage.boundingBox()).width).toBeGreaterThan(before + 300);
  await capture('focus');
  await page.keyboard.press('F8');
  await expect(divider).toHaveAttribute('aria-valuenow', '288');
  await expect(page.locator('.st-right')).toBeVisible();
  await page.evaluate(async () => {
    const api = window.studio.asset,
      id = localStorage.getItem('gps.studio.open');
    for (let i = 1; i < 96; i++) await api.duplicate(id, i === 1 ? 'Đảo mây' : 'Mochi ' + i);
  });
  await page.waitForFunction(async () => (await window.studio.asset.list()).every((a) => a.thumb), null, {
    timeout: 30000,
  });
  await button('Về thư viện').click();
  const cards = page.locator('.st-card');
  await expect(cards).toHaveCount(96);
  const thumbs = cards.locator('img');
  await expect(thumbs.first()).toBeVisible();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.st-card')]
      .filter((e) => e.getBoundingClientRect().top < innerHeight)
      .every((e) => e.querySelector('img')?.complete),
  );
  const loaded = await thumbs.count();
  t.diagnostic('Loaded ' + loaded + ' of 96 thumbnails on entry at 1366 × 768.');
  expect(loaded).toBeLessThan(48);
  await expect(page.locator('.draft-inspector')).toBeHidden();
  await button('Dạng danh sách').click();
  await page.getByLabel('Sắp xếp').selectOption('az');
  await expect(cards.first().locator('b')).toHaveText('Đảo mây');
  await page.keyboard.press('Control+f');
  const search = page.getByLabel('Tìm asset');
  await expect(search).toBeFocused();
  await search.fill('DAO MAY');
  await expect(cards).toHaveCount(1);
  await cards.first().locator('.st-card-open').click();
  await expect(page.locator('.st-strip > button')).toHaveCount(24);
  await button('Về thư viện').click();
  await expect(search).toHaveValue('DAO MAY');
  await search.press('Escape');
  await expect(cards).toHaveCount(96);
  await cards.last().scrollIntoViewIfNeeded();
  await expect(cards.last().locator('img')).toBeVisible();
  await cards.last().getByRole('button', { name: 'Thao tác khác' }).click();
  await expect(button('Nhân đôi')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await cards.last().locator('.st-card-open').click();
  await expect(page.locator('.st-strip > button')).toHaveCount(24);
  await button('Về thư viện').click();
  await expect(cards.last()).toBeInViewport();
  await page.reload();
  await expect(page.locator('.st-cards.list')).toBeVisible();
  await expect(button('Tạo mới')).toBeVisible();
  await button('Dạng lưới').click();
  await expect(thumbs.first()).toBeVisible();
  await capture('assets');
  await button('Tạo mới').click();
  await page.locator('.st-composer-bar').getByText('3D', { exact: true }).click();
  if (await button('Model trống').isEnabled()) {
    await button('Hộp').click();
    await capture('new-3d');
    await button('Tạo mô hình').click();
    await expect(page.locator('.st-viewport')).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          async () => (await window.studio.asset.open(localStorage.getItem('gps.studio.open'))).doc.parts[0]?.src.kind,
        ),
      )
      .toBe('box');
    await size(920, 650);
    await button('Chế độ tập trung').click();
    await expect(page.locator('.st-right')).toBeHidden();
    await capture('model-focus');
    await page.keyboard.press('F8');
    await button('Về thư viện').click();
  }
  await size(1366, 768);
  await button('Tạo mới').click();
  await page.keyboard.press('Control+f');
  await expect(search).toBeFocused();
  await button('Tạo mới').click();
  await page.locator('.draft-inspector').getByRole('button', { name: '2D', exact: true }).click();
  await page.getByLabel('Chiều rộng', { exact: true }).fill('192');
  await page.getByLabel('Chiều cao', { exact: true }).fill('96');
  await button('#24625c').click();
  await button('Lưới').click();
  await expect(page.locator('.draft-grid')).toBeVisible();
  await button('Tạo ảnh').click();
  await expect
    .poll(() =>
      page
        .locator('.st-paper canvas')
        .evaluate((canvas) => [
          canvas.width,
          canvas.height,
          ...canvas.getContext('2d').getImageData(191, 95, 1, 1).data,
        ]),
    )
    .toEqual([192, 96, 36, 98, 92, 255]);
  await button('Về thư viện').click();
  await page.evaluate(() => localStorage.setItem('gps.uiLang', 'en'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await button('Game Kit').click();
  await button('Skill').click();
  await expect(button('Play')).toBeVisible();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});
