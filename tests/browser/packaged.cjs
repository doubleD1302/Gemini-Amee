'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { _electron, expect } = require('@playwright/test');
const { SessionStore } = require('../../desktop/sessions.cjs');
const { ProjectStore } = require('../../desktop/projects.cjs');

test('packaged Amee keeps its pairing across two launches when the configured port is occupied', { timeout: 30000 }, async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-pair-relaunch-'));
  const busy = net.createServer();
  let app;
  t.after(async () => {
    if (app) await app.close();
    if (busy.listening) await new Promise(resolve => busy.close(resolve));
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:200});
  });
  await new Promise(resolve => busy.listen(0,'127.0.0.1',resolve));
  const configured = busy.address().port;
  fs.writeFileSync(path.join(profile,'settings.json'),JSON.stringify({bridgePort:configured}));
  async function launch() {
    app = await _electron.launch({ executablePath:path.resolve('release/win-unpacked/Gemini Project Studio.exe'),args:['--user-data-dir='+profile] });
    const page = await app.firstWindow();
    return page.evaluate(async () => JSON.parse(await window.studio.pairInfo()));
  }
  const first = await launch();
  assert.notEqual(Number(new URL(first.url).port),configured);
  await app.close(); app = null;
  await new Promise(resolve => busy.close(resolve));
  const second = await launch();
  assert.equal(first.url,second.url);
  assert.ok(first.token === second.token);
  const health = await fetch(second.url + '/v1/health',{headers:{Authorization:'Bearer '+first.token}});
  assert.equal(health.status,200);
  assert.equal((await health.json()).tabConnected,false);
});

test('packaged Windows app resolves a TS import and restores an interrupted agent queue on relaunch', { timeout: 60000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-package-'));
  const root = path.join(dir, 'project'), data = path.join(dir, 'profile');
  fs.mkdirSync(root); fs.mkdirSync(data);
  fs.writeFileSync(path.join(root, 'lib.ts'), 'export const blue = 1;');
  fs.writeFileSync(path.join(root, 'app.ts'), "import { blue } from './lib';\nconst n = blue;");
  new ProjectStore(path.join(data, 'projects.json')).openFolder(root);
  const port = await new Promise(resolve => {
    const srv = net.createServer().listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ bridgePort: port }));
  const exe = path.resolve(__dirname, '../../release/win-unpacked/Gemini Project Studio.exe');
  let app;
  const launch = async () => {
    app = await _electron.launch({ executablePath: exe, args: ['--user-data-dir=' + data] });
    const page = await app.firstWindow();
    await page.waitForFunction(() => !!window.studio);
    assert.equal((await page.evaluate(() => window.studio.init())).workspace.root, fs.realpathSync(root));
    return page;
  };
  t.after(async () => { if (app) await app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); });
  let page = await launch();
  const id = await page.evaluate(async () => {
    const s = await window.studio.agent.start('Find definition');
    await window.studio.agent.queue('Check references');
    return s.jobId;
  });
  const message = '`'.repeat(3) + 'gps-tool\ntool: find_definition\npath: app.ts\nline: 2\ncolumn: 12\n' + '`'.repeat(3);
  await page.evaluate(({ id, message }) => window.studio.importReply(id, message), { id, message });
  await expect.poll(() => page.evaluate(async () => (await window.studio.agent.state()).steps.find(s => s.tool === 'find_definition')?.output), { timeout: 12000 }).toMatch(/lib\.ts:1:14/);
  await app.close(); app = null;
  page = await launch();
  assert.equal((await page.evaluate(() => window.studio.agent.previous())).queued, 1);
  const resumed = await page.evaluate(() => window.studio.agent.resume({ continueRun: false }));
  assert.equal(resumed.queue[0].text, 'Check references');
  assert.equal(resumed.jobId, null);
  await app.close(); app = null;
  const store = new SessionStore(path.join(data, 'sessions'));
  const file = store._file(fs.realpathSync(root));
  const previousSave = JSON.parse(fs.readFileSync(file + '.bak', 'utf8'));
  fs.writeFileSync(file, '{');
  page = await launch();
  const previous = await page.evaluate(() => window.studio.agent.previous());
  assert.equal(previous.recoveredFromBackup, true);
  assert.equal(previous.savedAt, previousSave.savedAt);
  const recovered = await page.evaluate(() => window.studio.agent.resume({ continueRun: true }));
  assert.equal(recovered.jobId, null);
  assert.ok(recovered.steps.some(step => step.text?.includes('bản dự phòng lưu lúc')));

});
