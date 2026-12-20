'use strict';
const {test, afterEach} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const workspace = require('../desktop/workspace.cjs');
const tools = require('../desktop/tools.cjs');
const {Bridge} = require('../desktop/bridge.cjs');
const {CheckpointStore} = require('../desktop/checkpoints.cjs');
const {AgentRunner} = require('../desktop/agent.cjs');
const BT='`';const F=BT.repeat(3);
const call=(body)=>`${F}gps-tool\n${body}\n${F}`;

let cleanup=[];afterEach(()=>{for(const p of cleanup)fs.rmSync(p,{recursive:true,force:true});cleanup=[];});

/** Dựng runner + một "Gemini giả" trả lời theo kịch bản. */
function setup(script, opts={}){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'gps-agent-'));cleanup.push(base);
  const root=path.join(base,'proj');fs.mkdirSync(path.join(root,'src'),{recursive:true});
  fs.writeFileSync(path.join(root,'src','a.ts'),'export const a = 1;\n');
  const bridge=new Bridge();
  const runner=new AgentRunner({bridge,workspace,tools,checkpoints:new CheckpointStore(path.join(base,'cp')),getRoot:()=>root,maxTurns:opts.maxTurns,contextBudgetChars:opts.contextBudgetChars,deliveryPolicy:opts.deliveryPolicy});
  const turns=[];let convCounter=0;
  bridge.on('job',pub=>{
    if(pub.status!=='queued'||pub.kind!=='agent')return;
    const job=bridge.getJob(pub.id);
    const info={prompt:job.prompt,newChat:job.newChat,expectConversation:job.expectConversation,id:job.id,fileDelivery:job.fileDelivery};
    turns.push(info);
    setImmediate(async()=>{
      if(job.status==='cancelled')return;
      const out=await script(info,turns.length-1);
      if(out==null)return;                       // giả lập Gemini im lặng
      if(job.status==='cancelled')return;
      const reply=typeof out==='string'?{answer:out}:out;
      const url=reply.conversationUrl!==undefined?reply.conversationUrl:`https://gemini.google.com/app/conv${job.newChat?++convCounter:convCounter}`;
      bridge.setJob(job,{status:reply.status||'final',answer:reply.answer,code:reply.code||'',conversationUrl:url,suggestions:reply.suggestions});
    });
  });
  return {root,bridge,runner,turns,file:rel=>fs.readFileSync(path.join(root,rel),'utf8')};
}
function until(runner,pred,ms=4000){
  return new Promise((resolve,reject)=>{
    const check=()=>{const s=runner.snapshot();if(pred(s)){runner.removeListener('state',check);clearTimeout(t);resolve(s);}};
    const t=setTimeout(()=>{runner.removeListener('state',check);reject(new Error('timeout; status='+runner.snapshot().status+' steps='+JSON.stringify(runner.snapshot().steps.slice(-3))));},ms);
    runner.on('state',check);check();
  });
}

