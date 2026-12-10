'use strict';
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { execFileSync } = require('node:child_process');
const workspace = require('../desktop/workspace.cjs');
const tools = require('../desktop/tools.cjs');
const git = require('../desktop/git.cjs');
const { Bridge } = require('../desktop/bridge.cjs');
const { CheckpointStore } = require('../desktop/checkpoints.cjs');
const { AgentRunner } = require('../desktop/agent.cjs');
const { DEFAULTS } = require('../desktop/settings.cjs');
const { DEFAULT_BUDGET_CHARS } = require('../desktop/context.cjs');
const { WebPreview } = require('../desktop/web-preview.cjs');
const { CliProfileStore } = require('../desktop/cli-profiles.cjs');
const { CliSession } = require('../desktop/cli-runner.cjs');

const F = '`'.repeat(3);
const call = body => `${F}gps-tool\n${body}\n${F}`;

let cleanup = [];
afterEach(() => {
  for (const p of cleanup) {
    try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  cleanup = [];
});
function tmp(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanup.push(d);
  return d;
}
function until(runner, pred, ms = 8000) {
  return new Promise((resolve, reject) => {
    const check = () => {
      const s = runner.snapshot();
      if (pred(s)) { runner.removeListener('state', check); clearTimeout(t); resolve(s); }
    };
    const t = setTimeout(() => {
      runner.removeListener('state', check);
      reject(new Error('timeout; status=' + runner.snapshot().status + ' steps=' + JSON.stringify(runner.snapshot().steps.slice(-3))));
    }, ms);
    runner.on('state', check);
    check();
  });
}

function makeAgentEnv(script, opts = {}) {
  const base = tmp('gps-vibe-');
  const root = path.join(base, 'proj');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 1;\nexport function computeTotal(items) {\n  return items.length;\n}\n');
  const bridge = new Bridge();
  const checkpoints = new CheckpointStore(path.join(base, 'cp'));
  const runner = new AgentRunner({
    bridge, workspace, tools, checkpoints, getRoot: () => root,
    defaultAutoEdits: opts.autoEdits !== false,
    defaultAutoExec: opts.autoExec === true,
    contextBudgetChars: opts.contextBudgetChars,
    detectChecks: opts.detectChecks || (() => []),
    preview: opts.preview || null
  });
  const turns = [];
  let conv = 0;
  bridge.on('job', pub => {
    if (pub.status !== 'queued' || pub.kind !== 'agent') return;
    const job = bridge.getJob(pub.id);
    const info = { prompt: job.prompt, newChat: job.newChat, id: job.id };
    turns.push(info);
    setImmediate(async () => {
      if (job.status === 'cancelled') return;
      const out = await script(info, turns.length - 1);
      if (out == null || job.status === 'cancelled') return;
      const reply = typeof out === 'string' ? { answer: out } : out;
      bridge.setJob(job, {
        status: reply.status || 'final',
        answer: reply.answer,
        code: reply.code || '',
        conversationUrl: `https://gemini.google.com/app/v${job.newChat ? ++conv : conv}`
      });
    });
  });
  return { base, root, bridge, checkpoints, runner, turns, read: rel => fs.readFileSync(path.join(root, rel), 'utf8') };
}

test('definition and reference locations follow imports and distinguish same-name exports', async () => {
  const root = tmp('gps-symbol-');
  for (const name of ['left', 'right']) {
    fs.writeFileSync(path.join(root, name + '.ts'), 'export function total() { return 1; }\n');
    fs.writeFileSync(path.join(root, name + '-use.ts'), "import { total as sum } from './" + name + "';\nsum();\n");
  }
  const args = { path: 'left-use.ts', line: '2', column: '2' };
  const d = await tools.TOOLS.find_definition.run({ root }, args);
  assert.match(d.output, /left\.ts:1:17/);
  const refs = await tools.TOOLS.find_references.run({ root }, args);
  assert.match(refs.output, /left-use\.ts:2:1/);
  assert.doesNotMatch(refs.output, /right/);
  const callers = await tools.TOOLS.find_references.run({ root }, { path: 'left.ts', line: 1, column: 17 });
  assert.match(callers.output, /left-use\.ts:2:1/);
  assert.doesNotMatch(callers.output, /right/);
  await assert.rejects(tools.TOOLS.find_definition.run({ root }, { ...args, line: 900 }));
});

test('CLI queues survive a restart in their own project and never launch during restoration', () => {
  const dir = tmp('gps-cli-restore-');
  const session = root => new CliSession({ id: 'cli1', sessionDir: dir, getRoot: () => root, spawnImpl() { assert.fail('unexpected spawn'); } });
  const a = session('project A');
  a.enqueue('Review tests', { queueOnly: true, profileId: 'codex:dev' });
  a.dispose();
  const b = session('project B');
  assert.deepEqual(b.snapshot().queue, []);
  const restored = session('project A');
  assert.deepEqual(restored.snapshot().queue.map(q => q.text), ['Review tests']);
  assert.equal(restored.snapshot().status, 'idle');
  restored.clearQueue();
  assert.deepEqual(session('project A').snapshot().queue, []);
});

test('finish in the edit batch cannot start the next stage until the last revision passes', async () => {
  const check = 'node -e "if (!require(\'fs\').readFileSync(\'src/a.ts\',\'utf8\').includes(\'PASSED\')) process.exit(1)"';
  const finish = call('tool: finish\n---\nHoàn tất.');
  const write = value => call('tool: write_file\npath: src/a.ts\n---\n// ' + value);
  const env = makeAgentEnv(async (_t, i) => {
    if (i === 0) return write('red') + '\n' + finish;
    if (i === 1) {
      assert.equal(env.runner.queue.length, 1);
      assert.ok(env.runner.steps.some(s => s.tool === 'finish' && s.status === 'failed'));
      return write('PASSED') + '\n' + finish;
    }
    return call('tool: finish\n---\nChặng hai xong.');
  }, { autoExec: true, detectChecks: () => [{ command: check, kind: 'test' }] });
  env.runner.start('Chặng một');
  env.runner.enqueuePrompt('Chặng hai');
  const done = await until(env.runner, s => s.status === 'done');
  assert.equal(done.queue.length, 0);
  assert.match(done.steps.find(s => s.tool === 'finish' && s.status === 'done').text, /Đã kiểm tra sau lần sửa cuối/);
  env.runner.dispose();
});

test('a successful test before an external editor save is stale', async () => {
  const check = 'node -e "process.exit(require(\'fs\').existsSync(\'broken.ts\') ? 1 : 0)"';
  const finish = call('tool: finish\n---\nFinished.');
  const env = makeAgentEnv(async (_t, i) => {
    if (i === 0) return call('tool: write_file\npath: src/a.ts\n---\nexport const a = 2;');
    if (i === 1) {
      fs.writeFileSync(path.join(env.root, 'broken.ts'), 'oops');
      return finish;
    }
    return call('tool: ask_user\nquestion: Fix the external change?');
  }, { autoExec: true, detectChecks: () => [{ command: check, kind: 'test' }] });
  env.runner.start('Check external saves');
  const state = await until(env.runner, s => s.status === 'waiting_user');
  assert.ok(state.steps.some(s => s.tool === 'finish' && s.status === 'failed' && s.output.includes(check)));
  assert.ok(!state.steps.some(s => s.tool === 'finish' && s.status === 'done'));
  env.runner.dispose();
});

test('finish detects an external edit to a 200 KB input beyond the first 2500 files', async () => {
  const check = 'node verify.cjs';
  const finish = call('tool: finish\n---\nOK');
  const env = makeAgentEnv((_t,i) => {
    if (i === 0) return call('tool: run_command\ncommand: ' + check);
    if (i === 1) {
      fs.appendFileSync(path.join(env.root,'zzz.input'),'broken');
      return finish;
    }
    return call('tool: ask_user\nquestion: Repair the failing input?');
  },{autoExec:true,detectChecks:()=>[{kind:'test',command:check}]});
  const dir = path.join(env.root,'aaa');
  fs.mkdirSync(dir);
  for(let i=0;i<2501;i++) fs.writeFileSync(path.join(dir,i+'.ts'),'');
  fs.writeFileSync(path.join(env.root,'zzz.input'),'x'.repeat(200000));
  fs.writeFileSync(path.join(env.root,'verify.cjs'),"if(require('fs').readFileSync('zzz.input','utf8').endsWith('broken'))process.exitCode=7");
  env.runner.start('Verify the revision');
  const state = await until(env.runner,s=>s.status==='waiting_user',30000);
  assert.ok(state.steps.some(s=>s.tool==='run_command' && s.status==='failed' && s.output.includes('Exit code: 7')));
  assert.ok(state.steps.some(s=>s.tool==='finish' && s.status==='failed'));
  env.runner.dispose();
});

test('finish runs a fresh check when the workspace contains an unobserved input tree',async()=>{
  const env=makeAgentEnv(()=>null,{autoExec:true,detectChecks:()=>[{kind:'test',command:'node verify.cjs'}]});
  const dir=path.join(env.root,'node_modules');
  fs.mkdirSync(dir);
  const config=path.join(dir,'option');
  fs.writeFileSync(config,'on');
  fs.writeFileSync(path.join(env.root,'verify.cjs'),"if(require('fs').readFileSync('node_modules/option','utf8')==='off')process.exitCode=7");
  env.runner._needsChecks=true;
  const ctx={root:env.root};
  assert.equal((await env.runner._verifyFinish(ctx)).ok,true);
  fs.writeFileSync(config,'off');
  assert.equal((await env.runner._verifyFinish(ctx)).ok,false);
  env.runner.dispose();
});

test('1. default context budget stays 70k tokens; rotating chat embeds a fenced Code Map; single read_file expands to 700 lines', async () => {
  assert.equal(DEFAULTS.contextBudgetTokens, 70000, 'default token budget must remain 70,000');
  assert.equal(DEFAULT_BUDGET_CHARS, 240000);

  const env = makeAgentEnv(async (t, i) => {
    if (i === 0) {
      fs.writeFileSync(path.join(env.root, 'src', 'big.ts'), Array.from({ length: 900 }, (_, n) => `const line_${n + 1} = ${n + 1};`).join('\n'));
      return [
        call('tool: write_file\npath: src/service.ts\n---\nexport class OrderService {\n  createOrder() { return true; }\n}\nexport function validateCart() { return 1; }\n'),
        call('tool: read_file\npath: src/big.ts')
      ].join('\n');
    }
    if (i === 1) {
      // Sau lượt 0, yêu cầu xoay chat ở lượt kế để kiểm tra Code Map; đồng thời đọc 2 file cùng lúc → mỗi file giữ trần 400 dòng
      env.runner.rotateNext();
      return [
        call('tool: read_file\npath: src/big.ts'),
        call('tool: read_file\npath: src/a.ts')
      ].join('\n');
    }
    return call('tool: finish\n---\nHoàn tất.');
  });

  env.runner.start('Kiểm tra Code Map & read_file');
  const done = await until(env.runner, s => s.status === 'done');
  assert.equal(done.status, 'done');
  assert.match(env.turns[1].prompt, /FILE src\/big\.ts · dòng 1-700 \/ 900/, 'single read_file expands to 700 lines');
  assert.match(env.turns[2].prompt, /FILE src\/big\.ts · dòng 1-400 \/ 900/, 'multi-file read keeps 400-line cap');
  assert.equal(env.turns[2].newChat, true);
  assert.match(env.turns[2].prompt, /Bản đồ mã các file đã sửa\/tạo/);
  assert.match(env.turns[2].prompt, /src\/service\.ts[\s\S]*OrderService@L1[\s\S]*validateCart@L4/);
  env.runner.dispose();
});

test('2. fuzzy edit_file matches unambiguous relative indentation, rejects ambiguous indents, and excerpts closest lines on miss', async () => {
  const base = tmp('gps-fuzzy-');
  const root = path.join(base, 'proj');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  const src = [
    'export function processItems(list) {',
    '    if (list.length === 0) {',
    '      return [];',
    '    }',
    '    return list.map(x => x * 2);',
    '}'
  ].join('\n') + '\n';
  fs.writeFileSync(path.join(root, 'src', 'indent.ts'), src);
  const ctx = { root, checkpoints: new CheckpointStore(path.join(base, 'cp')), source: 'agent' };

  // SEARCH viết lệch về thụt lề gốc 0 dấu cách (thay vì 4 dấu cách trong file) → tự căn về đúng 4 dấu cách
  await tools.TOOLS.edit_file.run(ctx, {
    path: 'src/indent.ts',
    edits: [{
      search: 'if (list.length === 0) {\n  return [];\n}',
      replace: 'if (!list || list.length === 0) {\n  return null;\n}'
    }]
  });
  const updated = fs.readFileSync(path.join(root, 'src', 'indent.ts'), 'utf8');
  assert.match(updated, /^    if \(!list \|\| list\.length === 0\) \{\n      return null;\n    \}/m);

  // Hai khối giống nhau ở 2 mức thụt lề khác nhau (2 dấu cách vs 4 dấu cách), SEARCH ở 0 dấu cách → từ chối vì mơ hồ
  fs.writeFileSync(path.join(root, 'src', 'amb.ts'), 'function first() {\n  if (a) {\n    work();\n  }\n}\nfunction second() {\n    if (a) {\n      work();\n    }\n}\n');
  assert.throws(
    () => tools.TOOLS.edit_file.prepare(ctx, { path: 'src/amb.ts', edits: [{ search: 'if (a) {\n  work();\n}', replace: 'if (b) {\n  work();\n}' }] }),
    /khớp 2 chỗ/
  );
  // Nhưng nếu chỉ đúng mức thụt lề 2 dấu cách của first() thì khớp chính xác mà không báo lỗi giả
  const exactPrep = tools.TOOLS.edit_file.prepare(ctx, { path: 'src/amb.ts', edits: [{ search: '  if (a) {\n    work();\n  }', replace: '  if (b) {\n    work();\n  }' }] });
  assert.match(exactPrep.diff, /\+  if \(b\) \{/);

  // SEARCH trượt nhưng có dòng/từ khoá gần giống → thông báo lỗi đính kèm đoạn gần giống nhất có đánh số dòng
  assert.throws(
    () => tools.TOOLS.edit_file.prepare(ctx, { path: 'src/indent.ts', edits: [{ search: 'return list.map(x => x * 999);', replace: 'return list;' }] }),
    err => /Không tìm thấy đoạn SEARCH/.test(err.message) && /Đoạn gần giống nhất trong file/.test(err.message) && /list\.map/.test(err.message)
  );
});

test('3. zero-turn auto-verify runs the detected check right after file edits only when full-auto commands are enabled', async () => {
  const checkCmd = `node -e "console.log('AUTO_CHECK_PASSED_123')"`;
  const env = makeAgentEnv(async (t, i) => {
    if (i === 0) return call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nexport const a = 1;\n=======\nexport const a = 10;\n>>>>>>> REPLACE');
    return call('tool: finish\n---\nXong.');
  }, {
    autoEdits: true,
    autoExec: true,
    detectChecks: () => [{ command: checkCmd, kind: 'typecheck', source: 'package.json' }]
  });

  env.runner.start('Sửa a và tự kiểm tra');
  const done = await until(env.runner, s => s.status === 'done');
  assert.equal(done.status, 'done');
  assert.equal(env.turns.length, 2);
  assert.match(env.turns[1].prompt, /TỰ ĐỘNG KIỂM TRA SAU KHI SỬA FILE/);
  assert.match(env.turns[1].prompt, /AUTO_CHECK_PASSED_123/);
  env.runner.dispose();

  // Khi tắt autoExec: KHÔNG bao giờ tự chạy lệnh kiểm tra
  const envOff = makeAgentEnv(async (t, i) => {
    if (i === 0) return call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nexport const a = 1;\n=======\nexport const a = 20;\n>>>>>>> REPLACE');
    return call('tool: finish\n---\nXong.');
  }, {
    autoEdits: true,
    autoExec: false,
    detectChecks: () => [{ command: checkCmd, kind: 'typecheck', source: 'package.json' }]
  });
  envOff.runner.start('Sửa a không tự chạy lệnh');
  const pending = await until(envOff.runner, s => s.status === 'waiting_approval');
  assert.equal(pending.pending[0].label, checkCmd);
  await envOff.runner.approve(pending.pending[0].id);
  await until(envOff.runner, s => s.status === 'done');
  assert.doesNotMatch(envOff.turns[1].prompt, /AUTO_CHECK_PASSED_123/);
  envOff.runner.dispose();
});

test('4. web preview captures console/runtime errors for preview_logs while keeping status() shape unchanged', async () => {
  let wcRef = null;
  const preview = new WebPreview({
    createWindow: () => {
      const win = new EventEmitter();
      const wc = new EventEmitter();
      wc.session = new EventEmitter();
      wc.setWindowOpenHandler = () => {};
      wc.loadURL = async u => { wc._url = u; };
      wc.getURL = () => wc._url || '';
      wc.getTitle = () => 'App';
      win.webContents = wc;
      win.isDestroyed = () => false;
      win.close = () => win.emit('closed');
      wcRef = wc;
      return win;
    }
  });
  await preview.open('http://localhost:5173');
  assert.deepEqual(preview.status(), { open: true, url: 'http://localhost:5173/' });

  wcRef.emit('console-message', { level: 'info', message: 'App mounted', lineNumber: 10, sourceId: 'http://localhost:5173/main.tsx' });
  wcRef.emit('console-message', {}, 3, 'Uncaught TypeError: Cannot read properties of undefined', 44, 'http://localhost:5173/App.tsx');

  const env = makeAgentEnv(async (t, i) => {
    if (i === 0) return call('tool: preview_logs\nerrors_only: true');
    return call('tool: finish\n---\nĐã thấy lỗi console.');
  }, { preview });
  env.runner.start('Kiểm tra console trang xem trước');
  await until(env.runner, s => s.status === 'done');
  assert.match(env.turns[1].prompt, /Uncaught TypeError/);
  assert.doesNotMatch(env.turns[1].prompt, /App mounted/, 'errors_only filters out info logs');
  assert.equal(preview.clearLogs().total, 0);
  env.runner.dispose();
});

test('5. milestone 1-click undo and redo roll back and re-apply multi-file & multi-step edits atomically', async () => {
  const env = makeAgentEnv(async (t, i) => {
    if (i === 0) {
      return [
        call('tool: write_file\npath: src/extra.ts\n---\nexport const extra = true;\n'),
        call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nexport const a = 1;\n=======\nexport const a = 2;\n>>>>>>> REPLACE')
      ].join('\n');
    }
    if (i === 1) {
      return call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nexport const a = 2;\n=======\nexport const a = 3;\n>>>>>>> REPLACE');
    }
    if (i === 2) return call('tool: finish\n---\nXong chặng 1.');
    if (i === 3) {
      return [
        call('tool: delete_file\npath: src/extra.ts'),
        call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nexport const a = 3;\n=======\nexport const a = 99;\n>>>>>>> REPLACE')
      ].join('\n');
    }
    return call('tool: finish\n---\nXong chặng 2.');
  });

  env.runner.start('Chặng 1: tạo extra và nâng a lên 3');
  await until(env.runner, s => s.status === 'done');
  assert.match(env.read('src/a.ts'), /export const a = 3;/);
  assert.equal(fs.existsSync(path.join(env.root, 'src', 'extra.ts')), true);

  env.runner.reply('Chặng 2: xoá extra và đổi a thành 99');
  await until(env.runner, s => s.status === 'done');
  assert.match(env.read('src/a.ts'), /export const a = 99;/);
  assert.equal(fs.existsSync(path.join(env.root, 'src', 'extra.ts')), false);

  const cps = env.runner.listCheckpoints();
  const ms2 = cps[0].milestoneId;
  const ms1 = cps[cps.length - 1].milestoneId;
  assert.ok(ms1 && ms2 && ms1 !== ms2, 'each user prompt creates a distinct milestone');

  // Hoàn tác 1 chạm cả Chặng 2 → extra.ts sống lại, a.ts quay về 3
  const u2 = env.runner.undoMilestone(ms2);
  assert.equal(u2.count, 2);
  assert.match(env.read('src/a.ts'), /export const a = 3;/);
  assert.equal(fs.existsSync(path.join(env.root, 'src', 'extra.ts')), true);

  // Làm lại (Redo) cả Chặng 2 → extra.ts lại bị xoá, a.ts quay về 99
  const r2 = env.runner.redoMilestone(ms2);
  assert.equal(r2.count, 2);
  assert.match(env.read('src/a.ts'), /export const a = 99;/);
  assert.equal(fs.existsSync(path.join(env.root, 'src', 'extra.ts')), false);

  // Hoàn tác Chặng 2 rồi hoàn tác luôn Chặng 1 (có 2 lần sửa liên tiếp trên cùng src/a.ts) → về nguyên trạng ban đầu
  env.runner.undoMilestone(ms2);
  env.runner.undoMilestone(ms1);
  assert.match(env.read('src/a.ts'), /export const a = 1;/);
  assert.equal(fs.existsSync(path.join(env.root, 'src', 'extra.ts')), false);
  env.runner.dispose();
});

test('6. stage queue chains multiple tasks overnight in AgentRunner & CliSession, and CLI auto-rotates profile on quota errors', async () => {
  // A) AgentRunner: giao Chặng 1 rồi xếp hàng Chặng 2 và Chặng 3 ngay khi đang chạy → tự làm liền 3 chặng
  const env = makeAgentEnv(async (t, i) => {
    if (i === 0) return call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nexport const a = 1;\n=======\nexport const a = 2;\n>>>>>>> REPLACE');
    if (i === 1) return call('tool: finish\n---\nChặng 1 xong.');
    if (i === 2) return call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nexport const a = 2;\n=======\nexport const a = 3;\n>>>>>>> REPLACE');
    if (i === 3) return call('tool: finish\n---\nChặng 2 xong.');
    if (i === 4) return call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nexport const a = 3;\n=======\nexport const a = 4;\n>>>>>>> REPLACE');
    return call('tool: finish\n---\nChặng 3 xong.');
  });

  env.runner.start('Chặng 1');
  env.runner.enqueuePrompt('Chặng 2');
  env.runner.enqueuePrompt('ToBeRemoved');
  env.runner.enqueuePrompt('Chặng 3');
  const rmId = env.runner.snapshot().queue.find(q => q.text === 'ToBeRemoved').id;
  env.runner.removeQueued(rmId);
  assert.deepEqual(env.runner.snapshot().queue.map(q => q.text), ['Chặng 2', 'Chặng 3']);

  const done = await until(env.runner, s => s.status === 'done' && (s.queue || []).length === 0);
  assert.equal(done.status, 'done');
  assert.match(env.read('src/a.ts'), /export const a = 4;/);
  assert.equal(env.turns.length, 6);
  env.runner.dispose();

  // B) CliSession: profile 1 gặp lỗi quota 429 → tự chuyển sang profile 2 đã đăng nhập + chạy tiếp hàng đợi nối tiếp
  const home = tmp('gps-cli-q-');
  const fakeExe = path.join(home, 'fake-codex.exe');
  fs.writeFileSync(fakeExe, 'stub');
  fs.mkdirSync(path.join(home, '.codex-acc1'), { recursive: true });
  fs.mkdirSync(path.join(home, '.codex-acc2'), { recursive: true });
  fs.writeFileSync(path.join(home, '.codex-acc1', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex-acc2', 'auth.json'), '{}');
  const projDir = path.join(home, 'proj');
  fs.mkdirSync(projDir, { recursive: true });
  const profiles = new CliProfileStore(path.join(home, 'ud', 'cli.json'), { home });

  const spawned = [];
  const spawnImpl = (_exe, _args, opts) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    let input = '';
    child.stdin = new EventEmitter();
    child.stdin.end = txt => { input = String(txt || ''); };
    child.exitCode = null;
    child.pid = 1000 + spawned.length;
    const codexHome = opts.env.CODEX_HOME;
    spawned.push({ codexHome, getInput: () => input });
    setImmediate(() => {
      if (codexHome.endsWith('.codex-acc1')) {
        child.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'error', message: 'HTTP 429: usage_limit exceeded for this account' }) + '\n'));
        child.exitCode = 1;
        child.emit('close', 1);
      } else {
        child.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'thread.started', thread_id: 'thread-acc2-1234' }) + '\n'));
        child.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: 'Đã xử lý: ' + input.slice(0, 40) } }) + '\n'));
        child.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 5 } }) + '\n'));
        child.exitCode = 0;
        child.emit('close', 0);
      }
    });
    return child;
  };

  const cliSess = new CliSession({
    id: 'cli1',
    profiles,
    getRoot: () => projDir,
    spawnImpl,
    env: { ...process.env, GPS_CODEX_EXE: fakeExe }
  });
  cliSess.send('Nhiệm vụ CLI chặng 1', { profileId: 'codex:acc1' });
  cliSess.enqueue('Nhiệm vụ CLI chặng 2', { profileId: 'codex:acc1' });

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('cli queue timeout; state=' + JSON.stringify(cliSess.snapshot()))), 4000);
    cliSess.on('state', st => {
      if (st.status === 'done' && (st.queue || []).length === 0 && spawned.length >= 3) {
        clearTimeout(t);
        resolve();
      }
    });
  });

  assert.equal(spawned.length, 3, '1 failed on acc1 + 1 failover on acc2 + 1 queued stage on acc2');
  assert.ok(spawned[0].codexHome.endsWith('.codex-acc1'));
  assert.ok(spawned[1].codexHome.endsWith('.codex-acc2'));
  assert.ok(spawned[2].codexHome.endsWith('.codex-acc2'));
  assert.equal(cliSess.snapshot().profileId, 'codex:acc2');
  assert.ok(cliSess.snapshot().items.some(it => it.role === 'info' && /chạm hạn mức → tự động chuyển sang/.test(it.text)));
  cliSess.dispose();
});

