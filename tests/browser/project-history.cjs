'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');
const { SessionStore } = require('../../desktop/sessions.cjs');

test('project sidebar restores Chat, Agent and CLI history across folders and relaunch', { timeout: 90000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-history-'));
  const [a, b, secondary, profile] = ['Alpha', 'Beta', 'Alpha-extra', 'profile'].map(p => path.join(dir, p));
  for (const folder of [a, b, secondary, profile]) fs.mkdirSync(folder);
  const projects = new ProjectStore(path.join(profile, 'projects.json'));
  const alpha = projects.openFolder(a).active.projectId;
  projects.addFolders(alpha, [secondary]);
  projects.openFolder(b);
  const chats = Array.from({length: 7}, (_, i) => ({id: 'c' + i, title: 'Chat ' + i, updatedAt: 100 + i,
    workspaceRoot: i === 0 ? secondary : a, messages: [{id:'msg',role:'user',text:'Alpha message ' + i}]}));
  chats.push({id:'other',title:'Chat 0',workspaceRoot:b,updatedAt:500,messages:[{id:'b',role:'user',text:'Beta message'}]});
  const sessions = new SessionStore(path.join(profile, 'sessions'));
  sessions.save(a, {savedAt:700,run:{id:'run-old',status:'done',goal:'Saved Agent'},steps:[{type:'assistant',text:'Agent transcript'}]});
  const cliDir = path.join(profile, 'cli-sessions', createHash('sha256').update(b).digest('hex'));
  fs.mkdirSync(cliDir, {recursive:true});
  fs.writeFileSync(path.join(cliDir, 'cli1.json'), JSON.stringify({root:b,goal:'Saved CLI',queue:[],profileId:'example',kind:'codex',thread:'thread-123456'}));
  let app;
  t.after(async () => { if (app) await app.close(); fs.rmSync(dir, {recursive:true,force:true,maxRetries:8,retryDelay:200}); });
  const launch = async () => {
    const args = ['--user-data-dir=' + profile];
    const executablePath = process.env.AMEE_TEST_SOURCE ? require('electron') : path.resolve('release/win-unpacked/Gemini Project Studio.exe');
    if (process.env.AMEE_TEST_SOURCE) args.unshift(path.resolve('.'));
    app = await _electron.launch({executablePath, args});
    const page = await app.firstWindow();
    await page.locator('.project-branch').first().waitFor();
    return page;
  };
  let page = await launch();
  // Simulate upgrading a profile whose chat history only existed in Chromium localStorage.
  await page.evaluate(rows => localStorage.setItem('gps_chat_sessions_v1', JSON.stringify(rows)), chats);
  await app.close(); app = null;
  fs.rmSync(path.join(profile, 'chat-history.json'), {force:true});
  page = await launch();
  const branch = name => page.locator('.project-branch').filter({has:page.locator('.project-pick').getByText(name,{exact:true})});
  await expect(branch('Alpha').locator('.project-session-link')).toHaveCount(5);
  await branch('Alpha').getByRole('button',{name:'Hiển thị thêm'}).click();
  await branch('Alpha').getByRole('button',{name:'Chat 0',exact:true}).click();
  await expect.poll(() => page.evaluate(async () => (await window.studio.init()).workspace.root)).toBe(secondary);
  await expect(page.locator('.chat-scroll')).toContainText('Alpha message 0');
  await branch('Beta').getByRole('button',{name:'Chat 0',exact:true}).click();
  await expect(page.locator('.chat-scroll')).toContainText('Beta message');
  await branch('Alpha').locator('[title="Saved Agent"]').click();
  await expect.poll(() => page.evaluate(async () => (await window.studio.agent.state()).id)).toBe('run-old');
  await page.evaluate(async () => {
    await window.studio.agent.reset();
    await window.studio.agent.start('Second Agent');
    await window.studio.agent.cancel();
  });
  await branch('Beta').locator('[title="Saved CLI"]').click();
  await expect.poll(() => page.evaluate(async () => (await window.studio.cli.state('cli1')).thread)).toBe('thread-123456');
  await app.close(); app = null;
  page = await launch();
  await branch('Alpha').locator('[title="Saved Agent"]').click();
  const state = await page.evaluate(async () => {
    const list = await window.studio.sessions.list();
    const slot = list.find(s => s.runId === 'run-old').id;
    return window.studio.agentFor(slot).state();
  });
  assert.ok(state.steps.some(step => step.text === 'Agent transcript'));
  assert.equal(state.jobId, null);
  await expect(branch('Alpha').locator('[title="Second Agent"]')).toHaveCount(1);
  await expect(branch('Beta').locator('[title="Saved Agent"]')).toHaveCount(0);
  await expect(branch('Alpha').locator('[title="Saved CLI"]')).toHaveCount(0);
});