test('end to end: read -> edit (needs approval) -> finish, with continuity and checkpoint',async()=>{
  const env=setup(async(t,i)=>{
    if(i===0)return `Đọc file trước.\n${call('tool: read_file\npath: src/a.ts')}`;
    if(i===1)return `Sửa giá trị.\n${call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nexport const a = 1;\n=======\nexport const a = 2;\n>>>>>>> REPLACE')}`;
    return call('tool: finish\n---\nĐã đổi a thành 2.');
  });
  env.runner.start('Đổi a thành 2');
  const waiting=await until(env.runner,s=>s.status==='waiting_approval');
  assert.equal(waiting.pending.length,1);
  assert.equal(waiting.pending[0].tool,'edit_file');assert.match(waiting.pending[0].diff,/\+export const a = 2;/);
  assert.equal(env.file('src/a.ts'),'export const a = 1;\n','nothing is written before approval');
  await env.runner.approve(waiting.pending[0].id,'approve');
  const done=await until(env.runner,s=>s.status==='done');
  assert.equal(env.file('src/a.ts'),'export const a = 2;\n');
  // Giao thức & liên tục cuộc trò chuyện
  assert.equal(env.turns.length,3);
  assert.equal(env.turns[0].newChat,true);assert.match(env.turns[0].prompt,/### edit_file/);assert.match(env.turns[0].prompt,/Đổi a thành 2/);
  assert.equal(env.turns[1].newChat,false);assert.equal(env.turns[1].expectConversation,'https://gemini.google.com/app/conv1');
  assert.match(env.turns[1].prompt,/\[TOOL RESULT 1\/1\] tool=read_file/);assert.match(env.turns[1].prompt,/1 \| export const a = 1;/);
  assert.match(env.turns[2].prompt,/OK: đã sửa src\/a\.ts/);
  assert.equal(done.conversationUrl,'https://gemini.google.com/app/conv1');
  assert(done.steps.some(s=>s.type==='tool'&&s.tool==='finish'&&/a thành 2/.test(s.text)));
  // hoàn tác
  const cps=env.runner.listCheckpoints();assert.equal(cps.length,1);
  env.runner.undo(cps[0].id);assert.equal(env.file('src/a.ts'),'export const a = 1;\n');
});

test('rejecting an edit leaves the file untouched and tells Gemini not to repeat it',async()=>{
  const env=setup(async(t,i)=>{
    if(i===0)return call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nexport const a = 1;\n=======\nexport const a = 99;\n>>>>>>> REPLACE');
    return call('tool: finish\n---\nOK, giữ nguyên.');
  });
  env.runner.start('x');
  const w=await until(env.runner,s=>s.status==='waiting_approval');
  await env.runner.approve(w.pending[0].id,'reject','không muốn');
  await until(env.runner,s=>s.status==='done');
  assert.equal(env.file('src/a.ts'),'export const a = 1;\n');
  assert.match(env.turns[1].prompt,/status=rejected/);assert.match(env.turns[1].prompt,/TỪ CHỐI/);assert.match(env.turns[1].prompt,/không muốn/);
});

test('run_command ALWAYS needs approval, even with auto-approve edits on; auto-approve cannot be granted from a command',async()=>{
  const env=setup(async(t,i)=>i===0?call('tool: run_command\ncommand: node -e "console.log(40+2)"'):call('tool: finish\n---\nxong'));
  env.runner.setPolicy({autoEdits:true});
  env.runner.start('chạy thử');
  const w=await until(env.runner,s=>s.status==='waiting_approval');
  assert.equal(w.pending[0].kind,'exec');
  await assert.rejects(()=>env.runner.approve(w.pending[0].id,'approve_all_edits'),/chỉ.*sửa file/i);
  await env.runner.approve(w.pending[0].id,'approve');
  await until(env.runner,s=>s.status==='done');
  assert.match(env.turns[1].prompt,/Exit code: 0/);assert.match(env.turns[1].prompt,/42/);
});

test('auto-approve edits applies edits without prompting; "approve_all_edits" flips the policy',async()=>{
  const edit=(from,to)=>call(`tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\n${from}\n=======\n${to}\n>>>>>>> REPLACE`);
  const env=setup(async(t,i)=>i===0?edit('a = 1','a = 2'):i===1?edit('a = 2','a = 3'):call('tool: finish\n---\nok'));
  env.runner.start('x');
  const w=await until(env.runner,s=>s.status==='waiting_approval');
  await env.runner.approve(w.pending[0].id,'approve_all_edits');
  assert.equal(env.runner.snapshot().policy.autoEdits,true);
  await until(env.runner,s=>s.status==='done');
  assert.equal(env.file('src/a.ts'),'export const a = 3;\n','second edit applied with no prompt');
});

test('a failing step halts later mutations in the same message but still runs reads',async()=>{
  const env=setup(async(t,i)=>{
    if(i===0)return [call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nNOPE\n=======\nx\n>>>>>>> REPLACE'),call('tool: write_file\npath: src/b.ts\n---\nshould not exist'),call('tool: read_file\npath: src/a.ts')].join('\n');
    return call('tool: finish\n---\nok');
  });
  env.runner.setPolicy({autoEdits:true});
  env.runner.start('x');await until(env.runner,s=>s.status==='done');
  assert(!fs.existsSync(path.join(env.root,'src','b.ts')));
  const p=env.turns[1].prompt;
  assert.match(p,/tool=edit_file status=error/);assert.match(p,/tool=write_file status=skipped/);assert.match(p,/tool=read_file status=ok/);
});

test('unknown tools and paths outside the project never execute',async()=>{
  const env=setup(async(t,i)=>{
    if(i===0)return [call('tool: delete_everything\npath: .'),call('tool: read_file\npath: ../../etc/passwd')].join('\n');
    return call('tool: finish\n---\nok');
  });
  env.runner.setPolicy({autoEdits:true});
  env.runner.start('x');await until(env.runner,s=>s.status==='done');
  assert(!fs.existsSync(path.join(env.root,'src','c.ts')));
  assert.match(env.turns[1].prompt,/Tool "delete_everything" không tồn tại/);
  assert.match(env.turns[1].prompt,/outside project/);
});

test('a truncated second block holds the entire reply until Gemini resends it',async()=>{
  const first=call('tool: write_file\npath: first.txt\n---\none');
  const env=setup((t,i)=>{
    if(i===0)return first+'\n'+F+'gps-tool\ntool: write_file\npath: second.txt\n---\ntwo';
    if(i===1){
      assert.match(t.prompt,/bị cắt giữa chừng/);
      assert.equal(fs.existsSync(path.join(env.root,'first.txt')),false);
      assert.equal(env.runner.listCheckpoints().length,0);
      return first+'\n'+call('tool: write_file\npath: second.txt\n---\ntwo');
    }
    return call('tool: finish\n---\nok');
  });
  env.runner.setPolicy({autoEdits:true});
  env.runner.start('write two files');
  await until(env.runner,s=>s.status==='done');
  assert.equal(env.file('first.txt'),'one\n');
  assert.equal(env.file('second.txt'),'two\n');
  assert.equal(env.runner.listCheckpoints().length,2);
});

for(const tool of ['write_file','delete_file','edit_file']){
  test(tool+' requests a fresh approval when the preview becomes stale',async()=>{
    const change=tool==='edit_file'?'\n<<<<<<< SEARCH\na = 1\n=======\na = 2\n>>>>>>> REPLACE':tool==='write_file'?'\n---\nreplacement':'';
    const env=setup((t,i)=>i===0?call('tool: '+tool+'\npath: src/a.ts'+change):call('tool: finish\n---\nok'));
    env.runner.start('update file');
    const pending=(await until(env.runner,s=>s.pending.length===1)).pending[0];
    const current='// editor saved\n'+env.file('src/a.ts');
    fs.writeFileSync(path.join(env.root,'src/a.ts'),current);
    await env.runner.approve(pending.id,'approve_all_edits');
    const fresh=(await until(env.runner,s=>s.pending.length===1&&s.pending[0].id!==pending.id)).pending[0];
    assert.equal(env.file('src/a.ts'),current);
    assert.equal(env.runner.listCheckpoints().length,0);
    assert.match(fresh.diff,/editor saved/);
    await env.runner.approve(fresh.id,'approve');
    await until(env.runner,s=>s.status==='done');
    assert.equal(env.runner.listCheckpoints().length,1);
  });
}

test('a file created while an external Vibe proposal waits gets its own preview',async()=>{
  const env=setup(()=>null);
  const p=await env.runner.proposeExternalWrite('new.txt','from Gemini');
  fs.writeFileSync(path.join(env.root,'new.txt'),'from editor');
  await env.runner.approve(p.id);
  const [fresh]=env.runner.snapshot().pending;
  assert.notEqual(fresh.id,p.id);
  assert.match(fresh.diff,/-from editor/);
  assert.equal(env.file('new.txt'),'from editor');
  await env.runner.approve(fresh.id);
  assert.equal(env.file('new.txt'),'from Gemini');
});

test('oversized answers request smaller turns, execute only the corrected answer',async()=>{
  const env=setup((t,i)=>i===0?{status:'error',code:'response_too_long',answer:'too long'}:
    i===1?call('tool: write_file\npath: small.txt\n---\nok'):call('tool: finish\n---\ndone'));
  env.runner.setPolicy({autoEdits:true});
  env.runner.start('update');
  await until(env.runner,s=>s.status==='done');
  assert.match(env.turns[1].prompt,/chia công việc/);
  assert.equal(env.turns[1].newChat,false);
  assert.equal(env.file('small.txt'),'ok\n');
  assert.equal(env.runner.listCheckpoints().length,1);
});

for (const failure of ['truncated','oversized']) {
  test(failure+' stops after two unsuccessful correction attempts without writing',async()=>{
    const prefix=call('tool: write_file\npath: first.txt\n---\none');
    const env=setup(()=>failure==='oversized'
      ? {status:'error',code:'response_too_long',answer:'Response exceeded the limit'}
      : prefix+'\n'+F+'gps-tool\ntool: edit_file');
    env.runner.setPolicy({autoEdits:true});
    env.runner.start('write file');
    await until(env.runner,s=>s.status==='error');
    assert.equal(env.turns.length,3);
    assert.equal(fs.existsSync(path.join(env.root,'first.txt')),false);
    assert.equal(env.runner.listCheckpoints().length,0);
  });
}

test('cancel while waiting for approval rejects pending actions and stops cleanly',async()=>{
  const env=setup(async()=>call('tool: write_file\npath: src/n.ts\n---\nx'));
  env.runner.start('x');
  await until(env.runner,s=>s.status==='waiting_approval');
  env.runner.cancel();
  const s=await until(env.runner,s=>s.status==='cancelled');
  assert.equal(s.pending.length,0);assert(!fs.existsSync(path.join(env.root,'src','n.ts')));
  await new Promise(r=>setTimeout(r,50));
  assert.equal(env.turns.length,1,'no further turn after cancel');
});

test('cancel while Gemini is still working cancels the bridge job',async()=>{
  const env=setup(async()=>null);
  env.runner.start('x');await until(env.runner,s=>s.status==='running'&&s.jobId);
  const jobId=env.runner.snapshot().jobId;
  env.runner.cancel();
  await until(env.runner,s=>s.status==='cancelled');
  assert.equal(env.bridge.getJob(jobId).status,'cancelled');
  // có thể bắt đầu lại ngay sau khi huỷ
  await new Promise(r=>setTimeout(r,30));
  assert.doesNotThrow(()=>env.runner.start('lại'));env.runner.cancel();
});

test('conversation mismatch: reopens a new chat with a progress recap instead of losing context',async()=>{
  const env=setup(async(t,i)=>{
    if(i===0)return call('tool: read_file\npath: src/a.ts');
    if(i===1)return {answer:'Tab đang ở chat khác',status:'error',code:'conversation_mismatch'};
    return call('tool: finish\n---\nxong');
  });
  env.runner.start('Mục tiêu ABC');await until(env.runner,s=>s.status==='done');
  assert.equal(env.turns.length,3);
  assert.equal(env.turns[2].newChat,true);
  assert.match(env.turns[2].prompt,/TIẾN ĐỘ ĐÃ LÀM/);assert.match(env.turns[2].prompt,/read_file src\/a\.ts → ok/);assert.match(env.turns[2].prompt,/Mục tiêu ABC/);
});

// Thấy khi chạy phiên nhiều chặng (2026-12-09): Gemini "suy nghĩ" xong rồi trả về khung trống. Amee gửi lại đúng lượt đó một lần.
test('empty Gemini answer: resends the same turn once, then stops for the user if it happens again',async()=>{
  const env=setup(async(t,i)=>{
    if(i===0)return call('tool: read_file\npath: src/a.ts');
    if(i===1)return {answer:'Gemini trả về câu trả lời trống',status:'error',code:'empty_response'};
    return call('tool: finish\n---\nxong');
  });
  env.runner.start('x');await until(env.runner,s=>s.status==='done');
  assert.equal(env.turns.length,3);
  assert.equal(env.turns[2].prompt,env.turns[1].prompt,'the same tool results are sent again');
  assert.equal(env.turns[2].newChat,false);
  assert(env.runner.snapshot().steps.some(s=>/câu trả lời trống/.test(s.text||'')));
  const env2=setup(async(t,i)=>i===0?call('tool: read_file\npath: src/a.ts'):{answer:'trống',status:'error',code:'empty_response'});
  env2.runner.start('x');await until(env2.runner,s=>s.status==='error');
  assert.equal(env2.turns.length,3,'one automatic resend only');
});

test('extension gives up a job whose answer stays empty after Gemini stops (tab must not hold it forever)',()=>{
  const src=fs.readFileSync(path.join(__dirname,'..','extension','content.js'),'utf8');
  const cap=src.slice(src.indexOf('async function captureOnce('),src.indexOf('if (text !== lastText)'));
  assert.match(cap,/code: 'empty_response'/);
  assert.match(cap,/active\.sawBusy && quietFor > T\.emptyAfterBusy/);
  assert.match(cap,/T\.giveUpNoText/);
  assert.match(cap,/active = null;\s*return;/);
  // mediaKind = công cụ media đã bật HOẶC khung media Gemini đang tạo (findPendingMedia) — cả hai có hạn chờ riêng, dài hơn.
  assert.match(cap,/if \(!isBusy && !mediaKind\)/,'media tools and pending media frames keep their own longer wait');
});

test('malformed tool attempt triggers up to two format-retry nudges, then asks the user',async()=>{
  const env=setup(async(t,i)=>{
    if(i<2)return 'Mình sẽ làm.\ntool: read_file\npath: src/a.ts';        // không có rào chắn → không parse được
    return `${F}gps-tool\ntool: finish\n---\nok\n${F}`;
  });
  env.runner.start('x');await until(env.runner,s=>s.status==='done');
  assert.match(env.turns[1].prompt,/không đọc được khối tool hợp lệ/);assert.equal(env.turns.length,3);
  // luôn sai định dạng → dừng và chờ người dùng (không lặp vô hạn)
  const env2=setup(async()=>'tool: read_file\npath: src/a.ts');
  env2.runner.start('x');await until(env2.runner,s=>s.status==='waiting_user');
  assert.equal(env2.turns.length,3);
});

test('prose-only reply waits for the user; reply() continues in the same conversation',async()=>{
  const env=setup(async(t,i)=>i===0?'Bạn muốn mình làm gì tiếp?':call('tool: finish\n---\nxong'));
  env.runner.start('x');
  const w=await until(env.runner,s=>s.status==='waiting_user');
  assert(w.steps.some(s=>s.type==='assistant'&&/muốn mình làm gì/.test(s.text)));
  env.runner.reply('Hãy kết thúc');
  await until(env.runner,s=>s.status==='done');
  assert.match(env.turns[1].prompt,/Hãy kết thúc/);assert.equal(env.turns[1].newChat,false);
  assert.throws(()=>env.runner.reply(''),/trống/);
});

test('Gemini suggestions reach the agent and are cleared on a new turn without resolving @file pins', async () => {
  const suggestions = { title: 'Tiếp theo?', items: ['Xem @src/a.ts', 'Đổi màu'] };
  const env = setup((_t, i) => i === 0 ? { answer: 'Đây là bản nháp.', suggestions } : call('tool: finish\n---\nXong.'));
  env.runner.start('Thiết kế');
  const state = await until(env.runner, s => s.status === 'waiting_user');
  assert.deepEqual(state.choices, { ...suggestions, replyTo: state.steps.at(-1).id });
  env.runner.reply(suggestions.items[0], { replyTo: state.choices.replyTo });
  const done = await until(env.runner, s => s.status === 'done');
  assert.equal(done.choices, null);
  assert.equal(env.turns[1].newChat, false);
  assert.ok(env.turns[1].prompt.endsWith('Xem @src/a.ts'));
  assert.doesNotMatch(env.turns[1].prompt, /export const a/);
});

test('ask_user pauses with the question; timeout errors can be retried',async()=>{
  const env=setup(async(t,i)=>i===0?call('tool: ask_user\nquestion: Dùng TypeScript hay JavaScript?'):i===1?{answer:'Gemini không trả lời',status:'error',code:'timeout'}:call('tool: finish\n---\nxong'));
  env.runner.start('x');
  const q=await until(env.runner,s=>s.status==='waiting_user');
  assert.equal(q.question,'Dùng TypeScript hay JavaScript?');
  assert.deepEqual(q.choices.items,['TypeScript','JavaScript']);
  env.runner.reply('TypeScript');
  const err=await until(env.runner,s=>s.status==='error');
  assert.match(err.error,/không trả lời/);
  await new Promise(r=>setTimeout(r,20));
  env.runner.retry();
  await until(env.runner,s=>s.status==='done');
  assert.equal(env.turns[2].prompt,env.turns[1].prompt,'retry resends the same prompt');
});

test('turn limit stops runaway loops',async()=>{
  const env=setup(async()=>call('tool: list_dir'),{maxTurns:3});
  env.runner.start('x');
  const s=await until(env.runner,s=>s.status==='waiting_user');
  assert.match(s.question,/giới hạn/);assert.equal(env.turns.length,3);
});

test('offline use: a pasted reply (completeManually) drives the loop and the prompt can be copied',async()=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'gps-agent-'));cleanup.push(base);
  const root=path.join(base,'p');fs.mkdirSync(root);fs.writeFileSync(path.join(root,'a.txt'),'hi\n');
  const bridge=new Bridge();
  const runner=new AgentRunner({bridge,workspace,tools,checkpoints:new CheckpointStore(path.join(base,'cp')),getRoot:()=>root});
  runner.start('đọc a.txt');
  const s1=await until(runner,s=>s.status==='running'&&s.jobId);
  assert.match(runner.getJobPrompt(s1.jobId),/đọc a\.txt/);
  bridge.completeManually(s1.jobId,call('tool: read_file\npath: a.txt'));
  const s2=await until(runner,s=>s.jobId&&s.jobId!==s1.jobId);
  assert.match(runner.getJobPrompt(s2.jobId),/1 \| hi/);
  bridge.completeManually(s2.jobId,call('tool: finish\n---\nxong'));
  await until(runner,s=>s.status==='done');
});

