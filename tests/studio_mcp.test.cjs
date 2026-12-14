'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { StudioMcp, VERSIONS } = require('../desktop/studio/mcp.cjs');

const call = (port, body, headers = {}, method = 'POST', path = '/mcp') => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port, path, method, headers }, res => { const c = []; res.on('data', x => c.push(x)); res.on('end', () => { const t = Buffer.concat(c).toString('utf8'); resolve({ code: res.statusCode, json: t ? JSON.parse(t) : null }); }); });
  r.on('error', reject); r.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
});

test('MCP Studio: mã theo lượt, chặn trang web và Host lạ, gọi công cụ đúng phạm vi', async () => {
  const seen = [];
  const mcp = new StudioMcp({ list: s => [{ name: `xem-${s.id}`, description: '', inputSchema: { type: 'object' } }], call: async (n, a, s) => { seen.push([n, a, s.id]); if (n === 'hong') throw new Error('vỡ'); return { text: 'ok', images: [{ data: Buffer.from('anh'), mime: 'image/png' }] }; } }, { maxBody: 2000 });
  try {
    await mcp.start();
    const a = mcp.grant({ id: 'a' }), b = mcp.grant({ id: 'b' }), au = t => ({ Authorization: `Bearer ${t}` }), rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });
    assert.equal(mcp.server.address().address, '127.0.0.1');
    assert.equal((await call(mcp.port, rpc('ping'))).code, 401);
    assert.equal((await call(mcp.port, rpc('ping'), au('0'.repeat(64)))).code, 401);
    assert.equal((await call(mcp.port, rpc('ping'), { ...au(a), Origin: 'https://evil.test' })).code, 403);
    assert.equal((await call(mcp.port, rpc('ping'), { ...au(a), Host: 'evil.test' })).code, 403);
    assert.equal((await call(mcp.port, rpc('ping'), au(a), 'POST', '/khac')).code, 404);
    assert.equal((await call(mcp.port, undefined, au(a), 'GET')).code, 405);
    assert.equal((await call(mcp.port, '{hỏng', au(a))).code, 400);
    assert.equal((await call(mcp.port, 'x'.repeat(3000), au(a))).code, 413);
    assert.equal((await call(mcp.port, { jsonrpc: '2.0', method: 'notifications/initialized' }, au(a))).code, 202);
    assert.equal((await call(mcp.port, rpc('initialize', { protocolVersion: VERSIONS[2] }), au(a))).json.result.protocolVersion, VERSIONS[2]);
    assert.equal((await call(mcp.port, rpc('initialize', { protocolVersion: '1999-01-01' }), au(a))).json.result.protocolVersion, VERSIONS[0]);
    assert.equal((await call(mcp.port, rpc('tools/list'), au(b))).json.result.tools[0].name, 'xem-b');
    assert.equal((await call(mcp.port, rpc('la'), au(a))).json.error.code, -32601);
    // Phạm vi lấy từ mã, không lấy từ tham số CLI tự khai.
    const ok = (await call(mcp.port, rpc('tools/call', { name: 'xem', arguments: { id: 'b' } }), au(a))).json.result;
    assert.deepEqual(seen[0], ['xem', { id: 'b' }, 'a']);
    assert.deepEqual(ok.content[1], { type: 'image', data: Buffer.from('anh').toString('base64'), mimeType: 'image/png' });
    const bad = (await call(mcp.port, rpc('tools/call', { name: 'hong' }), au(a))).json.result;
    assert.ok(bad.isError && /vỡ/.test(bad.content[0].text));
    mcp.revoke(a);
    assert.equal((await call(mcp.port, rpc('ping'), au(a))).code, 401);
    assert.equal((await call(mcp.port, rpc('ping'), au(b))).code, 200);
  } finally { await mcp.stop(); }
  assert.equal(mcp.grants.size, 0);
});
