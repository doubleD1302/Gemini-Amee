'use strict';
// background.js của extension chạy trong vm với chrome/fetch giả: ghép nối tự động, ghép lại khi token cũ, thời gian chờ sau khi bị từ chối.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'extension', 'background.js'), 'utf8');
const TOKEN = 'a'.repeat(64), TOKEN2 = 'b'.repeat(64);

function load(fetchImpl, initial = {}) {
  const store = { ...initial };
  const state = { reloads: 0 };
  let listener = null;
  const calls = [];
  const chrome = {
    runtime: { getManifest: () => ({ version: '0.9.0' }), getURL: p => 'chrome-extension://ipcdnecoegpjbalklnbpgfjfapnngdfm/' + p, reload: () => { state.reloads++; }, onMessage: { addListener: fn => { listener = fn; } } },
    storage: { local: {
      get: async key => (key in store ? { [key]: store[key] } : {}),
      set: async obj => { Object.assign(store, obj); },
      remove: async key => { delete store[key]; }
    } }
  };
  const fetch = async (url, opts = {}) => { calls.push({ url, method: opts.method || 'GET', headers: opts.headers || {} }); return fetchImpl(url, opts, calls.length); };
  const ctx = vm.createContext({ chrome, fetch, setTimeout, AbortSignal, URL, URLSearchParams, Promise, Date, JSON, Error, String, Number, Math, console });
  vm.runInContext(SRC, ctx);
  const ask = (message, sender = { url: 'https://gemini.google.com/app' }) => new Promise(resolve => {
    const keep = listener(message, sender, resolve);
    assert.equal(keep, true);
  });
  return { ask, store, calls, state };
}
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const popup = { url: 'chrome-extension://ipcdnecoegpjbalklnbpgfjfapnngdfm/popup.html' };
const health = () => reply(200, { ok: true, app: 'Amee', protocol: 4 });

test('custom port: delayed 401 uses the new grant without a second pairing dialog', async () => {
  const base = 'http://127.0.0.1:51234';
  const delayed = Promise.withResolvers();
  const started = Promise.withResolvers();
  let oldRequests = 0;
  const { ask, store, calls } = load((url, opts) => {
    assert.ok(url.startsWith(base + '/'));
    if (url.endsWith('/pair')) return reply(200, {url:base,token:TOKEN2});
    if (opts.headers.Authorization === 'Bearer ' + TOKEN2) return health();
    if (++oldRequests === 1) { started.resolve(); return delayed.promise; }
    return reply(401, {});
  }, {pairing:{url:base,token:TOKEN}});
  const late = ask({type:'GPS_PING'});
  await started.promise;
  assert.equal((await ask({type:'GPS_PING'})).data.ok, true);
  delayed.resolve(reply(401, {}));
  assert.equal((await late).data.ok, true);
  assert.equal(calls.filter(call => call.url.endsWith('/pair')).length, 1);
  assert.equal(store.pairing.token, TOKEN2);
});

test('manual validation preserves a working pair and wins over earlier pending auto-pair', async () => {
  const initial = 'http://127.0.0.1:47821', chosen = 'http://127.0.0.1:51234';
  const started = Promise.withResolvers(), grant = Promise.withResolvers();
  const { ask, store, calls } = load((url, opts) => {
    if (url.endsWith('/pair')) { started.resolve(); return grant.promise; }
    if (url.startsWith(chosen) && opts.headers.Authorization === 'Bearer ' + TOKEN2) return health();
    return reply(401, {});
  }, {pairing:{url:initial,token:TOKEN}});
  const pending = ask({type:'GPS_PING'});
  await started.promise;
  const save = token => ask({type:'GPS_SAVE_PAIRING',pairing:{url:chosen,token}}, popup);
  assert.match((await save(TOKEN)).error, /hết hiệu lực/);
  assert.equal(store.pairing.url, initial);
  assert.equal((await save(TOKEN2)).data.ok, true);
  grant.resolve(reply(200, {url:initial,token:TOKEN2}));
  assert.match((await pending).error,/Đã đổi kết nối/);
  assert.equal(store.pairing.url, chosen);
  assert.equal(calls.filter(call => call.url.startsWith(chosen)).length, 2);
});

test('relay accepts a complete final at the limit and reports overflow without its executable prefix',async()=>{
  const sent=[];
  const {ask}=load((url,opts)=>{sent.push(JSON.parse(opts.body));return reply(200,{ok:true});},
    {pairing:{url:'http://127.0.0.1:47821',token:TOKEN}});
  const text='x'.repeat(180000);
  for(const [status,body] of [['streaming',text+'tail'],['final',text],['final',text+'tail']]){
    await ask({type:'GPS_REPORT',id:'fixture',status,text:body,lease:'aabbccdd',clientId:'tab_fixture',
      thoughts:['thinking'],suggestions:{title:'Next',items:['Continue']}});
  }
  assert.deepEqual(sent.map(r=>r.status),['streaming','final','error']);
  for(const report of sent){
    assert.equal(report.lease,'aabbccdd');
    assert.equal(report.clientId,'tab_fixture');
    assert.deepEqual(report.thoughts,['thinking']);
    assert.deepEqual(report.suggestions,{title:'Next',items:['Continue']});
  }
  assert.equal(sent[1].text,text);
  assert.equal(sent[1].originalLength,text.length);
  assert.equal(sent[2].code,'response_too_long');
  assert.match(sent[2].text,/180.000/);
  assert.ok(!sent[2].text.includes('xxx'));
});