test('7. isolated git worktree keeps parallel edits outside main project, previews diff, applies with undoable milestone, and cleans up', async t => {
  try { execFileSync('git', ['--version'], { stdio: 'ignore' }); }
  catch { t.skip('git not available'); return; }

  const base = tmp('gps-wt-');
  const mainRoot = path.join(base, 'repo');
  const wtDir = path.join(base, 'userData', 'worktrees', 'proj-s2');
  fs.mkdirSync(path.join(mainRoot, 'src'), { recursive: true });
  fs.writeFileSync(path.join(mainRoot, 'src', 'app.ts'), 'export const v = 1;\n');
  execFileSync('git', ['init'], { cwd: mainRoot, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: mainRoot, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: mainRoot, stdio: 'ignore' });
  execFileSync('git', ['add', '.'], { cwd: mainRoot, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: mainRoot, stdio: 'ignore' });

  // Thay đổi chưa commit trên nhánh chính cũng được đồng bộ sang worktree mới mở
  fs.writeFileSync(path.join(mainRoot, 'src', 'app.ts'), 'export const v = 2;\n');
  await assert.rejects(() => git.createWorktree(mainRoot, path.join(mainRoot, '.inside-wt')), /NGOÀI thư mục dự án/);

  const wt = await git.createWorktree(mainRoot, wtDir);
  assert.equal(fs.readFileSync(path.join(wt.path, 'src', 'app.ts'), 'utf8'), 'export const v = 2;\n');

  // Phiên song song s2 sửa trong worktree: thư mục chính không hề bị đụng tới
  fs.writeFileSync(path.join(wt.path, 'src', 'app.ts'), 'export const v = 100;\n');
  fs.writeFileSync(path.join(wt.path, 'src', 'feature.ts'), 'export const feat = "new";\n');
  assert.equal(fs.readFileSync(path.join(mainRoot, 'src', 'app.ts'), 'utf8'), 'export const v = 2;\n');
  assert.equal(fs.existsSync(path.join(mainRoot, 'src', 'feature.ts')), false);

  const d = git.diffWorktree(mainRoot, wt.path, wt.baseline);
  assert.deepEqual(d.files.map(f => `${f.status}:${f.path}`), ['modified:src/app.ts', 'added:src/feature.ts']);

  const checkpoints = new CheckpointStore(path.join(base, 'cp'));
  const applied = git.applyWorktree(mainRoot, wt.path, wt.baseline, checkpoints, 's2');
  assert.equal(applied.applied, 2);
  assert.equal(fs.readFileSync(path.join(mainRoot, 'src', 'app.ts'), 'utf8'), 'export const v = 100;\n');
  assert.equal(fs.existsSync(path.join(mainRoot, 'src', 'feature.ts')), true);

  // Hoàn tác 1 chạm toàn bộ lần gộp worktree
  checkpoints.undoMilestone(mainRoot, applied.milestoneId, {
    read: rel => fs.existsSync(path.join(mainRoot, rel)) ? fs.readFileSync(path.join(mainRoot, rel), 'utf8') : null,
    write: (rel, txt) => fs.writeFileSync(path.join(mainRoot, rel), txt, 'utf8'),
    remove: rel => fs.rmSync(path.join(mainRoot, rel), { force: true })
  });
  assert.equal(fs.readFileSync(path.join(mainRoot, 'src', 'app.ts'), 'utf8'), 'export const v = 2;\n');
  assert.equal(fs.existsSync(path.join(mainRoot, 'src', 'feature.ts')), false);

  await git.removeWorktree(mainRoot, wt.path);
  assert.equal(fs.existsSync(wt.path), false);
});
