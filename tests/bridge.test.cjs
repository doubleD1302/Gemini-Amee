'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {Bridge, loadOrCreateState} = require('../desktop/bridge.cjs');

async function harness(opts){
  const bridge=new Bridge(opts);await bridge.start();
  const {url,token}=bridge.info();
  async function call(route,method='GET',body,auth=true,headers={}){
    const response=await fetch(url+route,{method,headers:{...(auth?{Authorization:`Bearer ${token}`}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
    return {status:response.status,data:await response.json()};
  }
  return {bridge,call};
}

test('local HTTP bridge authenticates and relays exactly one job and final reply',async()=>{
  const {bridge,call}=await harness();
  try{
    const unauthorized=await call('/v1/next','GET',undefined,false);
    assert.equal(unauthorized.status,401);
    const job=bridge.enqueue('Explain login','Full project prompt',['src/app.ts']);
    const first=await call('/v1/next');
    assert.equal(first.data.job.id,job.id);
    assert.equal(first.data.job.prompt,'Full project prompt');
    const second=await call('/v1/next');assert.equal(second.data.job,null);
    const bad=await call('/v1/result','POST',{id:job.id,status:'bad',text:'abc'});assert.equal(bad.status,400);
    const sent=await call('/v1/result','POST',{id:job.id,status:'sent',text:'working'});assert.equal(sent.status,200);
    const completed=await call('/v1/result','POST',{id:job.id,status:'final',text:'Your answer'});assert.equal(completed.status,200);
    assert.equal(bridge.getJob(job.id).answer,'Your answer');
    const duplicate=await call('/v1/result','POST',{id:job.id,status:'error',text:'late'});assert.equal(duplicate.data.duplicate,true);
    assert.equal(bridge.getJob(job.id).status,'final');
  }finally{await bridge.stop();}
});

test('HTTP relay and manual paste never finalize a clipped answer',async()=>{
  const {bridge,call}=await harness({port:0});
  try{
    for(const manual of [true,false]){
      for(const length of [200000,200001]){
        const job=bridge.enqueue('q','p',[]);
        const text='ế'.repeat(length);
        if(manual && length>200000)assert.throws(()=>bridge.completeManually(job.id,text),/200.000/);
        else if(manual)bridge.completeManually(job.id,text);
        else assert.equal((await call('/v1/result','POST',{id:job.id,status:'final',text})).status,200);
        const result=bridge.getJob(job.id);
        assert.equal(result.status,length===200000?'final':'error');
        if(length===200000)assert.equal(result.answer,text);
        else assert.equal(result.code,'response_too_long');
      }
    }
    const boundary='x'.repeat(180000);
    for(const originalLength of [undefined,180004,180000]){
      const job=bridge.enqueue('q','p',[]);
      await call('/v1/result','POST',{id:job.id,status:'final',text:boundary,originalLength},true,{'X-GPS-Extension-Version':originalLength===undefined?'0.13.0':'0.13.1'});
      assert.equal(bridge.getJob(job.id).status,originalLength===boundary.length?'final':'error');
    }
  }finally{await bridge.stop();}
});

test('token + port persist across restarts so the extension does not need re-pairing',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gps-state-'));
  try{
    const file=path.join(dir,'sub','bridge-state.json');
    const a=loadOrCreateState(file),b=loadOrCreateState(file);
    assert.equal(a.token,b.token);assert.equal(a.port,b.port);
    assert.match(a.token,/^[0-9a-f]{64}$/);
    fs.writeFileSync(file,'{broken');
    const c=loadOrCreateState(file);assert.match(c.token,/^[0-9a-f]{64}$/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('falls back to a random port when the fixed port is busy',async()=>{
  const first=new Bridge({port:0});await first.start();
  const busy=first.port;
  const second=new Bridge({port:busy});
  try{
    await second.start();
    assert.notEqual(second.port,busy);assert.equal(second.portFallback,true);
  }finally{await second.stop();await first.stop();}
});

test('newChat/expectConversation are delivered; conversationUrl and error code are stored',async()=>{
  const {bridge,call}=await harness();
  try{
    const j=bridge.enqueue('q','p',[],{newChat:true,expectConversation:'https://gemini.google.com/app/abc123'});
    const n=await call('/v1/next');
    assert.equal(n.data.job.newChat,true);
    assert.equal(n.data.job.expectConversation,'https://gemini.google.com/app/abc123');
    await call('/v1/result','POST',{id:j.id,status:'streaming',text:'hi',conversationUrl:'https://gemini.google.com/app/xyz789'});
    assert.equal(bridge.getJob(j.id).conversationUrl,'https://gemini.google.com/app/xyz789');
    await call('/v1/result','POST',{id:j.id,status:'streaming',text:'hi2',conversationUrl:'https://evil.example/app/1'});
    assert.equal(bridge.getJob(j.id).conversationUrl,'https://gemini.google.com/app/xyz789','foreign URLs must be ignored');
    await call('/v1/result','POST',{id:j.id,status:'error',text:'mismatch',code:'conversation_mismatch'});
    assert.equal(bridge.getJob(j.id).code,'conversation_mismatch');
  }finally{await bridge.stop();}
});

test('restart retains the working fallback port and token even after the configured port becomes free', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'amee-pair-port-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const file = path.join(dir,'bridge-state.json');
  const state = loadOrCreateState(file);
  const busy = new Bridge({port:0});
  await busy.start();
  state.port = busy.port;
  const original = new Bridge({port:state.port,token:state.token});
  let restarted;
  try {
    await original.start();
    require('../desktop/bridge.cjs').saveState(file,{...state,fallbackPort:original.port});
    await original.stop();
    await busy.stop();
    restarted = new Bridge(loadOrCreateState(file));
    await restarted.start();
    assert.equal(restarted.port, original.port);
    const health = await fetch(restarted.info().url + '/v1/health', {headers:{Authorization:'Bearer '+state.token}});
    assert.equal(health.status,200);
    assert.equal((await health.json()).tabConnected,false);
  } finally { await restarted?.stop(); await original.stop(); await busy.stop(); }
});

test('cancel tells the extension to stop and blocks later results',async()=>{
  const {bridge,call}=await harness();
  try{
    const j=bridge.enqueue('q','p',[]);await call('/v1/next');
    assert.equal(bridge.cancel(j.id),true);
    const r=await call('/v1/result','POST',{id:j.id,status:'streaming',text:'x'});
    assert.equal(r.data.cancelled,true);
    assert.equal(bridge.getJob(j.id).status,'cancelled');
    assert.equal(bridge.cancel(j.id),false);
  }finally{await bridge.stop();}
});

test('watchdog re-queues a dispatched job once, then errors; stuck waits time out instead of hanging forever',async()=>{
  const bridge=new Bridge({dispatchTimeoutMs:100,waitTimeoutMs:100,streamIdleTimeoutMs:100,maxAttempts:2});
  const events=[];bridge.on('job',j=>events.push(j.status));
  const j=bridge.enqueue('q','p',[]);
  const job=bridge.getJob(j.id);
  // lần 1: được nhận rồi im lặng
  job.attempts++;job.dispatchedAt=Date.now()-1000;bridge.setJob(job,{status:'dispatched'});
  bridge.sweep();assert.equal(job.status,'queued');
  // lần 2: vẫn im lặng -> lỗi
  job.attempts++;job.dispatchedAt=Date.now()-1000;bridge.setJob(job,{status:'dispatched'});
  bridge.sweep();assert.equal(job.status,'error');assert.equal(job.code,'timeout');
  // đã gửi nhưng Gemini không trả lời
  const k=bridge.getJob(bridge.enqueue('q','p',[]).id);bridge.setJob(k,{status:'sent'});k.updatedAt=Date.now()-1000;
  bridge.sweep();assert.equal(k.status,'error');
  // stream đứng giữa chừng: giữ lại phần đã có
  const s=bridge.getJob(bridge.enqueue('q','p',[]).id);bridge.setJob(s,{status:'streaming',answer:'partial'});s.updatedAt=Date.now()-1000;
  bridge.sweep();assert.equal(s.status,'error');assert.equal(s.answer,'partial');
  // job đã xong không bị đụng tới
  const f=bridge.getJob(bridge.enqueue('q','p',[]).id);bridge.setJob(f,{status:'final',answer:'ok'});f.updatedAt=Date.now()-99999;
  bridge.sweep();assert.equal(f.status,'final');
});

test('by default waiting for an answer has no time limit (user decision 2026-12-10); dispatch hand-off still recovers',()=>{
  const bridge=new Bridge();
  const day=24*3600e3;
  const k=bridge.getJob(bridge.enqueue('q','p',[]).id);bridge.setJob(k,{status:'sent'});k.updatedAt=Date.now()-day;
  const s=bridge.getJob(bridge.enqueue('q','p',[]).id);bridge.setJob(s,{status:'streaming',answer:'đang viết'});s.updatedAt=Date.now()-day;
  bridge.sweep();
  assert.equal(k.status,'sent','Gemini thinking for a day is still waited for');
  assert.equal(s.status,'streaming');
  const d=bridge.getJob(bridge.enqueue('q','p',[]).id);d.attempts++;d.dispatchedAt=Date.now()-day;bridge.setJob(d,{status:'dispatched'});
  bridge.sweep();
  assert.equal(d.status,'queued','a tab that took the job but never answered is still re-queued');
});

test('extension waits without a time limit: no silent give-up, no automatic stall stop',()=>{
  const src=fs.readFileSync(path.join(__dirname,'..','extension','content.js'),'utf8');
  assert.match(src,/giveUpNoText: Infinity/);
  assert.match(src,/stallNoProgress: Infinity/);
});

test('requeue and manual completion go through the same job events',()=>{
  const bridge=new Bridge();const seen=[];bridge.on('job',j=>seen.push(j.status));
  const j=bridge.enqueue('q','old',[]);
  assert.equal(bridge.requeue(j.id,{prompt:'new',newChat:true}),true);
  assert.equal(bridge.getPrompt(j.id),'new');assert.equal(bridge.getJob(j.id).newChat,true);
  assert.equal(bridge.completeManually(j.id,'pasted answer'),true);
  assert.equal(bridge.getJob(j.id).status,'final');
  assert.equal(bridge.completeManually(j.id,'again'),false);
  assert.deepEqual(seen.slice(-1),['final']);
  assert.throws(()=>bridge.completeManually('nope','x'),/not found/);
});

test('a .txt delivery plan reaches the extension, never the job events, and the reported delivery is cleaned',async()=>{
  const {bridge,call}=await harness();
  const events=[];bridge.on('job',j=>events.push(j));
  try{
    const fileText='SECRET-PROJECT-DATA '.repeat(500);
    const job=bridge.enqueue('q','FULL PROMPT',[],{fileDelivery:{prompt:'short prompt',file:{name:'../evil.exe',text:fileText}}});
    assert.ok(events.every(e=>e.fileDelivery===undefined&&!JSON.stringify(e).includes('SECRET-PROJECT-DATA')));
    assert.equal(events.at(-1).deliveryPlanned,'file');assert.equal(events.at(-1).fileChars,fileText.length);
    const next=await call('/v1/next');
    assert.equal(next.data.job.prompt,'FULL PROMPT');   // extension cũ vẫn gửi đủ
    assert.deepEqual(next.data.job.fileDelivery,{prompt:'short prompt',file:{name:'amee-context.txt',text:fileText}});
    const lease=next.data.job.lease;
    await call('/v1/result','POST',{id:job.id,lease,status:'claim',text:''});
    await call('/v1/result','POST',{id:job.id,lease,status:'sent',text:'',delivery:'<b>'});
    assert.equal(bridge.getJob(job.id).delivery,'');
    await call('/v1/result','POST',{id:job.id,lease,status:'final',text:'ok',delivery:'inline_fallback'});
    assert.equal(bridge.getJob(job.id).delivery,'inline_fallback');
    // Không có kế hoạch hợp lệ ⇒ không có trường fileDelivery; requeue thay kế hoạch và xoá cách gửi cũ.
    const plain=bridge.enqueue('q','p',[],{fileDelivery:{prompt:'',file:{text:'x'}}});
    assert.equal(bridge.getJob(plain.id).fileDelivery,null);
    assert.equal('fileDelivery' in (await call('/v1/next')).data.job,false);
    bridge.requeue(plain.id,{prompt:'p2',newChat:true,fileDelivery:{prompt:'s',file:{text:'data'}}});
    assert.equal(bridge.getJob(plain.id).fileDelivery.file.text,'data');
    bridge.requeue(plain.id,{prompt:'p3',newChat:true});
    assert.equal(bridge.getJob(plain.id).fileDelivery,null);
    bridge.cancel(plain.id);
    // Lượt treo: extension báo lỗi 'stalled' qua luồng error sẵn có.
    const s=bridge.enqueue('q','p',[]);const n=await call('/v1/next');
    await call('/v1/result','POST',{id:s.id,lease:n.data.job.lease,status:'claim',text:''});
    await call('/v1/result','POST',{id:s.id,lease:n.data.job.lease,status:'error',text:'treo',code:'stalled'});
    assert.equal(bridge.getJob(s.id).status,'error');assert.equal(bridge.getJob(s.id).code,'stalled');
  }finally{await bridge.stop();}
});

test('browser file writes are only PROPOSALS delegated to Studio, never written directly',async()=>{
  const {bridge,call}=await harness();
  try{
    const none=await call('/v1/write-file','POST',{path:'a.ts',content:'x'});assert.equal(none.status,503);
    let received=null;
    bridge.onProposeWrite=async(p,c)=>{received={p,c};return {id:'act_1'};};
    const ok=await call('/v1/write-file','POST',{path:'src/a.ts',content:'hello'});
    assert.equal(ok.status,200);assert.equal(ok.data.pending,true);
    assert.deepEqual(received,{p:'src/a.ts',c:'hello'});
    bridge.onProposeWrite=async()=>{throw new Error('Path outside project');};
    const bad=await call('/v1/write-file','POST',{path:'../x',content:'y'});assert.equal(bad.status,400);
    assert.match(bad.data.error,/outside project/);
  }finally{await bridge.stop();}
});

test('long-poll /v1/next?wait returns a job as soon as it is enqueued, without waiting for the poll cycle',async()=>{
  const {bridge,call}=await harness();
  try{
    const started=Date.now();
    const pending=call('/v1/next?wait=5000');
    await new Promise(r=>setTimeout(r,150));
    assert.equal(bridge.isConnected(),true,'an open long-poll counts as connected');
    bridge.enqueue('q','prompt-lp',[]);
    const res=await pending;
    assert.equal(res.status,200);
    assert.equal(res.data.job.prompt,'prompt-lp');
    assert.ok(Date.now()-started<2000,'job delivered immediately, not after the wait timeout');
    assert.equal(bridge.jobs[0].status,'dispatched');
    assert.equal(bridge.waiters.size,0);
  }finally{await bridge.stop();}
});

test('long-poll times out with job:null, is capped by maxLongPollMs, and an old extension (no wait) still gets an immediate answer',async()=>{
  const {bridge,call}=await harness({maxLongPollMs:300});
  try{
    const t0=Date.now();
    const res=await call('/v1/next?wait=999999');
    assert.equal(res.data.job,null);
    const took=Date.now()-t0;
    assert.ok(took>=250&&took<3000,`capped wait (${took}ms)`);
    const t1=Date.now();
    const old=await call('/v1/next');
    assert.equal(old.data.job,null);
    assert.ok(Date.now()-t1<250,'no wait parameter means no long-poll');
  }finally{await bridge.stop();}
});

test('long-poll wakes for model actions and a requeued job; a disconnected waiter never swallows a job',async()=>{
  const {bridge,call}=await harness();
  try{
    bridge.lastSeen=Date.now();
    const p1=call('/v1/next?wait=5000');
    await new Promise(r=>setTimeout(r,100));
    bridge.requestModelScan();
    const r1=await p1;
    assert.equal(r1.data.job,null);
    assert.equal(r1.data.modelAction.type,'scan');

    // Client hủy long-poll: waiter phải bị gỡ, job sau đó vẫn còn trong hàng đợi.
    const ctrl=new AbortController();
    const {url,token}=bridge.info();
    const aborted=fetch(url+'/v1/next?wait=5000',{headers:{Authorization:`Bearer ${token}`},signal:ctrl.signal}).catch(()=>null);
    await new Promise(r=>setTimeout(r,100));
    assert.equal(bridge.waiters.size,1);
    ctrl.abort();await aborted;
    await new Promise(r=>setTimeout(r,100));
    assert.equal(bridge.waiters.size,0,'waiter removed on disconnect');
    const j=bridge.enqueue('q','after-abort',[]);
    assert.equal(bridge.getJob(j.id).status,'queued');

    // Job bị xếp lại (navigating) đánh thức long-poll đang chờ.
    const first=await call('/v1/next');assert.equal(first.data.job.id,j.id);
    const p2=call('/v1/next?wait=5000');
    await new Promise(r=>setTimeout(r,100));
    await call('/v1/result','POST',{id:j.id,status:'error',text:'nav',code:'navigating'});
    const r2=await p2;
    assert.equal(r2.data.job.id,j.id);
  }finally{await bridge.stop();}
});

test('POST /v1/model/passive updates the current Gemini model while a long-poll is open',async()=>{
  const {bridge,call}=await harness();
  try{
    const r=await call('/v1/model/passive','POST',{current:'2.5 Flash'});
    assert.equal(r.status,200);
    assert.equal(bridge.model.current,'2.5 Flash');
    const bad=await call('/v1/model/passive','POST',{current:'evil@x.com'});
    assert.equal(bad.status,200);
    assert.equal(bridge.model.current,'2.5 Flash','e-mail-like text is never stored');
  }finally{await bridge.stop();}
});

// ----- Ghép nối tự động (/v1/pair) -----
const nodeHttp = require('node:http');
function rawPost(url, route, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(route, url);
    const req = nodeHttp.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers }, res => {
      let data = ''; res.setEncoding('utf8'); res.on('data', c => { data += c; });
      res.on('end', () => { let json = {}; try { json = JSON.parse(data); } catch { /* */ } resolve({ status: res.statusCode, data: json, headers: res.headers }); });
    });
    req.on('error', reject); req.end();
  });
}
const EXT_A = 'ipcdnecoegpjbalklnbpgfjfapnngdfm';
const EXT_B = 'abcdefghijklmnopabcdefghijklmnop';

test('/v1/pair: web pages and malformed origins are refused without asking the user; no CORS header is ever sent', async () => {
  const bridge = new Bridge(); await bridge.start();
  let asked = 0; bridge.onPairRequest = async () => { asked++; return true; };
  try {
    const url = bridge.info().url;
    for (const origin of [undefined, 'https://evil.example', 'http://127.0.0.1:47821', 'chrome-extension://SHORT', 'chrome-extension://' + EXT_A + '/x', 'moz-extension://' + EXT_A]) {
      const r = await rawPost(url, '/v1/pair', origin ? { Origin: origin } : {});
      assert.equal(r.status, 403, String(origin));
      assert.equal(r.data.token, undefined);
      assert.equal(r.headers['access-control-allow-origin'], undefined);
    }
    assert.equal(asked, 0, 'no dialog for non-extension callers');
  } finally { await bridge.stop(); }
});

test('/v1/pair: token is only granted after the user allows it; the extension is then trusted and re-pairs silently', async () => {
  const bridge = new Bridge(); await bridge.start();
  const asks = []; let trusted = null;
  bridge.on('pair-trusted', list => { trusted = list; });
  bridge.onPairRequest = async info => { asks.push(info); return true; };
  try {
    const { url, token } = bridge.info();
    const r = await rawPost(url, '/v1/pair', { Origin: 'chrome-extension://' + EXT_A, 'X-GPS-Extension-Version': '0.9.0' });
    assert.equal(r.status, 200);
    assert.equal(r.data.token, token);
    assert.equal(r.data.url, url);
    assert.deepEqual(asks, [{ extensionId: EXT_A, version: '0.9.0' }]);
    assert.deepEqual(trusted, [EXT_A]);
    const again = await rawPost(url, '/v1/pair', { Origin: 'chrome-extension://' + EXT_A });
    assert.equal(again.status, 200);
    assert.equal(asks.length, 1, 'trusted extension is not asked again');
    // token đã cấp dùng được cho các route thường
    const res = await fetch(url + '/v1/health', { headers: { Authorization: 'Bearer ' + r.data.token } });
    assert.equal(res.status, 200);
  } finally { await bridge.stop(); }
});

test('/v1/pair: a denial returns no token and starts a cooldown; only one request may wait for the user at a time', async () => {
  const bridge = new Bridge({ pairCooldownMs: 60_000 }); await bridge.start();
  let release; let asked = 0;
  bridge.onPairRequest = () => { asked++; return new Promise(r => { release = r; }); };
  try {
    const url = bridge.info().url;
    const first = rawPost(url, '/v1/pair', { Origin: 'chrome-extension://' + EXT_A });
    for (let i = 0; i < 50 && !release; i++) await new Promise(r => setTimeout(r, 10));
    const busy = await rawPost(url, '/v1/pair', { Origin: 'chrome-extension://' + EXT_B });
    assert.equal(busy.status, 409);
    const joined = rawPost(url, '/v1/pair', { Origin: 'chrome-extension://' + EXT_A });
    // Wait for the second handler to receive a response object before resolving the shared decision.
    await new Promise(resolve => bridge.server.once('request', resolve));
    release(false);
    assert.equal((await joined).status, 403);
    const denied = await first;
    assert.equal(denied.status, 403);
    assert.equal(denied.data.token, undefined);
    const cooling = await rawPost(url, '/v1/pair', { Origin: 'chrome-extension://' + EXT_A });
    assert.equal(cooling.status, 429);
    assert.equal(asked, 1);
    assert.equal(bridge.trustedExtensions.has(EXT_A), false);
    // lỗi trong hộp thoại = từ chối
    bridge.onPairRequest = async () => { throw new Error('boom'); };
    const err = await rawPost(url, '/v1/pair', { Origin: 'chrome-extension://' + EXT_B });
    assert.equal(err.status, 403);
  } finally { await bridge.stop(); }
});

test('/v1/pair: without a Studio handler pairing is unavailable; trusted IDs persist (validated, capped) in the state file', async () => {
  const bridge = new Bridge(); await bridge.start();
  try {
    const r = await rawPost(bridge.info().url, '/v1/pair', { Origin: 'chrome-extension://' + EXT_A });
    assert.equal(r.status, 503);
  } finally { await bridge.stop(); }
  const { saveState } = require('../desktop/bridge.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-pair-'));
  try {
    const file = path.join(dir, 'state.json');
    const st = loadOrCreateState(file);
    assert.deepEqual(st.trustedExtensions, []);
    const ids = ['bad', EXT_A, EXT_A, ...'abcdef'.split('').map(c => c.repeat(32))];
    saveState(file, { ...st, trustedExtensions: ids });
    const back = loadOrCreateState(file);
    assert.equal(back.token, st.token);
    assert.equal(back.trustedExtensions.length, 5);
    assert(back.trustedExtensions.every(id => /^[a-p]{32}$/.test(id)));
    assert(!back.trustedExtensions.includes('bad'));
    const b2 = new Bridge({ token: back.token, trustedExtensions: back.trustedExtensions }); await b2.start();
    try {
      const silent = await rawPost(b2.info().url, '/v1/pair', { Origin: 'chrome-extension://' + back.trustedExtensions[0] });
      assert.equal(silent.status, 200, 'trusted after restart without a handler prompt');
    } finally { await b2.stop(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('connection survives a throttled background-tab gap: connected while a long-poll is open or within connectGraceMs of the last poll', () => {
  const b = new Bridge();
  assert.equal(b.connectGraceMs, 30_000);
  assert.equal(b.isConnected(), false, 'never seen');
  const now = 1_000_000;
  b.lastSeen = now - 25_000;
  assert.equal(b.isConnected(now), true, 'a 25s gap (Chrome timer throttling) is not a disconnect');
  b.lastSeen = now - 31_000;
  assert.equal(b.isConnected(now), false);
  b.waiters.add({});
  assert.equal(b.isConnected(now), true, 'an open long-poll always counts');
  const tight = new Bridge({ connectGraceMs: 5000 });
  tight.lastSeen = now - 6000;
  assert.equal(tight.isConnected(now), false);
});