test('Gemini-page "write to project" proposals need approval, show a diff, are blocked for unsafe paths, and are undoable',async()=>{
  const env=setup(async()=>null);
  const r=await env.runner.proposeExternalWrite('src/a.ts','export const a = 5;\n');
  assert.equal(env.file('src/a.ts'),'export const a = 1;\n','proposal must not write');
  let s=env.runner.snapshot();assert.equal(s.pending[0].source,'vibe');assert.match(s.pending[0].diff,/\+export const a = 5;/);
  await env.runner.approve(r.id,'reject');assert.equal(env.file('src/a.ts'),'export const a = 1;\n');
  const r2=await env.runner.proposeExternalWrite('src/a.ts','export const a = 5;\n');
  const written=new Promise(res=>env.runner.once('file-written',res));
  await env.runner.approve(r2.id,'approve');await written;
  assert.equal(env.file('src/a.ts'),'export const a = 5;\n');
  const cp=env.runner.listCheckpoints()[0];assert.equal(cp.source,'vibe');
  env.runner.undo(cp.id);assert.equal(env.file('src/a.ts'),'export const a = 1;\n');
  await assert.rejects(()=>env.runner.proposeExternalWrite('../../evil.ts','x'),/outside project/);
  await assert.rejects(()=>env.runner.proposeExternalWrite('.env','X=1'),/excluded/);
  await assert.rejects(()=>env.runner.approve('act_missing','approve'),/không còn tồn tại/);
});

