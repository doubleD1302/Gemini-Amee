'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

async function openStudio(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-reveal-'));
  const profile = path.join(temp, 'profile');
  const project = path.join(temp, 'project');
  fs.mkdirSync(project);
  new ProjectStore(path.join(profile, 'projects.json')).openFolder(project);
  const app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve('.'), '--user-data-dir=' + profile] });
  t.after(async () => {
    await app.close();
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });
  const page = await app.firstWindow();
  const emit = (channel, value) => app.evaluate(({ BrowserWindow }, [event, data]) => {
    BrowserWindow.getAllWindows()[0].webContents.send(event, data);
  }, [channel, value]);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  return { app, page, emit };
}

test('live replies reveal between snapshots, keep the reading position and persist the final Markdown', { timeout: 60000 }, async t => {
  const { app, page, emit } = await openStudio(t);
  const connected = { connected: true, url: 'http://127.0.0.1' };
  await app.evaluate(({ ipcMain }, connection) => {
    ipcMain.removeHandler('studio:connection');
    ipcMain.handle('studio:connection', () => connection);
    ipcMain.removeHandler('studio:send');
    let next = 0;
    ipcMain.handle('studio:send', () => ({ id: 'fixture-' + ++next, status: 'queued', included: [] }));
  }, connected);
  const composer = page.locator('.composer textarea');
  await expect(composer).toBeEnabled();
  await emit('studio:connection', connected);
  const submit = async question => {
    await composer.fill(question);
    await composer.press('Enter');
    await expect(page.locator('.message-status.queued')).toHaveCount(1);
  };
  const job = (n, status, answer) => emit('studio:job', { id: 'fixture-' + n, status, answer });
  await submit('Hiện chữ dần');
  const body = page.locator('.message.assistant .message-text').last();
  const box = page.locator('.chat-scroll');
  const burst = 'Tiếng Việt 👩🏽‍💻 e\u0302\u0301 '.repeat(160).trimEnd();
  await body.evaluate(el => {
    window.samples = [];
    new MutationObserver(() => {
      const text = el.querySelector('.markdown-content')?.textContent;
      if (text) window.samples.push(text);
    }).observe(el, { subtree: true, childList: true, characterData: true });
  });
  await job(1, 'streaming', burst);
  await expect(body.locator('p')).toHaveText(burst);
  const partials = (await page.evaluate(() => window.samples)).filter(text => text !== burst && burst.startsWith(text));
  assert.ok(new Set(partials).size >= 3, 'one incoming burst must produce several visible intermediate values');
  const boundaries = new Set(Array.from(new Intl.Segmenter().segment(burst), s => s.index));
  assert.ok(partials.every(text => boundaries.has(text.length)), 'each intermediate value ends at a grapheme boundary');
  const bottomGap = () => box.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop);
  await expect.poll(bottomGap).toBeLessThan(2);
  await box.evaluate(el => { el.scrollTop = 0; });
  await expect.poll(bottomGap).toBeGreaterThan(100);
  const final = burst + '\n\n' + 'Thêm một đoạn.\n\n'.repeat(20) + '~~~ts\nconst answer = 42;\n~~~';
  await job(1, 'final', final);
  await expect(body.locator('pre code')).toHaveText('const answer = 42;');
  assert.equal(await box.evaluate(el => el.scrollTop), 0);
  assert.equal(await page.evaluate(() => window.studio.chatHistory.load().data.flatMap(s => s.messages).at(-1).text), final);

  await submit('Chỉ có bản cuối');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await body.evaluate(el => {
    window.firstUpdate = new Promise(resolve => {
      const observer = new MutationObserver(() => {
        observer.disconnect();
        resolve(el.querySelector('.markdown-content')?.textContent);
      });
      observer.observe(el, { childList: true, characterData: true, subtree: true });
    });
  });
  await job(2, 'final', burst);
  assert.equal(await page.evaluate(() => window.firstUpdate), burst);
  await page.reload();
  await expect(page.locator('.message.assistant').first().locator('pre code')).toHaveText('const answer = 42;');
  await expect(body.locator('p')).toHaveText(burst);
});

test('Agent and CLI update live prose and finish with the complete formatted reply', async t => {
  const { page, emit } = await openStudio(t);
  const setMode = async mode => {
    await page.evaluate(mode => {
      localStorage.setItem('gps.agentMode', mode === 'agent' ? '1' : '0');
      localStorage.setItem('gps.cliMode', mode === 'cli' ? '1' : '0');
    }, mode);
    await page.reload();
  };
  const prose = 'Đang đọc dự án. '.repeat(180).trimEnd();
  await setMode('agent');
  await expect(page.locator('.agent-intro')).toBeVisible();
  const agent = await page.evaluate(() => window.studio.agentFor('main').state());
  Object.assign(agent, { sessionId: 'main', id: 'run', status: 'running', jobId: 'one', liveText: prose + '\n\n~~~gps-tool\ntool: read_file\npath: demo.ts\n~~~' });
  await emit('studio:agent', agent);
  const live = page.locator('.agent-live-prose');
  await expect(live).toHaveText(prose);
  await expect(page.locator('.agent-live-tool-chip')).toContainText('read_file');
  const steps = [{ id: 'reply', type: 'assistant', text: prose + ' **Đã đọc.**', at: Date.now() }];
  await page.evaluate(() => {
    window.committed = new Promise(resolve => {
      const observer = new MutationObserver(() => {
        const reply = document.querySelector('.agent-step.assistant p');
        if (reply) { observer.disconnect(); resolve(reply.textContent); }
      });
      observer.observe(document.querySelector('.agent-scroll'), { subtree: true, childList: true, characterData: true });
    });
  });
  await emit('studio:agent', { ...agent, liveText: '', steps });
  assert.ok((await page.evaluate(() => window.committed)).startsWith(prose), 'committing the step preserves the already visible preview');
  steps.push({ id: 'finish', type: 'tool', tool: 'finish', status: 'done', at: Date.now(), output: '**Hoàn tất**\n\n' + prose });
  await emit('studio:agent', { ...agent, status: 'done', jobId: null, liveText: '', steps });
  await expect(page.locator('.agent-finish strong').last()).toHaveText('Hoàn tất');
  await expect(page.locator('.agent-finish p').last()).toHaveText(prose);
  await expect(live).toHaveCount(0);

  await setMode('cli');
  await expect(page.locator('.cli-transcript')).toBeVisible();
  const cli = await page.evaluate(() => window.studio.cli.state('cli1'));
  const item = { id: 'answer', role: 'assistant', status: 'running', at: Date.now(), text: prose };
  await emit('studio:cli', { ...cli, status: 'running', items: [item] });
  const output = page.locator('.cli-item.assistant');
  await expect(output.locator('p')).toHaveText(prose);
  await emit('studio:cli', { ...cli, status: 'done', items: [{ ...item, status: 'done', text: 'Bản cuối **đã sửa**.' }] });
  await expect(output.locator('strong')).toHaveText('đã sửa');
  await expect(output).toHaveText('Bản cuối đã sửa.');
});
