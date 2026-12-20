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
  return { app, page, emit, project };
}

test('selecting an Agent answer continues the same conversation once and preserves the draft', { timeout: 60000 }, async t => {
  const { page } = await openStudio(t);
  await page.evaluate(() => {
    localStorage.setItem('gps_seen_onboarding', 'true');
    localStorage.setItem('gps.agentMode', '1');
  });
  await page.reload();
  await expect(page.locator('.agent-intro')).toBeVisible();
  const draft = page.locator('.composer textarea');
  await draft.fill('Chưa gửi bản nháp');
  const question = '```gps-tool\ntool: ask_user\nquestion: Chọn giao diện?\n---\n1. Sáng\n2. Tối\n```';
  await page.evaluate(async question => {
    const state = await window.studio.agentFor('main').start('Thiết kế giao diện');
    await window.studio.importReply(state.jobId, question);
  }, question);
  const buttons = page.locator('.agent-pane-transcript .suggest-item');
  await expect(buttons).toHaveText(['Sáng', 'Tối']);
  await expect(page.locator('.agent-pane-transcript .agent-question')).toHaveText('Chọn giao diện?');
  await buttons.last().click();
  await expect(buttons).toHaveCount(0);
  await expect(draft).toHaveValue('Chưa gửi bản nháp');
  const result = await page.evaluate(async () => {
    const agent = window.studio.agentFor('main');
    const state = await agent.state();
    const prompt = await agent.jobPrompt(state.jobId);
    await agent.cancel();
    return { prompt, users: state.steps.filter(s => s.type === 'user').map(s => s.text) };
  });
  assert.match(result.prompt, /Trả lời của người dùng:\nTối$/);
  assert.equal(result.users.filter(text => text === 'Tối').length, 1);
});

test('CLI choice uses the active session and profile, with no draft or files', { timeout: 60000 }, async t => {
  const { app, page, emit } = await openStudio(t);
  const profileId = 'codex:demo';
  await app.evaluate(({ ipcMain, BrowserWindow }, id) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents;
    const send = wc.send.bind(wc);
    wc.send = (channel, ...args) => { if (channel !== 'studio:cli-profiles') return send(channel, ...args); };
    for (const channel of ['cli:profiles', 'cli:models', 'cli:send']) ipcMain.removeHandler(channel);
    ipcMain.handle('cli:profiles', () => [{ id, loggedIn: true, kind: 'codex', name: 'Demo', defaults: {} }]);
    ipcMain.handle('cli:models', () => ({ models: [] }));
    globalThis.sent = [];
    ipcMain.handle('cli:send', (_, sid, prompt, opts) => { globalThis.sent.push([sid, prompt, opts.profileId, opts.replyTo, !!opts.attachments]); });
  }, profileId);
  await page.evaluate(() => {
    localStorage.setItem('gps_seen_onboarding', 'true');
    localStorage.setItem('gps.cliMode', '1');
    localStorage.setItem('gps.cliGuideSeen', '["codex"]');
  });
  await page.reload();
  const draft = page.locator('.cli-composer textarea');
  await draft.fill('Chưa gửi');
  const cli = await page.evaluate(() => window.studio.cli.state('cli1'));
  const item = { id: 'ask', role: 'assistant', status: 'done', text: 'Chọn màu?\n1. Đỏ\n2. Xanh', at: Date.now() };
  await emit('studio:cli', { ...cli, status: 'done', profileId, items: [item], choices: { title: '', items: ['Đỏ', 'Xanh'], replyTo: item.id } });
  await page.locator('.cli-transcript .suggest-item').last().press('Enter');
  await expect.poll(() => app.evaluate(() => globalThis.sent)).toEqual([['cli1', 'Xanh', profileId, 'ask', false]]);
  await expect(draft).toHaveValue('Chưa gửi');
});

test('Agent and CLI links open the exact browser, folder and file targets only on click', { timeout: 60000 }, async t => {
  const { app, page, emit, project } = await openStudio(t);
  const folder = path.join(project, 'Đồ họa (2)');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'mẫu.ts'), 'line one\nline two\n');
  const url = 'https://example.org/a_(b)?q=A%20B&next=x%2Fy#part-2';
  await app.evaluate(({ shell }) => {
    globalThis.linkCalls = [];
    shell.openExternal = async value => { globalThis.linkCalls.push(['browser', value]); };
    shell.openPath = async value => { globalThis.linkCalls.push(['folder', value]); return ''; };
    shell.showItemInFolder = value => { globalThis.linkCalls.push(['file', value]); };
  });
  const calls = () => app.evaluate(() => globalThis.linkCalls);
  const change = async mode => {
    await page.evaluate(mode => {
      localStorage.setItem('gps.agentMode', mode === 'agent' ? '1' : '0');
      localStorage.setItem('gps.cliMode', mode === 'cli' ? '1' : '0');
    }, mode);
    await page.reload();
    await page.emulateMedia({ reducedMotion: 'reduce' });
  };
  await change('agent');
  await expect(page.locator('.agent-intro')).toBeVisible();
  const agent = await page.evaluate(() => window.studio.agentFor('main').state());
  const steps = [
    { id: 'a', type: 'assistant', at: Date.now(), text: '[Tài liệu](' + url + ')' },
    { id: 'b', type: 'tool', tool: 'finish', status: 'done', at: Date.now(),
      text: '[Thư mục](<./Đồ họa (2)/>) và \x60Đồ họa (2)/mẫu.ts:2\x60. [Bị thiếu](./missing/)' }
  ];
  await emit('studio:agent', { ...agent, sessionId: 'main', id: 'links', status: 'done', steps });
  const web = page.locator('.agent-step a.md-link');
  const finish = page.locator('.agent-finish');
  await expect(web).toHaveAttribute('href', url);
  assert.deepEqual(await calls(), []);
  await web.click();
  await expect.poll(calls).toEqual([['browser', url]]);
  await finish.getByRole('button', { name: 'Thư mục' }).press('Enter');
  await expect.poll(calls).toEqual([['browser', url], ['folder', folder]]);
  await finish.getByRole('button', { name: /mẫu\.ts:2/ }).click();
  await expect(page.locator('.code-line.highlighted')).toContainText('line two');
  await finish.getByRole('button', { name: 'Bị thiếu' }).click();
  await expect(finish.getByRole('alert')).toContainText('missing');
  await change('cli');
  await expect(page.locator('.cli-transcript')).toBeVisible();
  const cli = await page.evaluate(() => window.studio.cli.state('cli1'));
  const item = { id: 'links', role: 'assistant', at: Date.now(), status: 'done', text: '\x60' + folder + '\x60 và \x60' + url + '\x60' };
  await emit('studio:cli', { ...cli, status: 'done', items: [item] });
  await page.locator('.cli-item.assistant .md-local').click();
  await page.locator('.cli-item.assistant a.md-link').click();
  await expect.poll(calls).toEqual([['browser', url], ['folder', folder], ['folder', folder], ['browser', url]]);
  assert.equal(app.windows().length, 1);
});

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
  await expect(page.getByRole('listitem', { name: 'read_file: demo.ts' })).toContainText('read_file');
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
