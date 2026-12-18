'use strict';
// Chat agent của Studio: CLI giả (tiến trình thật, gọi công cụ qua MCP thật) và Gemini giả (bridge thật).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const { StudioService } = require('../desktop/studio/service.cjs');
const { StudioAgent } = require('../desktop/studio/agent.cjs');
const { mcpFor } = require('../desktop/studio/brains.cjs');
const P = require('../desktop/studio/prompts.cjs');
const I = require('../desktop/studio/images.cjs');
const { CliProfileStore } = require('../desktop/cli-profiles.cjs');
const { Bridge } = require('../desktop/bridge.cjs');

const blank = I.encodePng(I.create(8, 8, [10, 20, 30, 255]));
// Blender giả: đủ cho luồng agent; phần dựng hình thật nằm ở studio_blender/studio_service.
const worker = over => ({ version: 'giả', available: () => true, kill() {}, async request(op, d) {
  if (op === 'render') { for (const v of d.views) fs.writeFileSync(v.file, blank); return {}; }
  if (op === 'check') return { tris: 12 * d.doc.parts.length, size: [1, 1, 1], min: [0, 0, 0], max: [1, 1, 1], groups: [['x']], parts: d.doc.parts.map(p => ({ id: p.id, tris: 12, uv: true })), ...(over ? over(d.doc) : {}) };
  throw new Error(`không có ${op}`);
} });
/** CLI giả: đọc prompt, chạy các bước do `script` (mã JS) quyết định. `tool(name,args)` gọi MCP thật như Codex. */
const CLI = script => `
let prompt='';process.stdin.on('data',d=>prompt+=d);process.stdin.on('end',async()=>{
  const out=o=>process.stdout.write(JSON.stringify(o)+'\\n');
  const args=process.argv.slice(2), resumed=args.includes('resume');
  out({type:'thread.started',thread_id:'11111111-2222-3333-4444-555555555555'});out({type:'turn.started'});
  const url=(args.find(a=>a.startsWith('mcp_servers.amee_studio.url='))||'').split('=')[1]?.replace(/"/g,'');
  let n=0;
  const rpc=async(method,params)=>{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.AMEE_STUDIO_TOKEN},body:JSON.stringify({jsonrpc:'2.0',id:++n,method,params})});return r.status===200?(await r.json()).result:{status:r.status}};
  const tool=(name,a)=>rpc('tools/call',{name,arguments:a||{}});
  const say=t=>out({type:'item.completed',item:{id:'m'+(++n),type:'agent_message',text:t}});
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  try{${script}}catch(e){say('LỖI CLI GIẢ: '+e.stack)}
  out({type:'turn.completed',usage:{input_tokens:1,output_tokens:1}});
});`;
function make(t, { control,script = '', bridge = null, check = null, received = null, jobWait } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-studio-ag-')), file = path.join(dir, 'cli.js');
  fs.writeFileSync(file, CLI(script));
  for (const n of ['main', 'phu']) { fs.mkdirSync(path.join(dir, `.codex-${n}`)); fs.writeFileSync(path.join(dir, `.codex-${n}`, 'auth.json'), '{}'); }
  const events = [], calls = [];
  const svc = new StudioService({ dir: path.join(dir, 'data'), worker: worker(check), emit: (type, p) => events.push({ type, p }), writeTarget: () => { throw new Error('không được ghi vào dự án'); }, saveMs: 5, thumbMs: 1e8 });
  const profiles = new CliProfileStore(path.join(dir, 'ud', 'cli.json'), { home: dir });
  const spawnImpl = (_e, args, o) => { const child = spawn(process.execPath, [file, ...args], { ...o, env: { ...process.env, AMEE_STUDIO_TOKEN: o.env.AMEE_STUDIO_TOKEN || '' } }); const c = { args, stdin: '', cwd: o.cwd, env: o.env }; const end = child.stdin.end.bind(child.stdin); child.stdin.end = x => { c.stdin = String(x || ''); return end(x); }; calls.push(c); return child; };
  const ended = [];
  const agent = new StudioAgent({ svc, control, dir: path.join(dir, 'agent'), profiles, bridge, received, env: { PATH: '', GPS_CODEX_EXE: process.execPath }, spawnImpl, onFinished: r => ended.push(r), jobWait });
  t.after(async () => { await agent.dispose(); svc.closeAll(); for (let i = 0; i < 20; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch { await new Promise(r => setTimeout(r, 100)); } } });
  const go = async (id, o) => { agent.start(id, { brain: { kind: 'cli', profileId: 'codex:main' }, ...o }); const run = agent.runs.get(id); return run.done; };
  return { dir, svc, agent, calls, events, ended, go };
}

