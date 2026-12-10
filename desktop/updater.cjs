'use strict';
/**
 * Tự cập nhật qua GitHub Releases (quyết định của người dùng 2026-12-10, thay cho "chỉ kiểm tra khi bấm").
 *
 *  - Hỏi `releases/latest` của ĐÚNG repo cố định (REPO); dữ liệu trả về là KHÔNG tin cậy: tag phải là semver,
 *    bộ cài phải có tên `<productName> Setup <version>.exe` (GitHub đổi dấu cách thành dấu chấm), link tải phải là
 *    `https://github.com/<REPO>/releases/download/…`, kích thước ≤ MAX_BYTES và có `digest` sha256 do GitHub tính.
 *  - Tải ngầm vào userData/updates (NGOÀI project), chỉ theo chuyển hướng tới máy chủ tệp của GitHub, băm SHA-256 trong
 *    lúc tải và so với digest; sai ⇒ xoá, báo lỗi, không bao giờ chạy.
 *  - KHÔNG tự cài: chỉ khi người dùng bấm "Khởi động lại để cập nhật" mới băm lại tệp rồi chạy bộ cài NSIS ở chế độ
 *    cập nhật im lặng (`--updated /S --force-run`: giữ lối tắt, cài xong tự mở lại app) và thoát app.
 *  - Bản chạy thẳng / win-unpacked / chạy từ mã nguồn không tự cài được ⇒ chỉ báo có bản mới và mở trang phát hành.
 *  - Bộ cài CHƯA ký mã: tính xác thực dựa vào tài khoản GitHub của repo (digest chỉ bảo đảm tệp không bị hỏng/tráo trên đường).
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { REPO, API, RELEASES_URL, compareVersions, parseVersion, safeReleaseUrl } = require('./update-check.cjs');

const MAX_BYTES = 400 * 1024 * 1024;
const CHECK_TIMEOUT_MS = 10000;
const DOWNLOAD_IDLE_MS = 60000;
const FIRST_CHECK_MS = 15000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const USER_AGENT = 'Amee-Updater';
const DOWNLOAD_HOSTS = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);

function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function clipNotes(text) {
  const s = String(text == null ? '' : text).replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim();
  return s.length > 4000 ? s.slice(0, 3999) + '…' : s;
}

/** Link tải bộ cài phải thuộc đúng repo trên github.com. */
function safeAssetUrl(url) {
  try {
    const u = new URL(String(url));
    if (u.protocol === 'https:' && u.hostname === 'github.com' && u.pathname.startsWith(`/${REPO}/releases/download/`) && !u.username && !u.password) return u.href;
  } catch { /* rơi xuống */ }
  return '';
}

/** Chuyển hướng khi tải chỉ được tới máy chủ tệp của GitHub qua HTTPS. */
function safeRedirect(url, base) {
  try {
    const u = new URL(String(url), base);
    if (u.protocol === 'https:' && DOWNLOAD_HOSTS.has(u.hostname) && !u.username && !u.password) return u.href;
  } catch { /* rơi xuống */ }
  return '';
}

/**
 * Chọn bộ cài của bản phát hành từ danh sách asset (dữ liệu không tin cậy).
 * @returns {{ name, url, size, sha256 } | null}
 */
