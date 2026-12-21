'use strict';
/**
 * Trung tâm của Studio: giữ các asset đang mở, chạy lệnh (tay người dùng và agent đi chung một đường), hoàn tác, bản nháp của
 * agent, dựng hình qua Blender, xem trước, chấm, nhập và xuất. Không biết gì về giao diện hay CLI.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const D = require('./document.cjs');
const M = require('./imagedoc.cjs');
const Engines = require('./engine2d.cjs');
const I = require('./images.cjs');
const R = require('./raster.cjs');
const C = require('./catalog.cjs');
const A = require('./anim.cjs');
const { uiSchema } = require('./schema.cjs');
const { StudioStore, writeAtomic, sanitize } = require('./store.cjs');

const MAX_UNDO = 200;
const MERGE_MS = 1500;
const SAVE_MS = 500;
const THUMB_MS = 2500;
const MAX_CHAT = 200;
const IMPORT_3D = /\.(glb|gltf|obj|fbx|stl|blend)$/i;
/** Mẫu xuất theo engine: đuôi tệp, tiền tố tên, quy ước riêng (trục và tỉ lệ nằm trong worker.py). */
const ENGINES = { godot: 'glb', unity: 'fbx', unreal: 'fbx' };
const EXPORTS = { model: ['godot', 'unity', 'unreal', 'godot_lod', 'unity_lod', 'unreal_lod', 'glb', 'fbx', 'obj', 'blend', 'png'], image: ['png', 'sheet', 'frames', 'godot2d', 'rig2d', 'unity2d', 'unreal2d'] };
const VIEWS = [
  { label: '3/4 truoc', az: 32, el: 22 }, { label: 'truoc', az: 0, el: 4, ortho: true }, { label: 'phai', az: 90, el: 4, ortho: true },
  { label: '3/4 sau', az: 212, el: 22 }, { label: 'tren', az: 0, el: 89, ortho: true }, { label: 'nhin chech tu tren', az: 20, el: 58 }
];
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rid = n => crypto.randomBytes(n).toString('hex');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

// Blender xuất Closest thành NEAREST_MIPMAP_NEAREST. Studio giữ nguyên từng điểm ảnh
// cả khi thu nhỏ. Chỉ sửa khối JSON của GLB thường, giữ nguyên dữ liệu nhị phân.
function pixelGlb(data) {
  const end = 20 + data.readUInt32LE(12);
  const gltf = JSON.parse(data.toString('utf8', 20, end));
  if (!gltf.samplers?.length) return data;
  for (const sampler of gltf.samplers) sampler.minFilter = sampler.magFilter = 9728;
  const json = Buffer.from(JSON.stringify(gltf));
  const pad = Buffer.alloc((4 - json.length % 4) % 4, 32);
  const file = Buffer.concat([data.subarray(0, 20), json, pad, data.subarray(end)]);
  file.writeUInt32LE(file.length, 8);
  file.writeUInt32LE(json.length + pad.length, 12);
  return file;
}

class StudioService {
  /**
   * worker: BlenderWorker · getRoot(): thư mục dự án hoặc null · emit(type, payload) · writeTarget(root, rel) → đường dẫn ghi đã kiểm tra
   * toPng(buf): đổi ảnh JPEG/WebP… sang PNG (Electron nativeImage).
   */
  constructor({ dir, worker, getRoot = () => null, emit = () => {}, writeTarget, toPng = null, now = Date.now, saveMs = SAVE_MS, thumbMs = THUMB_MS }) {
    Object.assign(this, { dir, worker, getRoot, emit, writeTarget, toPng, now, saveMs, thumbMs });
    this.store = new StudioStore(dir);
    this.games = new (require('./game-project.cjs').GameProjects)(this);
    this.opened = new Map();
    this._images = new Map();
    this._busyTmp = new Set();
    this.external = new Map();
    this.io = { get: b => this.image(b), put: img => this.putImage(img) };
    this.styleFile = path.join(dir, 'styles.json');
    this.customStyles = this._readStyles();
  }
  lib() { return this.store.library(this.getRoot()); }
  async _tmp(fn) {
    const name = rid(8), dir = path.join(this.dir, 'tmp', name);
    fs.mkdirSync(dir, { recursive: true });
    this._busyTmp.add(name);
    try { return await fn(dir); } finally { this._busyTmp.delete(name); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch { /* Blender còn giữ tệp: dọn lần mở sau */ } }
  }
  /** Dọn sau khi mở app: bỏ thư mục tạm của lần trước, không đụng cái đang dùng. */
  sweep() {
    const tmp = path.join(this.dir, 'tmp');
    let names = []; try { names = fs.readdirSync(tmp); } catch { /* chưa có */ }
    for (const n of names) if (!this._busyTmp.has(n)) { try { fs.rmSync(path.join(tmp, n), { recursive: true, force: true }); } catch { /* lần sau */ } }
    return this.store.sweep();
  }

  /* ---------- ảnh trong kho ---------- */
  image(blob) {
    let img = this._images.get(blob);
    if (img) { this._images.delete(blob); this._images.set(blob, img); return img; }
    img = I.decodePng(this.store.getBlob(blob));
    this._keep(blob, img);
    return img;
  }
  _keep(blob, img) {
    this._images.set(blob, img);
    let total = 0;
    for (const v of this._images.values()) total += v.data.length;
    for (const k of [...this._images.keys()]) { if (total < 400e6 || this._images.size < 2) break; total -= this._images.get(k).data.length; this._images.delete(k); }
  }
  putImage(img) { const b = this.store.putBlob(I.encodePng(img)); if (!this._images.has(b)) this._keep(b, img); return b; }
  /** Nhận ảnh từ ngoài (người dùng dán, Gemini vẽ…): kiểm tra loại thật, đổi sang PNG. */
  addImage(buf) {
    buf = Buffer.from(buf);
    const kind = I.sniff(buf);
    if (!kind) throw new Error('Không nhận ra loại ảnh.');
    let png = buf;
    if (kind !== 'image/png') { if (!this.toPng) throw new Error('Chỉ đọc được ảnh PNG.'); png = this.toPng(buf); }
    const img = I.decodePng(png);
    return { blob: this.putImage(img), w: img.w, h: img.h };
  }

