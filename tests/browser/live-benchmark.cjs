'use strict';
// Opt-in benchmark. Input is the todo-pro benchmark directory with multi-base/,
// stages/, acceptance.test.js and stages.test.js. Only the scratch copy is edited.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { chromium } = require('@playwright/test');
const { Bridge } = require('../../desktop/bridge.cjs');
const { AgentRunner } = require('../../desktop/agent.cjs');
const { CheckpointStore } = require('../../desktop/checkpoints.cjs');
const workspace = require('../../desktop/workspace.cjs');
const tools = require('../../desktop/tools.cjs');

async function main() {
  if (!process.argv[2]) throw new Error('Pass the path to the todo-pro benchmark fixtures.');
  const base = fs.realpathSync(process.argv[2]);
  // Resume a scratch copy at a known stage after an interrupted benchmark process.
  const resume = process.argv[3];
  const firstStage = resume ? Number(process.argv[4]) : 1;
  const feedback = resume ? String(process.argv[5] || '').trim() : '';
  const dir = resume ? fs.realpathSync(resume) : fs.mkdtempSync(path.join(os.tmpdir(), 'amee-benchmark-'));
  if (path.dirname(dir) !== fs.realpathSync(os.tmpdir()) || !/^amee-benchmark-/.test(path.basename(dir)) ||
      !Number.isInteger(firstStage) || firstStage < 1 || firstStage > 5) throw new Error('Use a benchmark scratch directory and a stage from 1 to 5.');
  const root = path.join(dir, 'project');
  if (!resume) {
    fs.mkdirSync(root);
    for (const f of ['src', 'test', 'package.json', '.gitignore', 'SPEC.md', 'README.md']) fs.cpSync(path.join(base, 'multi-base', f), path.join(root, f), { recursive: true });
    fs.mkdirSync(path.join(root, 'specs'));
  }
  const bridge = new Bridge({ port: 0 });
  await bridge.start();
  const runner = new AgentRunner({ bridge, getRoot: () => root, workspace, tools, checkpoints: new CheckpointStore(path.join(dir, 'undo')), defaultAutoEdits: true, defaultAutoExec: false, contextBudgetChars: 70000 });
  const report = { started: Date.now(), firstStage, feedback, stages: [], dismissedDialogs: 0 };
  const resultFile = path.join(dir, resume ? 'result-resume-' + firstStage + '-' + Date.now() + '.json' : 'result.json');
  function saveReport() {
    fs.writeFileSync(resultFile + '.tmp', JSON.stringify(report, null, 2));
    fs.renameSync(resultFile + '.tmp', resultFile);
  }
  saveReport();
  let browser;
  try {
    const extension = path.resolve(__dirname, '../../extension');
    browser = await chromium.launchPersistentContext('', { channel: 'chromium', args: ['--load-extension=' + extension, '--disable-extensions-except=' + extension] });
    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
    const { url, token } = bridge.info();
    await worker.evaluate(pair => chrome.storage.local.set({ pairing: pair }), { url, token });
    const page = await browser.newPage();
    await page.goto('https://gemini.google.com/app', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.locator('[contenteditable=true],textarea').first().waitFor({ timeout: 20000 });
    console.log('Benchmark project:', root);
    for (let stage = firstStage; stage <= 5; stage++) {
      const spec = 'stage-' + stage + '.md';
      fs.copyFileSync(path.join(base, 'stages', spec), path.join(root, 'specs', spec));
      const prompt = ['Thực hiện yêu cầu trong specs/' + spec + '. Giữ mọi tính năng cũ; npm test phải qua hết. Không commit.',
        stage === firstStage && feedback ? 'Phản hồi từ lượt kiểm tra trước: ' + feedback : ''].filter(Boolean).join('\n');
      if (stage === firstStage) runner.start(prompt); else runner.reply(prompt);
      const record = { stage, started: Date.now(), checks: [] };
      report.stages.push(record);
      saveReport();
      let last = '';
      while (Date.now() - record.started < 45 * 60000) {
        await new Promise(resolve => setTimeout(resolve, 750));
        const dismiss = page.getByRole('button', { name: /^(Not now|Để sau|Lúc khác)$/i }).first();
        if (await dismiss.isVisible()) { await dismiss.click({ timeout: 1200 }).catch(() => {}); report.dismissedDialogs++; }
        const s = runner.snapshot();
        const job = bridge.getJob(s.jobId);
        const progress = [stage, s.turn, s.status, job?.status].join(' ');
        if (last !== progress) { console.log(progress); last = progress; }
        if (s.status === 'done') break;
        if (s.status === 'waiting_approval') {
          const a = s.pending[0];
          await runner.approve(a.id, a.tool === 'run_command' && a.label === 'npm test' ? 'approve' : 'reject', 'Dùng npm test cho dự án mẫu.');
        }
        if (['waiting_user', 'cancelled', 'error'].includes(s.status)) {
          record.stop = s.error || s.question || job?.code || s.status;
          break;
        }
      }
      if (runner.snapshot().status !== 'done' && !record.stop) record.stop = 'Chặng vượt thời gian.';
      if (runner.snapshot().status === 'running') runner.cancel();
      for (const suite of ['acceptance.test.js', 'stages.test.js']) {
        const grade = spawnSync(process.execPath, ['--test', '--test-force-exit', '--test-timeout=30000', '--test-reporter=tap', path.join(base, suite)], { env: { ...process.env, PROJ: root, STAGE: String(stage) }, timeout: 300000, encoding: 'utf8' });
        const summary = (grade.stdout || '').split('\n').filter(s => /^# (pass|fail|skipped) /.test(s));
        record.checks.push({ suite, code: grade.status, summary });
        console.log(suite, summary.join(' '));
        if (grade.status !== 0) console.log((grade.stdout || '').split('\n').filter(s => /^not ok /.test(s)).join('\n'));
      }
      record.finished = Date.now();
      saveReport();
      if (record.stop) throw new Error(record.stop);
    }
    if (report.stages.some(stage => stage.checks.some(check => check.code !== 0))) throw new Error('Có chặng chưa đạt bộ test ẩn.');
  } catch (error) { report.error = error.message; throw error; }
  finally {
    runner.dispose();
    saveReport();
    console.log('Benchmark report:', resultFile);
    try { await browser?.close(); } finally { await bridge.stop(); }
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
