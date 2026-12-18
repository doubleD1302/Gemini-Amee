'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const cp = require('node:child_process');

function findAdb() {
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const sdk = [
    process.env.ANDROID_SDK_ROOT,
    process.env.ANDROID_HOME,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
  ];
  for (const folder of [
    ...sdk.filter(Boolean).map((p) => path.join(p, 'platform-tools')),
    ...(process.env.PATH || '').split(path.delimiter),
  ]) {
    const dir = folder.replace(/^"|"$/g, '');
    if (path.isAbsolute(dir) && fs.existsSync(path.join(dir, exe))) return path.join(dir, exe);
  }
  return null;
}
function adb(args) {
  const exe = findAdb();
  if (!exe) return Promise.reject(new Error('ADB_MISSING'));
  return new Promise((resolve, reject) =>
    cp.execFile(exe, args, { windowsHide: true, timeout: 9000, maxBuffer: 128 * 1024 }, (error, stdout) => {
      if (error || /^(Error:|Exception occurred)/m.test(stdout)) reject(new Error('ADB_FAILED'));
      else resolve(stdout);
    }),
  );
}

function devices(output) {
  const list = [];
  for (const line of output.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9_][A-Za-z0-9_.-]{0,126})\s+(device|offline|unauthorized)\b(.*)$/.exec(line);
    if (!m || /^emulator-|adb-tls|_tcp\.?$/i.test(m[1])) continue;
    const model = /\bmodel:([A-Za-z0-9_.-]+)/.exec(m[3])?.[1]?.replaceAll('_', ' ');
    list.push({ serial: m[1], state: m[2], name: model || 'Android ' + (list.length + 1) });
  }
  return list;
}
function validInput(x) {
  if (!x || typeof x !== 'object') return false;
  if (x.kind === 'undo' || x.kind === 'redo') return true;
  if (
    x.kind !== 'stroke' ||
    typeof x.color !== 'string' ||
    !/^#[a-f\d]{6}$/i.test(x.color) ||
    !Number.isInteger(x.size) ||
    x.size < 1 ||
    x.size > 128 ||
    typeof x.erase !== 'boolean'
  )
    return false;
  if (!Array.isArray(x.points) || !x.points.length || x.points.length > 4096) return false;
  let prev,
    dist = 0;
  for (const pt of x.points) {
    if (!Array.isArray(pt) || pt.length !== 3 || !pt.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) return false;
    if (prev) dist += Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
    if (dist > 64) return false;
    prev = pt;
  }
  return true;
}

