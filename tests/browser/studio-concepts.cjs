'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('Studio only builds the approved preview and sends its exact PNG to the artist', { timeout: 60000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-concepts-'));
  const profile = path.join(dir, 'profile'), root = path.join(dir, 'Workshop');
  fs.mkdirSync(root);
  new ProjectStore(path.join(profile, 'projects.json')).openFolder(root);
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ bridgePort: 59248, autoUpdate: false }));
  const exe = process.env.AMEE_TEST_EXE;
  const args = ['--user-data-dir=' + profile, '--force-device-scale-factor=1'];
  if (!exe) args.unshift(path.resolve('.'));
  const app = await _electron.launch({
    env: { ...process.env, USERPROFILE: dir, HOME: dir }, executablePath: exe || require('electron'), args,
  });
  t.after(async () => {
    await app.close();
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const capture = async name => {
    if (process.env.AMEE_MUSIC_PREVIEW)
      await page.screenshot({ path: path.join(process.env.AMEE_MUSIC_PREVIEW, name + '.png') });
  };
  // Leave the real document service, IPC and approval checks in place. Never call a live model.
  await app.evaluate(({ app, BrowserWindow, ipcMain }, fixture) => {
    const req = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json');
    const { CliBrain } = req('./desktop/studio/brains.cjs');
    const { CliProfileStore } = req('./desktop/cli-profiles.cjs');
    const profile = { id: 'codex:offline', kind: 'codex', name: 'Studio test', kindLabel: 'Codex', loggedIn: true };
    CliProfileStore.prototype.get = CliProfileStore.prototype.describe = () => profile;
    const wc = BrowserWindow.getAllWindows()[0].webContents;
    const send = wc.send.bind(wc);
    wc.send = (channel, ...data) => { if (channel !== 'studio:cli-profiles') return send(channel, ...data); };
    ipcMain.removeHandler('cli:profiles');
    ipcMain.handle('cli:profiles', () => [profile]);
    ipcMain.removeHandler('cli:models');
    ipcMain.handle('cli:models', () => ({ models: [], efforts: [] }));
    globalThis.builds = [];
    globalThis.turnCount = 0;
    CliBrain.prototype.turn = async ({ tools, prompt, images, onText }) => {
      const png = images[0]?.toString('base64');
      if (tools === false) {
        if (++globalThis.turnCount === 1) {
          onText(fixture.initial.slice(0, fixture.initial.indexOf('},{"title"') + 1));
          await new Promise(resolve => { globalThis.releasePreview = resolve; });
        }
        if (prompt.includes('list of assets to make')) {
          globalThis.planPng = png;
          return { text: JSON.stringify({ set: 'Phố', items: [{ name: 'Nhà', type: 'sprite' }, { name: 'Quán', type: 'sprite' }] }) };
        }
        if (prompt.includes('selected concept')) {
          globalThis.revisedPng = png;
          return { text: fixture.revised };
        }
        return { text: fixture.initial };
      }
      globalThis.builds.push({ png, prompt });
      return { text: 'Done' };
    };
  }, require('../helpers/concept-art.cjs'));
  await page.evaluate(() => {
    localStorage.setItem('gps_seen_onboarding', 'true');
    localStorage.setItem('gps.workspace', 'studio');
    localStorage.setItem('gps.uiLang', 'vi');
  });
  await page.reload();
  const button = name => page.getByRole('button', { name, exact: true });
  const list = () => page.evaluate(() => window.studio.asset.list());
  const samples = page.locator('.concept-list button');
  const chosen = async () => (await page.locator('.concept-grid figure img').getAttribute('src')).split(',')[1];
  const submit = button('Xem 3 mẫu');
  const approve = button('Chốt mẫu và tạo asset');
  const brief = page.getByLabel('Mô tả asset', { exact: true });
  await page.setViewportSize({ width: 960, height: 640 });
  await button('Tạo bằng AI').click();
  await brief.fill('Ngôi nhà nhỏ trên đồi');
  await submit.click();
  const dock = page.locator('.concept-dock');
  await expect(dock).toContainText('Đã nhận 1/3 mẫu');
  await expect(page.locator('.music-button')).toHaveAttribute('data-phase', 'running');
  await expect(submit).toBeEnabled();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await brief.fill('Tháp canh bên hồ');
  await submit.click();
  await expect(dock).toContainText('Chờ đến lượt · số 1');
  await capture('concepts-queue');
  assert.equal(await app.evaluate(() => globalThis.turnCount), 1);
  await button('Hủy yêu cầu').last().click();
  await expect(page.locator('.cq-job')).toHaveCount(1);
  await page.locator('.workspace-switch button').first().click();
  await app.evaluate(() => globalThis.releasePreview());
  await expect(page.locator('.concept-badge[data-ready=true]')).toHaveText('1');
  await expect(page.locator('.music-button')).toHaveAttribute('data-phase', 'idle');
  await page.locator('.workspace-switch button').last().click();
  await button('Xem mẫu').click();
  await expect(samples).toHaveCount(3);
  await expect(approve).toBeInViewport({ ratio: 1 });
  await capture('concepts-small');
  await page.keyboard.press('Escape');
  await expect(samples).toHaveCount(0);
  await button('Hủy yêu cầu').click();
  assert.equal((await list()).length, 0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await button('Tạo bằng AI').click();
  await brief.fill('Ngôi nhà nhỏ trên đồi');
  await button('Cả bộ').click();
  await submit.click();
  await button('Xem mẫu').click();
  await expect(samples).toHaveCount(3);
  await samples.nth(2).click();
  const setPreview = await chosen();
  await button('Chốt mẫu và lập danh sách').click();
  await button('Xem danh sách').click();
  await expect(button('Làm 2 asset')).toBeEnabled();
  assert.equal(await app.evaluate(() => globalThis.planPng), setPreview);
  assert.equal((await list()).length, 0);
  await page.locator('.st-set header button').click();
  await button('Hủy yêu cầu').click();
  await button('Một asset').click();
  await submit.click();
  await button('Xem mẫu').click();
  await expect(samples).toHaveCount(3);
  await samples.nth(1).click();
  await capture('concepts');
  const selected = await chosen();
  await page.getByLabel('Yêu cầu chỉnh mẫu').fill('Đổi mái sang màu xanh lam');
  await expect(approve).toBeDisabled();
  await button('Chỉnh mẫu').click();
  await button('Xem mẫu').click();
  await expect(samples).toHaveCount(4);
  await expect(samples.last()).toHaveAttribute('aria-pressed', 'true');
  assert.equal(await app.evaluate(() => globalThis.revisedPng), selected);
  const revised = await chosen();
  assert.notEqual(revised, selected);
  await capture('concepts-revised');
  assert.equal((await list()).length, 0);
  assert.equal(await app.evaluate(() => globalThis.builds.length), 0);
  await approve.click();
  await expect(samples).toHaveCount(0);
  await expect.poll(() => app.evaluate(() => globalThis.builds.length)).toBe(1);
  const build = await app.evaluate(() => globalThis.builds[0]);
  assert.equal(build.png, revised);
  assert.match(build.prompt, /Đổi mái sang màu xanh lam/);
  assert.equal((await list()).length, 1);
  assert.deepEqual(errors, []);
});