function findInstallerAsset(release, version, productName = 'Gemini Project Studio') {
  const assets = release && Array.isArray(release.assets) ? release.assets : [];
  const words = String(productName).split(/\s+/).filter(Boolean).map(escapeRe).join('[ .-]');
  const re = new RegExp(`^${words}[ .-]Setup[ .-]${escapeRe(version)}\\.exe$`, 'i');
  for (const a of assets) {
    if (!a || typeof a.name !== 'string' || !re.test(a.name)) continue;
    const url = safeAssetUrl(a.browser_download_url);
    const size = Number(a.size);
    const m = /^sha256:([0-9a-f]{64})$/i.exec(typeof a.digest === 'string' ? a.digest : '');
    if (!url || !Number.isSafeInteger(size) || size <= 0 || size > MAX_BYTES || !m) continue;
    return { name: a.name, url, size, sha256: m[1].toLowerCase() };
  }
  return null;
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', d => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

class UpdateManager {
  /**
   * @param {{ current: string, dir: string, productName?: string, fetchFn?: Function, spawn?: Function, quit?: Function,
   *   canInstall?: () => boolean, enabled?: () => boolean, onChange?: (state) => void, onEvent?: (event) => void,
   *   now?: () => number, setTimeout?: Function, setInterval?: Function, clearTimeout?: Function, clearInterval?: Function }} opts
   */
  constructor(opts) {
    this.current = opts.current;
    this.dir = opts.dir;
    this.productName = opts.productName || 'Gemini Project Studio';
    this.fetchFn = opts.fetchFn || (typeof fetch === 'function' ? fetch : null);
    this.spawn = opts.spawn || require('node:child_process').spawn;
    this.quit = opts.quit || (() => {});
    this.canInstall = opts.canInstall || (() => false);
    this.enabled = opts.enabled || (() => true);
    this.onChange = opts.onChange || (() => {});
    this.onEvent = opts.onEvent || (() => {});
    this.timers = { set: opts.setTimeout || setTimeout, every: opts.setInterval || setInterval, clear: opts.clearTimeout || clearTimeout, clearEvery: opts.clearInterval || clearInterval };
    this.state = { status: 'idle', current: this.current, latest: '', notes: '', url: RELEASES_URL, progress: 0, message: '', canInstall: false, checkedAt: 0 };
    this.file = '';
    this.asset = null;
    this._checking = null;
    this._downloading = null;
    this._timer = null;
    this._interval = null;
    this._installing = false;
  }

  snapshot() { return { ...this.state, canInstall: this.state.status === 'ready' && this._installable() }; }

  _releaseEvent(event) {
    const { notes, publishedAt, url } = this.state;
    this.onEvent({ ...event, release: { notes, publishedAt, url } });
  }

  _installable() { try { return !!this.canInstall(); } catch { return false; } }

  _set(patch) {
    this.state = { ...this.state, ...patch };
    try { this.onChange(this.snapshot()); } catch { /* bỏ qua */ }
  }

  /** Bắt đầu lịch tự kiểm tra (nếu đang bật): lần đầu sau ~15s, sau đó mỗi 6 giờ. */
  start() {
    this.stop();
    this._cleanup();
    this._timer = this.timers.set(() => { if (this.enabled()) void this.check({ manual: false }); }, FIRST_CHECK_MS);
    this._interval = this.timers.every(() => { if (this.enabled()) void this.check({ manual: false }); }, CHECK_EVERY_MS);
    if (this._timer && typeof this._timer.unref === 'function') this._timer.unref();
    if (this._interval && typeof this._interval.unref === 'function') this._interval.unref();
  }

  stop() {
    if (this._timer) this.timers.clear(this._timer);
    if (this._interval) this.timers.clearEvery(this._interval);
    this._timer = this._interval = null;
  }

  /** Xoá bộ cài đã tải của các bản không còn mới hơn bản đang chạy, và tệp tải dở. */
  _cleanup() {
    try {
      for (const name of fs.readdirSync(this.dir)) {
        const m = /^Amee-Setup-(.+?)\.exe(\.part)?$/.exec(name);
        if (!m) continue;
        if (m[2] || compareVersions(m[1], this.current) !== 1) fs.rmSync(path.join(this.dir, name), { force: true });
      }
    } catch { /* thư mục chưa có */ }
  }

  async _fetchJson(url) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), CHECK_TIMEOUT_MS);
    try {
      const res = await this.fetchFn(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': USER_AGENT }, signal: ctl.signal, redirect: 'error' });
      return res;
    } finally { clearTimeout(timer); }
  }

  /** Kiểm tra bản mới; nếu cài được thì tải ngầm luôn. Không bao giờ ném lỗi. */
  check({ manual = true } = {}) {
    if (this._checking) return this._checking;
    if (this.state.status === 'downloading' || this.state.status === 'ready') return Promise.resolve(this.snapshot());
    this._checking = this._check(manual).finally(() => { this._checking = null; });
    return this._checking;
  }

  async _check(manual) {
    if (!this.fetchFn) { this._set({ status: 'error', message: 'Môi trường này không hỗ trợ kiểm tra cập nhật.' }); return this.snapshot(); }
    this._set({ status: 'checking', message: '' });
    let release;
    try {
      const res = await this._fetchJson(API);
      if (res.status === 404) { this._set({ status: 'latest', checkedAt: Date.now(), message: 'Repo chưa có bản phát hành nào.' }); return this.snapshot(); }
      if (!res.ok) throw new Error(`GitHub trả về lỗi ${res.status}.`);
      release = await res.json();
    } catch (err) {
      const msg = err && err.name === 'AbortError' ? 'quá thời gian' : err && err.message ? err.message : 'lỗi mạng';
      this._set({ status: manual ? 'error' : 'idle', message: `Không kiểm tra được bản cập nhật (${msg}).` });
      return this.snapshot();
    }
    const tag = release && typeof release.tag_name === 'string' ? release.tag_name : '';
    if (!parseVersion(tag) || (release && (release.draft || release.prerelease))) {
      this._set({ status: manual ? 'error' : 'idle', checkedAt: Date.now(), message: 'Không đọc được số phiên bản của bản phát hành mới nhất.' });
      return this.snapshot();
    }
    const latest = tag.replace(/^v/, '');
    const url = safeReleaseUrl(release.html_url) || RELEASES_URL;
    const publishedAt = typeof release.published_at === 'string' ? release.published_at : '';
    if (compareVersions(latest, this.current) !== 1) {
      this._set({ status: 'latest', latest, url, publishedAt, checkedAt: Date.now(), message: `Bạn đang dùng bản mới nhất (${this.current}).` });
      return this.snapshot();
    }
    const notes = clipNotes(release.body);
    this.asset = findInstallerAsset(release, latest, this.productName);
    const newVersion = this.state.latest !== latest;
    this._set({ status: 'available', latest, url, notes, publishedAt, checkedAt: Date.now(), progress: 0,
      message: this._installable() && this.asset ? `Đang tải bản ${latest}…` : `Có bản mới ${latest}. Mở trang phát hành để tải bộ cài.` });
    if (newVersion) this._releaseEvent({ type: 'available', version: latest, url, installable: this._installable() && !!this.asset });
    if (this._installable() && this.asset) await this.download();
    return this.snapshot();
  }

  /** Tải + xác minh bộ cài của bản đang `available`. */
  download() {
    if (this._downloading) return this._downloading;
    if (!this.asset || this.state.status !== 'available') return Promise.resolve(this.snapshot());
    this._downloading = this._download(this.asset, this.state.latest).finally(() => { this._downloading = null; });
    return this._downloading;
  }

  async _download(asset, version) {
    fs.mkdirSync(this.dir, { recursive: true });
    const final = path.join(this.dir, `Amee-Setup-${version}.exe`);
    const part = final + '.part';
    try {
      if (fs.existsSync(final) && fs.statSync(final).size === asset.size && await sha256File(final) === asset.sha256) {
        this.file = final;
        this._ready(version);
        return this.snapshot();
      }
    } catch { /* tải lại */ }
    this._set({ status: 'downloading', progress: 0, message: `Đang tải bản ${version}…` });
    try {
      let url = asset.url;
      let res;
      for (let hop = 0; ; hop++) {
        res = await this.fetchFn(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/octet-stream' }, redirect: 'manual' });
        if (res.status >= 300 && res.status < 400) {
          const next = safeRedirect(res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : '', url);
          if (!next || hop >= 5) throw new Error('chuyển hướng tải không hợp lệ');
          url = next;
          continue;
        }
        break;
      }
      if (!res.ok || !res.body) throw new Error(`máy chủ trả về lỗi ${res.status}`);
      const hash = crypto.createHash('sha256');
      const out = fs.openSync(part, 'w');
      let got = 0;
      let lastEmit = 0;
      try {
        for await (const chunk of res.body) {   // ReadableStream của fetch (Node ≥18) duyệt được bằng for await
          const buf = Buffer.from(chunk);
          got += buf.length;
          if (got > asset.size || got > MAX_BYTES) throw new Error('tệp lớn hơn kích thước GitHub báo');
          hash.update(buf);
          fs.writeSync(out, buf);
          const p = got / asset.size;
          if (p - lastEmit >= 0.02) { lastEmit = p; this._set({ progress: Math.min(0.99, p) }); }
        }
      } finally { fs.closeSync(out); }
      if (got !== asset.size) throw new Error('tệp tải về không đủ dung lượng');
      if (hash.digest('hex') !== asset.sha256) throw new Error('mã băm SHA-256 không khớp với GitHub');
      fs.renameSync(part, final);
      this.file = final;
      this._ready(version);
    } catch (err) {
      fs.rmSync(part, { force: true });
      this.file = '';
      this._set({ status: 'error', progress: 0, message: `Không tải được bản ${version}: ${err && err.message ? err.message : 'lỗi mạng'}.` });
      this._releaseEvent({ type: 'error', version, message: this.state.message });
    }
    return this.snapshot();
  }

  _ready(version) {
    this._set({ status: 'ready', progress: 1, message: `Bản ${version} đã sẵn sàng. Khởi động lại để cập nhật.` });
    this._releaseEvent({ type: 'ready', version, url: this.state.url });
  }

  /** Người dùng bấm "Khởi động lại để cập nhật": băm lại tệp, chạy bộ cài cập nhật im lặng rồi thoát app. */
  async installAndRestart() {
    if (this._installing) return { ok: false, message: 'Đang khởi động lại để cập nhật.' };
    if (this.state.status !== 'ready' || !this.file || !this.asset) return { ok: false, message: 'Chưa có bản cập nhật nào sẵn sàng.' };
    if (!this._installable()) return { ok: false, message: 'Bản đang chạy không phải bản đã cài bằng bộ cài, không tự cập nhật được.' };
    try {
      if (await sha256File(this.file) !== this.asset.sha256) throw new Error('mã băm thay đổi');
    } catch (err) {
      fs.rmSync(this.file, { force: true });
      this.file = '';
      this._set({ status: 'error', message: `Bộ cài đã tải không còn hợp lệ (${err.message}). Hãy kiểm tra lại.` });
      return { ok: false, message: this.state.message };
    }
    this._installing = true;
    try {
      const child = this.spawn(this.file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore', windowsHide: false });
      if (child && typeof child.unref === 'function') child.unref();
    } catch (err) {
      this._installing = false;
      this._set({ status: 'error', message: `Không chạy được bộ cài: ${err.message}` });
      return { ok: false, message: this.state.message };
    }
    this.quit();
    return { ok: true };
  }
}

module.exports = { UpdateManager, findInstallerAsset, safeAssetUrl, safeRedirect, clipNotes, MAX_BYTES, FIRST_CHECK_MS, CHECK_EVERY_MS };
