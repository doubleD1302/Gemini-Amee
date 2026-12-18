'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('work effects stay local to prompts and controls, follow real tasks and stop when idle', { timeout: 60000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-effects-'));
  const profile = path.join(dir, 'profile'), root = path.join(dir, 'Aurora');
  fs.mkdirSync(path.join(root,'src','nested'), { recursive: true });
  fs.writeFileSync(path.join(root,'src','nested','index.js'),'// sample');
  new ProjectStore(path.join(profile, 'projects.json')).openFolder(root);
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ bridgePort: 59249, autoUpdate: false }));
  const exe = process.env.AMEE_TEST_EXE;
  const args = ['--user-data-dir=' + profile, '--force-device-scale-factor=1'];
  if (!exe) args.unshift(path.resolve('.'));
  const app = await _electron.launch({ executablePath: exe || require('electron'), args,
    env: { ...process.env, USERPROFILE: dir, HOME: dir } });
  const page = await app.firstWindow();
  t.after(async () => {
    await page.evaluate(() => window.studio.terminal.stopAll()).catch(() => {});
    await app.close();
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(7000);
  const capture = async name => {
    if (process.env.AMEE_EFFECTS_PREVIEW) await page.screenshot({ path: path.join(process.env.AMEE_EFFECTS_PREVIEW, name + '.png') });
  };
  const button = page.locator('.music-button'), panel = page.locator('.work-panel');
  const openEffects = async () => {
    await button.click();
    await page.locator('.music-pages button').last().click();
    await expect(panel).toBeVisible();
  };
  const phase = value => expect(button).toHaveAttribute('data-phase', value);
  const choose = level => panel.getByRole('button', { name: level, exact: true }).click();
  const input = page.locator('.composer > textarea');
  const waves = () => page.evaluate(() => document.getAnimations().filter(a => a.effect?.target?.matches('.typing-edge i')).length);
  const trails = () => page.evaluate(() => document.getAnimations().filter(a => a.animationName === 'work-drift').length);
  const stop = () => page.evaluate(() => window.studio.terminal.stopAll());
  const run = () => page.evaluate(() => window.studio.terminal.start('node -e "setTimeout(()=>{},40000)"', 'Amee Preview'));
  await page.evaluate(() => {
    localStorage.setItem('gps_seen_onboarding', 'true');
    localStorage.setItem('gps.uiLang','vi');
  });
  await page.reload();
  await page.setViewportSize({ width: 960, height: 640 });
  await phase('idle');
  await openEffects();
  await expect(panel).toBeInViewport({ ratio: 1 });
  assert.equal(await panel.evaluate(e => e.scrollWidth - e.clientWidth), 0);
  await expect(panel.getByRole('button', { name: 'Nhẹ' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.work-trigger')).toHaveCount(0);
  await capture('work-options');
  await choose('Chạy thử');
  await expect.poll(trails).toBe(1);
  await phase('idle');
  assert.deepEqual(await page.evaluate(() => window.studio.terminal.list()), []);
  const sample = panel.getByRole('textbox');
  await sample.fill('Xin chào');
  assert.equal(await waves(), 1);
  const impulse = () => panel.locator('.typing-edge canvas').evaluate(c =>
    c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(v => v !== 0));
  await expect.poll(impulse, { intervals: [30, 60, 90] }).toBe(true);
  const glide = await sample.evaluateHandle(el => el.parentElement.querySelector('.typing-edge i').getAnimations()[0]);
  await sample.pressSequentially(' Amee', { delay: 120 });
  await page.waitForTimeout(4100);
  assert.equal(await impulse(), false);
  await expect(panel.getByRole('button', { name: 'Dừng thử' })).toBeVisible();
  const gesture = name => page.locator('.work-gesture[data-gesture="'+name+'"]');
  await sample.press('Shift+Enter');
  await expect(gesture('enter')).toHaveCount(0);
  await sample.dispatchEvent('keydown',{ key:'Enter', isComposing:true, bubbles:true });
  await expect(gesture('enter')).toHaveCount(0);
  await sample.press('Enter');
  await expect(gesture('enter')).toHaveCount(1);
  await expect(gesture('enter')).toHaveCSS('pointer-events','none');
  await expect(sample).toHaveValue('Xin chào Amee');
  assert.equal(await sample.evaluate((el, animation) => {
    const edge = el.parentElement.querySelector('.typing-edge');
    return animation && animation === edge.firstElementChild.getAnimations()[0] &&
      animation.playState === 'running' && getComputedStyle(edge).opacity === '1';
  }, glide), true);
  await glide.dispose();
  for (const theme of ['Ngân hà','Thủy triều','Hoàng hôn','Hoa đào','Phố neon',
    'Đom đóm','Tuyết rơi','Biển sâu','Sa mạc','Bình minh','Mạch điện',
    'Đèn trời','Trăng tre','Sao băng','Pha lê','Cối xay','Đường đua','Rừng nấm','Pháo hoa','Cực quang']) {
    await page.locator('.music-themes').getByRole('button', { name: theme }).click();
    await sample.fill(theme);
    await expect.poll(impulse, { intervals: [30, 60, 90] }).toBe(true);
    await expect(button).toHaveAttribute('data-state','off');
  }
  await page.keyboard.press('Escape');
  await expect.poll(trails).toBe(0);
  await page.setViewportSize({ width: 1360, height: 850 });
  await page.getByRole('tab',{ name: 'File', exact: true }).click();
  await expect(gesture('click')).toHaveCount(1);
  const nested = page.locator('.folder-row[data-path="src/nested"]');
  await nested.click();
  await expect(nested).toHaveAttribute('aria-expanded','true');
  await expect(gesture('open')).toHaveCount(1);
  await expect(gesture('open')).toHaveCount(0);
  await nested.click();
  await expect(gesture('open')).toHaveCount(0);
  fs.mkdirSync(path.join(root,'added'));
  // A newly created empty folder should be visible even during the index cache TTL.
  await page.getByRole('button',{ name:'Làm mới danh sách file', exact: true }).click();
  await expect(page.locator('.folder-row[data-path="added"]')).toHaveCount(1);
  await expect(gesture('add')).toHaveCount(1);
  await page.getByRole('tab',{name:'Dự án',exact:true}).click();
  await expect(gesture('add')).toHaveCount(0);
  const addProject = page.locator('.project-sidebar-list .project-bar .project-button');
  await app.evaluate(({dialog}) => {
    dialog.showOpenDialog = async () => ({filePaths:[], canceled:true});
  });
  await addProject.click();
  await page.waitForTimeout(150);
  await expect(gesture('add')).toHaveCount(0);
  const other = path.join(dir,'NewProject');
  fs.mkdirSync(other);
  await app.evaluate(({dialog},folder) => {
    dialog.showOpenDialog = async () => ({filePaths:[folder], canceled:false});
  },other);
  await addProject.click();
  await expect(page.locator('.project-sidebar-row.active .project-pick')).toHaveText('NewProject');
  await expect(gesture('add')).toHaveCount(1);
  await page.locator('.project-sidebar-row .project-pick').filter({hasText:'Aurora'}).click();
  await expect(gesture('open')).toHaveCount(1);
  await openEffects();
  await panel.getByRole('switch',{name:'Khi mở hoặc thêm thư mục'}).click();
  await page.keyboard.press('Escape');
  await page.locator('.project-sidebar-row.active .project-pick').click();
  await expect(gesture('open')).toHaveCount(0);
  await run();
  await phase('running');
  await expect.poll(trails).toBe(1);
  await input.pressSequentially('Amee', { delay: 66 });
  assert.equal(await waves(), 1);
  await capture('gentle');
  await openEffects();
  await choose('Rực rỡ');
  await expect.poll(trails).toBe(2);
  // Sample both turnarounds as well as the middle of each pass.
  const visible = await page.locator('.top-actions > .work-trail').evaluate(track => {
    const bounds = track.getBoundingClientRect();
    return [...track.children].every(light => {
      const drift = light.getAnimations().find(a => a.animationName === 'work-drift');
      const duration = drift.effect.getTiming().duration;
      const time = drift.currentTime;
      try {
        return [0, .5, .999, 1, 1.001, 1.5, 2].every(step => {
          drift.currentTime = duration * step;
          const rect = light.getBoundingClientRect();
          return rect.width > 0 && rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
        });
      } finally { drift.currentTime = time; }
    });
  });
  assert.equal(visible, true);
  const toggle = key => panel.getByRole('switch', { name: key }).click();
  await toggle('Khi có tác vụ');
  await expect.poll(trails).toBe(0);
  await toggle('Khi có tác vụ');
  await toggle('Khi gõ phím');
  await page.keyboard.press('Escape');
  await input.fill('Lên kế hoạch cho buổi làm việc');
  assert.equal(await waves(), 0);
  await openEffects();
  await toggle('Khi gõ phím');
  await choose('Chạy thử');
  await page.waitForTimeout(750);
  await capture('vivid-options');
  await page.keyboard.press('Escape');
  await input.pressSequentially('...', { delay: 98 });
  await expect(input).toHaveValue('Lên kế hoạch cho buổi làm việc...');
  await capture('vivid');
  await page.locator('.workspace-switch button').last().click();
  await page.getByRole('button', { name: 'Tạo bằng AI', exact: true }).click();
  await page.evaluate(() => document.getAnimations().filter(a => a.effect?.getTiming().iterations === 1).forEach(a => a.finish()));
  await page.locator('.st-new textarea').fill('Một ngôi nhà giữa khu rừng thông');
  await phase('running');
  assert.ok(await waves() > 0);
  await page.locator('.st-new textarea').pressSequentially('...', { delay: 105 });
  await capture('studio');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(trails).toBe(0);
  await page.locator('.st-new textarea').fill('Một chú mèo');
  await expect(page.locator('.work-gesture')).toHaveCount(0);
  assert.equal(await waves(), 0);
  await phase('running');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(trails).toBe(2);
  await stop();
  await phase('idle');
  await expect.poll(trails).toBe(0);
  await openEffects();
  await choose('Tắt');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-work-effects', 'off');
  await run();
  await expect.poll(trails).toBe(0);
  await openEffects();
  await choose('Rực rỡ');
  await phase('running');
  await expect.poll(trails).toBe(2);
  await page.keyboard.press('Escape');
  await page.locator('.workspace-switch button').first().click();
  await input.pressSequentially('12345678901234567890', { delay: 12 });
  assert.equal(await waves(), 1);
  await stop();
  await phase('idle');
  await expect.poll(trails).toBe(0);
  assert.equal(await waves(), 1);
  await input.blur();
  await expect.poll(waves).toBe(0);
  await expect(page.locator('.music-button')).toHaveAttribute('data-state', 'off');
  await openEffects();
  const clicks = panel.getByRole('switch', { name: 'Khi bấm nút' });
  const pressCount = () => page.evaluate(() => document.getAnimations().filter(a =>
    a.effect?.target?.matches('.work-sample button') && a.effect.getKeyframes().some(k => k.scale)).length);
  await choose('Chạy thử');
  assert.equal(await pressCount(), 1);
  assert.equal(await panel.locator('.work-sample button').evaluate(el =>
    el.getAnimations().some(a => a.effect.getKeyframes().some(k => 'opacity' in k))), false);
  await clicks.click();
  await choose('Dừng thử');
  assert.equal(await pressCount(), 0);
  await page.evaluate(() => localStorage.setItem('gps.uiLang', 'en'));
  await page.reload();
  await openEffects();
  await expect(panel.getByRole('switch', { name: 'Buttons' })).not.toBeChecked();
  await expect(panel.getByRole('button', { name: 'Vivid' })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('textbox')).toHaveValue('');
  await capture('work-english');
  assert.deepEqual(errors, []);
});