  /* ---------- thư viện ---------- */
  catalog() { return { ...C.uiCatalog(this.customStyles), schema: uiSchema(), eases: D.EASES, exports: EXPORTS, blender: this.worker.available(), blenderVersion: this.worker.version || '' }; }
  list() { return this.store.list(this.lib()).map(a => { const s = this.opened.get(a.id); return { ...a, draft: s?.draft ? s.draft.state : '' }; }); }
  _changedList() { this.emit('library', this.list()); }
  create({ kind = 'model', name, type, style, w, h, pixel, set } = {}) {
    const T = C.typeOf(type, kind), S = C.styleOf(style, kind, this.customStyles);
    let doc;
    if (kind === 'image') {
      doc = M.createImage({ title: name || T.name, type: T.id, style: S.id, w: w || T.size[0], h: h || T.size[1], pixel: pixel ?? !!S.pixel, palette: Array.isArray(S.colors) ? S.colors : [] });
      doc.tile = !!T.rules.tile;
      if (T.rules.grid) doc.grid = { w: 32, h: 32 };
    } else {
      doc = D.createModel({ title: name || T.name, type: T.id, style: S.id });
      doc.budget = T.budget;
    }
    return this._adopt(doc, { set });
  }
  _adopt(doc, { set = '', chat = [] } = {}) {
    const lib = this.lib();
    if (set) doc.set = String(set).slice(0, 80);
    doc = sanitize(doc);
    this.store.save(lib, doc);
    this.opened.set(doc.id, { lib, doc, undo: [], redo: [], chat, draft: null, mergeKey: '', mergeAt: 0 });
    this._later(doc.id, 'thumb');
    this._changedList();
    return this.snapshot(doc.id);
  }
  session(id) {
    let s = this.opened.get(id);
    if (!s) {
      const lib = this.lib(), doc = this.store.load(lib, id), extra = this.store.loadExtra(lib, id);
      s = { lib, doc, undo: extra.undo, redo: extra.redo, chat: extra.chat, draft: extra.draft, mergeKey: '', mergeAt: 0 };
      this.opened.set(id, s);
    }
    return s;
  }
  snapshot(id) {
    const s = this.session(id), last = l => (l.length ? l[l.length - 1].label : ''), from = Math.max(0, s.undo.length - 40), d = s.draft;
    return {
      id, doc: s.doc, blenderOpen: this.external.has(id), undo: s.undo.length, redo: s.redo.length, undoLabel: last(s.undo), redoLabel: last(s.redo), chat: s.chat,
      history: s.undo.slice(from).map((h, i) => ({ label: h.label, by: h.by, at: h.at, n: s.undo.length - from - i })),
      draft: d && { state: d.state, by: d.by, note: d.note, scope: d.scope, doc: d.doc, steps: d.steps.slice(-60), pick: d.pick, changes: this._changes(d.base, d.doc), variants: d.variants.map(v => ({ name: v.name, thumb: v.thumb })) }
    };
  }
  _changes(a, b) {
    if (a.kind === 'model') return D.diffDocs(a, b);
    const cel = (d, id) => JSON.stringify(d.frames.map(f => f.cels[id] || 0)), old = id => a.layers.find(x => x.id === id);
    return {
      added: b.layers.filter(l => !old(l.id)).map(l => l.id), removed: a.layers.filter(l => !b.layers.some(x => x.id === l.id)).map(l => l.id),
      changed: b.layers.filter(l => old(l.id) && (cel(a, l.id) !== cel(b, l.id) || !eq(old(l.id), l))).map(l => l.id), materials: [], params: [], clips: []
    };
  }
  _changed(id) { const snap = this.snapshot(id); this.emit('asset', snap); return snap; }
  _later(id, what) {
    const s = this.opened.get(id);
    if (!s) return;
    if (what === 'save') { clearTimeout(s.saveTimer); s.saveTimer = setTimeout(() => { try { this.save(id); } catch (e) { this.emit('error', { id, message: `Chưa lưu được asset: ${e.message}` }); } }, this.saveMs); s.saveTimer.unref?.(); }
    clearTimeout(s.thumbTimer);
    s.thumbTimer = setTimeout(() => this.refreshThumb(id).catch(() => {}), this.thumbMs);
    s.thumbTimer.unref?.();
  }
  save(id) {
    const s = this.opened.get(id);
    if (!s) return;
    clearTimeout(s.saveTimer);
    s.saveTimer = null;
    this.store.save(s.lib, s.doc);
    this.store.saveExtra(s.lib, id, s);
    this._changedList();
  }
  _idle(id) { if (this.opened.get(id)?.draft?.state === 'running') throw new Error('Agent đang làm asset này. Hãy bấm Dừng trước.'); }
  close(id) { this._idle(id); const s = this.opened.get(id); if (!s) return; this.save(id); clearTimeout(s.thumbTimer); this.opened.delete(id); }
  /** Gọi khi đổi dự án hoặc thoát app (lượt agent đã được dừng trước đó). */
  closeAll() {
    this.games.reset();
    for (const [id, s] of this.opened) { try { if (s.draft?.state === 'running') s.draft.state = 'ready'; this.save(id); } catch { /* giữ bản đã lưu trước */ } clearTimeout(s.saveTimer); clearTimeout(s.thumbTimer); }
    this.external.clear();
    this.opened.clear();
    this._images.clear();
  }
  remove(id) {
    this._idle(id);
    const lib = this.session(id).lib;
    this.close(id);
    const token = this.store.trash(lib, id);
    this._changedList();
    return { token, id };
  }
  restore({ token, id }) { this.store.restore(token, id); this._changedList(); return { ok: true }; }
  duplicate(id, name, { set, style } = {}) { const d = structuredClone(this.session(id).doc); d.id = rid(8); d.name = String(name || `${d.name} (bản sao)`).slice(0, 80); if (style) d.style = style; return this._adopt(d, { set: set ?? d.set }); }
  thumb(id) { return this.store.thumb(this.lib(), id); }

  /* ---------- lệnh ---------- */
  _run(doc, ops, opt) { return doc.kind === 'image' ? M.applyImageOps(doc, ops, { ...opt, io: this.io }) : D.applyOps(doc, ops, opt); }
  _checkBlobs(ops) { for (const op of Array.isArray(ops) ? ops : []) for (const b of [op?.blob, op?.texture, op?.mask, op?.src?.blob]) if (typeof b === 'string' && b && !this.store.hasBlob(b)) throw new D.OpError('Dữ liệu ảnh hoặc lưới này không có trong Studio.'); }
  /** Lệnh của người dùng. `merge`: cùng khoá và liền nhau (đang kéo chuột / thanh trượt) thì chỉ tính một bước hoàn tác. */
  apply(id, ops, { label = '', merge = '' } = {}) {
    const s = this.session(id);
    this._checkBlobs(ops);
    const r = this._run(s.doc, ops, { actor: 'user' }), t = this.now();
    if (eq(r.doc, s.doc)) return this.snapshot(id);
    const joined = merge && s.mergeKey === merge && t - s.mergeAt < MERGE_MS && s.undo.length;
    if (!joined) this._push(s, label || ops[0].op, 'user');
    s.mergeKey = merge; s.mergeAt = t; s.doc = r.doc; s.redo = [];
    this._later(id, 'save');
    return { ...this._changed(id), created: r.created };
  }
  _push(s, label, by) { s.undo.push({ label: String(label).slice(0, 120), by, at: this.now(), doc: s.doc }); if (s.undo.length > MAX_UNDO) s.undo.shift(); s.mergeKey = ''; }
  _step(id, from, to, n = 1) {
    const s = this.session(id);
    if (!s[from].length) throw new Error(from === 'undo' ? 'Không còn gì để hoàn tác.' : 'Không còn gì để làm lại.');
    for (let i = 0; i < n && s[from].length; i++) {
      const h = s[from][s[from].length - 1];
      let doc;
      try { doc = sanitize(h.doc); } catch { throw new Error('Bước này bị hỏng nên không quay lại được.'); }
      s[from].pop();
      s[to].push({ ...h, doc: s.doc });
      s.doc = doc;
    }
    s.mergeKey = '';
    this._later(id, 'save');
    return this._changed(id);
  }
  undo(id, n = 1) { return this._step(id, 'undo', 'redo', Math.max(1, Math.min(MAX_UNDO, Number(n) || 1))); }
  redo(id) { return this._step(id, 'redo', 'undo'); }

  addChat(id, msg) {
    const s = this.session(id), m = { id: rid(6), at: this.now(), role: 'user', text: '', ...msg };
    s.chat.push(m);
    if (s.chat.length > MAX_CHAT) s.chat.splice(0, s.chat.length - MAX_CHAT);
    this._later(id, 'save');
    this._changed(id);
    return m;
  }
  patchChat(id, msgId, patch) { const m = this.session(id).chat.find(x => x.id === msgId); if (m) { Object.assign(m, patch); this._later(id, 'save'); this._changed(id); } }
  clearChat(id) { this._idle(id); this.session(id).chat = []; this._later(id, 'save'); return this._changed(id); }

