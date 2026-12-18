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
  await capture('playing');
  await trigger.click();
  await panel.locator('input').press('Home');
  await expect.poll(level).toBeLessThan(.25);
  await page.keyboard.press('Escape');
  await volume(0);
  await state('waiting');
  assert.equal(await level(), 0);
  assert.equal(await stripVisible(), false);
  await volume(.08);
  await state('playing');
  await page.locator('.workspace-switch button').last().click();
  await expect(page.locator('.workspace-switch .music-strip')).toBeVisible();
  await state('playing');
  await trigger.click();
  await toggle.click();
  await state('off');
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
  assert.deepEqual(errors, []);
});
