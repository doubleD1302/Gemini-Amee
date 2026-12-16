'use strict';
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('switching projects from the sidebar leaves both terminals running without a stop dialog', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-folders-'));
  const profile = path.join(dir, 'profile');
  const projects = new ProjectStore(path.join(profile, 'projects.json'));
  for (const name of ['Beta', 'Alpha']) {
    const root = path.join(dir, name);
    fs.mkdirSync(root);
    projects.openFolder(root);
  }
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ autoUpdate: false, bridgePort: 49736 }));
  const args = ['--user-data-dir=' + profile];
  if (!process.env.AMEE_TEST_EXE) args.unshift(path.resolve('.'));
  const app = await _electron.launch({ executablePath: process.env.AMEE_TEST_EXE || require('electron'), args,
    env: { ...process.env, USERPROFILE: dir, HOME: dir } });
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  });
  const page = await app.firstWindow();
  const active = page.locator('.project-sidebar-row.active .project-pick');
  const select = async name => {
    await page.locator('.project-sidebar-row .project-pick').filter({ hasText: name }).click();
    await expect(active).toHaveText(name);
    await expect(page.getByText(/Chuyển thư mục sẽ dừng|Switching folders stops/)).toHaveCount(0);
  };
  const start = name => page.evaluate(name => window.studio.terminal.start('node -e "setTimeout(()=>{},60000)"', name), name);
  const running = () => page.evaluate(async () => (await window.studio.terminal.list()).filter(p => p.status === 'running').map(p => p.name));
  await expect(active).toHaveText('Alpha');
  await start('A');
  await expect(active.locator('.spin')).toHaveCount(1);
  await select('Beta');
  expect(await running()).toEqual([]);
  await start('B');
  await expect(page.locator('.project-pick .spin')).toHaveCount(2);
  await select('Alpha');
  expect(await running()).toEqual(['A']);
  await page.evaluate(() => window.studio.terminal.stopAll());
  await expect.poll(running).toEqual([]);
  await select('Beta');
  expect(await running()).toEqual(['B']);
  await page.evaluate(() => window.studio.terminal.stopAll());
  await expect(page.locator('.project-pick .spin')).toHaveCount(0);
});