  /* ---------- bản nháp của agent ---------- */
  beginDraft(id, { by = '', scope = null, note = '' } = {}) {
    const s = this.session(id);
    this._idle(id);
    if (s.draft) Object.assign(s.draft, { state: 'running', by, scope, note });   // chat tiếp trên bản nháp chưa giữ
    else s.draft = { state: 'running', by, scope, note, base: s.doc, doc: s.doc, steps: [], variants: [], pick: -1 };
    this._changed(id);
    return s.draft;
  }
  _draft(id) { const d = this.session(id).draft; if (!d) throw new Error('Không có bản nháp.'); return d; }
  _running(id) { const d = this._draft(id); if (d.state !== 'running') throw new D.OpError('Lượt này đã kết thúc.'); return d; }
  /** Lệnh của agent: chỉ chạy trên bản nháp, trong phạm vi được giao. */
  previewOps(id, ops) {
    const s=this.session(id);
    if(s.draft) throw new D.OpError('Studio · draft');
    this._checkBlobs(ops);
    const result=this._run(s.doc,ops,{actor:'agent'});
    if(eq(result.doc,s.doc))throw new D.OpError('Studio · no changes');
    this.beginDraft(id,{by:'JSON',note:'Studio Ops'});
    this.setDraftDoc(id,result.doc,'Studio Ops × '+ops.length);
    this.finishDraft(id);
    return this.snapshot(id);
  }
  applyDraft(id, ops, label = '') {
    const d = this._running(id);
    this._checkBlobs(ops);
    const r = this._run(d.doc, ops, { actor: 'agent', scope: d.scope });
    d.doc = r.doc;
    if (d.scope?.parts) d.scope = { ...d.scope, parts: [...new Set([...d.scope.parts, ...r.created])] };
    this._stepNote(d, label || ops.map(o => o.op).slice(0, 4).join(', '), ops.length);
    this._changed(id);
    return r;
  }
  _stepNote(d, text, n = 1) { d.steps.push({ at: this.now(), text: String(text).slice(0, 160), n }); if (d.steps.length > 200) d.steps.shift(); }
  /** Đưa bản nháp về một trạng thái trước đó của chính lượt này (vòng tự chấm giữ bản tốt nhất). */
  setDraftDoc(id, doc, label) { const d = this._running(id); d.doc = doc; this._stepNote(d, label); this._changed(id); }
  saveVariant(id, name, thumb) {
    const d = this._running(id);
    if (eq(d.doc, d.base)) throw new D.OpError('Phương án này chưa khác bản gốc.');
    if (d.variants.length >= 8) throw new D.OpError('Tối đa 8 phương án.');
    d.variants.push({ name: String(name || `Phương án ${d.variants.length + 1}`).slice(0, 60), doc: d.doc, thumb: thumb ? this.store.putBlob(thumb) : '' });
    d.doc = d.base;
    this._changed(id);
    return d.variants.length;
  }
  pickVariant(id, i) { const d = this._draft(id); this._idle(id); if (!d.variants[i]) throw new Error('Không có phương án này.'); d.pick = i; d.doc = d.variants[i].doc; return this._changed(id); }
  /** Agent xong lượt. auto: giữ luôn (vẫn hoàn tác được cả lượt bằng một lần bấm). */
  finishDraft(id, { note = '', auto = false } = {}) {
    const s = this.session(id), d = this._draft(id);
    if (d.variants.length && eq(d.doc, d.base)) { d.pick = 0; d.doc = d.variants[0].doc; }
    if (eq(d.doc, d.base)) { s.draft = null; this._changed(id); return { changed: false, kept: false, conflicts: [] }; }
    d.state = 'ready';
    if (note) d.note = String(note).slice(0, 400);
    if (auto && !d.variants.length) { const r = this.keepDraft(id); return { changed: true, kept: true, conflicts: r.conflicts }; }
    this._later(id, 'save');
    this._changed(id);
    return { changed: true, kept: false, conflicts: [] };
  }
  /** Nhận bản nháp. only: chỉ nhận các bộ phận này. Phần người dùng đã tự sửa trong lúc agent làm luôn được giữ. */
  keepDraft(id, only = null) {
    this._idle(id);
    const s = this.session(id), d = this._draft(id);
    const m = s.doc.kind === 'image' ? M.mergeImageDraft(d.base, s.doc, d.doc) : D.mergeDraft(d.base, s.doc, d.doc, only && only.length ? only : null);
    if (!eq(m.doc, s.doc)) { this._push(s, `AI: ${d.note || 'sửa'}`, 'agent'); s.doc = m.doc; s.redo = []; }
    s.draft = null;
    this._later(id, 'save');
    return { ...this._changed(id), conflicts: m.conflicts };
  }
  discardDraft(id) { this._idle(id); this.session(id).draft = null; this._later(id, 'save'); return this._changed(id); }

