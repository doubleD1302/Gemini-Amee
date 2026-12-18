'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('music graphics respond to audio, settle on pause, and release capture', { timeout: 180000 }, async t => {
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
  // Read back a copy so repeated pixel checks never change the acceleration
  // mode of the live surface. Exercise the DOM canvas fallback separately.
  await page.addInitScript(disable => {
    if (disable) window.OffscreenCanvas = undefined;
    window.readScene = (canvas, x, y, width, height) => {
      const copy = document.createElement('canvas');
      copy.width = width;
      copy.height = height;
      const ctx = copy.getContext('2d');
      ctx.drawImage(canvas, -x, -y);
      return ctx.getImageData(0, 0, width, height).data;
    };
  }, !!process.env.AMEE_TEST_CANVAS_FALLBACK);
  await page.reload();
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
  await expect(panel.locator('.music-themes button')).toHaveCount(20);
  await expect(toggle).toBeInViewport({ ratio: 1 });
  assert.equal(await panel.evaluate(el => el.scrollWidth - el.clientWidth), 0);
  await expect(page.locator('.brand')).toBeInViewport({ ratio: 1 });
  await expect(panel.locator('a')).toHaveAttribute('href', 'https://www.youtube.com/');
  await capture('options');
  // An enlarged preview should stay local even with audio mode selected.
  await panel.locator('.music-expand').click();
  await expect(panel).toHaveAttribute('data-expanded', 'true');
  await expect(panel.locator('.music-wave')).toHaveCSS('width', '960px');
  await page.keyboard.press('Shift+Tab');
  await expect(panel.locator('.music-navigation button').last()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel.locator('.music-expand')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(panel.locator('.music-navigation')).toContainText('Pháo hoa');
  await page.keyboard.press('ArrowRight');
  await expect(panel.locator('.music-navigation')).toContainText('Cực quang');
  await page.waitForTimeout(500);
  await capture('expanded');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveAttribute('data-expanded', 'false');
  await expect(panel.locator('.music-expand')).toBeFocused();
  await state('off');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.setViewportSize({ width: 1360, height: 850 });
  await capture('idle');

  // Ambient scenes must work even when system audio capture is unavailable.
  await page.evaluate(() => {
    window.captureRequests = 0;
    navigator.mediaDevices.getDisplayMedia = async () => {
      window.captureRequests++;
      throw new Error('unexpected capture');
    };
  });
  const select = name => panel.getByRole('button', { name, exact: true }).click();
  const scene = page.locator('.music-field');
  await trigger.click();
  await select('Tự chạy');
  await toggle.click();
  await state('playing');
  const fieldHandle = await scene.elementHandle();
  const scenes = [['aurora','Cực quang'], ['galaxy','Ngân hà'], ['tide','Thủy triều'],
    ['sunset','Hoàng hôn'], ['neon','Phố neon'], ['forest','Đom đóm'],
    ['snow','Tuyết rơi'], ['reef','Biển sâu'], ['desert','Sa mạc'],
    ['dawn','Bình minh'], ['circuit','Mạch điện'],
    ['lantern','Đèn trời'], ['bamboo','Trăng tre'], ['meteor','Sao băng'], ['crystal','Pha lê'],
    ['mill','Cối xay'], ['racer','Đường đua'], ['mushroom','Rừng nấm'], ['fireworks','Pháo hoa'],
    ['blossom','Hoa đào']];
  for (const [id, name] of scenes) {
    await select(name);
    await expect(scene).toHaveAttribute('data-theme', id);
    assert.ok(await scene.evaluate((el, original) => el === original, fieldHandle));
    await page.keyboard.press('Escape');
    // Sample the transition, not just the final scene. An empty frame between
    // two moving scenes would otherwise pass the animation check below.
    const continuous = await scene.evaluate(async canvas => {
      const copy = document.createElement('canvas');
      copy.width = 136;
      copy.height = 85;
      const ctx = copy.getContext('2d', { willReadFrequently: true });
      const start = performance.now();
      do {
        await new Promise(resolve => requestAnimationFrame(resolve));
        ctx.clearRect(0, 0, copy.width, copy.height);
        ctx.drawImage(canvas, 0, 0, copy.width, copy.height);
        if (!Number(getComputedStyle(canvas).opacity) ||
            !ctx.getImageData(0, 0, copy.width, copy.height).data.some(v => v !== 0)) return false;
      } while (performance.now() - start < 350);
      return true;
    });
    assert.ok(continuous, id + ' should stay visible throughout the transition');
    await expect(page.locator('.wp-hero .music-wave')).toBeHidden();
    await expect(scene).toHaveCSS('z-index','-1');
    await page.waitForTimeout(165);
    const covered = await scene.evaluate(canvas => {
      const x = canvas.width, y = canvas.height;
      return [[.5,.12],[.03,.71],[.5,.61],[.92,.82],[.5,.95]].every(([u,v]) =>
        window.readScene(canvas,Math.floor(u*x),Math.floor(v*y),1,1)[3] > 245);
    });
    assert.ok(covered, id + ' should be continuous through the center and under the composer');
    await capture('theme-' + id);
    const moving = await scene.evaluate(async canvas => {
      // Inspect motion across the whole composition. In particular the
      // galaxy's moving disk is in the centre, far from the lower corners.
      const copy = document.createElement('canvas');
      copy.width = 340;
      copy.height = 210;
      const ctx = copy.getContext('2d', { willReadFrequently: true });
      const pixels = () => {
        ctx.drawImage(canvas,0,0,copy.width,copy.height);
        return ctx.getImageData(0,0,copy.width,copy.height).data;
      };
      const a = pixels();
      await new Promise(resolve => setTimeout(resolve,160));
      const b = pixels();
      let changed = 0;
      for (let i=0;i<a.length;i++) if (Math.abs(a[i]-b[i]) > 6) changed++;
      return changed > 80;
    });
    assert.ok(moving, id + ' should animate without music');
    await trigger.click();
  }
  await fieldHandle.dispose();
  await capture('themes-ambient');
  assert.equal(await page.evaluate(() => window.captureRequests), 0);
  await toggle.click();
  await state('off');
  await expect(scene).toHaveCount(0);
  await page.reload();
  await state('off');
  await trigger.click();
  for (const name of ['Tự chạy','Hoa đào']) {
    await expect(panel.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  await select('Theo nhạc');
  await select('Cực quang');
  await page.keyboard.press('Escape');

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
  // Waiting for sound should never show the local demo as a live signal.
  const still = await panel.locator('.music-wave').evaluate(async canvas => {
    await new Promise(resolve => setTimeout(resolve,180));
    const first = canvas.toDataURL();
    await new Promise(resolve => setTimeout(resolve,180));
    return first === canvas.toDataURL();
  });
  assert.equal(still,true);
  assert.deepEqual(await tracks(), ['ended', 'live']);
  await page.keyboard.press('Escape');
  await volume(.08);
  await state('playing');
  await expect.poll(level).toBeGreaterThan(.4);
  await expect.poll(stripVisible).toBe(true);
  const sideToggle = page.locator('.pane-toggle-btn[aria-label*="Inspector"]');
  await sideToggle.click();
  const inspector = page.locator('.inspector');
  const sideStrip = inspector.locator('.music-strip');
  const sidePlaying = () => sideStrip.evaluate(c =>
    window.readScene(c,0,0,c.width,c.height).some(v => v !== 0));
  await expect(sideStrip).toHaveCSS('pointer-events', 'none');
  const chatStrip = page.locator('.chat-panel > .music-strip');
  const promptBounds = await page.locator('.composer > textarea').boundingBox();
  assert.ok(promptBounds.y + promptBounds.height <= (await chatStrip.boundingBox()).y);
  for (const tab of await inspector.locator('.inspector-tabs button').all()) {
    await tab.click();
    await expect(sideStrip).toBeInViewport({ ratio: 1 });
    await expect.poll(sidePlaying).toBe(true);
  }
  await trigger.click();
  for (const [id, name] of scenes) {
    await select(name);
    await expect(scene).toHaveAttribute('data-theme', id);
    await page.waitForTimeout(500);
    assert.ok(await sidePlaying(), id);
    assert.ok(await stripVisible(), id);
    const animated = await chatStrip.evaluate(async c => {
      const pixels = () => window.readScene(c,0,0,c.width,c.height);
      const initial = pixels();
      await new Promise(resolve => setTimeout(resolve,100));
      const current = pixels();
      let changed=0, bright=0;
      for (let i=3;i<initial.length;i+=4) {
        if (Math.abs(initial[i]-current[i])>10) changed++;
        if (current[i]>150) bright++;
      }
      return changed>c.width*.1 && bright>c.width*.25;
    });
    assert.ok(animated, id + ' should have a visible moving waveform');
    await state('playing');
  }
  await select('Cực quang');
  await page.keyboard.press('Escape');
  await sideToggle.click();
  // Three short drum strokes above a quiet, held chord. The audio graph
  // has no path to the speakers. Sample the visible response, not a timer.
  const strokes = await page.evaluate(async () => {
    const { ctx,gain } = window.testAudio;
    const rim = document.querySelector('.music-rim');
    const start = ctx.currentTime+.7;
    gain.gain.value = .012;
    for (let i=0;i<3;i++) {
      const t = start+i*.5;
      gain.gain.setValueAtTime(.105,t);
      gain.gain.exponentialRampToValueAtTime(.012,t+.118);
    }
    const peaks = [0,0,0], rests = [1,1,1];
    while (ctx.currentTime < start+1.47) {
      await new Promise(requestAnimationFrame);
      const time = ctx.currentTime-start;
      if (time<0 || time>=1.5) continue;
      const n = Math.floor(time/.5), opacity = Number(rim.style.opacity);
      if (time% .5 < .25) peaks[n] = Math.max(peaks[n],opacity);
      if (time% .5 > .32) rests[n] = Math.min(rests[n],opacity);
    }
    return peaks.map((v,i)=>Number((v-rests[i]).toFixed(2)));
  });
  t.diagnostic('Rim contrast for three 120 BPM strokes: '+strokes.join(', '));
  assert.ok(strokes.every(v => v > .19));
  await volume(.08);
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
      return window.readScene(c,0,c.height-60,100,60).some(x => x !== 0);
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
  await page.evaluate(() => { window.firstStream = window.testAudio.stream; });
  await trigger.click();
  await select('Ngân hà');
  await expect(field).toHaveAttribute('data-theme', 'galaxy');
  await panel.locator('.music-expand').click();
  const nav = await panel.locator('.music-navigation').boundingBox();
  const spectrum = await panel.locator('.music-strip').boundingBox();
  assert.ok(nav.y+nav.height <= spectrum.y, 'navigation should clear the enlarged waveform');
  await panel.locator('.music-navigation button').first().click();
  await page.keyboard.press('Escape');
  await expect(panel.locator('.music-expand')).toBeFocused();
  await select('Cực quang');
  assert.equal(await page.evaluate(() => window.firstStream === window.testAudio.stream), true);
  await page.keyboard.press('Escape');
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
  await trigger.click();
  await select('Hiệu ứng làm việc');
  assert.equal(await page.evaluate(() => window.firstStream === window.testAudio.stream), true);
  await page.locator('.work-panel').getByRole('button', { name: 'Rực rỡ' }).click();
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.studio.terminal.start('node -e "setTimeout(()=>{},10000)"', 'Music check'));
  await expect(page.locator('.music-button')).toHaveAttribute('data-phase', 'running');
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
  await expect(page.locator('.music-button')).toHaveAttribute('data-phase', 'idle');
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
  assert.ok(silent.checks > 0 && silent.checks <= Math.ceil(silent.ms / 32));
  await volume(.08);
  await state('playing');
  await trigger.click();
  await panel.locator('input').press('End');
  await page.keyboard.press('Escape');
  await page.locator('.workspace-switch button').last().click();
  await expect(page.locator('.workspace-switch .music-strip')).toBeVisible();
  await expect(field).toHaveAttribute('data-level', 'max');
  await page.getByRole('button', { name: 'Tạo bằng AI', exact: true }).click();
  await expect(page.locator('.st-new .music-art')).toHaveCount(0);
  await expect(field).toBeVisible();
  await expect(page.locator('.studio')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect.poll(() => page.locator('.st-new .music-rim').evaluate(el => Number(el.style.opacity))).toBeGreaterThan(.4);
  await page.locator('.st-new textarea').fill('Ngôi nhà gỗ bên hồ, ánh đèn vàng trong đêm');
  await page.evaluate(() => document.getAnimations().filter(a => a.effect?.getTiming().iterations === 1).forEach(a => a.finish()));
  await capture('music-studio');
  await page.getByRole('button', { name: 'Vẽ cùng Amee', exact: true }).click();
  await expect(page.locator('.st-stage')).toBeVisible();
  await expect(field).toBeHidden();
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
  await select('Tự chạy');
  await toggle.click();
  await state('playing');
  await select('Theo nhạc');
  await state('waiting');
  assert.deepEqual(await tracks(), ['ended', 'live']);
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