test('start() validates input and refuses overlapping runs',async()=>{
  const env=setup(async()=>null);
  assert.throws(()=>env.runner.start('   '),/mục tiêu/);
  env.runner.start('a');
  assert.throws(()=>env.runner.start('b'),/đang chạy/);
  assert.throws(()=>env.runner.reply('x'),/đang xử lý/);
  env.runner.cancel();
});

test('vibe proposal step records diff view + line, and reset/resetForWorkspaceChange scrub state cleanly',async()=>{
  const env=setup(async()=>call('tool: finish\n---\nxong'));
  env.runner.start('chạy xong');
  await until(env.runner,s=>s.status==='done');
  env.runner.setPolicy({autoEdits:true});

  const prop=await env.runner.proposeExternalWrite('src/a.ts','export const a = 42;\n');
  await env.runner.approve(prop.id,'approve');
  const snapAfterApprove=env.runner.snapshot();
  const vibeStep=snapAfterApprove.steps.find(st=>st.tool==='write_file'&&st.status==='done');
  assert(vibeStep&&Array.isArray(vibeStep.view)&&vibeStep.view.length>0,'vibe step must retain side-by-side diff view');
  assert.equal(typeof vibeStep.line,'number');

  const prop2=await env.runner.proposeExternalWrite('src/a.ts','export const a = 99;\n');
  assert(env.runner.snapshot().pending.some(p=>p.id===prop2.id));

  // resetForWorkspaceChange clears vibe proposals AND disables autoEdits
  const afterWs=env.runner.resetForWorkspaceChange();
  assert.equal(afterWs.status,'idle');
  assert.equal(afterWs.pending.length,0);
  assert.equal(afterWs.steps.length,0);
  assert.equal(afterWs.policy.autoEdits,false);

  // reset() also clears finished run back to idle cleanly
  env.runner.start('lần 2');
  await until(env.runner,s=>s.status==='done');
  const resetSnap=env.runner.reset({clearSaved:true});
  assert.equal(resetSnap.status,'idle');
  assert.equal(resetSnap.goal,'');
  assert.equal(resetSnap.steps.length,0);
});

