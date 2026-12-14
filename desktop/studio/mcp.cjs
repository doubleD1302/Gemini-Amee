'use strict';
/**
 * Máy chủ MCP tối thiểu của Amee Studio (Streamable HTTP, trả JSON thường, không SSE) để Codex / agy / OpenCode gọi công cụ Studio.
 * Chỉ nghe 127.0.0.1. Mỗi lượt chạy CLI có một mã riêng (`grant`), hết lượt là thu hồi; mã quyết định lượt đó được
 * làm việc trên phạm vi nào (`scope`), nên CLI không tự khai phạm vi của mình được.
 */
const http = require('node:http');
const crypto = require('node:crypto');

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_BODY = 8 * 1024 * 1024;

class StudioMcp {
  /** `tools`: { list(scope) -> [{name, description, inputSchema}], call(name, args, scope) -> {text, images?, isError?} } */
  constructor(tools, { version = '0', maxBody = MAX_BODY } = {}) {
    this.tools = tools;
    this.version = version;
    this.maxBody = maxBody;
    this.grants = new Map();   // token -> scope
    this.server = null;
    this.port = 0;
  }
  async start() {
    if (this.server) return this.url();
    const server = http.createServer((req, res) => { this._handle(req, res).catch(() => { try { res.writeHead(500).end(); } catch { /* đã đóng */ } }); });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    this.server = server;
    this.port = server.address().port;
    return this.url();
  }
  url() { return `http://127.0.0.1:${this.port}/mcp`; }
  async stop() {
    this.grants.clear();
    const s = this.server;
    this.server = null;
    if (s) await new Promise(r => { s.close(r); s.closeAllConnections(); });
  }
  /** Cấp mã cho một lượt chạy. */
  grant(scope) {
    const token = crypto.randomBytes(32).toString('hex');
    this.grants.set(token, scope);
    return token;
  }
  revoke(token) { this.grants.delete(token); }
  _scope(req) {
    const m = /^Bearer ([0-9a-f]{64})$/.exec(String(req.headers.authorization || ''));
    return m ? this.grants.get(m[1]) : undefined;
  }
  async _handle(req, res) {
    const reply = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(body === undefined ? '' : JSON.stringify(body)); };
    // Trang web không được gọi: trình duyệt luôn gửi Origin, CLI thì không. Host phải là loopback (chống DNS rebinding).
    if (req.headers.origin || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(String(req.headers.host || ''))) return reply(403, { error: 'forbidden' });
    if (String(req.url).split('?')[0] !== '/mcp') return reply(404, { error: 'not found' });
    const scope = this._scope(req);
    if (!scope) return reply(401, { error: 'unauthorized' });
    if (req.method === 'DELETE') return reply(200, {});
    if (req.method !== 'POST') return reply(405, { error: 'method not allowed' });
    let size = 0;
    const chunks = [];
    for await (const c of req) { size += c.length; if (size > this.maxBody) return reply(413, { error: 'too large' }); chunks.push(c); }
    let msg;
    try { msg = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    const batch = Array.isArray(msg);
    const out = [];
    for (const m of batch ? msg.slice(0, 20) : [msg]) { const r = await this._rpc(m, scope); if (r) out.push(r); }
    if (!out.length) { res.writeHead(202); res.end(); return undefined; }
    return reply(200, batch ? out : out[0]);
  }
  async _rpc(m, scope) {
    if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return { jsonrpc: '2.0', id: m && m.id != null ? m.id : null, error: { code: -32600, message: 'Invalid Request' } };
    if (m.id === undefined || m.id === null) return null;   // thông báo: không trả lời
    const ok = result => ({ jsonrpc: '2.0', id: m.id, result });
    const p = m.params && typeof m.params === 'object' ? m.params : {};
    switch (m.method) {
      case 'initialize':
        return ok({ protocolVersion: VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'amee-studio', version: this.version } });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: this.tools.list(scope) });
      case 'resources/list': return ok({ resources: [] });
      case 'resources/templates/list': return ok({ resourceTemplates: [] });
      case 'prompts/list': return ok({ prompts: [] });
      case 'tools/call': {
        let r;
        try { r = await this.tools.call(String(p.name || ''), p.arguments && typeof p.arguments === 'object' ? p.arguments : {}, scope); }
        catch (err) { r = { text: `Lỗi: ${err && err.message || err}`, isError: true }; }
        const content = [{ type: 'text', text: String(r.text || '') }];
        for (const img of r.images || []) content.push({ type: 'image', data: Buffer.isBuffer(img.data) ? img.data.toString('base64') : String(img.data), mimeType: img.mime || 'image/png' });
        return ok({ content, ...(r.isError ? { isError: true } : {}) });
      }
      default: return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } };
    }
  }
}

module.exports = { StudioMcp, VERSIONS };
