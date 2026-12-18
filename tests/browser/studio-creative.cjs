'use strict';
const test = require('node:test');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { _electron, expect, chromium } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('Creative workspace · sketch, assist, motion, handoff and advanced editor', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-creative-'));
  const profile = path.join(dir, 'profile'),
    root = path.join(dir, 'Workshop');
  fs.mkdirSync(root);
  new ProjectStore(path.join(profile, 'projects.json')).openFolder(root);
  const sdk = path.join(dir, 'sdk');
  fs.mkdirSync(path.join(sdk, 'platform-tools'), { recursive: true });
  fs.writeFileSync(path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb'), 'test');
  const args = ['--user-data-dir=' + profile];
  if (!process.env.AMEE_SPRITE_EXE) args.unshift(path.resolve('.'));
  const app = await _electron.launch({
    env: { ...process.env, ANDROID_SDK_ROOT: sdk, USERPROFILE: dir, HOME: dir },
    executablePath: process.env.AMEE_SPRITE_EXE || require('electron'),
    args,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const capture = async (name) => {
    if (process.env.AMEE_SPRITE_PREVIEW)
      await page.screenshot({ path: path.join(process.env.AMEE_SPRITE_PREVIEW, name + '.png') });
  };
  t.after(async () => {
    await capture('creative-end');
    await app.close();
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  });
  // Exercise the request controls without touching a real account or sending the sketch.
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents;
    const send = wc.send.bind(wc);
    wc.send = (channel, ...data) => {
      if (channel !== 'studio:cli-profiles') return send(channel, ...data);
    };
    const cp = process.getBuiltinModule('child_process');
    const original = cp.execFile;
    cp.execFile = function (exe, args, opts, cb) {
      if (!String(exe).includes('platform-tools')) return original.apply(this, arguments);
      if (args.includes('android.intent.action.VIEW')) globalThis.testTablet = args.at(-1);
      if (args.includes('--remove')) globalThis.testRemoved = args.at(-1);
      cb(null, args[0] === 'devices' ? 'List of devices attached\nTESTUSB device model:Phone_Test usb:1-1\n' : '');
    };
    for (const channel of ['cli:profiles', 'cli:models', 'asset:drawing-advice', 'asset:chat'])
      ipcMain.removeHandler(channel);
    ipcMain.handle('cli:models', () => ({
      models: [{ id: 'draw', label: 'Draw model', efforts: ['high', 'low'] }],
      efforts: [],
    }));
    ipcMain.handle('cli:profiles', () => [
      { id: 'offline-drawing-test', name: 'Studio test', kindLabel: 'CLI', loggedIn: true },
      { id: 'alt', name: 'Second test', kindLabel: 'CLI', loggedIn: true },
    ]);
    ipcMain.handle('asset:drawing-advice', () =>
      JSON.stringify({
        advice: 'Thêm nét cong',
        stroke: [
          [0.46, 0.64],
          [0.5, 0.66],
          [0.54, 0.64],
        ],
      }),
    );
    ipcMain.handle('asset:chat', (_event, id, opts) => {
      globalThis.testRequest = { id, opts };
      return globalThis.testSnapshot;
    });
  });
  await page.evaluate(() => {
    localStorage.setItem('gps_seen_onboarding', 'true');
    localStorage.setItem('gps.workspace', 'studio');
    localStorage.setItem('gps.uiLang', 'vi');
  });
  await page.reload();
  const button = (name) => page.getByRole('button', { name, exact: true });
  const label = (name) => page.getByLabel(name, { exact: true });
  const snapshot = () => page.evaluate(() => window.studio.asset.open(localStorage.getItem('gps.studio.open')));
  await page.setViewportSize({ width: 1320, height: 840 });
  await button('Vẽ cùng Amee').click();
  await expect(page.locator('.co-white')).toBeVisible();
  await expect.poll(async () => page.locator('.st-paper').evaluate((e) => e.offsetWidth)).toBeLessThan(730);
  await capture('creative-art');
  await page.locator('.co-brain .st-brain').click();
  await page.locator('.st-brains > button').filter({ hasText: 'Second test' }).click();
  await page.locator('.st-brain-models select').first().selectOption('draw');
  await page.locator('.st-brain-models select').last().selectOption('high');
  await page.keyboard.press('Escape');
  const cliControl = () => page.evaluate(() => window.studio.asset.cliControl(localStorage.getItem('gps.studio.open')));
  await page.locator('.co-cli summary').click();
  await label('Giới hạn lượt AI').fill('7');
  await button('Đặt giới hạn').click();
  await expect.poll(async () => (await cliControl()).limit).toBe(7);
  await label('Ngữ cảnh').selectOption('drawing');
  await expect.poll(async () => (await cliControl()).mode).toBe('drawing');
  await capture('creative-cli');
  await label('Ngữ cảnh').selectOption('auto');
  await expect.poll(async () => (await cliControl()).mode).toBe('auto');
  await page.locator('.co-cli summary').click();
  await button('Bàn vẽ').click();
  await button('Tìm thiết bị USB').click();
  await button('Phone Test').click();
  await expect(button('Ngắt kết nối')).toBeVisible();
  const url = await app.evaluate(() => globalThis.testTablet);
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:/);
  const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {});
  try {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    phone.on('pageerror', (e) => errors.push(e.message));
    await phone.goto(url);
    await expect(phone.locator('#status')).toHaveText('Đã kết nối USB');
    const paper = phone.locator('canvas');
    const box = await paper.boundingBox();
    await phone.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await expect.poll(async () => (await snapshot()).undo).toBe(1);
    const alpha = () => paper.evaluate((c) => c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data[3]);
    await expect.poll(alpha).toBeGreaterThan(0);
    await phone.locator('#undo').tap();
    await expect.poll(async () => (await snapshot()).undo).toBe(0);
    await expect.poll(alpha).toBe(0);
    await phone.locator('#redo').tap();
    await expect.poll(async () => (await snapshot()).undo).toBe(1);
    await expect.poll(alpha).toBeGreaterThan(0);
    await phone.setViewportSize({ width: 844, height: 390 });
    await expect(paper).toBeInViewport({ ratio: 0.99 });
    const landscape = await paper.boundingBox();
    const touch = await phone.context().newCDPSession(phone);
    const event = (type, x, y) =>
      touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: x == null ? [] : [{ x: landscape.x + landscape.width * x, y: landscape.y + landscape.height * y }],
      });
    for (const offset of [0.28, 0.61]) {
      await event('touchStart', 0.3, offset);
      for (let i = 1; i <= 16; i++)
        await event('touchMove', 0.3 + i * 0.025, offset + Math.sin((i * Math.PI) / 16) * 0.1);
      await event('touchEnd');
    }
    await expect.poll(async () => (await snapshot()).undo).toBe(3);
    await expect
      .poll(() =>
        paper.evaluate((c) =>
          [0.38, 0.71].every((y) => c.getContext('2d').getImageData(c.width / 2, c.height * y, 1, 1).data[3] > 0),
        ),
      )
      .toBe(true);
    if (process.env.AMEE_SPRITE_PREVIEW)
      await phone.screenshot({ path: path.join(process.env.AMEE_SPRITE_PREVIEW, 'creative-phone.png') });
    await capture('creative-tablet');
    await button('Giao máy').click();
    await page.locator('dialog.co-handoff input').fill('5');
    await button('Bắt đầu vẽ').click();
    await expect(page.locator('.co-guest')).toBeVisible();
    await expect(page.locator('.topbar')).toBeHidden();
    await expect(page.locator('.co-brain')).toHaveCount(0);
    await expect(button('Xuất')).toHaveCount(0);
    await expect(button('Chuyên sâu')).toHaveCount(0);
    await expect(button('Bàn vẽ')).toHaveCount(0);
    await expect(button('Xem 3 mẫu')).toBeVisible();
    await expect(label('Số phương án')).toHaveCount(0);
    expect((await cliControl()).limit).toBe(5);
    await capture('creative-guest');
    for (let i = 0; i < 3; i++) await phone.locator('#undo').tap();
    await expect.poll(async () => (await snapshot()).undo).toBe(0);
    await button('Kết thúc giao máy').click();
    await button('Trả máy').click();
    await button('Bàn vẽ').click();
    await button('Ngắt kết nối').click();
    await expect.poll(() => app.evaluate(() => globalThis.testRemoved)).toBe('tcp:' + new URL(url).port);
  } finally {
    await browser.close();
  }
  await button('Vẽ 2D').click();
  await label('Đường hướng dẫn').selectOption('face');
  await label('Gợi ý nét vẽ').selectOption('reflect');
  const pathOnPaper = async (pts) => {
    const box = await page.locator('.st-paper').boundingBox();
    for (const [i, [u, v]] of pts.entries()) {
      await page.mouse.move(box.x + box.width * u, box.y + box.height * v, { steps: i ? 6 : 1 });
      if (!i) await page.mouse.down();
    }
    await page.mouse.up();
  };
  await pathOnPaper([
    [0.31, 0.5],
    [0.34, 0.47],
    [0.38, 0.47],
    [0.41, 0.5],
  ]);
  await expect(page.locator('.co-accept')).toBeVisible();
  await expect.poll(async () => (await snapshot()).undo).toBe(1);
  await capture('creative-hint');
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await snapshot()).undo).toBe(2);
  await expect(page.locator('.co-accept')).toHaveCount(0);
  await button('Góp ý').click();
  await expect(page.locator('.co-answer')).toContainText('Thêm nét cong');
  await expect(page.locator('.co-accept')).toBeVisible();
  expect((await snapshot()).undo).toBe(2);
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await snapshot()).undo).toBe(3);
  await label('Đặc điểm nhận dạng').fill('Đôi mắt tròn');
  await button('Dùng khung này làm mẫu').click();
  await expect(page.locator('.co-preview img')).toBeVisible();
  const design = (await snapshot()).doc.design;
  expect(design.traits).toBe('Đôi mắt tròn');
  await button('Chọn tự do').click();
  await pathOnPaper([
    [0.22, 0.3],
    [0.45, 0.26],
    [0.44, 0.59],
    [0.22, 0.6],
    [0.22, 0.3],
  ]);
  await expect(page.locator('.co-selection')).toBeVisible();
  await label('Nhờ Amee').fill('Thêm lông mày');
  await label('Số phương án').selectOption('3');
  await app.evaluate(
    (_electron, current) => {
      globalThis.testSnapshot = current;
    },
    await snapshot(),
  );
  await button('Nhờ AI vẽ').click();
  await expect
    .poll(() => app.evaluate(() => globalThis.testRequest?.opts.brain))
    .toEqual({ kind: 'cli', profileId: 'alt', model: 'draw', effort: 'high' });
  await expect.poll(() => app.evaluate(() => globalThis.testRequest?.opts?.variants)).toBe(3);
  const request = await app.evaluate(() => globalThis.testRequest);
  expect(request.id).toBe((await snapshot()).id);
  expect(request.opts.text).toContain('Thêm lông mày');
  expect(request.opts.scope.frame).toBe('f1');
  expect(request.opts.scope.layers).toEqual(['lop-1']);
  expect(request.opts.scope.mask).toMatch(/^[0-9a-f]{64}$/);
  expect(request.opts.images).toHaveLength(1);
  expect(request.opts.auto).toBe(false);
  await button('3D').click();
  await expect(button('Tạo khối theo vùng khoanh')).toBeVisible();
  await capture('creative-model');
  if (await button('Tạo khối theo vùng khoanh').isEnabled()) {
    await button('Tạo khối theo vùng khoanh').click();
    await expect.poll(async () => (await snapshot()).doc.kind).toBe('model');
    expect((await snapshot()).doc.parts[0].src.kind).toBe('extrude');
    const check = await page.evaluate(() => window.studio.asset.check(localStorage.getItem('gps.studio.open'), 'doc'));
    expect(check.tris).toBeGreaterThan(0);
    await capture('creative-solid');
    await button('Về thư viện').click();
    await page.locator('.st-card').filter({ hasText: 'Phác thảo' }).filter({ hasNotText: '3D' }).first().click();
    await expect(page.locator('.co-panel')).toBeVisible();
  } else await button('Bỏ vùng chọn').first().click();
  await button('Chuyển động').click();
  await button('Nhảy').click();
  await button('Tạo bản xem trước').click();
  await expect(button('Giữ')).toBeVisible();
  await button('Phát').click();
  await expect.poll(async () => +(await label('Khung đang xem').inputValue())).toBeGreaterThan(1);
  await capture('creative-motion');
  await button('Giữ').click();
  await expect.poll(async () => (await snapshot()).doc.frames.length).toBe(13);
  await expect(button('Vẽ đường đi')).toBeEnabled();
  await button('Vẽ đường đi').click();
  await pathOnPaper([
    [0.3, 0.55],
    [0.38, 0.48],
    [0.53, 0.55],
  ]);
  await button('Tạo bản xem trước').click();
  await expect.poll(async () => (await snapshot()).draft?.doc.tags.at(-1).name).toBe('Path');
  await button('Bỏ').click();
  await expect.poll(async () => (await snapshot()).draft).toBeNull();
  await button('Bàn vẽ').click();
  await page.locator('.co-files summary').click();
  const file = path.join(dir, 'sketch.ameeasset');
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, file);
  await label('Ghi chú cho người nhận').fill('Thêm hoạt ảnh khác');
  const id = (await snapshot()).id;
  await button('Lưu gói Amee').click();
  await expect.poll(() => fs.existsSync(file)).toBe(true);
  await button('Nhập tệp…').click();
  await expect.poll(async () => (await snapshot()).id).not.toBe(id);
  const copy = (await snapshot()).doc;
  expect(copy.notes).toBe('Thêm hoạt ảnh khác');
  expect(copy.design).toEqual(design);
  expect(copy.tags[0].name).toBe('Jump');
  await button('Chuyên sâu').click();
  await expect(page.locator('.st-image-tools')).toBeVisible();
  await button('Vẽ cùng Amee').click();
  await page.setViewportSize({ width: 780, height: 680 });
  await expect(page.locator('.co-scroll')).toBeVisible();
  await expect(page.locator('.co-rail')).toBeInViewport({ ratio: 0.99 });
  await expect(page.locator('.co-panel')).toBeInViewport({ ratio: 0.99 });
  await expect.poll(() => page.locator('.co-scroll').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(3);
  await capture('creative-small');
  await page.locator('.co-cli summary').click();
  await label('Ngữ cảnh').selectOption('drawing');
  await expect.poll(async () => (await cliControl()).mode).toBe('drawing');
  await page.reload();
  await expect(page.locator('.co-preview img')).toBeVisible();
  await expect(button('Xem 3 mẫu')).toBeVisible();
  await expect.poll(async () => (await cliControl()).mode).toBe('drawing');
  expect(errors).toEqual([]);
});