test('no saved pairing → POST /v1/pair on 127.0.0.1:47821, stores the granted token, then uses it as Bearer', async () => {
  const { ask, store, calls } = load(url => {
    if (url.endsWith('/v1/pair')) return reply(200, { ok: true, url: 'http://127.0.0.1:47821', token: TOKEN });
    return reply(200, { ok: true, version: '0.3.0', protocol: 2 });
  });
  const r = await ask({ type: 'GPS_PING' });
  assert.equal(r.error, undefined);
  assert.equal(calls[0].url, 'http://127.0.0.1:47821/v1/pair');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.Authorization, undefined, 'pair request carries no token');
  assert.deepEqual(JSON.parse(JSON.stringify(store.pairing)), { url: 'http://127.0.0.1:47821', token: TOKEN });
  assert.equal(calls[1].url, 'http://127.0.0.1:47821/v1/health');
  assert.equal(calls[1].headers.Authorization, 'Bearer ' + TOKEN);
});

test('a granted pairing that is not 127.0.0.1 or has a malformed token is never stored', async () => {
  const { ask, store, calls } = load(() => reply(200, { ok: true, url: 'http://evil.example:47821', token: TOKEN }));
  const r = await ask({ type: 'GPS_PING' });
  assert.match(r.error, /Chưa ghép nối/);
  assert.equal(store.pairing, undefined);
  assert.equal(calls.length, 1);
});

test('stale token (401) → extension replaces the saved token after re-pairing once', async () => {
  const { ask, store, calls } = load((url, opts) => {
    if (url.endsWith('/v1/pair')) return reply(200, { ok: true, url: 'http://127.0.0.1:47821', token: TOKEN2 });
    return opts.headers.Authorization === 'Bearer ' + TOKEN2 ? reply(200, { ok: true }) : reply(401, { error: 'Invalid bridge token' });
  }, { pairing: { url: 'http://127.0.0.1:47821', token: TOKEN } });
  const r = await ask({ type: 'GPS_PING' });
  assert.equal(r.error, undefined);
  assert.deepEqual(calls.map(c => c.url.replace('http://127.0.0.1:47821', '')), ['/v1/health', '/v1/pair', '/v1/health']);
  assert.equal(store.pairing.token, TOKEN2);
});

test('denied or unreachable Studio → clear "Chưa ghép nối" error and no immediate retry storm', async () => {
  const denied = load(() => reply(403, { error: 'Bạn đã từ chối ghép nối trong Studio.' }));
  const a = await denied.ask({ type: 'GPS_PING' });
  assert.match(a.error, /Chưa ghép nối: Bạn đã từ chối/);
  const b = await denied.ask({ type: 'GPS_PING' });
  assert.match(b.error, /Chưa ghép nối/);
  assert.equal(denied.calls.length, 1, 'cooldown: second ask does not call Studio again');

  const offline = load(() => { throw new TypeError('fetch failed'); });
  const c = await offline.ask({ type: 'GPS_PING' });
  assert.match(c.error, /không thấy Amee/);
});

test('concurrent requests while waiting for the user share ONE pair request', async () => {
  let release;
  const { ask, calls } = load(url => url.endsWith('/v1/pair')
    ? new Promise(r => { release = () => r(reply(200, { ok: true, url: 'http://127.0.0.1:47821', token: TOKEN })); })
    : reply(200, { ok: true }));
  const p1 = ask({ type: 'GPS_PING' }), p2 = ask({ type: 'GPS_PING' });
  for (let i = 0; i < 50 && !release; i++) await new Promise(r => setTimeout(r, 5));
  release();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.error, undefined); assert.equal(r2.error, undefined);
  assert.equal(calls.filter(c => c.url.endsWith('/v1/pair')).length, 1);
});

test('self-update: when manifest.json on disk has a newer version the extension reloads itself (checked at most every 20s)', async () => {
  let diskVersion = '0.9.0';
  const { ask, calls, state } = load(url => {
    if (url.endsWith('/manifest.json')) return reply(200, { version: diskVersion });
    if (url.endsWith('/v1/pair')) return reply(200, { ok: true, url: 'http://127.0.0.1:47821', token: TOKEN });
    return reply(200, { job: null });
  });
  const same = await ask({ type: 'GPS_POLL', wait: 0 });
  assert.equal(same.error, undefined);
  assert(calls[0].url.startsWith('chrome-extension://'), 'reads only its own manifest');
  diskVersion = '0.9.9';
  await ask({ type: 'GPS_POLL', wait: 0 });
  assert.equal(calls.filter(c => c.url.endsWith('/manifest.json')).length, 1, 'throttled: no second disk check within 20s');
  assert.equal(state.reloads, 0);
});

test('self-update: a different disk version answers the poll with a notice and schedules chrome.runtime.reload()', async () => {
  const { ask, state, calls } = load(url => url.endsWith('/manifest.json') ? reply(200, { version: '1.0.0' }) : reply(200, { job: null }));
  const r = await ask({ type: 'GPS_POLL', wait: 0 });
  assert.match(r.error, /tự cập nhật/);
  assert.equal(calls.some(c => c.url.includes('127.0.0.1')), false, 'does not poll Studio while updating');
  await new Promise(res => setTimeout(res, 400));
  assert.equal(state.reloads, 1);
});