test('Studio retains drawing context preferences after reopening and never restores forgotten instructions',()=>{
  const {StudioCliControl}=require('../desktop/studio/cli-control.cjs');
  const saved=new Map(),opts={load:id=>saved.get(id),save:(id,v)=>saved.set(id,v)};
  const chat=[{id:'old',at:10,role:'user',text:'old text'}];
  const agent={svc:{session:()=>({chat})},brains:new Map(),running:()=>false,forget:()=>{}};
  const first=new StudioCliControl(opts);
  first.manage(agent,'a',{action:'reset'});
  first.manage(agent,'b',{action:'mode',mode:'drawing'});
  const next=new StudioCliControl(opts);
  chat.push({id:'new',at:15,role:'user',text:'new text'});
  assert.deepEqual(next.history('a',chat),chat.slice(-1));
  assert.deepEqual(next.history('a',chat.slice(-1)),chat.slice(-1));
  assert.deepEqual(next.history('b',chat),[]);
  assert.deepEqual(next.history('c',chat),chat);
});

test('Studio CLI enforces session budget, context and fixed profile at the process boundary', async t=>{
  const {StudioCliControl}=require('../desktop/studio/cli-control.cjs');
  let exhausted=false;
  const control=new StudioCliControl({isOut:()=>exhausted});
  const {svc,agent,calls,go}=make(t,{control,script:"say(resumed?'resumed':'fresh')"});
  const id=svc.create({kind:'image'}).id;
  const spec={kind:'cli',profileId:'codex:main',model:'test-model',effort:'high'};
  const manage=cmd=>control.manage(agent,id,cmd);
  assert.throws(()=>agent.start(id,{brain:{kind:'gemini'},text:'web'}),/Chưa chọn AI/);
  assert.equal(agent.tools.list({id,variants:1}).some(t=>['image_edit','image_generate'].includes(t.name)),false);
  manage({action:'limit',limit:3});
  await go(id,{brain:spec,text:'remember-sea-green'});
  await go(id,{brain:spec,text:'second'});
  assert.ok(calls[1].args.includes('resume'));
  assert.ok(calls[0].args.includes('test-model'));
  agent.brains.get(id).brain.session.state.context={used:85,window:100};
  await go(id,{brain:spec,text:'third'});
  assert.equal(calls[2].args.includes('resume'),false);
  assert.match(calls[2].stdin,/remember-sea-green/);
  assert.equal(manage().renewed,true);
  assert.equal(manage().used,3);
  await assert.rejects(agent.ask(spec,'tip'),/hết lượt/);
  assert.equal(calls.length,3);
  manage({action:'restart'});
  manage({action:'reset'});
  await go(id,{brain:spec,text:'new-art'});
  assert.doesNotMatch(calls[3].stdin,/remember-sea-green/);
  manage({action:'mode',mode:'drawing'});
  await go(id,{brain:spec,text:'solo'});
  await go(id,{brain:spec,text:'solo-again'});
  assert.doesNotMatch(calls[5].stdin,/new-art/);
  assert.equal(calls[5].args.includes('resume'),false);
  manage({action:'limit',limit:0});
  exhausted=true;
  await assert.rejects(agent.ask(spec,'tip'),/hết hạn mức/);
  assert.equal(calls.length,6);
  exhausted=false;
  assert.equal(await agent.ask(spec,'tip'),'fresh');
  assert.equal(manage().used,4);
});
const box = (id, x = {}) => ({ op: 'add_part', id, name: id, src: { kind: 'box', size: [1, 1, 1] }, ...x });
const last = svc => id => svc.session(id).chat.filter(m => m.role === 'agent').pop();