// One loopback listener per connection. The bearer token travels in a URL
// fragment, never in HTTP paths. Only the renderer owns the drawing target.
class StudioTablet {
  constructor({ send, run = adb }) {
    this.send = send;
    this.run = run;
    this.current = null;
    this.generation = 0;
  }
  async list() {
    return devices(await this.run(['devices', '-l']));
  }
  status() {
    const s = this.current;
    return s ? { session: s.session, id: s.id, name: s.name, online: Date.now() - s.seen < 3500 } : null;
  }
  async connect(id, serial, english = false) {
    const ticket = ++this.generation;
    await this.close(this.current);
    const device = (await this.list()).find((d) => d.serial === serial && d.state === 'device');
    if (!device || ticket !== this.generation) throw new Error('ADB_DEVICE');
    const s = {
      id,
      serial,
      name: device.name,
      session: crypto.randomUUID(),
      token: crypto.randomBytes(32).toString('hex'),
      seen: 0,
      rev: 0,
      seq: 0,
      english,
      started: Date.now(),
    };
    this.current = s;
    try {
      s.server = http.createServer({ requestTimeout: 6000, headersTimeout: 5000 }, (req, res) => {
        this.request(s, req, res).catch(() => {
          if (!res.headersSent) res.writeHead(400);
          res.end();
        });
      });
      s.server.maxConnections = 12;
      await new Promise((resolve, reject) => {
        s.server.on('error', reject);
        s.server.listen(0, '127.0.0.1', resolve);
      });
      if (this.current !== s) throw new Error('ADB_DEVICE');
      const port = s.server.address().port;
      s.host = '127.0.0.1:' + port;
      s.tcp = 'tcp:' + port;
      await this.run(['-s', serial, 'reverse', '--no-rebind', s.tcp, s.tcp]);
      s.mapped = true;
      if (this.current !== s) throw new Error('ADB_DEVICE');
      const url = 'http://' + s.host + '/#' + s.token;
      await this.run(['-s', serial, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url]);
      if (this.current !== s) throw new Error('ADB_DEVICE');
      s.monitor = setInterval(async () => {
        if (Date.now() - (s.seen || s.started) > 90000) {
          void this.close(s);
          return;
        }
        if (s.probing) return;
        s.probing = true;
        try {
          if (!(await this.list()).some((d) => d.serial === serial && d.state === 'device')) await this.close(s);
        } catch {
          await this.close(s);
        } finally {
          s.probing = false;
        }
      }, 4000);
      s.monitor.unref?.();
      return this.status();
    } catch (error) {
      await this.close(s);
      throw error;
    }
  }
  stop(session) {
    if (session && session !== this.current?.session) return;
    this.generation++;
    return this.close(this.current);
  }
  async close(s) {
    if (!s) return;
    if (this.current === s) this.current = null;
    clearInterval(s.monitor);
    s.pending?.finish(false);
    s.server?.close();
    s.server?.closeAllConnections();
    if (s.mapped) {
      s.mapped = false;
      await this.run(['-s', s.serial, 'reverse', '--remove', s.tcp]).catch(() => {});
    }
  }
  frame(session, frame) {
    const s = this.current;
    if (
      !s ||
      s.session !== session ||
      !frame ||
      !(frame.png instanceof Uint8Array) ||
      frame.png.length > 9 * 1024 * 1024 ||
      !Number.isSafeInteger(frame.target)
    )
      return;
    s.frame = {
      png: Buffer.from(frame.png),
      width: frame.width,
      height: frame.height,
      ready: !!frame.ready,
      target: frame.target,
    };
    s.rev++;
  }
  ack(session, seq, ok) {
    const s = this.current;
    if (s?.session === session && s.pending?.seq === seq) s.pending.finish(ok === true);
  }
  async request(s, req, res) {
    const finish = (code, data = '') => {
      res.statusCode = code;
      res.end(data);
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    if (
      this.current !== s ||
      req.headers.host !== s.host ||
      (req.headers.origin && req.headers.origin !== 'http://' + s.host)
    )
      return finish(403);
    if (req.method === 'GET' && (req.url === '/' || req.url === '/tablet.js')) {
      const html = req.url === '/';
      res.setHeader('Content-Type', html ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8');
      return finish(200, fs.readFileSync(path.join(__dirname, html ? 'tablet.html' : 'tablet.js')));
    }
    if (req.headers.authorization !== 'Bearer ' + s.token) return finish(403);
    s.seen = Date.now();
    res.setHeader('X-Lang', s.english ? 'en' : 'vi');
    if (req.method === 'GET' && req.url === '/frame') {
      if (!s.frame || req.headers['x-revision'] === String(s.rev)) return finish(204);
      const f = s.frame;
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('X-Revision', s.rev);
      res.setHeader('X-Target', f.target);
      res.setHeader('X-Ready', f.ready ? '1' : '0');
      res.setHeader('X-Size', f.width + 'x' + f.height);
      return finish(200, f.png);
    }
    if (req.method !== 'POST' || req.url !== '/input') return finish(404);
    if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return finish(415);
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > 256 * 1024) return finish(413);
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!validInput(input)) return finish(400);
    if (this.current !== s || !s.frame?.ready || input.target !== s.frame.target || s.pending) return finish(409);
    const seq = ++s.seq;
    const ok = await new Promise((resolve) => {
      const timer = setTimeout(() => s.pending?.finish(false), 8000);
      s.pending = {
        seq,
        finish: (ok) => {
          clearTimeout(timer);
          s.pending = null;
          resolve(ok);
        },
      };
      this.send({ id: s.id, session: s.session, seq, input });
    });
    return finish(ok ? 204 : 409);
  }
}
module.exports = { StudioTablet, devices, validInput };
