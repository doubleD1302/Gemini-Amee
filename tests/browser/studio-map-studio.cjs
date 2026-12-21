'use strict';
const { test } = require('node:test');
const { _electron, expect } = require('@playwright/test');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { ProjectStore } = require('../../desktop/projects.cjs');
const I = require('../../desktop/studio/images.cjs');

test('Map Studio · compose with real project tiles and an offline AI fixture, save and port to a second game', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-atlas-'));
  const profile = path.join(dir, 'profile'),
    root = path.join(dir, 'Oak');
  fs.mkdirSync(path.join(root, 'web'), { recursive: true });
  fs.writeFileSync(path.join(root, 'project.godot'), '[application]\nconfig/name="Oak"');
  fs.writeFileSync(path.join(root, 'web', 'package.json'), '{"dependencies":{"phaser":"3"}}');
  const sheet = I.create(32, 16, [255, 0, 0, 255]);
  I.rect(sheet, 16, 0, 16, 16, [40, 120, 237]);
  fs.writeFileSync(path.join(root, 'set.png'), I.encodePng(sheet));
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
  const page = await app.firstWindow();
  const errors = [];
  const capture = async (name) => {
    if (process.env.AMEE_SPRITE_PREVIEW)
      await page.screenshot({ path: path.join(process.env.AMEE_SPRITE_PREVIEW, 'studio-' + name + '.png') });
  };
  t.after(async () => {
    await capture('last');
    await app.close();
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });
  page.setDefaultTimeout(9000);
  page.on('pageerror', (e) => errors.push(e.message));
  await app.evaluate(({ app, ipcMain, BrowserWindow }) => {
    const req = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
    const { CliProfileStore } = req('./desktop/cli-profiles.cjs');
    const user = { id: 'codex:offline', kind: 'codex', name: 'Map test', kindLabel: 'Codex', loggedIn: true };
    CliProfileStore.prototype.get = CliProfileStore.prototype.describe = () => user;
    const wc = BrowserWindow.getAllWindows()[0].webContents,
      send = wc.send.bind(wc);
    wc.send = (channel, ...args) => {
      if (channel !== 'studio:cli-profiles') return send(channel, ...args);
    };
    ipcMain.removeHandler('cli:profiles');
    ipcMain.handle('cli:profiles', () => [user]);
    ipcMain.removeHandler('cli:models');
    ipcMain.handle('cli:models', () => ({ models: [], efforts: [] }));
    const { CliBrain } = req('./desktop/studio/brains.cjs');
    CliBrain.prototype.turn = async ({ tools, prompt, images }) => {
      globalThis.planRequest = { tools, prompt, count: images.length };
      if (prompt.includes('Art pass only'))
        return {
          text: JSON.stringify({
            style: 'ink',
            theme: 'neon',
            light: 'moon',
            paint: [],
            projection: 'oblique',
          }),
        };
      if (prompt.includes('blocked fixture'))
        return {
          text: JSON.stringify({
            genre: 'adventure',
            paint: [{ shape: 'box', tile: 'water', x: 0, y: 0, x2: 35, y2: 23 }],
          }),
        };
      if (prompt.includes('malformed')) return { text: '{"paint":[{"shape":"dot","tile":"house","x":500,"y":1}]}' };
      return {
        text: JSON.stringify({
          name: 'Blue Harbor',
          genre: 'islands',
          theme: 'autumn',
          seed: 30,
          density: 25,
          summary: 'Quần đảo mùa thu',
          paint: [
            { shape: 'box', tile: 'sand', x: 0, y: 0, x2: 3, y2: 2 },
            { shape: 'dot', tile: 'chest', x: 1, y: 1 },
          ],
          bindings: [{ tile: 'chest', sample: 1 }],
        }),
      };
    };
  });
  await page.evaluate(() => {
    localStorage.setItem('gps_seen_onboarding', 'true');
    localStorage.setItem('gps.workspace', 'studio');
    localStorage.setItem('gps.uiLang', 'vi');
  });
  await page.reload();
  await page.setViewportSize({ width: 1366, height: 768 });
  const dialog = page.locator('dialog.lab');
  const button = (name) => (name === 'Map Studio' ? page : dialog).getByRole('button', { name, exact: true });
  const field = (name) => dialog.getByLabel(name, { exact: true });
  const layer = field('Bản đồ nhiều lớp');
  await button('Map Studio').click();
  await expect(layer).toBeVisible();
  await capture('adventure');
  await button('Mỹ thuật').click();
  await button('Giữ nguyên Rừng xanh').click();
  await button('Thử ý tưởng mẫu').click();
  await button('Tạo bản nháp AI').click();
  await expect(dialog.locator('.ms-approval')).toContainText('0 ô thay đổi');
  await expect(dialog.locator('.ms-approval')).toContainText('Rừng xanh');
  await expect(button('Bản khắc')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Góc xiên')).toHaveAttribute('aria-pressed', 'true');
  await button('Bỏ bản nháp').click();
  await button('Giữ nguyên Rừng xanh').click();
  await button('Dựng mới').click();
  await field('Ý tưởng bản đồ').fill('blocked fixture');
  await button('Tạo bản nháp AI').click();
  await expect(button('Dùng bản nháp')).toBeDisabled();
  await button('Nối lại đường').click();
  await expect(button('Dùng bản nháp')).toBeEnabled();
  await button('Bỏ bản nháp').click();
  await field('Ý tưởng bản đồ').fill('');
  await button('AI nhận việc').click();
  await expect(dialog.locator('.ms .st-pop')).toBeInViewport();
  await button('AI nhận việc').click();
  for (const name of ['Hầm ngục', 'Thị trấn', 'Đấu trường', 'Thủ thành', 'Đường đua', 'Đi cảnh', 'Quần đảo']) {
    await button(name).click();
    await expect(button(name)).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.locator('.ms-warn')).toHaveCount(0);
  }
  await field('Kích thước').selectOption('54');
  await button('Phóng to').click();
  await button('Thu nhỏ').click();
  await button('Băng tuyết').click();
  await capture('islands');
  await field('Kích thước').selectOption('36');
  await button('Đặt vật thể').click();
  await button('Rương').click();
  await button('Asset').click();
  await button('PNG · Game').click();
  await field('Ảnh nguồn').selectOption('set.png');
  await field('Cắt ô').selectOption('16');
  await dialog.getByRole('checkbox', { name: /Xem từng ô/ }).check();
  const sprite = dialog.locator('.ms-source canvas');
  const bounds = await sprite.boundingBox();
  await sprite.click({ position: { x: bounds.width * 0.75, y: bounds.height * 0.5 } });
  await dialog.getByRole('checkbox', { name: 'Xem từng ô · #2' }).uncheck();
  await button('Cây').click();
  await button('Gắn vào · Cây').click();
  await button('Xoay 3D').click();
  await expect.poll(() => field('Xem cảnh 3D').evaluate((c) => c.width)).toBeGreaterThan(300);
  await capture('custom-tree');
  await button('Từ trên').click();
  await button('Trả về mẫu gốc · Cây').click();
  await button('Rương').click();
  await button('Gắn vào · Rương').click();
  await button('Trả về mẫu gốc · Rương').click();
  await dialog.getByRole('button', { name: /Thêm mẫu cho AI/ }).click();
  await capture('tiles');
  await button('AI').click();
  await field('Ý tưởng bản đồ').fill('Đảo mùa thu với rương xanh');
  await button('Tạo bản nháp AI').click();
  await expect(button('Dùng bản nháp')).toBeVisible();
  const request = await app.evaluate(() => globalThis.planRequest);
  expect(request.count).toBe(2);
  expect(request.tools).toBe(false);
  expect(request.prompt).toContain('set.png #2');
  await expect(field('Tên bản đồ')).toHaveValue('Blue Harbor');
  await capture('ai');
  await button('So với bản gốc').click();
  await expect(field('Tên bản đồ')).toHaveValue('Willow Vale');
  await button('Bỏ bản nháp').click();
  await expect(field('Tên bản đồ')).toHaveValue('Willow Vale');
  await button('Tạo bản nháp AI').click();
  await button('Dùng bản nháp').click();
  await button('Lùi nét').click();
  await expect(field('Tên bản đồ')).toHaveValue('Willow Vale');
  await button('Làm lại nét').click();
  await expect(field('Tên bản đồ')).toHaveValue('Blue Harbor');
  await field('Ý tưởng bản đồ').fill('malformed');
  await button('Tạo bản nháp AI').click();
  await expect(dialog.getByRole('alert')).toContainText('không hợp lệ');
  await button('Lưu bản đồ').click();
  await expect(button('Mở ảnh 2D')).toBeEnabled();
  const id = await field('Mở bản đồ').inputValue();
  const doc = () => page.evaluate(async (id) => (await window.studio.asset.open(id)).doc, id);
  const d = await doc();
  expect(d.mapStudio.objects[37]).toBe(7);
  expect(d.mapStudio.skins.chest).toBe('set.png #2');
  expect(d.layers).toHaveLength(2);
  await button('Địa hình').click();
  await button('Đất').click();
  await layer.click({ position: { x: 5, y: 5 } });
  await button('Lưu thay đổi').click();
  await expect(button('Mở ảnh 2D')).toBeEnabled();
  expect((await doc()).mapStudio.terrain[0]).toBe(7);
  await button('Xuất').click();
  await button('Kiểm tra gói xuất').click();
  await button('Xuất vào game').click();
  await expect(button('Hoàn tác lần xuất')).toBeVisible();
  const base = path.join(root, 'assets', 'amee', 'blue-harbor');
  const tmj = JSON.parse(fs.readFileSync(base + '.tmj'));
  expect(tmj.layers[1].data[37]).toBe(135);
  expect(tmj.layers[3].objects.length).toBeGreaterThan(0);
  const png = I.decodePng(fs.readFileSync(base + '.png'));
  const i = ((24 + 10) * png.w + 24 + 10) * 4;
  expect([...png.data.slice(i, i + 4)]).toEqual([40, 120, 237, 255]);
  await capture('export');
  await button('Hoàn tác lần xuất').click();
  await expect.poll(() => fs.existsSync(base + '.tmj')).toBe(false);
  await field('Game đang chọn').selectOption('web');
  await button('Lưu cho game này').click();
  await expect(button('Mở ảnh 2D')).toBeEnabled();
  expect(await field('Mở bản đồ').inputValue()).not.toBe(id);
  await button('Kiểm tra gói xuất').click();
  await button('Xuất vào game').click();
  await expect.poll(() => fs.existsSync(path.join(root, 'web', 'assets', 'amee', 'blue-harbor.tmj'))).toBe(true);
  await button('Mở ảnh 2D').click();
  await expect(dialog).not.toBeVisible();
  await button('Map Studio').click();
  await expect(field('Tên bản đồ')).toHaveValue('Blue Harbor');
  await page.setViewportSize({ width: 920, height: 650 });
  await expect(layer).toBeInViewport();
  await capture('compact');
  await field('Tên bản đồ').fill('Unsaved');
  await button('Đóng').click();
  const confirm = page.getByRole('alertdialog');
  await confirm.getByRole('button', { name: 'Hủy' }).click();
  await expect(field('Tên bản đồ')).toHaveValue('Unsaved');
  await button('Đóng').click();
  await confirm.getByRole('button', { name: 'Bỏ thay đổi' }).click();
  await expect(dialog).not.toBeVisible();
  expect(errors).toEqual([]);
});
