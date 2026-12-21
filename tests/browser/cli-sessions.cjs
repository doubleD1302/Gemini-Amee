'use strict';
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('eight conversations survive opening another CLI from Agent, the plus button and a reload', { timeout: 60000 }, async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-many-cli-'));
  const profile = path.join(temp, 'profile'), project = path.join(temp, 'project');
  let app;
  t.after(async () => {
    await app?.close();
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  });
  fs.mkdirSync(project);
  new ProjectStore(path.join(profile, 'projects.json')).openFolder(project);
  const slots = path.join(profile, 'cli-sessions', createHash('sha256').update(project).digest('hex'));
  fs.mkdirSync(slots, { recursive: true });
  const ids = Array.from({ length: 8 }, (_, n) => 'cli' + (n + 1));
  for (const id of ids) {
    fs.writeFileSync(path.join(slots, id + '.json'), JSON.stringify({
      root: project, historyId: 'old-' + id, status: 'done', profileId: 'codex:demo', kind: 'codex',
      items: [{ id, role: 'user', text: 'History ' + id, status: 'done', at: Date.now() }],
      queue: id === 'cli4' ? [{ id: 'q', text: 'Later', opts: { profileId: 'codex:demo' } }] : []
    }));
  }
  const exe = process.env.AMEE_TEST_EXE;
  const args = ['--user-data-dir=' + profile];
  if (!exe) args.unshift(path.resolve('.'));
  app = await _electron.launch({ executablePath: exe || require('electron'), args });
  const page = await app.firstWindow();
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('cli:profiles');
    ipcMain.handle('cli:profiles', () => [{ id: 'codex:demo', kind: 'codex', name: 'Demo', loggedIn: true, defaults: {} }]);
    ipcMain.removeHandler('cli:models');
    ipcMain.handle('cli:models', () => ({ models: [] }));
  });
  await page.evaluate(ids => {
    localStorage.setItem('gps_seen_onboarding', 'true');
    localStorage.setItem('gps.uiLang', 'vi');
    localStorage.setItem('gps.sidebarView', 'sessions');
    localStorage.setItem('gps.agentMode', '1');
    localStorage.setItem('gps.cliMode', '0');
    localStorage.setItem('gps.cliGuideSeen', '["codex"]');
    const key = Object.keys(localStorage).find(k => k.startsWith('gps.cliSessions:'));
    localStorage.setItem(key || 'gps.cliSessions', JSON.stringify(ids));
  }, ids);
  await page.reload();
  const rows = page.locator('.session-item.cli');
  await expect(rows).toHaveCount(8);
  await expect(rows.last()).toContainText('History cli8');
  await page.locator('.composer textarea').fill('New task');
  await page.locator('.composer .agent-backend select').selectOption('codex');
  await expect(rows).toHaveCount(9);
  await expect(page.locator('.cli-composer textarea')).toHaveValue('New task');
  await expect(page.locator('.cli-transcript .cli-item.user')).toHaveCount(0);
  await page.getByTitle('Mở thêm một phiên CLI song song').click();
  await expect(rows).toHaveCount(10);
  await page.reload();
  await expect(rows).toHaveCount(10);
  for (const [index, id] of ids.entries()) await expect(rows.nth(index)).toContainText('History ' + id);
  const state = await page.evaluate(() => window.studio.cli.state('cli4'));
  expect(state.queue[0].text).toBe('Later');
});
