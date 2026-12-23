'use strict';
const { test } = require('node:test');
const { _electron, expect } = require('@playwright/test');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { ProjectStore } = require('../../desktop/projects.cjs');
const { isoBounds, projectPoint, obliqueBounds, obliquePoint } = require('../../desktop/studio/mapProjection.cjs');
const I = require('../../desktop/studio/images.cjs');

test('Map Studio · new genres, 45 sprites, isometric editing, 3D cameras and saved projection', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-map-views-')),
    profile = path.join(dir, 'profile'),
    root = path.join(dir, 'Fern');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'package.json'), '{"dependencies":{"phaser":"3"}}');
  new ProjectStore(path.join(profile, 'projects.json')).openFolder(root);
  const app = await _electron.launch({
    executablePath: process.env.AMEE_SPRITE_EXE || require('electron'),
    args: [
      ...(process.env.AMEE_SOFTWARE_GL
        ? ['--use-angle=swiftshader', '--disable-gpu-compositing', '--disable-gpu-rasterization']
        : []),
      ...(process.env.AMEE_SPRITE_EXE ? [] : [path.resolve('.')]),
      '--user-data-dir=' + profile,
    ],
    env: { ...process.env, USERPROFILE: dir, HOME: dir },
  });
  const page = await app.firstWindow(),
    errors = [];
  const capture = async (name) => {
    if (process.env.AMEE_SPRITE_PREVIEW)
      await page.screenshot({ path: path.join(process.env.AMEE_SPRITE_PREVIEW, 'views-' + name + '.png') });
  };
  t.after(async () => {
    await capture('last');
    await app.close();
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(14000);
  await page.evaluate(() => {
    localStorage.setItem('gps_seen_onboarding', 'true');
    localStorage.setItem('gps.workspace', 'studio');
    localStorage.setItem('gps.uiLang', 'vi');
  });
  await page.reload();
  await page.setViewportSize({ width: 1440, height: 900 });
  const dialog = page.locator('dialog.lab'),
    button = (name) => dialog.getByRole('button', { name, exact: true });
  const field = (name) => dialog.getByLabel(name, { exact: true });
  await page.getByRole('button', { name: 'Map Studio', exact: true }).click();
  const grid = field('Bản đồ nhiều lớp');
  await expect(grid).toBeVisible();
  await expect(dialog.locator('.ms-genres button')).toHaveCount(26);
  await field('Đổi thể loại').selectOption('valley');
  await expect(button('Thung lũng tu tiên')).toHaveAttribute('aria-pressed', 'true');
  await expect(field('Thể loại nháp')).toHaveValue('valley');
  await expect(button('Đẳng cự')).toHaveAttribute('aria-pressed', 'true');
  await capture('valley');
  await button('Từ trên').click();
  await capture('valley-top');
  await button('Lùi nét').click();
  await button('Lùi nét').click();
  await expect(field('Đổi thể loại')).toHaveValue('adventure');
  const styles = new Set();
  for (const name of ['Tranh vẽ', 'Đa giác', 'Bản khắc', 'Điện tử', 'Pixel']) {
    await button(name).click();
    await expect(button(name)).toHaveAttribute('aria-pressed', 'true');
    styles.add(await grid.evaluate((c) => c.toDataURL()));
  }
  expect(styles.size).toBe(5);
  await button('Tranh vẽ').click();
  await button('Thành trì').click();
  await button('Hoàng hôn').click();
  await expect(button('Góc xiên')).toHaveAttribute('aria-pressed', 'true');
  await expect(grid).toHaveAttribute('width', '1152');
  await button('Toàn khung').click();
  await expect(dialog.locator('.ms-left')).toBeHidden();
  await capture('citadel');
  await button('Toàn khung').click();
  await button('Sa bàn').click();
  await expect.poll(() => field('Xem cảnh 3D').evaluate((c) => c.width)).toBeGreaterThan(300);
  await capture('diorama');
  await button('Góc xiên').click();
  const cells = { cols: 36, rows: 24 };
  const [u, v] = obliquePoint(cells, 3.5, 6.5);
  const flat = obliqueBounds(cells);
  const rect = await grid.boundingBox();
  await button('Nước').click();
  await grid.click({ position: { x: (u * rect.width) / flat.width, y: (v * rect.height) / flat.height } });
  await field('Tên bản đồ').fill('Old Keep');
  await button('Lưu bản đồ').click();
  await expect(button('Mở ảnh 2D')).toBeEnabled();
  const keepId = await field('Mở bản đồ').inputValue();
  const keep = await page.evaluate(async (id) => (await window.studio.asset.open(id)).doc.mapStudio, keepId);
  expect(keep.terrain[6 * 36 + 3]).toBe(2);
  expect(keep.light).toBe('sunset');
  expect(keep.projection).toBe('oblique');
  await field('Mở bản đồ').selectOption('');
  await button('Đấu trùm').click();
  await button('Điện tử').click();
  await button('Ánh trăng').click();
  await capture('boss');
  await button('Hẻm núi').click();
  await button('Bản khắc').click();
  await button('Ban ngày').click();
  await capture('ink');
  await button('Đền nổi').click();
  await button('Đa giác').click();
  await capture('shrines');
  await button('Tranh vẽ').click();
  for (const name of [
    'Thành trì',
    'Đấu trùm',
    'Hẻm núi',
    'Đền nổi',
    'Đảo trên mây',
    'Sinh tồn',
    'Mê cung',
    'MOBA',
    'Chiến thuật',
    'Đột nhập',
    'Trạm vũ trụ',
    'Bến cảng',
    'Đô thị',
    'Hầm mỏ',
    'Leo tầng',
    'Chạy vượt ải',
  ]) {
    await button(name).click();
    await expect(dialog.locator('.ms-warn')).toHaveCount(0);
  }
  await expect(button('Nhìn ngang')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Góc thứ nhất')).toBeDisabled();
  await capture('runner');
  await field('Tìm thể loại').fill('space station');
  await expect(button('Trạm vũ trụ')).toBeVisible();
  await field('Tìm thể loại').fill('nong trai');
  await expect(dialog.locator('.ms-genres button')).toHaveCount(1);
  await button('Nông trại').click();
  await field('Tìm thể loại').fill('');
  await field('Tên bản đồ').fill('Clover Farm');
  await expect(button('Đẳng cự')).toHaveAttribute('aria-pressed', 'true');
  await button('Đặt vật thể').click();
  const art = new Set();
  for (let i = 0; i < 7; i++) {
    await field('Bộ vật thể').selectOption(String(i));
    const pics = await dialog.locator('.map-tiles img').evaluateAll((imgs) => imgs.map((i) => i.src));
    pics.forEach((x) => art.add(x));
  }
  expect(art.size).toBe(45);
  await button('Asset').click();
  const catalog = dialog.locator('.ms-catalog button');
  await expect(catalog).toHaveCount(53);
  await button('Chọn ô · Cỏ').click();
  await expect(button('Địa hình')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Cỏ')).toHaveAttribute('aria-pressed', 'true');
  await field('Tìm ô và vật thể').fill('cong nghe');
  await expect(catalog).toHaveCount(6);
  await field('Tìm ô và vật thể').fill('cong dich chuyen');
  await expect(catalog).toHaveCount(1);
  await button('Chọn ô · Cổng dịch chuyển').click();
  await expect(field('Bộ vật thể')).toHaveValue('4');
  await field('Tìm ô và vật thể').fill('pumpkin');
  await button('Chọn ô · Bí ngô').click();
  await expect(field('Bộ vật thể')).toHaveValue('1');
  await expect(button('Bí ngô')).toHaveAttribute('aria-pressed', 'true');
  await field('Tìm ô và vật thể').fill('nong trai');
  await capture('assets');
  const camera = field('Xem cảnh 3D');
  await button('Xoay 3D').click();
  await expect.poll(() => camera.evaluate((c) => c.width)).toBeGreaterThan(300);
  await capture('farm-3d');
  await button('Chọn ô · Bí ngô').click();
  await expect(button('Đẳng cự')).toHaveAttribute('aria-pressed', 'true');
  const m = { cols: 36, rows: 24 },
    [x, y] = projectPoint(m, 5.5, 5.5),
    bounds = isoBounds(m);
  const box = await grid.boundingBox();
  await grid.click({ position: { x: (x * box.width) / bounds.width, y: (y * box.height) / bounds.height } });
  await capture('iso');
  await button('Từ trên').click();
  await expect(grid).toHaveAttribute('width', '864');
  await button('Lùi nét').click();
  await expect(grid).toHaveAttribute('width', String(bounds.width));
  await button('Lưu bản đồ').click();
  await expect(button('Mở ảnh 2D')).toBeEnabled();
  const id = await field('Mở bản đồ').inputValue();
  const doc = await page.evaluate(async (id) => (await window.studio.asset.open(id)).doc, id);
  expect(doc.mapStudio.objects[185]).toBe(11);
  expect(doc.mapStudio.projection).toBe('iso');
  await button('Xuất').click();
  await button('Kiểm tra gói xuất').click();
  await button('Xuất vào game').click();
  await expect(button('Hoàn tác lần xuất')).toBeVisible();
  const base = path.join(root, 'assets', 'amee', 'clover-farm');
  const tmj = JSON.parse(fs.readFileSync(base + '.iso.tmj'));
  expect(tmj.orientation).toBe('isometric');
  expect(tmj.layers.find((l) => l.name === 'objects').data[185]).toBe(139);
  expect(tmj.layers.find((l) => l.name === 'landscape').image).toBe('clover-farm.iso.landscape.png');
  const picture = I.decodePng(fs.readFileSync(base + '.iso.png'));
  expect(picture.w).toBe(bounds.width);
  const drawing = await grid.evaluate((c) => c.toDataURL().split(',')[1]);
  const pixels = I.decodePng(Buffer.from(drawing, 'base64'));
  let diff = 0;
  for (let i = 0; i < picture.data.length; i++) if (Math.abs(picture.data[i] - pixels.data[i]) > 3) diff++;
  expect(diff).toBeLessThan(picture.w * picture.h * 0.002);
  await button('Mở ảnh 2D').click();
  await page.getByRole('button', { name: 'Map Studio', exact: true }).click();
  await expect(button('Đẳng cự')).toHaveAttribute('aria-pressed', 'true');
  await button('Phiêu lưu').click();
  await button('Rừng xanh').click();
  await field('Tên bản đồ').fill('Willow Trail');
  await button('Xoay 3D').click();
  await expect(camera).toBeVisible();
  await expect.poll(() => camera.evaluate((c) => c.width)).toBeGreaterThan(300);
  await capture('orbit');
  await button('Góc thứ nhất').click();
  await expect(camera).toHaveAttribute('data-cell', /\d+,\d+/);
  const at = await camera.getAttribute('data-cell');
  await capture('first');
  await camera.focus();
  await page.keyboard.down('w');
  await expect.poll(() => camera.getAttribute('data-cell')).not.toBe(at);
  await page.keyboard.up('w');
  await button('Góc thứ ba').click();
  await expect(camera).toHaveAttribute('data-cell', at);
  await capture('third');
  await button('Trạm vũ trụ').click();
  await expect(button('Góc thứ ba')).toHaveAttribute('aria-pressed', 'true');
  await expect(camera).toHaveAttribute('data-cell', '5,12');
  await capture('station-3d');
  await button('Phiêu lưu').click();
  await button('Rừng xanh').click();
  await button('Từ trên').click();
  await expect(grid).toBeVisible();
  await page.setViewportSize({ width: 920, height: 650 });
  await expect(button('Góc thứ ba')).toBeInViewport({ ratio: 1 });
  await capture('compact');
  expect(errors).toEqual([]);
});