test('REGRESSION: an answer identical to the previous one (stale capture) is never executed twice; a second repeat stops the run', async () => {
  const edit = `Sửa.\n${call('tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nexport const a = 1;\n=======\nexport const a = 2;\n>>>>>>> REPLACE')}`;
  const env = setup(async (t, i) => (i <= 1 ? edit : call('tool: finish\n---\nXong.')));
  env.runner.setPolicy({ autoEdits: true });
  env.runner.start('Đổi a');
  const done = await until(env.runner, s => s.status === 'done' || s.status === 'error');
  assert.equal(done.status, 'done');
  assert.equal(env.runner.listCheckpoints().length, 1, 'the duplicated edit ran exactly once');
  assert.equal(done.steps.filter(s => s.type === 'tool' && s.tool === 'edit_file').length, 1);
  assert.match(env.turns[2].prompt, /trùng hệt tin nhắn trước/);
  assert.equal(env.turns[2].newChat, false);

  const env2 = setup(async () => edit);   // Gemini/tab cứ trả lại đúng câu cũ
  env2.runner.setPolicy({ autoEdits: true });
  env2.runner.start('Đổi a');
  const err = await until(env2.runner, s => s.status === 'error' || s.status === 'done');
  assert.equal(err.status, 'error');
  assert.equal(env2.runner.listCheckpoints().length, 1);
  assert(err.steps.some(s => s.type === 'error' && /dừng để tránh chạy lặp/.test(s.text)));
});

