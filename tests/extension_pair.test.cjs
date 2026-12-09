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
  const ask = message => new Promise(resolve => {
    const keep = listener(message, { url: 'https://gemini.google.com/app' }, resolve);
    assert.equal(keep, true);
  });
  return { ask, store, calls, state };
}
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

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

test('stale token (401) → saved pairing is dropped and the extension re-pairs once', async () => {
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