test('CLI làm việc qua MCP: lệnh vào bản nháp, giữ là một bước hoàn tác, lượt sau nối tiếp hội thoại', async t => {
  const { svc, calls, go, agent } = make(t, { script: `
    const list=await rpc('tools/list');
    const r=await tool('apply_ops',{ops:[{op:'add_part',id:resumed?'nap':'than',name:'Thân',src:{kind:'box',size:[1,1,1]}}],note:'Thêm khối'});
    const v=await tool('render_view',{});
    await tool('finish',{note:(resumed?'Đã thêm nắp. ':'Đã thêm thân. ')+list.tools.length+' '+v.content.filter(c=>c.type==='image').length+' '+!r.isError});` });
  const { id } = svc.create({ name: 'Rương' });
  const r = await go(id, { text: 'Thêm thân rương' });
  assert.equal(r.status, 'done');
  const m = last(svc)(id);
  assert.match(m.text, /^Đã thêm thân\. \d+ 1 true$/);
  assert.equal(m.status, 'done');
  assert.equal(svc.session(id).doc.parts.length, 0, 'bản chính chưa đổi');
  assert.equal(svc.session(id).draft.state, 'ready');
  const before = svc.session(id).undo.length;
  svc.keepDraft(id);
  assert.equal(svc.session(id).undo.length, before + 1);
  assert.deepEqual(svc.session(id).doc.parts.map(p => p.id), ['than']);

  await go(id, { text: 'Thêm nắp', auto: true });
  assert.deepEqual(svc.session(id).doc.parts.map(p => p.id), ['than', 'nap']);
  assert.equal(svc.session(id).draft, null);
  assert.ok(calls[1].args.includes('resume'));
  assert.match(calls[0].stdin, /Amee Studio[\s\S]*# User request\nThêm thân rương/);
  assert.ok(!calls[1].stdin.includes('# Reference'), 'hội thoại đang có thì không gửi lại hướng dẫn');
  assert.match(calls[1].stdin, /"id":"than"/);
  // CLI chạy trong thư mục riêng của Studio; mã truy cập không nằm trên dòng lệnh và bị thu hồi sau lượt.
  assert.equal(calls[0].cwd, path.join(agent.dir, id));
  assert.ok(!calls[0].args.join(' ').match(/[0-9a-f]{64}/));
  assert.equal(agent.mcp.grants.size, 0);
});

test('tài khoản Studio đang dùng được báo lúc chạy, lượt xong thì báo để đọc lại hạn mức', async t => {
  const { svc, go, agent } = make(t, { script: `await wait(300);await tool('finish',{note:'ok'});` });
  const ends = [], { id } = svc.create({});
  agent.onCliEnd = ev => ends.push(ev);
  const work = go(id, { text: 'Hỏi thử' });
  for (let i = 0; i < 100 && !agent.busyProfiles().length; i++) await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(agent.busyProfiles(), ['codex:main']);
  await work;
  assert.deepEqual(agent.busyProfiles(), []);
  assert.deepEqual(ends.map(e => [e.profileId, e.status, e.usage.output_tokens]), [['codex:main', 'done', 1]]);
});

test('agent không vượt phạm vi, không sửa bộ phận đã khoá; chỉ hỏi thì không có bản nháp', async t => {
  const { svc, go } = make(t, { script: `
    if(prompt.includes('Câu hỏi')){await tool('finish',{note:'Có hai bộ phận.'});return;}
    const a=await tool('apply_ops',{ops:[{op:'set_part',part:'b',t:[5,0,0]}]});
    const b=await tool('apply_ops',{ops:[{op:'set_part',part:'khoa',t:[5,0,0]}]});
    const c=await tool('apply_ops',{ops:[{op:'set_part',part:'a',t:[2,0,0]}]});
    const d=await tool('write_file',{path:'x'});
    await tool('finish',{note:[a,b,c,d].map(x=>x.isError?'chặn':'được').join(' ')});` });
  const { id } = svc.create({});
  svc.apply(id, [box('a'), box('b'), box('khoa')]);
  svc.apply(id, [{ op: 'lock_part', part: 'khoa', locked: true }]);
  await go(id, { text: 'Dời a', scope: { parts: ['a', 'khoa', 'khong-co'] }, auto: true });
  assert.equal(last(svc)(id).text, 'chặn chặn được chặn');
  assert.deepEqual(svc.session(id).doc.parts.map(p => p.t[0]), [2, 0, 0]);
  const undo = svc.session(id).undo.length;
  const r = await go(id, { text: 'Câu hỏi: có mấy bộ phận?' });
  assert.equal(r.changed, false);
  assert.equal(svc.session(id).draft, null);
  assert.equal(svc.session(id).undo.length, undo);
});

test('bấm Dừng giữa chừng: giữ phần đã làm trong bản nháp, hàng đợi không tự chạy, lệnh sau đó bị từ chối', async t => {
  const { svc, agent, ended } = make(t, { script: `await tool('apply_ops',{ops:[{op:'add_part',id:'than',src:{kind:'box'}}]});say('đang làm');await wait(60000);` });
  const { id } = svc.create({});
  agent.start(id, { text: 'Làm thân', brain: { kind: 'cli', profileId: 'codex:main' } });
  const run = agent.runs.get(id);
  agent.start(id, { text: 'Rồi làm nắp', brain: { kind: 'cli', profileId: 'codex:main' } });
  while (!svc.session(id).draft.doc.parts.length) await new Promise(r => setTimeout(r, 20));
  assert.equal(svc.session(id).chat.find(m => m.text === 'Rồi làm nắp').status, 'queued');
  agent.stop(id);
  const r = await run.done;
  assert.equal(r.status, 'stopped');
  assert.equal(agent.running(id), false);
  assert.equal(svc.session(id).draft.state, 'ready');
  assert.deepEqual(svc.session(id).draft.doc.parts.map(p => p.id), ['than']);
  assert.equal(svc.session(id).chat.find(m => m.text === 'Rồi làm nắp').status, 'dropped');
  assert.equal(ended.length, 0);
  assert.match((await agent.tools.call('apply_ops', { ops: [box('x')] }, run)).text, /stopped/);
});

test('làm mới: chấm bằng phiên AI riêng, đưa lỗi lại cho người làm, dừng khi đạt', async t => {
  const { svc, calls, go } = make(t, { script: `
    if(prompt.startsWith('You are a strict')){
      const fs=require('fs'),d=process.cwd(),f=d+'/lan.txt';let k=0;try{k=+fs.readFileSync(f,'utf8')}catch{}fs.writeFileSync(f,String(k+1));
      say(k?'\`\`\`json\\n{"score":8.5,"pass":true,"issues":[]}\\n\`\`\`':'{"score":5,"pass":false,"issues":[{"piece":"than","severity":"major","problem":"Thân đặc ruột","fix":"hollow"}]}');return;}
    const ids=[...prompt.matchAll(/Thân đặc ruột/g)].length;
    await tool('apply_ops',{ops:[ids?{op:'add_mod',part:'than',mod:{type:'hollow'}}:{op:'add_part',id:'than',src:{kind:'box'}}]});
    await tool('render_view',{});await tool('finish',{note:ids?'Đã khoét rỗng.':'Xong.'});` });
  const { id } = svc.create({ name: 'Rương' });
  const r = await go(id, { text: 'Rương gỗ rỗng', mode: 'build', auto: true });
  assert.equal(r.score, 8.5); assert.equal(r.pass, true);
  const doc = svc.session(id).doc, m = last(svc)(id);
  assert.equal(doc.parts[0].mods[0].type, 'hollow');
  assert.equal(doc.brief, 'Rương gỗ rỗng');
  assert.equal(m.rounds, 2);
  const judges = calls.filter(c => c.stdin.startsWith('You are a strict'));
  assert.equal(judges.length, 2);
  for (const j of judges) { assert.ok(!j.args.includes('resume')); assert.ok(!j.args.join(' ').includes('amee_studio'), 'người chấm không có công cụ sửa'); assert.ok(j.args.filter(a => a === '-i').length === 2); }
});

test('lượt chấm sau bị lỗi không được thay bản đã có điểm thật bằng bản chưa được chấm', async t => {
  const {svc,agent,go}=make(t,{script:`
    const k=(prompt.match(/"id":"pham-\\d"/g)||[]).length+1;
    await tool('apply_ops',{ops:[{op:'add_part',id:'pham-'+k,src:{kind:'box'}}]});
    await tool('finish',{note:'Xong.'});`});
  agent._judge=async (_run,_doc,_issues,round)=>{
    if (round===1) return {score:6,pass:false,issues:[{piece:'',severity:'major',problem:'Cần sửa',fix:''}]};
    throw new Error('Mất kết quả chấm');
  };
  const {id}=svc.create({});
  const r=await go(id,{text:'Dựng hộp',mode:'build'});
  assert.equal(last(svc)(id).judgeError,'Mất kết quả chấm');
  assert.equal(r.score,6);
  assert.equal(r.pass,false);
  assert.deepEqual(svc.session(id).draft.doc.parts.map(p=>p.id),['pham-1']);
});

test('không khá hơn sau hai vòng: dừng, giữ bản tốt nhất và nói rõ điều chưa đạt', async t => {
  const { svc, calls, go } = make(t, { script: `
    const fs=require('fs'),f=require('os').tmpdir()+'/x';
    if(prompt.startsWith('You are a strict')){const n=+((/pham-(\\d)/g.exec(prompt.split('Pieces')[1].split('pham-').length>0?'pham-'+(prompt.match(/pham-\\d \\(/g)||[]).length:'')||[])[1]||0);
      say(JSON.stringify({score:n===1?6:4,pass:false,issues:[{piece:'',severity:'major',problem:'Xấu vòng '+n,fix:''}]}));return;}
    const k=(prompt.match(/"id":"pham-\\d"/g)||[]).length+1;
    await tool('apply_ops',{ops:[{op:'add_part',id:'pham-'+k,src:{kind:'box'}}]});await tool('render_view',{});await tool('finish',{note:'Xong.'});` });
  const { id } = svc.create({});
  const r = await go(id, { text: 'Làm đi', mode: 'build' });
  assert.equal(r.pass, false);
  assert.equal(r.status, 'done', r.error);
  assert.equal(r.score, 6, JSON.stringify({judgeError:last(svc)(id).judgeError, left:r.left, turns:calls.length}));
  assert.deepEqual(r.left, ['Xấu vòng 1']);
  assert.deepEqual(svc.session(id).draft.doc.parts.map(p => p.id), ['pham-1'], 'giữ bản điểm cao nhất');
  assert.equal(calls.filter(c => c.stdin.startsWith('You are a strict')).length, 3);
});

test('nhiều phương án: mỗi phương án dựng từ bản gốc, chọn một rồi giữ', async t => {
  const { svc, go } = make(t, { script: `for(const n of ['Đỏ','Xanh','Vàng']){await tool('apply_ops',{ops:[{op:'add_part',id:'m-'+n.length+n.charCodeAt(0),src:{kind:'box'}}]});await tool('save_variant',{name:n});}await tool('finish',{note:'Ba phương án.'});` });
  const { id } = svc.create({});
  await go(id, { text: 'Cho 3 phương án', variants: 3, auto: true });
  const d = svc.session(id).draft;
  assert.deepEqual(d.variants.map(v => v.name), ['Đỏ', 'Xanh', 'Vàng']);
  assert.ok(d.variants.every(v => v.doc.parts.length === 1));
  svc.pickVariant(id, 2);
  svc.keepDraft(id);
  assert.equal(svc.session(id).doc.parts.length, 1);
});

test('Studio stops at the chosen profile when its provider reports a quota error', async t => {
  const { svc, calls, go } = make(t, { script: `
    if(resumed){out({type:'turn.failed',error:{message:'You have hit your usage limit.'}});process.exit(1);}
    await tool('apply_ops',{ops:[{op:'add_part',id:'p'+(prompt.includes('lượt hai')?2:1),src:{kind:'box'}}]});await tool('finish',{note:'Xong.'});` });
  const { id } = svc.create({});
  await go(id, { text: 'lượt một', auto: true });
  const r = await go(id, { text: 'lượt hai', auto: true });
  assert.equal(r.status, 'error');
  assert.match(r.error,/usage limit|hạn mức/i);
  assert.deepEqual(svc.session(id).doc.parts.map(p => p.id), ['p1']);
  assert.equal(calls.length, 2);
});

const TICK = '`'.repeat(3), gem = (tool, body) => `${TICK}gps-tool\ntool: ${tool}\n---\n${JSON.stringify(body)}\n${TICK}`;
function gemini(script) {
  const bridge = new Bridge(), jobs = [];
  bridge.isConnected = () => true;
  bridge.on('job', pub => {
    if (pub.status !== 'queued') return;
    const job = bridge.getJob(pub.id);
    jobs.push(job);
    const i = jobs.length - 1;
    setImmediate(() => { const a = script(job, i); if (a) bridge.setJob(job, { status: 'final', conversationUrl: 'https://gemini.google.com/app/abc', ...(typeof a === 'string' ? { answer: a } : a) }); });
  });
  return { bridge, jobs };
}
const G = { brain: { kind: 'gemini' } };

test('creative prompts attach the approved design and edit only the displayed frame', async t => {
  const {bridge,jobs}=gemini((_job,i)=>i===0 ?
    gem('apply_ops',{ops:[{op:'clear'}]}) : gem('finish',{note:'Edited.'}));
  const {svc,go,agent}=make(t,{bridge});
  const {id}=svc.create({kind:'image',type:'sprite',style:'cartoon',w:24,h:24});
  const doc=svc.apply(id,[{op:'flood',color:'#405566',x:1,y:1},{op:'capture_design',traits:'Blue jacket'},
    {op:'add_frame',id:'pose2',copy:'f1'}]).doc;
  const r=await go(id,{text:'Clear here',mode:'edit',scope:{frame:'pose2',layers:['lop-1'],region:{x:1,y:1,w:4,h:5}},...G});
  assert.equal(r.status,'done');
  assert.match(jobs[0].prompt,/Blue jacket/);
  assert.match(jobs[0].prompt,/ONLY pixels in frame pose2/);
  assert.ok(jobs[0].attachments.length>=2);
  const draft=svc.docOf(id,'draft');
  assert.deepEqual(draft.frames[0],doc.frames[0]);
  assert.notDeepEqual(draft.frames[1],doc.frames[1]);
  assert.deepEqual(draft.design,doc.design);
  assert.deepEqual(svc.docOf(id,'doc'),doc);
  assert.throws(()=>agent._scope(doc,{frame:'missing'}),/phạm vi/);
});

test('Gemini Web: gọi công cụ bằng khối văn bản, JSON hỏng thì được báo lại, ảnh xem trước đi kèm tin sau', async t => {
  const { bridge, jobs } = gemini((job, i) => [
    'Tôi bắt đầu.\n' + gem('apply_ops', { ops: [box('than')], note: 'Thân' }) + '\n' + gem('render_view', {}),
    `${TICK}gps-tool\ntool: apply_ops\n---\n{"ops": [\n${TICK}`,
    gem('finish', { note: 'Xong rồi.' })][i]);
  const { svc, go } = make(t, { bridge });
  const { id } = svc.create({});
  await go(id, { text: 'Thêm thân', ...G });
  assert.equal(last(svc)(id).text, 'Xong rồi.');
  assert.equal(svc.session(id).draft.doc.parts[0].id, 'than');
  assert.equal(jobs.length, 3);
  assert.ok(jobs[0].newChat && jobs[0].prompt.includes('# Studio tools'));
  assert.equal(jobs[1].attachments.length, 1);
  assert.equal(jobs[1].expectConversation, 'https://gemini.google.com/app/abc');
  assert.match(jobs[2].prompt, /JSON is not valid/);
});

test('Gemini Web lạc cuộc trò chuyện: mở cuộc mới kèm đủ ngữ cảnh; chưa kết nối thì báo rõ', async t => {
  const { bridge, jobs } = gemini((job, i) => i === 0 ? gem('apply_ops', { ops: [box('than')] }) : i === 1 ? { status: 'error', code: 'conversation_mismatch', answer: 'lệch' } : gem('finish', { note: 'Ổn.' }));
  const { svc, go } = make(t, { bridge });
  const { id } = svc.create({});
  assert.equal((await go(id, { text: 'Thêm thân', ...G })).status, 'done');
  assert.ok(jobs[2].newChat && jobs[2].prompt.includes('# Reference') && jobs[2].prompt.includes('"id":"than"'));
  bridge.isConnected = () => false;
  const r = await go(id, { text: 'Tiếp', ...G });
  assert.equal(r.status, 'error');
  assert.match(last(svc)(id).error, /chưa kết nối/);
});

test('vẽ lại một vùng ảnh: ngoài vùng giữ nguyên từng điểm, việc chậm trả mã để chờ', async t => {
  const red = I.encodePng(I.create(512, 512, [255, 0, 0, 255])), files = { 1: red };
  let draw = 0;
  const { bridge } = gemini(job => { if (job.tool !== 'image') return null; draw++; setTimeout(() => bridge.setJob(job, { status: 'final', answer: '', files: [{ id: '1', kind: 'image', mime: 'image/png' }] }), 60); return null; });
  const { svc, agent } = make(t, { bridge, received: { read: i => ({ data: files[i] }) }, jobWait: 10 });
  const { id } = svc.create({ kind: 'image', type: 'illustration', style: 'painted', w: 64, h: 64, pixel: false });
  svc.apply(id, [{ op: 'draw', shapes: [{ shape: 'rect', x: 0, y: 0, w: 64, h: 64, fill: '#2040c0' }] }]);
  const before = agent.tools._flat(svc.session(id).doc), region = { x: 10, y: 12, w: 20, h: 16 };
  svc.beginDraft(id, { scope: { region } });
  const run = { id, variants: 1, mode: 'edit', signal: new AbortController().signal };
  let r = await agent.tools.call('image_edit', { prompt: 'make it red', region: { x: 0, y: 0, w: 64, h: 64 } }, run), n = 0;
  assert.match(r.text, /job_wait/);
  const job = /job "(\w+)"/.exec(r.text)[1];
  while (/Still drawing/.test(r.text) && n++ < 100) r = await agent.tools.call('job_wait', { job }, run);
  assert.ok(!r.isError, r.text);
  assert.equal(draw, 1);
  const c = I.compare(before, agent.tools._flat(svc.session(id).draft.doc));
  assert.deepEqual(c.box, region, 'phạm vi người dùng chọn thắng vùng AI xin');
  svc.finishDraft(id);
});

test('đổi dự án khi agent đang chạy: dừng ngay, không ghi vào dự án mới; công cụ cho từng loại asset', async t => {
  const { svc, agent, events } = make(t, { script: `await tool('apply_ops',{ops:[{op:'add_part',id:'than',src:{kind:'box'}}]});await wait(60000);` });
  const { id } = svc.create({});
  agent.start(id, { text: 'Làm thân', brain: { kind: 'cli', profileId: 'codex:main' } });
  const run = agent.runs.get(id);
  while (!svc.session(id).draft.doc.parts.length) await new Promise(r => setTimeout(r, 20));
  agent.closeAll(); svc.closeAll();
  assert.equal(await run.done, null);
  assert.equal(events.filter(e => e.type === 'error').length, 0);
  const s = svc.session(id);
  assert.equal(s.draft.state, 'ready');
  assert.equal(s.chat.at(-1).status, 'stopped');
  const names = (i, more) => agent.tools.list({ id: i, variants: 1, ...more }).map(x => x.name), img = svc.create({ kind: 'image' }).id;
  assert.ok(names(id).includes('mesh_create') && !names(id).includes('image_generate') && !names(id).includes('save_variant'));
  assert.ok(!names(img).includes('mesh_create') && names(img, { variants: 2 }).includes('save_variant'));
});

test('getExtras: mỗi lượt một mã; cờ chỉ vào Codex, biến môi trường vào OpenCode, agy đọc tệp cấu hình rồi xoá', async () => {
  const { CliSession } = require('../desktop/cli-runner.cjs'), { EventEmitter } = require('node:events');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-studio-ex-'));
  try {
    for (const kind of ['codex', 'opencode', 'agy']) {
      const asked = [], calls = [];
      const profiles = new CliProfileStore(path.join(dir, `${kind}.json`), { home: dir }), p = profiles.add(kind, 'thu'), profile = p.id ? p : profiles.list().find(x => x.kind === kind);
      const spawnImpl = (_e, args, o) => { const c = new EventEmitter(); calls.push({ args, env: o.env }); Object.assign(c, { pid: 0, kill() {}, stdin: { on() {}, end() {}, write() {} }, stdout: new EventEmitter(), stderr: new EventEmitter() }); for (const s of [c.stdout, c.stderr]) Object.assign(s, { setEncoding() {}, resume() {}, destroy() {} }); setImmediate(() => { c.emit('exit', 1); c.emit('close', 1); }); return c; };
      const s = new CliSession({ id: 'x', profiles, getRoot: () => dir, attachDir: path.join(dir, 'tep'), spawnImpl, env: { PATH: '', GPS_CODEX_EXE: process.execPath, GPS_OPENCODE_EXE: process.execPath, GPS_AGY_EXE: process.execPath },
        getExtras: x => { asked.push(x.kind); return { codexFlags: ['-c', 'x.url="u"'], env: { AMEE_STUDIO_TOKEN: `ma-${asked.length}` } }; } });
      for (let i = 1; i <= 2; i++) { const end = new Promise(r => s.once('finished', r)); s.send('chào', { profileId: profile.id, autoFailover: false }); await end; assert.equal(calls[i - 1].env.AMEE_STUDIO_TOKEN, `ma-${i}`); }
      assert.deepEqual(asked, [kind, kind]);
      assert.equal(calls[0].args.includes('x.url="u"'), kind === 'codex');
      s.removeAllListeners();
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('lưới tự dựng được kiểm tra; kết quả chấm chỉ nhận JSON đúng dạng; cấu hình MCP từng CLI', t => {
  const { svc, agent } = make(t), { id } = svc.create({});
  const run = { id, variants: 1 }, tools = agent.tools;
  assert.throws(() => tools.mesh_create({ verts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 9]] }));
  assert.throws(() => tools.mesh_create({ verts: [[0, 0, NaN], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] }));
  const { blob } = JSON.parse(tools.mesh_create({ verts: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] }, run).text);
  svc.apply(id, [{ op: 'add_part', id: 'm', src: { kind: 'mesh', blob } }]);
  assert.equal(P.parseVerdict('đẹp lắm'), null);
  assert.equal(P.parseVerdict('{"score":9,"pass":true,"issues":[{"severity":"major","problem":"thủng"}]}').pass, false);
  assert.equal(P.parseVerdict('Đây: {"a":1} {"score": 12, "pass": true}').score, 10);
  assert.equal(JSON.parse(mcpFor('opencode', 'http://127.0.0.1:1/mcp', 'tok').env.OPENCODE_CONFIG_CONTENT).mcp.amee_studio.headers.Authorization, 'Bearer tok');
  assert.ok(!mcpFor('codex', 'u', 'tok').codexFlags.join(' ').includes('tok"'));
});
