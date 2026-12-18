'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('music graphics respond to audio, settle on pause, and release capture', { timeout: 45000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-music-'));
  const profile = path.join(dir, 'profile'), project = path.join(dir, 'Aurora');
  fs.mkdirSync(project);
  new ProjectStore(path.join(profile, 'projects.json')).openFolder(project);
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ bridgePort: 59247, autoUpdate: false }));
  const exe = process.env.AMEE_TEST_EXE;
  const args = ['--user-data-dir=' + profile, '--force-device-scale-factor=1'];
  if (!exe) args.unshift(path.resolve('.'));
  let app;
  t.after(async () => {
    await app?.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });
  app = await _electron.launch({ executablePath: exe || require('electron'), args });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.setDefaultTimeout(6000);
  const trigger = page.locator('.music-button');
  const panel = page.locator('.music-panel');
  const toggle = panel.locator('.music-actions button');
  const state = value => expect(trigger).toHaveAttribute('data-state', value);
  const capture = async name => {
    if (process.env.AMEE_MUSIC_PREVIEW)
      await page.screenshot({ path: path.join(process.env.AMEE_MUSIC_PREVIEW, name + '.png') });
  };
  await state('off');
  await page.setViewportSize({ width: 960, height: 640 });
  await trigger.click();
  await expect(panel).toBeInViewport({ ratio: 1 });
  assert.equal(await panel.evaluate(el => el.scrollWidth - el.clientWidth), 0);
  await expect(page.locator('.brand')).toBeInViewport({ ratio: 1 });
  await expect(panel.locator('a')).toHaveAttribute('href', 'https://www.youtube.com/');
  await capture('options');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.setViewportSize({ width: 1360, height: 850 });
  await capture('idle');

  // Only opt into the actual Windows device in a dedicated local smoke test.
  if (process.env.AMEE_TEST_SYSTEM_AUDIO) {
    await trigger.click();
    await toggle.click();
    await expect(trigger).toHaveAttribute('data-state', /waiting|playing/);
    await toggle.click();
    await state('off');
    await page.keyboard.press('Escape');
  }

  // Generate test tones directly into a MediaStream. Nothing reaches the speakers.
  await page.evaluate(() => {
    const sample = AnalyserNode.prototype.getFloatFrequencyData;
    window.samples = 0;
    AnalyserNode.prototype.getFloatFrequencyData = function (array) {
      window.samples++;
      return sample.call(this, array);
    };
    navigator.mediaDevices.getDisplayMedia = async () => {
      const ctx = new AudioContext();
      const output = ctx.createMediaStreamDestination();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(output);
      for (const f of [80, 140, 410, 800, 1450, 5000, 8000]) {
        const tone = ctx.createOscillator();
        tone.frequency.value = f;
        tone.connect(gain);
        tone.start();
      }
      const stream = output.stream;
      stream.addTrack(document.createElement('canvas').captureStream(1).getVideoTracks()[0]);
      window.testAudio = { ctx, stream, gain };
      return stream;
    };
  });
  const rim = page.locator('.music-rim');
  const level = () => rim.evaluate(e => Number(e.style.opacity));
  const tracks = () => page.evaluate(() => window.testAudio.stream.getTracks().map(t => t.readyState).sort());
  const volume = v => page.evaluate(g => { window.testAudio.gain.gain.value = g; }, v);
  const stripVisible = () => page.locator('.chat-panel .music-strip').evaluate(c =>
    c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(x => x !== 0));
  await trigger.click();
  await toggle.click();
  await state('waiting');
  assert.deepEqual(await tracks(), ['ended', 'live']);
  await page.keyboard.press('Escape');
  await volume(.08);
  await state('playing');
  await expect.poll(level).toBeGreaterThan(.4);
  await expect.poll(stripVisible).toBe(true);
  await page.mouse.move(50, 500);
  const field = page.locator('.music-field');
  const switchLevel = async (level, name) => {
    await trigger.click();
    const button = panel.getByRole('button', { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(field).toHaveAttribute('data-level', level);
    await expect(field).toHaveCSS('pointer-events', 'none');
    await expect.poll(() => field.evaluate(c => {
      const ctx = c.getContext('2d');
      return ctx.getImageData(0, c.height - 60, 100, 60).data.some(x => x !== 0);
    })).toBe(true);
    await capture('music-controls-' + level);
    await page.keyboard.press('Escape');
    await capture('music-' + level);
    assert.deepEqual(await tracks(), ['ended', 'live']);
  };
  await expect(field).toHaveAttribute('data-level', 'high');
  await capture('playing');
  await switchLevel('low', 'Thấp');
  await switchLevel('high', 'Cao');
  await switchLevel('max', 'Max');
  await expect(field).toHaveCSS('opacity', '1');
  const originalField = await field.elementHandle();
  await volume(0);
  await page.waitForTimeout(800);
  await volume(.08);
  await expect.poll(level).toBeGreaterThan(.4);
  assert.equal(await field.evaluate((el, original) => el === original, originalField), true);
  await originalField.dispose();
  const frames = await page.evaluate(async () => {
    const t = performance.now();
    let n = 0;
    while (performance.now() - t < 1000) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      n++;
    }
    return n;
  });
  t.diagnostic('Max, 1360×850, frames in one second: ' + frames);
  // Exercise the same compositor with a real background job and a fast prompt.
  await page.locator('.work-trigger').click();
  await page.locator('.work-panel').getByRole('button', { name: 'Rực rỡ' }).click();
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.studio.terminal.start('node -e "setTimeout(()=>{},10000)"', 'Music check'));
  await expect(page.locator('.work-trigger')).toHaveAttribute('data-phase', 'running');
  const prompt = page.locator('.composer > textarea');
  await prompt.focus();
  const [stats] = await Promise.all([
    page.evaluate(async () => {
      const start = performance.now(), before = window.samples;
      const gaps = [];
      let last = start;
      while (performance.now() - start < 2000) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const now = performance.now();
        gaps.push(now - last);
        last = now;
      }
      gaps.sort((a, b) => a - b);
      return { fps: Math.round(gaps.length * 1000 / (last - start)),
        p95ms: Math.round(gaps[Math.floor(gaps.length * .95)] * 10) / 10,
        samples: window.samples - before };
    }),
    page.keyboard.type('Amee Studio - evening light, misty lake, pine trees', { delay: 36 }),
  ]);
  t.diagnostic('Max + vivid + terminal + typing (2s): ' + JSON.stringify(stats));
  await expect(prompt).toHaveValue('Amee Studio - evening light, misty lake, pine trees');
  await capture('music-work');
  await page.evaluate(() => window.studio.terminal.stopAll());
  await expect(page.locator('.work-trigger')).toHaveAttribute('data-phase', 'idle');
  await prompt.fill('');
  const win = await app.browserWindow(page);
  await win.evaluate(w => w.minimize());
  await expect.poll(() => win.evaluate(w => w.isMinimized())).toBe(true);
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.workEffects)).toBe('off');
  const paused = await page.evaluate(() => window.samples);
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(() => window.samples), paused);
  await win.evaluate(w => { w.restore(); w.focus(); });
  await expect.poll(() => win.evaluate(w => w.isVisible() && !w.isMinimized())).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-work-effects', 'vivid');
  await expect.poll(() => page.evaluate(() => window.samples)).toBeGreaterThan(paused);
  await trigger.click();
  await panel.locator('input').press('Home');
  await expect.poll(level).toBeLessThan(.25);
  await page.keyboard.press('Escape');
  await volume(0);
  await state('waiting');
  await expect(field).toHaveCount(0);
  assert.equal(await level(), 0);
  assert.equal(await stripVisible(), false);
  // Measure in the renderer. Delays in the test runner must not extend the sample window.
  const silent = await page.evaluate(async () => {
    const start = performance.now(), before = window.samples;
    await new Promise(resolve => setTimeout(resolve, 650));
    return { checks: window.samples - before, ms: performance.now() - start };
  });
  t.diagnostic('Audio checks during silence: ' + JSON.stringify(silent) + ', minimized: 0');
  assert.ok(silent.checks > 0 && silent.checks <= Math.ceil(silent.ms / 120));
  await volume(.08);
  await state('playing');
  await trigger.click();
  await panel.locator('input').press('End');
  await page.keyboard.press('Escape');
  await page.locator('.workspace-switch button').last().click();
  await expect(page.locator('.workspace-switch .music-strip')).toBeVisible();
  await expect(field).toHaveAttribute('data-level', 'max');
  await page.getByRole('button', { name: 'Tạo bằng AI', exact: true }).click();
  await expect(page.locator('.st-new .music-art')).toBeVisible();
  await expect.poll(() => page.locator('.st-new .music-rim').evaluate(el => Number(el.style.opacity))).toBeGreaterThan(.4);
  await page.locator('.st-new textarea').fill('Ngôi nhà gỗ bên hồ, ánh đèn vàng trong đêm');
  await page.evaluate(() => document.getAnimations().filter(a => a.effect?.getTiming().iterations === 1).forEach(a => a.finish()));
  await capture('music-studio');
  await page.getByRole('button', { name: 'Vẽ cùng Amee', exact: true }).click();
  await expect(page.locator('.st-stage')).toBeVisible();
  await expect.poll(() => field.evaluate(c => {
    const r = document.querySelector('.st-stage').getBoundingClientRect();
    const x = c.width / window.innerWidth, y = c.height / window.innerHeight;
    const pixels = c.getContext('2d').getImageData((r.x+4)*x, (r.y+4)*y, (r.width-8)*x, (r.height-8)*y);
    return pixels.data.some(v => v !== 0);
  })).toBe(false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => level()).toBeLessThan(.8);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await state('playing');
  await trigger.click();
  await toggle.click();
  await state('off');
  await expect(field).toHaveCount(0);
  assert.deepEqual(await tracks(), ['ended', 'ended']);
  await page.evaluate(() => window.testAudio.ctx.close());
  await toggle.click();
  await state('waiting');
  await page.evaluate(() => window.testAudio.stream.getAudioTracks()[0].dispatchEvent(new Event('ended')));
  await state('off');
  assert.deepEqual(await tracks(), ['ended', 'ended']);
  await page.evaluate(() => window.testAudio.ctx.close());
  await page.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => new MediaStream();
  });
  await toggle.click();
  await state('no-audio');
  await expect(panel.getByRole('status')).toBeVisible();
  await page.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => { throw new DOMException('Test', 'AbortError'); };
  });
  await toggle.click();
  await state('error');
  await page.reload();
  await state('off');
  await trigger.click();
  await expect(panel.getByRole('button', { name: 'Max', exact: true })).toHaveAttribute('aria-pressed', 'true');
  assert.deepEqual(errors, []);
});