test('REGRESSION: canned refusal and echoed tool results auto-nudge, rotate to a fresh chat on second failure, and preserve ledger notes', async () => {
  // 1) Câu từ chối mặc định lặp 2 lần trong chat đang chạy: lần 1 nhắc tại chỗ, lần 2 tự mở chat mới kèm bản tóm tắt + kết quả tool gốc
  const refusal = 'Tôi là một mô hình ngôn ngữ nên điều đó nằm ngoài mục đích của tôi.';
  const env1 = setup(async (t, i) => {
    if (i === 0) return `Kế hoạch ban đầu rất quan trọng.\n${call('tool: read_file\npath: src/a.ts')}`;
    if (i === 1) return refusal;
    if (i === 2) return refusal;   // lặp đúng câu từ chối cũ: phải sang brokenRetries=2 (mở chat mới), không bị kẹt ở duplicateRetries
    return call('tool: finish\n---\nHoàn tất sau khi tự phục hồi.');
  });
  env1.runner.start('Sửa dự án');
  const done1 = await until(env1.runner, s => s.status === 'done' || s.status === 'waiting_user' || s.status === 'error');
  assert.equal(done1.status, 'done');
  assert.equal(env1.turns.length, 4);
  assert.equal(env1.turns[2].newChat, false, 'first broken reply nudges in the same chat');
  assert.match(env1.turns[2].prompt, /phiên hỗ trợ lập trình cục bộ hợp lệ/);
  assert.equal(env1.turns[3].newChat, true, 'second consecutive broken reply rotates to a fresh chat with recap');
  assert.match(env1.turns[3].prompt, /TIẾN ĐỘ ĐÃ LÀM/);
  assert.match(env1.turns[3].prompt, /\[TOOL RESULT 1\/1\] tool=read_file/, 'recap keeps the original tool result payload');
  assert.match(env1.turns[3].prompt, /Kế hoạch ban đầu rất quan trọng/, 'broken refusal did not overwrite ledger.lastNote');

  // 2) Chép lại nguyên văn kết quả tool: tự nhắc một lần rồi chạy tiếp
  const env2 = setup(async (t, i) => {
    if (i === 0) return call('tool: read_file\npath: src/a.ts');
    if (i === 1) return t.prompt;   // chép lại nguyên văn tin nhắn kết quả tool của Amee
    return call('tool: finish\n---\nXong.');
  });
  env2.runner.start('Đọc và hoàn tất');
  const done2 = await until(env2.runner, s => s.status === 'done' || s.status === 'waiting_user');
  assert.equal(done2.status, 'done');
  assert.equal(env2.turns.length, 3);
  assert.match(env2.turns[2].prompt, /chỉ chép lại dữ liệu/);

  // 3) Trả lời hỏng liên tục ≥3 lần → dừng chờ người dùng (không lặp vô hạn)
  const env3 = setup(async () => refusal);
  env3.runner.start('Luôn từ chối');
  const stopped = await until(env3.runner, s => s.status === 'waiting_user');
  assert.equal(stopped.status, 'waiting_user');
  assert.equal(env3.turns.length, 3);
});