  /* ---------- dựng hình ---------- */
  look(doc) {
    const look=C.styleOf(doc.style,'model',this.customStyles).look||{};
    if(doc.hour===undefined)return look;
    const sun=Math.max(0,Math.cos((doc.hour-12)*Math.PI/12));
    return {...look,sun:.12+sun,ambient:.25+.75*sun,background:sun<.3?'#171f3c':'#9ad3f9'};
  }
  docOf(id, which) { const s = this.session(id); return which === 'draft' && s.draft ? s.draft.doc : which === 'base' && s.draft ? s.draft.base : s.doc; }
  /** Lưới của từng bộ phận cho khung xem; `have` là các khoá giao diện đã có nên không gửi lại. */
  async sync(id, have = [], which = 'doc') {
    const doc = this.docOf(id, which);
    if (doc.kind !== 'model' || !doc.parts.length) return { parts: [], ms: 0 };
    const r = await this.worker.request('sync', { doc, have });
    return { parts: r.parts, ms: r.ms };
  }
  async render(doc, views, { size = 384, mode = '', look = null, frame = null, fit = '', transparent } = {}) {
    return this._tmp(async dir => {
      const L = { ...(look || this.look(doc)), ...(transparent !== undefined ? { transparent } : {}) };
      await this.worker.request('render', { doc, size, mode, look: L, ...(frame ? { frame } : {}), ...(fit ? { fit } : {}), views: views.map((v, i) => ({ ...v, file: path.join(dir, `${i}.png`) })) }, { timeoutMs: 180_000 });
      return views.map((_, i) => fs.readFileSync(path.join(dir, `${i}.png`)));
    });
  }
  /** Một ảnh ghép có nhãn góc nhìn để AI (và người) xem cả asset trong một lần. */
  async sheet(doc, { views = null, size = 384, mode = '', title = '' } = {}) {
    if (doc.kind === 'image') return this.imageSheet(doc, { title, size });
    const v = views || [...VIEWS, ...await this._kitViews(doc)], pngs = await this.render(doc, v, { size, mode });
    return I.encodePng(I.contactSheet(pngs.map((p, i) => ({ img: I.decodePng(p), label: v[i].label || `az${v[i].az} el${v[i].el}` })), { cols: Math.min(3, v.length), cell: size, title }));
  }
  /** Ảnh các khung của một động tác, trái sang phải. */
  async clipSheet(doc, clipId, { size = 256, view = null, count = 8 } = {}) {
    const c = doc.clips?.find(x => x.id === clipId);
    if (!c) throw new Error(`Không có động tác "${clipId}" (có: ${(doc.clips || []).map(x => x.id).join(', ') || 'chưa có động tác nào'}).`);
    const n = Math.min(count, c.length + (c.loop ? 0 : 1)), at = Array.from({ length: n }, (_, i) => Math.round(i * c.length / (c.loop ? n : Math.max(1, n - 1))));
    const pngs = await this.render(doc, at.map(f => ({ ...(view || { az: 60, el: 12 }), pose: A.poseAt(doc, c, f) })), { size, fit: 'all' });
    return I.encodePng(I.contactSheet(pngs.map((p, i) => ({ img: I.decodePng(p), label: `khung ${at[i]}` })), { cols: 4, cell: size }));
  }
  /** Mọi động tác tính sẵn từng khung để Blender ghi vào tệp xuất. `suffix`: thêm đuôi -loop cho Godot. */
  _clips(doc, { suffix = false } = {}) {
    if (!doc.clips.length) return {};
    const fps = Math.min(60, Math.max(...doc.clips.map(c => c.fps))), used = new Set(), by = new Map(doc.parts.map(p => [p.id, p]));
    const moved = new Set(doc.clips.flatMap(c => c.tracks.filter(t => t.part).map(t => t.part))), world = [...moved].filter(id => by.get(id).bone || by.get(by.get(id).parent)?.bone === 'auto');
    const clips = doc.clips.filter(c => c.tracks.length || c.events.length).map(c => {
      let name = D.slug(c.name) || c.id;
      for (let i = 2; used.has(name); i++) name = `${D.slug(c.name)}-${i}`;
      used.add(name);
      const n = Math.max(1, Math.round(c.length * fps / c.fps)), turning = new Set(c.tracks.filter(t => t.bone).map(t => t.bone)), parts = new Set([...c.tracks.filter(t => t.part).map(t => t.part), ...world]);
      // Động tác chỉ có sự kiện vẫn cần một đường tĩnh để game nhận được thời lượng.
      if (!c.tracks.length) {
        if (doc.rig?.bones.length) turning.add(doc.rig.bones[0].id);
        else if (doc.parts.length) parts.add(doc.parts[0].id);
      }
      const frames = Array.from({ length: n + 1 }, (_, i) => {
        const f = i * c.length / n, v = A.values(c, f), pose = A.poseAt(doc, c, f), o = {};
        // Xương con đi theo cha nên cần ma trận của mọi xương; chỉ xương có mốc mới được ghi.
        if (turning.size) { o.bones = pose.bones; o.keyed = [...turning]; }
        if (parts.size) o.parts = Object.fromEntries([...parts].map(id => { const p = by.get(id), q = v.parts[id] || {}; return [id, world.includes(id) ? pose.parts[id] : A.trs(q.t || p.t, q.r || p.r, q.s || p.s)]; }));
        return o;
      });
      const events = c.events.map(e => ({ name: e.name, frame: e.f, seconds: e.f * n / (c.length * fps) }));
      return { name: name + (suffix && c.loop ? '-loop' : ''), frames, events };
    });
    return { fps, clips, world };
  }
  /** Mảnh ghép: thêm một hình lặp cạnh nhau để thấy chỗ hở. */
  async _kitViews(doc) {
    if (doc.type !== 'modular' || !doc.parts.some(p => !p.hidden)) return [];
    const r = await this.worker.request('check', { doc }), [x, y] = r.size, n = s => (s > .375 ? 3 : 1);
    return n(x) * n(y) > 1 ? [{ label: 'ghep thu', az: 28, el: 30, repeat: [n(x), n(y), x, y] }] : [];
  }
  imageSheet(doc, { title = '', size = 384, from=0, to=doc.frames.length-1 } = {}) {
    const count=Math.min(16,to-from+1);
    const cells=Array.from({length:count},(_,i)=>{
      const index=from+Math.round((to-from)*i/Math.max(1,count-1)),f=doc.frames[index];
      let img=M.flatten(doc,f.id,this.io);
      const scale=Math.min(1,size/Math.max(img.w,img.h));
      if(scale<1&&count>1)img=I.resize(img,Math.max(1,Math.round(img.w*scale)),Math.max(1,Math.round(img.h*scale)));
      return {img,label:doc.frames.length===1?doc.w+'x'+doc.h:index+' '+f.id};
    });
    if (doc.tile) {
      const one = M.flatten(doc,null,this.io), k = Math.min(1, 512 / Math.max(one.w, one.h)), s = k < 1 ? I.resize(one, one.w * k, one.h * k) : one, t = I.create(s.w * 3, s.h * 3);
      for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) I.blit(t, s, x * s.w, y * s.h);
      cells.push({ img: t, label: 'lap 3x3' });
    }
    const set = M.autoSet(doc, this.io);
    if (set) cells.push({ img: R.tileMap(set, doc.grid.w, doc.grid.h), label: 'ban do thu' });
    if (doc.nine) cells.push({ img: R.nineSlice(M.flatten(doc,null,this.io), doc.nine, Math.round(doc.w * 1.8), Math.round(doc.h * 1.6)), label: 'keo gian' });
    return I.encodePng(I.contactSheet(cells, { cols: Math.min(4, Math.ceil(Math.sqrt(cells.length))), cell: cells.length === 1 ? Math.max(size, 512) : size, title }));
  }
  async thumbOf(doc, size = 256) {
    if (doc.kind === 'image') { const f = M.flatten(doc, null, this.io), k = Math.min(size / f.w, size / f.h); return I.encodePng(I.resize(f, Math.max(1, f.w * k), Math.max(1, f.h * k), { nearest: doc.pixel && k >= 1 })); }
    return doc.parts.some(p => !p.hidden) ? (await this.render(doc, [{ az: 32, el: 22 }], { size, transparent: true }))[0] : null;
  }
  async refreshThumb(id) {
    const s = this.opened.get(id);
    if (!s || (s.doc.kind === 'model' && !this.worker.available())) return;
    const png = await this.thumbOf(s.doc);
    if (!png || this.opened.get(id) !== s) return;
    this.store.saveThumb(s.lib, id, png);
    this._changedList();
  }
  async check(id, which = 'doc') {
    const doc = this.docOf(id, which), profile = this.games.linkedProfile(id);
    return profile ? this.games.evaluate(doc, profile.limits) : this.checkDoc(doc);
  }
  async checkDoc(doc) {
    if (doc.kind === 'image') return this.checkImage(doc);
    if (!doc.parts.some(p => !p.hidden)) return { tris: 0, size: [0, 0, 0], min: [0, 0, 0], max: [0, 0, 0], parts: [], issues: [{ level: 'error', code: 'empty', text: 'Model chưa có hình nào.' }] };
    const r = await this.worker.request('check', { doc });
    return { tris: r.tris, size: r.size, min: r.min, max: r.max, parts: r.parts, issues: C.judgeModel(doc, r, C.styleOf(doc.style, 'model', this.customStyles)) };
  }
  checkImage(doc) {
    const issues = [], T = C.typeOf(doc.type, 'image'), add = (level, code, text) => issues.push({ level, code, text });
    // Only the first composite needs to survive the pass over the timeline.
    const first=M.flatten(doc,doc.frames[0].id,this.io), colors=new Set();
    let soft=0;
    const boxes=doc.frames.map((f,index)=>{
      const img=index?M.flatten(doc,f.id,this.io):first;
      if(doc.pixel)for(let i=0;i<img.data.length;i+=4){
        const a=img.data[i+3];
        if(a&&a<255)soft++;
        else if(a&&colors.size<400)colors.add(img.data[i]<<16|img.data[i+1]<<8|img.data[i+2]);
      }
      return I.opaqueBox(img);
    });
    const real=boxes.filter(Boolean),out={issues,w:doc.w,h:doc.h,frames:doc.frames.length};
    if (!real.length) { add('error', 'empty', 'Ảnh đang trống.'); return out; }
    boxes.forEach((b, i) => { if (!b && doc.type !== 'vfx') add('warn', 'empty_frame', `Khung ${i} trống.`); });
    if ((doc.tile || T.rules.tile) && boxes[0]) {
      const s = R.seamScore(first);
      if (s > 1.6) add('error', 'seam', `Lộ đường nối khi lặp (${s.toFixed(1)}, cần dưới 1.6). Dùng make_seamless.`);
      if (boxes[0].w < doc.w || boxes[0].h < doc.h) add('warn', 'tile_gap', 'Texture lặp có mép trong suốt.');
    }
    if (T.rules.steady && real.length > 1) {
      const feet = real.map(b => b.y + b.h), jump = Math.max(...feet) - Math.min(...feet), hs = real.map(b => b.h);
      if (jump > Math.max(1, doc.h * 0.03) && !/nhay|jump|bay|fly/.test(D.slug(`${doc.name} ${doc.notes}`))) add('warn', 'jitter', `Chân lệch ${jump} px giữa các khung, hình sẽ giật. Dùng align_frames.`);
      if (Math.max(...hs) / Math.max(1, Math.min(...hs)) > 1.35) add('warn', 'scale', 'Hình to nhỏ khác nhau nhiều giữa các khung.');
    }
    if (doc.pixel) {
      if (soft) add('warn', 'soft_pixels', `${soft} điểm ảnh mờ, pixel art cần mép cứng (dùng quantize).`);
      if (colors.size > 64) add('warn', 'colors', `${colors.size}${colors.size >= 400 ? '+' : ''} màu, quá nhiều cho pixel art (dùng quantize).`);
    }
    if (['icon', 'sprite', 'vfx'].includes(doc.type)) {
      const d = first.data, corners = [0, doc.w - 1, (doc.h - 1) * doc.w, doc.w * doc.h - 1];
      if (corners.every(i => d[i * 4 + 3] === 255)) add('warn', 'background', 'Ảnh còn nền đặc ở bốn góc. Dùng remove_background nếu cần nền trong suốt.');
    }
    if (T.rules.grid && doc.grid && (doc.w % doc.grid.w || doc.h % doc.grid.h)) add('error', 'grid', `Ảnh ${doc.w}×${doc.h} không chia hết cho ô ${doc.grid.w}×${doc.grid.h}.`);
    return out;
  }

  /* ---------- bộ phận ---------- */
  /** Biến cả chuỗi thao tác của bộ phận thành lưới thường. Trả danh sách lệnh để cả tay lẫn agent dùng. */
  async freezeOps(doc, part) {
    const p = doc.parts.find(x => x.id === part);
    if (!p) throw new D.OpError(`Không có bộ phận "${part}".`);
    const blob = await this._tmp(async dir => { const file = path.join(dir, 'mesh.json'); await this.worker.request('freeze', { doc, part, file }); return this.store.putBlob(fs.readFileSync(file)); });
    return [...p.mods.map(m => ({ op: 'remove_mod', part, mod: m.id })), { op: 'set_src', part, src: { kind: 'mesh', blob } }];
  }
  async freeze(id, part) {
    const doc = this.session(id).doc, ops = await this.freezeOps(doc, part);
    if (this.session(id).doc !== doc) throw new Error('Asset vừa thay đổi, hãy thử lại.');
    return this.apply(id, ops, { label: 'Biến thành lưới' });
  }

  /**
   * Cho một bộ phận ảnh phủ riêng để vẽ: trải UV không chồng nhau, nướng màu đang có (và bóng ở khe nếu `ao` > 0) vào ảnh, gắn vào
   * một vật liệu riêng. Trả danh sách lệnh để cả tay lẫn agent dùng.
   */
  async paintOps(doc, part, { size = 512, ao = 0 } = {}) {
    const p = doc.kind === 'model' && doc.parts.find(x => x.id === part);
    if (!p) throw new D.OpError(`Không có bộ phận "${part}".`);
    size = [64, 128, 256, 512, 1024, 2048].find(x => x >= Number(size)) || 2048; ao = Math.min(1, Math.max(0, Number(ao) || 0));
    const last = [...p.mods].reverse().find(m => !m.off), ready = last ? last.type === 'uv' && last.mode === 'smart' : p.src.kind === 'mesh' && p.src.smartUV === true, ops = ready ? [] : [{ op: 'add_mod', part, mod: { type: 'uv', mode: 'smart' } }];
    const next = ops.length ? D.applyOps(doc, ops).doc : doc, old = doc.materials[p.material];
    const blob = await this._tmp(async dir => {
      const color = path.join(dir, 'mau.png'), shade = ao ? path.join(dir, 'ao.png') : '';
      await this.worker.request('bake', { doc: next, before: doc, part, size, color, ao: shade, look: this.look(doc) }, { timeoutMs: 300_000 });
      const img = I.decodePng(fs.readFileSync(color)), a = shade && I.decodePng(fs.readFileSync(shade));
      for (let i = 0; i < img.data.length; i += 4) { if (a) { const k = 1 - ao * (1 - a.data[i] / 255); for (let j = 0; j < 3; j++) img.data[i + j] *= k; } img.data[i + 3] = 255; }
      return this.putImage(img);
    });
    const shared = doc.parts.some(x => x.id !== part && x.material === p.material), mat = old && !shared ? p.material : D.freeId(`${p.name || p.id} ve`, x => Object.hasOwn(doc.materials, x));
    return [...ops, { op: 'set_material', id: mat, ...(old && !shared ? {} : { name: `${old?.name || p.name} (${p.name})`.slice(0, 80), ...(old ? { metallic: old.metallic, roughness: old.roughness, emission: old.emission, alpha: old.alpha } : {}) }), color: '#ffffff', texture: blob }, ...(mat === p.material ? [] : [{ op: 'set_part', part, material: mat }])];
  }
  async preparePaint(id, part, opt) {
    const doc = this.session(id).doc, ops = await this.paintOps(doc, part, opt || {});
    if (this.session(id).doc !== doc) throw new Error('Asset vừa thay đổi, hãy thử lại.');
    return this.apply(id, ops, { label: 'Tạo ảnh phủ để vẽ' });
  }

  /* ---------- nhập / xuất ---------- */
  /** Mở bản sao riêng, chỉ nhận lưới khi người dùng bấm nhận. Không nhận đường dẫn từ giao diện. */
  async blenderCopy(id, action) {
    this._idle(id);
    const { doc } = this.session(id);
    if (doc.kind !== 'model') throw new Error('Chỉ mở được model trong Blender.');
    const previous = this.external.get(id);
    if (action === 'open') {
      const exe = this.worker.getExe();
      if (!exe) throw new Error('Chưa tìm thấy Blender.');
      const base = path.join(fs.realpathSync(this.dir),'blender-edit');
      if (!fs.existsSync(base)) fs.mkdirSync(base);
      if (fs.realpathSync(base) !== base) throw new Error('Thư mục bản sao không hợp lệ.');
      const dir = path.join(base, rid(12)), file = path.join(dir, 'amee.blend');
      fs.mkdirSync(dir);
      if (fs.realpathSync(dir) !== path.join(fs.realpathSync(this.dir),'blender-edit',path.basename(dir))) throw new Error('Thư mục bản sao không hợp lệ.');
      // Chỉ sửa hình ở dáng nghỉ. Xương và clip thuộc tài liệu gốc.
      const [copy] = await this.buildDoc({...doc, rig:null, clips:[]},'blend');
      writeAtomic(file,copy.data);
      const { blenderEnv } = require('./blender.cjs');
      if (this.opened.get(id)?.doc !== doc) throw new Error('Asset đã đổi khi đang mở bản sao.');
      const child = this.worker.spawnImpl(exe, ['--factory-startup','--disable-autoexec',file],
        {cwd:dir,env:blenderEnv(),stdio:'ignore',windowsHide:true});
      await new Promise((resolve,reject) => { child.once('error',reject); child.once('spawn',resolve); });
      child.unref();
      this.external.set(id, { file, doc, initial:sha(copy.data), pid:child.pid });
      return true;
    }
    if (action === 'cancel') { this.external.delete(id); return false; }
    if (action !== 'receive' || !previous) throw new Error('Chưa mở bản sao trong Blender.');
    const {file} = previous;
    if (!eq(previous.doc, doc)) throw new Error('Asset đã đổi trong Studio. Hoàn tác thay đổi hoặc mở bản sao mới.');
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || fs.realpathSync(file) !== file || stat.size > 300*1024*1024) throw new Error('Bản sao Blender không hợp lệ.');
    if (sha(fs.readFileSync(file)) === previous.initial) throw new Error('Hãy lưu bản sao trong Blender trước khi nhận.');
    const ops = await this._tmp(async dir => {
      const r = await this.worker.request('import', {file, dir, roundtrip:true}, {timeoutMs:180000});
      if (!r.parts.length) throw new Error('Bản sao không có lưới.');
      const changes = [], used = new Set(doc.parts.map(p=>p.id));
      for (const m of r.parts) {
        const old = doc.parts.find(p=>p.id===m.name);
        if (old?.locked || old?.hidden) continue;
        const src = {kind:'mesh',blob:this.store.putBlob(fs.readFileSync(m.file))};
        const pose = { t:m.t, r:m.r, s:m.s, parent:m.parent || null };
        if (old) {
          if (old.skin && old.skin.count !== m.count) throw new Error('Số điểm đã đổi trên lưới có trọng số.');
          changes.push({op:'replace_mesh', part:old.id, src, ...pose});
        } else {
          const id = D.freeId(m.name, x=>used.has(x));
          used.add(id);
          changes.push({op:'add_part',id,name:m.name,src,...pose});
        }
      }
      return changes;
    });
    this._idle(id);
    if (this.opened.get(id)?.doc !== doc || this.external.get(id) !== previous) throw new Error('Asset đã đổi khi đang nhận lưới.');
    if (!ops.length) throw new Error('Không có bộ phận nào sửa được.');
    this.apply(id,ops,{label:'Nhận từ Blender'});
    this.external.delete(id);
    return false;
  }
  _importParts(file, opt = {}) {
    return this._tmp(async dir => {
      const r = await this.worker.request('import', { file, dir, ...opt }, { timeoutMs: 180_000 });
      const ops = [], mats = new Map(), used = new Set(), ids = new Set(), round = v => v.map(x => Math.round(x * 1e6) / 1e6);
      const boneIds = new Map(), bones = [];
      for (const b of r.rig || []) {
        const id = D.freeId(b.id, x => bones.some(v => v.id === x));
        bones.push({ ...b, id, parent: boneIds.get(b.parent) || null });
        boneIds.set(b.id, id);
      }
      if (bones.length) ops.push({ op: 'set_rig', rig: { bones } });
      for (const p of r.parts) {
        let material = null;
        if (p.material) {
          const key = JSON.stringify(p.material);
          if (!mats.has(key)) {
            const id = D.freeId(p.material.name || 'vat-lieu', x => used.has(x)), { texture, ...m } = p.material;
            used.add(id); mats.set(key, id);
            ops.push({ op: 'set_material', id, ...m, texture: texture ? this.addImage(fs.readFileSync(texture)).blob : null });
          }
          material = mats.get(key);
        }
        const id = D.freeId(p.name, x => ids.has(x));
        ids.add(id);
        ops.push({ op: 'add_part', id, name: p.name, bone: p.skin ? 'auto' : null, t: round(p.t), r: round(p.r), s: round(p.s), material, src: { kind: 'mesh', blob: this.store.putBlob(fs.readFileSync(p.file)) } });
        if (p.skin) {
          for (const row of Object.values(p.skin.rows)) for (const pair of row) pair[0] = boneIds.get(pair[0]);
          ops.push({ op: 'set_weights', part: id, ...p.skin });
        }
      }
      return ops;
    });
  }
  /** Lưới dày dựng từ ảnh ⇒ asset một khối đứng trên sàn, đã giảm còn `faces` tam giác. */
  async importScan(file, { name, type, style, size = 1, faces, color = '#a0a0a0', image, clean = true, keep = () => true }) {
    const T = C.typeOf(type, 'model'), S = C.styleOf(style, 'model', this.customStyles), n = Math.max(200, Math.min(100_000, Math.trunc(Number(faces)) || T.budget));
    const ops = (await this._importParts(file, { faces: n, size, clean, unwrap:!!image })).filter(o => o.op === 'add_part');
    if (!ops.length) throw new Error('Không dựng được hình từ ảnh này. Hãy thử ảnh rõ khối hơn.');
    if (!keep()) throw new Error('Đã dừng.');
    const material = { op: 'set_material', id: 'than', color, roughness: .7 };
    let pose;
    if (image) {
      const mesh = JSON.parse(this.store.getBlob(ops[0].src.blob).toString('utf8'));
      const {texture, ...match} = await require('./scan-color.cjs').colorScan(mesh, image, keep);
      if (!keep()) throw new Error('Đã dừng.');
      pose = {...match, colored: !!texture};
      if (texture) {
        // tidy_scan đã trải UV. Giữ bố cục này để vẽ trực tiếp ở độ phân giải gốc.
        ops[0].src = {...ops[0].src, smartUV:true};
        Object.assign(material, {color:'#ffffff', texture:this.putImage(texture)});
      }
    }
    const doc = D.applyOps(D.createModel({ title: String(name || 'Từ ảnh').slice(0, 80), type: T.id, style: S.id }), [
      {op:'set_meta',budget:Math.max(T.budget,n)}, material,
      { ...ops[0], id: 'khoi', name: 'Khối', material: 'than' }
    ]).doc;
    return {...this._adopt(doc),pose};
  }
  async importFile(file) {
    const name = path.basename(file).replace(/\.[^.]+$/, '').slice(0, 80) || 'Asset', st = fs.statSync(file);
    if (!st.isFile() || st.size > 300 * 1024 * 1024) throw new Error('Tệp quá lớn (tối đa 300 MB).');
    if (/\.ameeasset$/i.test(file)) return this._adopt(this.store.unpack(fs.readFileSync(file)));
    if (IMPORT_3D.test(file)) {
      const ops = await this._importParts(file);
      if (!ops.length) throw new Error('Tệp không có lưới nào.');
      let doc = D.createModel({ title: name, type: 'prop', style: 'pbr' });
      for (let i = 0; i < ops.length; i += 100) doc = D.applyOps(doc, ops.slice(i, i + 100)).doc;
      doc.budget = 50_000;
      return this._adopt(doc);
    }
    return this.importImage(fs.readFileSync(file), name);
  }
  importImage(buf, name = 'Ảnh', opt = {}) {
    const img = this.addImage(buf), small = Math.max(img.w, img.h) <= 256;
    const doc = M.createImage({ title: name, type: opt.type || (small ? 'sprite' : 'illustration'), style: opt.style || (small ? 'pixel' : 'painted'), w: img.w, h: img.h, pixel: opt.pixel ?? small });
    return this._adopt(M.applyImageOps(doc, [{ op: 'set_cel', layer: 'lop-1', frame: 'f1', blob: img.blob }], { io: this.io }).doc, { set: opt.set });
  }
  async lodLevels(doc) {
    if (doc.kind !== 'model' || doc.rig || doc.clips.length) throw new Error('LOD chỉ dùng cho model tĩnh.');
    const base = await this.worker.request('check', {doc});
    const levels = [{doc, tris:base.tris}];
    for (const ratio of [.5,.2]) {
      // Dữ liệu dựng tạm. Không thay tài liệu, cả khi có bộ phận khoá.
      const parts = doc.parts.map((p,i) => {
        if (p.hidden || base.parts[i].tris < 24) return p;
        const keep = Math.max(ratio, 12/base.parts[i].tris);
        return {...p, mods:[...p.mods, {type:'decimate', ratio:keep}]};
      });
      const level = {...doc, parts};
      const check = await this.worker.request('check',{doc:level});
      if (check.parts.some((p,i)=>p.broken || (base.parts[i].tris && !p.tris))) throw new Error('Không giảm được lưới của model này.');
      if (check.tris >= levels.at(-1).tris) throw new Error('Lưới quá ít tam giác để tạo thêm mức chi tiết.');
      levels.push({doc:level,tris:check.tris});
    }
    return levels;
  }
  async previewLod(id) {
    const levels = await this.lodLevels(this.session(id).doc), images = [];
    for (const {doc,tris} of levels) {
      const [img] = await this.render(doc,[{az:32,el:22}],{size:300});
      images.push({tris, png:img.toString('base64')});
    }
    return images;
  }
  async buildLod(doc, engine) {
    const levels = await this.lodLevels(doc), files = [];
    for (const [i,level] of levels.entries()) {
      const [file] = await this.buildDoc(level.doc,engine,i);
      files.push(file);
    }
    if (engine === 'godot') {
      const scene = ['[gd_scene load_steps=4 format=3]', ...files.map((f,i)=>
        `[ext_resource type="PackedScene" path="${f.name}" id="${i+1}"]`), '[node name="Amee" type="Node3D"]'];
      for (const i of [0,1,2]) {
        scene.push(`[node name="LOD${i}" parent="." instance=ExtResource("${i+1}")]`,
          `[node name="Mesh_LOD${i}" parent="LOD${i}" index="0"]`,
          'visibility_range_begin = '+[0,10,30][i]+'.0', 'visibility_range_end = '+[10,30,0][i]+'.0');
      }
      files.push({name:D.slug(doc.name)+'.tscn',data:Buffer.from(scene.join('\n')+'\n')});
    }
    return files;
  }
  /** Tạo các tệp xuất: [{ name, data }] */
  async build(id, format) { return this.buildDoc(this.session(id).doc, format); }
  async buildDoc(doc, format, lod = null) {
    const base = D.slug(doc.name);
    if (format === 'ameeasset') return [{ name: `${base}.ameeasset`, data: this.store.pack(doc) }];
    if (!EXPORTS[doc.kind].includes(format)) throw new Error('Định dạng này không dùng được cho asset đang chọn.');
    if (doc.kind === 'image') return this._buildImage(doc, format, base);
    if (!doc.parts.some(p => !p.hidden)) throw new Error('Model chưa có hình nào để xuất.');
    if (format.endsWith('_lod')) return this.buildLod(doc, format.slice(0,-4));
    if (format === 'png') return [{ name: `${base}.png`, data: (await this.render(doc, [{ az: 32, el: 22 }], { size: 1024, transparent: true }))[0] }];
    const engine = ENGINES[format] ? format : '', ext = ENGINES[format] || format;
    const prefix = engine === 'unreal' ? `${doc.rig ? 'SK' : 'SM'}_${base.split('-').map(x => x[0].toUpperCase() + x.slice(1)).join('')}` : base;
    return this._tmp(async dir => {
      const name = lod === null ? prefix : prefix + '_LOD' + lod;
      const look = this.look(doc), file = path.join(dir, `${name}.${ext}`);
      const animation = ext === 'obj' ? {} : this._clips(doc, { suffix: engine === 'godot' });
      await this.worker.request('export', { doc, engine, file, look, lod, ...animation }, { timeoutMs: 300_000 });
      const files = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile()).map(e => {
        const src = path.join(dir, e.name), data = fs.readFileSync(src);
        return { name: e.name, data: src === file && format === 'glb' && look.pixel ? pixelGlb(data) : data };
      });
      const events = (animation.clips || []).flatMap(c => c.events.map(e => ({ clip: c.name, ...e })));
      if (events.length) files.push({ name: name + '.events.json', data: Buffer.from(JSON.stringify({ version: 1, events }, null, 2)) });
      return files;
    });
  }
  _buildImage(doc, format, base) {
    const json = o => Buffer.from(JSON.stringify(o, null, 2));
    if (format === 'frames') return doc.frames.map((f, i) => ({ name: `${base}_${String(i).padStart(2, '0')}.png`, data: I.encodePng(M.flatten(doc, f.id, this.io)) }));
    if (format === 'rig2d') return Engines.rig(doc,base,this.io,M.masked);
    const meta = { name: doc.name, ...(doc.world?{world:doc.world,parallax:[0,.22,.5,1]}:{}), width: doc.w, height: doc.h, pixel: doc.pixel, ...(doc.grid ? { grid: doc.grid } : {}), ...(doc.auto ? { autotile: { ...doc.auto, columns: 4, rows: 4, bits: { topLeft: 8, topRight: 4, bottomLeft: 2, bottomRight: 1 } } } : {}), ...(doc.nine ? { nineSlice: doc.nine } : {}) };
    if (format !== 'png') {
      const s = M.sheet(doc, this.io);
      const tags=Engines.actions(doc);
      const files=[{name:base+'.png',data:I.encodePng(s.img)},{name:base+'.json',data:json({...meta,kit:doc.kit,columns:s.cols,rows:s.rows,frames:s.frames,animations:format==='sheet'?doc.tags:tags,states:doc.game?.states})}];
      if(doc.kit?.kind==='sound')files.push({name:base+'.wav',data:require('./game-kit.cjs').wav(doc.kit)});
      if(doc.mapStudio)files.push(...require('./map-studio.cjs').pack(this,doc,base));
      if(format==='godot2d')files.unshift(Engines.godot(base,s.frames,tags));
      if(format==='unreal2d')files.push(Engines.paper(base,s));
      if(format==='unity2d')files.push({name:'AmeeSpriteImporter.cs.txt',data:fs.readFileSync(path.join(__dirname,'AmeeSpriteImporter.cs.txt'))});
      return files;
    }
    const png = { name: `${base}.png`, data: I.encodePng(M.flatten(doc, null, this.io)) };
    return doc.grid || doc.nine ? [png, { name: `${base}.json`, data: json(meta) }] : [png];
  }
  /** Ghi vào dự án (mặc định assets/amee). Tệp cũ khác nội dung được cất lại để hoàn tác. */
  async exportToProject(id, format, folder) {
    const root = this.getRoot();
    if (!root) throw new Error('Chưa mở dự án. Hãy dùng "Lưu thành tệp".');
    const session=this.session(id), files=await this.build(id,format);
    if(root!==this.getRoot() || this.opened.get(id)!==session || session.lib!==this.lib()) throw new Error('Dự án đã thay đổi. Hãy quét lại.');
    return this.writeFiles(root, files, folder);
  }
  writeFiles(root, files, folder = 'assets/amee') {
    const token = `${this.now()}-${rid(4)}`, dir = path.join(this.dir, 'replaced', token), clean = String(folder).replaceAll('\\', '/').replace(/^\/+|\/+$/g, '');
    const plan = files.map(f => { const rel = clean ? `${clean}/${f.name}` : f.name; return { rel, data: f.data, dest: this.writeTarget(root, rel) }; });
    const done = plan.map((f, i) => {
      const old = fs.existsSync(f.dest) ? fs.readFileSync(f.dest) : null, same = !!old && old.equals(f.data);
      if (old && !same) writeAtomic(path.join(dir, String(i)), old);
      return { path: f.rel, same, replaced: !!old && !same, hash: sha(f.data) };
    });
    // Ghi danh sách trước: app tắt giữa chừng vẫn còn bản cũ để lấy lại.
    writeAtomic(path.join(dir, 'list.json'), JSON.stringify({ root, files: done }));
    plan.forEach((f, i) => { if (!done[i].same) writeAtomic(f.dest, f.data); });
    this._pruneReplaced();
    return { token, files: done.map(({ path: p, replaced, same }) => ({ path: p, replaced, same })) };
  }
  undoExport(token) {
    if (!/^\d+-[0-9a-f]{8}$/.test(String(token))) throw new Error('Không hoàn tác được.');
    const dir = path.join(this.dir, 'replaced', token), { root, files } = JSON.parse(fs.readFileSync(path.join(dir, 'list.json'), 'utf8'));
    if (root !== this.getRoot()) throw new Error('Lần xuất này thuộc dự án khác.');
    const todo = files.map((f, i) => ({ ...f, i, dest: this.writeTarget(root, f.path) })).filter(f => !f.same);
    for (const f of todo) if (!fs.existsSync(f.dest) || sha(fs.readFileSync(f.dest)) !== f.hash) throw new Error(`${f.path} đã thay đổi sau khi xuất.`);
    for (const f of todo) if (f.replaced) writeAtomic(f.dest, fs.readFileSync(path.join(dir, String(f.i)))); else fs.rmSync(f.dest);
    fs.rmSync(dir, { recursive: true, force: true });
    return { ok: true };
  }
  /** Cho Godot nhập thử. Trả null khi máy không có Godot. */
  async engineCheck(id, exe, testedFiles) {
    if (!exe) return null;
    const { checkInGodot } = require('./godot.cjs'), doc = this.session(id).doc, files = testedFiles || await this.buildDoc(doc, doc.kind === 'model' ? 'godot' : doc.frames.length>1?'godot2d':'png');
    const [r] = await this._tmp(dir => checkInGodot(exe, files, dir)), bad = [];
    if (!r.ok) bad.push('Godot không mở được tệp.');
    if (r.errors.length) bad.push(r.errors[0]);
    if (doc.kind === 'image' && doc.frames.length>1 && r.ok) {
      for(const t of Engines.actions(doc)){
        const clip=r.clips.find(c=>c.name===t.id);
        const frames=doc.frames.slice(t.from,t.to+1);
        const seconds=frames.reduce((sum,f)=>sum+f.ms,0)/1000;
        if(!clip||clip.count!==frames.length||Math.abs(clip.length-seconds)>.001)bad.push('SpriteFrames · '+t.id);
      }
    }
    if (doc.kind === 'model' && r.ok) {
      const c = await this.worker.request('check', { doc }), want = [c.size[0], c.size[2], c.size[1]];
      if (!r.meshes) bad.push('Không có lưới nào trong tệp.');
      if (want.some((v, i) => Math.abs(v - r.size[i]) > Math.max(.01, v * .02))) bad.push(`Kích thước trong Godot ${r.size.map(v => v.toFixed(2)).join(' × ')} m, trong Studio ${want.map(v => v.toFixed(2)).join(' × ')} m.`);
      // Màu đã nướng vào ảnh thì nền là trắng, nên chỉ so con số khi Godot không có ảnh; asset có ảnh phủ thì Godot cũng phải có.
      const tints = r.tints || {}, dull = c.parts.filter(p => p.tint && tints[p.id] && !tints[p.id][3] && (p.tint.some((v, i) => Math.abs(v - tints[p.id][i]) > .03) || doc.materials[doc.parts.find(q => q.id === p.id).material]?.texture));
      if (dull.length) bad.push(`Màu trong Godot khác Studio ở ${dull.length} bộ phận (${dull[0].id}).`);
      const clips = doc.clips.filter(c => c.tracks.length || c.events.length);
      const expected = clips.reduce((n, c) => n + c.events.length, 0);
      if ((r.events?.length || 0) !== expected) bad.push('Godot không đọc đủ sự kiện động tác.');
      if (r.clips.length < clips.length) bad.push(`Chỉ có ${r.clips.length}/${clips.length} động tác.`);
      const off = this._playError(doc, r.poses || {}), tall = Math.max(.01, ...c.size);
      if (off.at > tall * .02) bad.push(`Động tác "${off.clip}" phát trong Godot lệch ${off.at.toFixed(3)} m ở ${off.what}.`);
      delete r.poses; delete r.tints;
    }
    return { ok: !bad.length, text: bad.join(' ') || (doc.kind === 'model' ? `${r.tris} tam giác, ${r.meshes} lưới${r.clips.length ? `, ${r.clips.length} động tác` : ''}` : `${r.size.join(' × ')} px`), result: r };
  }
  /** Chỗ lệch xa nhất giữa động tác phát trong Godot và cách tính của Studio (mét). */
  _playError(doc, poses) {
    const { clips = [] } = this._clips(doc, { suffix: true }), list = doc.clips.filter(c => c.tracks.length || c.events.length), worst = { at: 0, clip: '', what: '' };
    clips.forEach((x, i) => {
      for (const s of poses[x.name] || []) {
        const p = A.poseAt(doc, list[i], s.q * list[i].length), ends = p.bones ? A.boneEnds(doc.rig.bones, p.bones) : {};
        const see = (id, w, g) => { if (!g) return; const d = Math.hypot(w[0] - g[0], w[2] - g[1], -w[1] - g[2]); if (d > worst.at) Object.assign(worst, { at: d, clip: list[i].name, what: id }); };
        for (const [id, e] of Object.entries(ends)) see(id, e.head, s.bones[id]);
        for (const q of doc.parts) if (q.bone !== 'auto' && !q.hidden) see(q.id, [p.parts[q.id][3], p.parts[q.id][7], p.parts[q.id][11]], s.nodes[q.id]);
      }
    });
    return worst;
  }
  _pruneReplaced() { try { const dir = path.join(this.dir, 'replaced'); for (const n of fs.readdirSync(dir).sort().slice(0, -40)) fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch { /* lần sau */ } }

  /* ---------- style riêng ---------- */
  _readStyles() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.styleFile, 'utf8')), out = {};
      for (const [id, s] of Object.entries(raw).slice(0, 60)) { const v = this._style(s); if (C.STYLE_RE.test(id) && !Object.hasOwn(C.STYLES, id) && v) out[id] = v; }
      return out;
    } catch { return {}; }
  }
  _style(s) {
    if (!s || !['model', 'image'].includes(s.kind)) return null;
    const list = v => (Array.isArray(v) ? v : []), look = s.look && typeof s.look === 'object' ? s.look : {}, n = (v, a, b, d) => (Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
    const out = { kind: s.kind, name: String(s.name || 'Style riêng').slice(0, 60), guide: String(s.guide || '').slice(0, 2000), colors: list(s.colors).filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 64), pixel: s.pixel === true, refs: list(s.refs).filter(b => this.store.hasBlob(b)).slice(0, 10), limits: {} };
    if (s.kind === 'model') out.look = { ambient: n(look.ambient, 0, 3, 0.75), sun: n(look.sun, 0, 3, 1), outline: n(look.outline, 0, 0.03, 0), ...(look.shade === 'toon' ? { shade: 'toon' } : {}), ...(look.pixel ? { pixel: true } : {}), ...(/^#[0-9a-f]{6}$/i.test(look.background) ? { background: look.background } : {}) };
    return out;
  }
  saveStyle(s) {
    const v = this._style(s);
    if (!v) throw new Error('Style không hợp lệ.');
    const id = s.id && Object.hasOwn(this.customStyles, s.id) ? s.id : D.freeId(v.name, x => Object.hasOwn(C.STYLES, x) || Object.hasOwn(this.customStyles, x));
    this.customStyles[id] = v;
    writeAtomic(this.styleFile, JSON.stringify(this.customStyles));
    return { id, ...this.catalog() };
  }
  removeStyle(id) { if (!Object.hasOwn(this.customStyles, id)) throw new Error('Không có style này.'); delete this.customStyles[id]; writeAtomic(this.styleFile, JSON.stringify(this.customStyles)); return this.catalog(); }
  /** Rút bảng màu từ ảnh mẫu. */
  paletteOf(blobs, n = 12) { return R.extractPalette(blobs.slice(0, 10).map(b => this.image(b)), n); }
}

module.exports = { StudioService, VIEWS, EXPORTS };
