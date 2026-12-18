'use strict';
/**
 * Làm cả bộ asset: một câu ⇒ danh sách ⇒ làm lần lượt (vài cái cùng lúc) ⇒ chấm cả bộ có cùng phong cách ⇒ sửa cái lạc ⇒ báo cáo.
 * Cái đầu tiên làm một mình để làm mốc phong cách cho những cái sau. Mỗi lần chỉ có một bộ; trạng thái lưu ra đĩa, mở lại app thì
 * tạm dừng và chờ người dùng bấm chạy tiếp.
 */
const fs = require('node:fs');
const C = require('./catalog.cjs');
const P = require('./prompts.cjs');
const I = require('./images.cjs');
const { writeAtomic } = require('./store.cjs');
const { isQuotaError } = require('../cli-runner.cjs');

const MAX_ITEMS = 24;
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const STATES = ['wait', 'run', 'done', 'fail'];

class StudioBatch {
  constructor({ svc, agent, file, emit = () => {}, check = null, onFinished = () => {}, now = Date.now }) {
    Object.assign(this, { svc, agent, file, emit, check, onFinished, now });
    this.state = this._read();
    this.active = new Map();
  }
  _read() {
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!s || !Array.isArray(s.items) || !s.items.length) return null;
      const b = this._clean(s);
      b.items.forEach((it, i) => { const o = s.items[i]; Object.assign(it, { asset: /^[0-9a-f]{16}$/.test(o.asset) ? o.asset : '', state: STATES.includes(o.state) ? o.state : 'wait', score: Number.isFinite(o.score) ? o.score : null, pass: o.pass === true, ...(o.off === true ? { off: true } : {}), left: (Array.isArray(o.left) ? o.left : []).slice(0, 6).map(x => str(x, 300)), error: str(o.error, 300), engine: o.engine && typeof o.engine === 'object' ? { ok: o.engine.ok === true, text: str(o.engine.text, 300) } : null }); if (it.state === 'run') it.state = 'wait'; });
      b.status = s.status === 'done' ? 'done' : 'paused'; b.verdict = this._verdict(s.verdict); b.root = typeof s.root === 'string' ? s.root : null; b.why = b.status === 'paused' ? str(s.why, 300) : '';
      return b;
    } catch { return null; }
  }
  _verdict(v) { return v && Number.isFinite(v.score) ? { score: v.score, same: v.same === true, summary: str(v.summary, 400), odd: (Array.isArray(v.odd) ? v.odd : []).slice(0, 24).map(o => ({ i: Number(o.i) || 0, problem: str(o.problem, 300) })) } : null; }
  _clean(o) {
    const kind = o.kind === 'image' ? 'image' : 'model', brain = b => (b && typeof b === 'object' ? { kind: b.kind === 'gemini' ? 'gemini' : 'cli', profileId: str(b.profileId, 80), model: str(b.model, 120), effort: str(b.effort, 40) } : null);
    const items = (Array.isArray(o.items) ? o.items : []).slice(0, MAX_ITEMS).map(x => ({ name: str(x.name, 80), type: C.typeOf(x.type, kind).id, text: str(x.text, 2000), ...(Number(x.w) && Number(x.h) ? { w: Math.round(Math.min(4096, Math.max(8, x.w))), h: Math.round(Math.min(4096, Math.max(8, x.h))) } : {}), from: /^[0-9a-f]{16}$/.test(x.from) ? x.from : '', asset: '', state: 'wait', score: null, pass: false, left: [], error: '', engine: null })).filter(x => x.name || x.text);
    const concept = o.concept && this.svc.store.hasBlob(o.concept.blob)
      ? { blob: o.concept.blob, detail: str(o.concept.detail, 3600) } : null;
    return { set: str(o.set, 80) || 'Bộ mới', brief: str(o.brief, 4000), kind, style: C.styleOf(o.style, kind, this.svc.customStyles).id, brain: brain(o.brain), judge: brain(o.judge), parallel: Math.min(3, Math.max(1, Number(o.parallel) || 2)), refs: (Array.isArray(o.refs) ? o.refs : []).filter(b => this.svc.store.hasBlob(b)).slice(0, 2), concept, items, status: 'running', verdict: null, why: '', root: this.svc.getRoot() || null };
  }
  get() { const s = this.state; return s && s.root === (this.svc.getRoot() || null) ? s : null; }
  _save() { try { if (this.state) writeAtomic(this.file, JSON.stringify(this.state)); else fs.rmSync(this.file, { force: true }); } catch { /* vẫn chạy tiếp, chỉ mất khả năng tiếp tục sau khi đóng app */ } this.emit('batch', this.get()); }

  /** Nhờ AI chia một câu thành danh sách asset. Không tạo gì cả: người dùng xem và sửa trước. */
  async plan({ text, kind, style, brain, concept }, signal, onText) {
    text = str(text, 4000);
    if (!text) throw new Error('Hãy viết bạn muốn bộ gì.');
    if (concept) text += '\nFollow the approved set design in the attached picture. ' + concept.detail;
    const ask = again => this.agent.ask(brain, P.planSet({ text, kind: kind === 'image' ? 'image' : 'model', style, styles: this.svc.customStyles }) + (again ? '\n\nReturn only the JSON object.' : ''), concept ? [this.svc.store.getBlob(concept.blob)] : [], signal, onText);
    const r = P.parseSet(await ask(false), kind) || P.parseSet(await ask(true), kind);
    if (!r) throw new Error('AI không trả về danh sách đọc được. Hãy thử lại hoặc viết cụ thể hơn.');
    return r;
  }
  start(o) {
    if (this.get()?.status === 'running') throw new Error('Đang làm một bộ khác. Hãy dừng bộ đó trước.');
    const s = this._clean(o);
    if (!s.brain) throw new Error('Chưa chọn AI.');
    if (s.items.length < 2) throw new Error('Một bộ cần ít nhất 2 asset.');
    if (s.kind === 'model' && !this.svc.worker.available()) throw new Error('Chưa tìm thấy Blender nên chưa dựng được model.');
    this.state = s;
    this._save();
    this.done = this._loop(s);
    return this.get();
  }
  /** Làm lại cả bộ theo phong cách khác, bản cũ giữ nguyên. */
  restyle({ ids, style, set, brain, judge, parallel, concept }) {
    const docs = (Array.isArray(ids) ? ids : []).slice(0, MAX_ITEMS).map(id => this.svc.store.load(this.svc.lib(), String(id)));
    if (!docs.length) throw new Error('Chưa chọn asset nào.');
    const kind = docs[0].kind, S = C.styleOf(style, kind, this.svc.customStyles);
    if (docs.some(d => d.kind !== kind)) throw new Error('Chỉ đổi phong cách được cho các asset cùng loại 3D hoặc 2D.');
    return this.start({ set: str(set, 60) || `${docs[0].set || docs[0].name} · ${S.name}`, brief: `Đổi sang phong cách ${S.name}`, kind, style: S.id, brain, judge, parallel, concept, items: docs.map(d => ({ name: d.name, type: d.type, from: d.id, text: 'Restyle this asset to the style described above. Keep what it is: same idea, proportions, size, separate pieces and their names. Change shapes, edges, shading, colours and textures as far as the style needs.' })) });
  }
  async stop(why = '') {
    const s = this.get();
    if (!s || s.status !== 'running') return s;
    Object.assign(s, { status: 'paused', why });
    for (const id of this.active.values()) this.agent.stop(id);
    this._save();
    await this.done;
    return this.get();
  }
  resume() {
    const s = this.get();
    if (!s || s.status !== 'paused') throw new Error('Không có bộ nào đang dừng.');
    Object.assign(s, { status: 'running', why: '' });
    this._save();
    this.done = (this.done || Promise.resolve()).then(() => this._loop(s));
    return s;
  }
  retry(i) {
    const s = this.get(), it = s?.items[i];
    if (!it || !['done', 'fail'].includes(it.state)) throw new Error('Không làm lại được mục này.');
    Object.assign(it, { state: 'wait', error: '', left: [], pass: false, score: null, again: true });
    s.verdict = null;
    if (s.status === 'running') this._save(); else { s.status = 'paused'; this.resume(); }
    return this.get();
  }
  clear() { if (this.get()?.status === 'running') throw new Error('Hãy dừng trước khi đóng.'); this.state = null; this._save(); return null; }
  /** Đổi dự án hoặc thoát app. */
  close() { const s = this.state; if (s?.status === 'running') { Object.assign(s, { status: 'paused', why: '' }); for (const it of s.items) if (it.state === 'run') it.state = 'wait'; try { writeAtomic(this.file, JSON.stringify(s)); } catch { /* bỏ qua */ } } }

  async _loop(s) {
    const live = () => this.state === s && s.status === 'running';
    try {
      const next = () => (live() ? s.items.findIndex(x => x.state === 'wait') : -1);
      // Cái đầu làm một mình: các cái sau nhìn theo nó.
      if (!s.items.some(x => x.state === 'done')) { const i = next(); if (i >= 0) await this._one(s, i); }
      for (;;) {
        await Promise.all(Array.from({ length: s.parallel }, async () => { for (let i = next(); i >= 0; i = next()) await this._one(s, i); }));
        if (!live() || s.items.some(x => x.state === 'wait')) { if (live()) continue; break; }
        const bad = s.verdict ? [] : await this._together(s);
        if (!live()) break;
        if (!bad.length) { if (s.items.some(x => x.state === 'wait')) continue; s.status = 'done'; break; }
        for (const { i, problem } of bad) Object.assign(s.items[i], { state: 'wait', fix: problem });
        s.fixed = true;
        this._save();
      }
    } catch (e) { if (this.state === s) Object.assign(s, { status: 'paused', why: str(e.message, 300) }); }
    if (this.state !== s) return;
    this._save();
    if (s.status === 'done') this.onFinished({ id: 'bo', name: `${s.set}: ${s.items.filter(x => x.pass).length}/${s.items.length} đạt`, status: 'done', error: '' });
  }
  /** Ảnh mẫu cho cái thứ i: cái đạt điểm cao nhất đã xong trong bộ. */
  async _anchor(s, i) {
    const best = s.items.filter((x, k) => k !== i && x.state === 'done' && x.asset).sort((a, b) => Number(b.pass) - Number(a.pass) || (b.score || 0) - (a.score || 0))[0];
    if (!best) return null;
    const doc = this.svc.session(best.asset).doc, png = doc.kind === 'model' ? (await this.svc.render(doc, [{ az: 32, el: 22 }], { size: 512 }))[0] : this.svc.imageSheet(doc, { size: 384 });
    return { blob: this.svc.store.putBlob(png), name: best.name };
  }
  async _one(s, i) {
    const it = s.items[i], svc = this.svc;
    it.state = 'run';
    this._save();
    try {
      const fix = it.fix;
      delete it.fix;
      if (!it.asset || !this._has(it.asset)) {
        it.asset = it.from ? svc.duplicate(it.from, it.name, { set: s.set, style: s.style }).id : svc.create({ kind: s.kind, name: it.name, type: it.type, style: s.style, set: s.set, w: it.w, h: it.h }).id;
      }
      this._save();
      const anchor = await this._anchor(s, i).catch(() => null), others = s.items.filter((_, k) => k !== i).map(x => x.name).join(', ');
      const context = [`This asset belongs to the set "${s.set}"${s.brief ? ` (the user asked: ${JSON.stringify(s.brief.slice(0, 600))})` : ''}. Other pieces of the set: ${others}. Make only this one. All pieces share one scale, palette, level of detail and edge treatment.`, anchor ? `The FIRST attached reference picture shows "${anchor.name}", a finished piece of the same set: match its style exactly, not its subject.` : ''].filter(Boolean).join(' ');
      const build = !fix && !it.from && !it.again, text = fix ? `Make this piece match the rest of its set: ${fix}` : it.again ? `${it.text}\n\nImprove the present version until it is right.` : it.text || it.name;
      delete it.again;
      this.active.set(i, it.asset);
      this.agent.start(it.asset, { text, brain: s.brain, judge: s.judge, concept: s.concept, images: [...(anchor ? [anchor.blob] : []), ...s.refs], auto: true, mode: build ? 'build' : 'edit', review: true, context, quiet: true });
      const r = await this.agent.runs.get(it.asset).done;
      if (!r || r.status === 'stopped') { it.state = 'wait'; if (fix) it.fix = fix; return; }
      if (r.status === 'error') {
        if (isQuotaError(r.error)) { it.state = 'wait'; if (fix) it.fix = fix; if (s.status === 'running') this._pause(s, 'Mọi tài khoản của AI này đã hết hạn mức. Chọn chạy tiếp khi hạn mức hồi lại.'); return; }
        throw new Error(r.error);
      }
      if (r.score != null) delete it.off;
      Object.assign(it, { state: 'done', score: r.score ?? it.score, pass: r.score != null ? r.pass : it.pass, left: r.score != null ? r.left : it.left, error: '' });
      if (this.check) it.engine = await this.check(it.asset).catch(e => ({ ok: false, text: e.message }));
    } catch (e) { Object.assign(it, { state: 'fail', error: str(e.message, 300) }); } finally { this.active.delete(i); if (this.state === s) this._save(); }
  }
  _has(id) { try { this.svc.session(id); return true; } catch { return false; } }
  _pause(s, why) { Object.assign(s, { status: 'paused', why }); for (const id of this.active.values()) this.agent.stop(id); this._save(); }

  /** Chấm cả bộ trên một ảnh. Trả những cái lạc phong cách để sửa (chỉ sửa một lượt). */
  async _together(s) {
    const done = s.items.map((x, i) => ({ ...x, i })).filter(x => x.state === 'done' && this._has(x.asset));
    if (done.length < 2) return [];
    s.judging = true; this._save();
    try {
      const pics = [];
      for (const x of done) { const d = this.svc.session(x.asset).doc; pics.push({ img: I.decodePng(await this.svc.thumbOf(d, 320)), label: String(x.i + 1) }); }
      const ask = async again => P.parseSetVerdict(await this.agent.ask(s.judge || s.brain, P.judgeSet({ set: s.set, kind: s.kind, style: s.style, styles: this.svc.customStyles, items: done }) + (again ? '\n\nReturn only the JSON object.' : ''), [I.encodePng(I.contactSheet(pics, { cols: Math.min(4, Math.ceil(Math.sqrt(pics.length))), cell: 320 }))]));
      const v = await ask(false) || await ask(true);
      if (!v) { s.verdict = null; s.why = 'Không đọc được kết quả chấm cả bộ.'; return []; }
      v.odd = v.odd.filter(o => done.some(x => x.i === o.i));
      if (!s.fixed && !v.same && v.odd.length) return v.odd;
      // Đã sửa một lượt mà vẫn lạc: cái đó không được tính là đạt.
      for (const { i } of done) {
        const it = s.items[i], odd = !v.same && v.odd.some(o => o.i === i);
        if (odd && it.pass) Object.assign(it, { pass: false, off: true }); else if (!odd && it.off) { it.pass = true; delete it.off; }
      }
      s.verdict = v;
      return [];
    } finally { s.judging = false; }
  }
}
module.exports = { StudioBatch, MAX_ITEMS };