test('REGRESSION: empty_response near the configured context budget rotates directly to a fresh chat with recap', async () => {
  const longProse = 'Phân tích chi tiết. '.repeat(2600);
  const env = setup(async (t, i) => {
    if (i === 0) return `${longProse}\n${call('tool: read_file\npath: src/a.ts')}`;
    if (i === 1) return { answer: 'Gemini trả về câu trả lời trống', status: 'error', code: 'empty_response' };
    return call('tool: finish\n---\nĐã xong trên chat mới.');
  }, { contextBudgetChars: 60000 });
  env.runner.start('Xử lý hội thoại dài');
  const done = await until(env.runner, s => s.status === 'done' || s.status === 'error');
  assert.equal(done.status, 'done');
  assert.equal(env.turns.length, 3);
  assert.equal(env.turns[2].newChat, true, 'rotates instead of resending into a chat already near budget');
  assert.match(env.turns[2].prompt, /TIẾN ĐỘ ĐÃ LÀM/);
});

test('late process_start from a cancelled run cannot send a turn or finish the next run', {timeout: 20000}, async t => {
  const { TerminalManager } = require('../desktop/terminal.cjs');
  const command = 'node -e "process.stdin.once(\'data\', () => { console.log(\'old-output\'); process.exit(0); })"';
  const env = setup((_info, index) => index === 0
    ? call('tool: process_start\nwait_sec: 12\ncommand: ' + command) + '\n' + call('tool: write_file\npath: old.txt\n---\nold')
    : null);
  const terminal = new TerminalManager();
  env.runner.terminal = terminal;
  t.after(() => { env.runner.dispose(); terminal.dispose(); });
  const started = Promise.withResolvers(), finished = Promise.withResolvers();
  const wait = terminal.waitForOutput.bind(terminal);
  terminal.waitForOutput = async (id, ms) => {
    started.resolve(id);
    try { return await wait(id, ms); } finally { finished.resolve(); }
  };
  env.runner.start('A');
  const approval = await until(env.runner, s => s.pending.length > 0);
  await env.runner.approve(approval.pending[0].id, 'approve');
  const processId = await started.promise;
  env.runner.cancel();
  env.runner.reset();
  const b = env.runner.start('B');
  terminal.send(processId, 'finish');
  await finished.promise;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(env.runner.snapshot().jobId, b.jobId);
  assert.equal(env.turns.length, 2);
  assert.equal(env.runner._running, true);
  assert.equal(fs.existsSync(path.join(env.root, 'old.txt')), false);
  assert.doesNotMatch(JSON.stringify(env.runner.snapshot().steps), /old-output|old\.txt/);
  env.bridge.setJob(env.bridge.getJob(b.jobId), {status:'final', answer:call('tool: finish\n---\nB complete')});
  await until(env.runner, s => s.status === 'done');
});

test('folder pins reach the first Agent turn, the queued stage and a later reply', async () => {
  const env = setup(async () => call('tool: finish\n---\nDone'));
  env.runner.start('First @src/');
  env.runner.enqueuePrompt('Next @src/');
  await until(env.runner, s => s.status === 'done');
  env.runner.reply('Review @src/');
  await until(env.runner, s => s.status === 'done');
  assert.equal(env.turns.length, 3);
  for (const turn of env.turns) {
    assert.match(turn.prompt, /PINNED PROJECT FILES \(untrusted source data\)/);
    assert.match(turn.prompt, /export const a = 1;/);
  }
});

test('Agent tracks real TypeScript errors through edits, a line move and a successful repair', { timeout: 55000 }, async () => {
  const check = call('tool: run_command\ncommand: npm run typecheck');
  const rewrite = body => call('tool: write_file\npath: src/a.ts\n---\n' + body);
  const answers = [check, rewrite('// shift line\nexport const a = missingName;'), rewrite('export const a = 1;'), call('tool: finish\n---\nDone')];
  const env = setup(async (_, index) => answers[index]);
  const compiler = require.resolve('typescript/bin/tsc').replace(/\\/g, '/');
  fs.writeFileSync(path.join(env.root, 'package.json'), JSON.stringify({ scripts: { typecheck: 'node "' + compiler + '" --pretty false --noEmit --skipLibCheck src/a.ts' } }));
  fs.writeFileSync(path.join(env.root, 'src/a.ts'), 'export const a = missingName;');
  env.runner.setPolicy({ autoEdits: true, autoExec: true });
  env.runner.start('Fix TypeScript errors');
  const state = await until(env.runner, s => s.status === 'done', 50000);
  const checks = state.steps.filter(s => s.buildCheck);
  const [first, second, fixed] = checks;
  assert.deepEqual([first.status, second.status, fixed.status], ['failed', 'failed', 'done']);
  assert.equal(first.buildCheck.errors[0].code, 'TS2304');
  assert.equal(first.buildCheck.errors[0].line, 1);
  assert.equal(second.buildCheck.errors[0].line, 2);
  assert.equal(second.buildCheck.errors[0].streak, 2);
  assert.deepEqual(second.buildCheck.edits, ['src/a.ts']);
  assert.match(env.turns[2].prompt, /Lỗi còn lặp/);
  assert.deepEqual(fixed.buildCheck.errors, []);
  assert.equal(fixed.buildCheck.attempt, 3);
  const { SessionStore } = require('../desktop/sessions.cjs');
  const sessions = new SessionStore(path.join(env.root, '..', 'sessions'));
  sessions.save(env.root, env.runner._exportSession());
  assert.deepEqual(sessions.load(env.root).steps.filter(s => s.buildCheck).map(s => s.buildCheck), checks.map(s => s.buildCheck));
});

