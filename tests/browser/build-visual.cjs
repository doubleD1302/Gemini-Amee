const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { once } = require('node:events');
const { _electron, expect } = require('@playwright/test');
const { ProjectStore } = require('../../desktop/projects.cjs');
const { SessionStore } = require('../../desktop/sessions.cjs');

test('Electron restores build history and compares identical, changed and differently sized localhost captures', { timeout: 65000 }, async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-build-visual-'));
  const profile = path.join(temp, 'profile'), project = path.join(temp, 'project');
  fs.mkdirSync(project);
  new ProjectStore(path.join(profile, 'projects.json')).openFolder(project);
  const sessions = new SessionStore(path.join(profile, 'sessions'));
  sessions.save(project, { run: { id: 'run-demo', goal: 'Build demo', status: 'done' },
    steps: [1,2,3].map(n => ({ type:'tool', tool:'run_command', label:'npm run build', status:n === 3 ? 'done' : 'failed',
      buildCheck:{ command:'npm run build', attempt:n, edits:n > 1 ? ['src/button.ts'] : [],
        errors:n === 3 ? [] : [{ file:'src/button.ts', line:n, code:'TS2304', message:'Missing name', streak:n }] } })) });
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type':'text/html' });
    res.end('<body style="margin:0;background:white"><div id="box" style="width:20px;height:10px;background:red"></div></body>');
  });
  server.listen(0, '127.0.0.1');
  await once(server,'listening');
  let app;
  t.after(async () => {
    await app?.close();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive:true, force:true, maxRetries:8, retryDelay:200 });
  });
  app = await _electron.launch({ executablePath:require('electron'), args:[path.resolve('.'), '--user-data-dir='+profile, '--force-device-scale-factor=1'] });
  const page = await app.firstWindow();
  await page.evaluate(() => {
    localStorage.setItem('gps_seen_onboarding','true'); localStorage.setItem('gps.uiLang','vi'); localStorage.setItem('gps.agentMode','1');
  });
  await page.reload();
  await page.evaluate(() => window.studio.agent.resume({continueRun:false}));
  const history = page.locator('.agent-build-history').first();
  await history.locator('summary').click();
  await expect(history).toContainText('Lặp 2 lần');
  await expect(history).toContainText('Lần 3 · Đạt');
  await history.getByRole('button', {name:'Xem điểm hoàn tác'}).click();
  await page.getByRole('tab', {name:'Xem trước', exact:true}).click();
  const preview = page.locator('.agent-preview');
  await preview.locator('input[placeholder="http://localhost:5173"]').fill('http://127.0.0.1:'+server.address().port);
  const windowEvent = app.waitForEvent('window');
  await preview.getByRole('button', {name:'Mở', exact:true}).click();
  const local = await windowEvent;
  await local.locator('#box').waitFor();
  const reference = await page.evaluate(() => window.studio.preview.comparisonShot());
  const panel = preview.locator('.image-comparison');
  await panel.locator('input').setInputFiles({name:'reference.png', mimeType:'image/png', buffer:Buffer.from(reference.data,'base64')});
  const compare = panel.getByRole('button',{name:'Chụp localhost và so sánh'});
  await compare.click();
  await expect(panel.getByRole('status')).toContainText(/^0\/\d+ điểm ảnh khác nhau/);
  await local.locator('#box').evaluate(el => { el.style.background = 'blue'; });
  await local.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  await compare.click();
  await expect(panel.getByRole('status')).toContainText(/^200\/\d+ điểm ảnh khác nhau/);
  await expect(panel).toContainText('(0, 0) → (19, 9)');
  await expect(panel.getByRole('img', {name:'Vùng khác biệt'})).toBeVisible();
  assert.equal(await page.evaluate(async () => (await window.studio.agent.state()).attachments.length),0);
  await panel.getByRole('button',{name:'Đính kèm cặp ảnh cho Agent'}).click();
  await expect(panel).toContainText('Đã đính kèm hai ảnh');
  assert.deepEqual(await page.evaluate(async () => (await window.studio.agent.state()).attachments.map(a => a.name)),['anh-mau.png','localhost.png']);
  const tiny = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = 'blue'; ctx.fillRect(0,0,1,1);
    return canvas.toDataURL().split(',')[1];
  });
  await panel.locator('input').setInputFiles({name:'tiny.png',mimeType:'image/png',buffer:Buffer.from(tiny,'base64')});
  await compare.click();
  await expect(panel).toContainText('Hai ảnh khác kích thước');
  await panel.getByRole('button',{name:'Đính kèm cặp ảnh cho Agent'}).click();
  await expect(panel).toContainText('Tối đa 3 tệp');
  assert.equal(await page.evaluate(async () => (await window.studio.agent.state()).attachments.length),2);
});