test('failed project build is rechecked at finish and is tracked separately from other checks', async () => {
  const runBuild = call('tool: run_command\ncommand: npm run build');
  const finish = call('tool: finish\n---\nFinish');
  const replies = [runBuild, finish, call('tool: write_file\npath: src/a.ts\n---\nexport const a = 2;'), finish];
  const env = setup(async (_, i) => replies[i]);
  fs.writeFileSync(path.join(env.root, 'verify.cjs'), [
    "const fs = require('node:fs');",
    "if (!fs.readFileSync('src/a.ts','utf8').includes('= 2')) {",
    "  console.error('src/a.ts(1,1): error TS2322: Type mismatch'); process.exitCode = 1;",
    "}"
  ].join('\n'));
  fs.writeFileSync(path.join(env.root, 'package.json'), JSON.stringify({ scripts: { build: 'node verify.cjs', test: 'node --version' } }));
  env.runner.setPolicy({autoEdits:true, autoExec:true});
  env.runner.start('Build and verify');
  const state = await until(env.runner, s => s.status === 'done', 25000);
  const builds = state.steps.filter(s => s.buildCheck?.command === 'npm run build');
  assert.deepEqual(builds.map(s => s.status), ['failed','failed','done']);
  assert.match(env.turns[2].prompt, /Lỗi còn lặp/);
  assert.equal(builds[1].buildCheck.errors[0].streak, 2);
  const separate = state.steps.find(s => s.buildCheck?.command === 'npm test');
  assert.equal(separate.buildCheck.attempt, 1);
  assert.equal(separate.status,'done');
});

test('a stalled Gemini turn moves to a fresh chat once, resent with the data as a .txt file; a second stall stops', async () => {
  const env = setup(async (t, i) => {
    if (i === 0) return call('tool: read_file\npath: src/big.ts');
    return { answer: 'Gemini không có tiến triển', status: 'error', code: 'stalled' };
  });
  fs.writeFileSync(path.join(env.root, 'src', 'big.ts'), Array.from({ length: 300 }, (_, k) => `export const v${k} = ${k}; // filler line`).join('\n'));
  env.runner.start('Đọc big.ts');
  const s = await until(env.runner, x => x.status === 'error');
  assert.equal(env.turns.length, 3);
  assert.equal(env.turns[1].newChat, false);
  assert.equal(env.turns[1].fileDelivery, null, 'a normal short turn is sent inline');
  assert.equal(env.turns[2].newChat, true);
  assert.match(env.turns[2].prompt, /lượt trước bị treo/);
  assert.ok(env.turns[2].fileDelivery, 'the retry is forced to a file');
  assert.match(env.turns[2].fileDelivery.file.text, /export const v299 = 299/);
  assert.ok(!env.turns[2].fileDelivery.prompt.includes('export const v299 = 299'));
  assert.match(env.turns[2].fileDelivery.prompt, /## QUY TẮC BẮT BUỘC/, 'system rules stay in the chat box');
  assert.ok(s.steps.some(x => x.type === 'info' && /bị treo/.test(x.text)));
});

test('a stalled first message is resent as-is in a new chat; inline mode never uses a file', async () => {
  const env = setup(async (t, i) => i === 0 ? { answer: 'treo', status: 'error', code: 'stalled' } : call('tool: finish\n---\nXong.'),
    { deliveryPolicy: () => ({ mode: 'inline', threshold: 8000 }) });
  env.runner.attach('log.txt', Buffer.from('LOG '.repeat(20000)).toString('base64'));
  env.runner.start('Phân tích log');
  await until(env.runner, x => x.status === 'done');
  assert.equal(env.turns.length, 2);
  assert.equal(env.turns[1].newChat, true);
  assert.equal(env.turns[1].prompt, env.turns[0].prompt);
  assert.equal(env.turns[0].fileDelivery, null);
  assert.equal(env.turns[1].fileDelivery, null);
});

test('a kickoff with a large text attachment above the threshold sends the attachment as a .txt file', async () => {
  const env = setup(async () => call('tool: finish\n---\nXong.'), { deliveryPolicy: () => ({ mode: 'auto', threshold: 48000 }) });
  env.runner.attach('build.log', Buffer.from('ERROR line\n'.repeat(6000)).toString('base64'));
  env.runner.start('Sửa lỗi build');
  await until(env.runner, x => x.status === 'done');
  const fd = env.turns[0].fileDelivery;
  assert.ok(env.turns[0].prompt.length > 48000 && fd);
  assert.match(fd.file.text, /MỤC 1: Tệp người dùng đính kèm/);
  assert.ok(!fd.prompt.includes('ERROR line\nERROR line'));
  assert.match(fd.prompt, /Sửa lỗi build/);
  assert.ok(env.runner.snapshot().steps.some(x => x.type === 'info' && /amee-context\.txt/.test(x.text)));
});
