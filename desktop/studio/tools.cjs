'use strict';
/**
 * Công cụ AI dùng để làm asset. Một bộ duy nhất cho mọi AI: CLI gọi qua MCP, Gemini Web gọi qua khối gps-tool.
 * Mọi thay đổi chỉ vào bản nháp của đúng asset đang giao (`run`), trong phạm vi người dùng đã chọn. Không công cụ nào ghi vào
 * dự án, chạy lệnh hay chạy mã tuỳ ý.
 */
const crypto = require('node:crypto');
const I = require('./images.cjs');
const R = require('./raster.cjs');
const P = require('./prompts.cjs');

const VIEW = { front: { az: 0, el: 4, ortho: true }, back: { az: 180, el: 4, ortho: true }, right: { az: 90, el: 4, ortho: true }, left: { az: 270, el: 4, ortho: true }, top: { az: 0, el: 89, ortho: true }, bottom: { az: 0, el: -89, ortho: true }, three_quarter: { az: 32, el: 22 }, three_quarter_back: { az: 212, el: 22 }, above: { az: 20, el: 58 } };
const JOB_WAIT = 45_000;
const KEY = [0, 177, 64];   // nền xanh lá khi gửi ảnh trong suốt cho AI vẽ
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const S = (type, description, more = {}) => ({ type, description, ...more });

const DEFS = [
  { name: 'asset_read', for: 'both', description: 'Read the current document, or one part in full.', inputSchema: obj({ part: S('string', 'part id; omit for the whole document'), frame:S('string','2D frame id to inspect posed joints, visible bounds and event data') }) },
  { name: 'apply_ops', for: 'both', description: 'Apply a list of ops to the asset in order, all or nothing. Returns created ids and problems found.', inputSchema: obj({ ops: S('array', 'list of {"op": name, …}', { items: { type: 'object' } }), note: S('string', 'a few words for the user about this step, in their language') }, ['ops']) },
  { name: 'render_view', for: 'both', description: 'Look at the current state. Returns one labelled picture.', inputSchema: obj({ views: S('array', `3D: names from ${Object.keys(VIEW).join(', ')} or {"az":deg,"el":deg,"zoom":n}. Default: six standard views`, { items: {} }), part: S('string', '3D: frame only this part'), mode: S('string', '3D: "" textured, "clay", or "wire"'), clip: S('string', '2D action name or 3D clip id, shows frames over time'), size: S('number', 'pixels per view, 192 to 1024'), region: S('object', '2D: {x,y,w,h} zooms into this area') }) },
  { name: 'check_asset', for: 'both', description: 'Run the technical check: broken mods, holes, size, budget, floating pieces, seams, jitter.', inputSchema: obj({}) },
  { name: 'studio_help', for: 'both', description: 'Reference text. Topics: ops, shapes, mods, anim, image.', inputSchema: obj({ topic: S('string', 'topic') }) },
  { name: 'mesh_create', for: 'model', description: 'Store a hand-made mesh when no shape fits. Returns a blob id for src {"kind":"mesh","blob":id}. Prefer shapes and mods: they stay editable.', inputSchema: obj({ verts: S('array', '[[x,y,z],…] metres, at most 20000', { items: { type: 'array', items: { type: 'number' } } }), faces: S('array', '[[i,j,k,…],…] counter-clockwise seen from outside', { items: { type: 'array', items: { type: 'integer' } } }), smooth: S('boolean', 'smooth shading') }, ['verts', 'faces']) },
  { name: 'freeze_part', for: 'model', description: 'Bake all mods of a part into a plain mesh. Only when the user asks for it or you must edit single vertices.', inputSchema: obj({ part: S('string', 'part id') }, ['part']) },
  { name: 'texture_make', for: 'model', description: 'Paint a texture with the 2D ops (see studio_help topic "image") and get its blob id for set_material texture. Start empty or from an existing texture. The part needs a uv mod: mode "box" repeats a seamless texture, mode "smart" gives every face its own area.', inputSchema: obj({ size: S('integer', 'pixels, 16 to 1024, default 128'), from: S('string', 'blob id to continue from'), pixel: S('boolean', 'hard pixels, no smoothing'), ops: S('array', '2D ops on layer "lop-1", frame "f1"', { items: { type: 'object' } }) }, ['ops']) },
  { name: 'bake_texture', for: 'model', description: 'Give one part its own texture: unwraps it, bakes its present colour and optional contact shadows (ambient occlusion) into an image, and assigns it. Good base for hand-painted and retro styles.', inputSchema: obj({ part: S('string', 'part id'), size: S('integer', '64 to 2048'), ao: S('number', 'shadow strength 0 to 1') }, ['part']) },
  { name: 'image_generate', for: 'art', description: 'Ask the image AI (Gemini) for a new picture from a description, optionally with the current image as reference. Returns a blob id to use with the paste op, or set_material texture. Slow (up to 2 minutes).', inputSchema: obj({ prompt: S('string', 'full visual description in English: subject, style, composition, background'), use_current: S('boolean', 'send the current image as reference') }, ['prompt']) },
  { name: 'image_edit', for: 'image-art', description: 'Ask the image AI (Gemini) to change one region. The result is put back on the layer; pixels outside the region stay identical.', inputSchema: obj({ prompt: S('string', 'what to change, in English'), region: S('object', '{x,y,w,h}; omit for the whole image'), layer: S('string', 'layer id'), frame: S('string', 'frame id') }, ['prompt']) },
  { name: 'job_wait', for: 'art', description: 'Wait for a slow image job that returned a job id.', inputSchema: obj({ job: S('string', 'job id') }, ['job']) },
  { name: 'library', for: 'both', description: 'See other assets of the project, to match their look. Without id: list. With id: a picture of it.', inputSchema: obj({ id: S('string', 'asset id') }) },
  { name: 'save_variant', for: 'variants', description: 'Store the current state as one finished version and return the asset to the original.', inputSchema: obj({ name: S('string', 'short name in the user\'s language') }, ['name']) },
  { name: 'finish', for: 'both', description: 'End your work with a short message to the user.', inputSchema: obj({ note: S('string', '1 to 3 plain sentences, in the user\'s language') }, ['note']) }
];

const num = (v, a, b, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(b, Math.max(a, Number(v))) : d);

class StudioTools {
  /** svc: StudioService · art(): hàm vẽ ảnh ({prompt, image, signal}) → Buffer, hoặc null khi chưa nối Gemini. */
  constructor(svc, { art = () => null, jobWait = JOB_WAIT } = {}) { Object.assign(this, { svc, art, jobWait }); this.jobs = new Map(); }
  /** `run` là lượt đang chạy: { id, variants, finish(note), signal }. */
  list(run) {
    const doc = this.svc.docOf(run.id, 'draft'), art = !!this.art();
    const ok = t => t.for === 'both' || t.for === doc.kind || (t.for === 'art' && art) || (t.for === 'image-art' && art && doc.kind === 'image') || (t.for === 'variants' && run.variants > 1);
    return DEFS.filter(ok).map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
  }
  async call(name, args, run) {
    if (run.stopped) return { text: 'The user stopped this run. Stop working now.', isError: true };
    if (!this.list(run).some(t => t.name === name)) return { text: `No tool "${name}". Available: ${this.list(run).map(t => t.name).join(', ')}.`, isError: true };
    try { run.touched?.(name); return await this[name](args && typeof args === 'object' ? args : {}, run); }
    catch (e) { return { text: `Error: ${e.message}`, isError: true }; }
  }
  doc(run) { return this.svc.docOf(run.id, 'draft'); }

  asset_read(a, run) {
    const d=this.doc(run);
    if(d.kind==='image'&&a.frame){
      const f=d.frames.find(f=>f.id===a.frame);
      if(!f)return {text:'Unknown frame',isError:true};
      const poses=require('./anim.cjs').cutPose(d,f.id);
      const joints=d.layers.filter(l=>l.joint).map(l=>{
        const {cos,sin,x,y,angle}=poses.get(l.id),j=l.joint;
        return {layer:l.id,parent:j.parent,x:x+cos*j.x-sin*j.y,y:y+sin*j.x+cos*j.y,angle,cel:!!f.cels[l.id]};
      });
      const bounds=I.opaqueBox(require('./imagedoc.cjs').flatten(d,f.id,this.svc.io));
      return {text:JSON.stringify({frame:f.id,ms:f.ms,bounds,hitbox:f.hitbox,event:f.event,joints})};
    }
    const doc = d, text = P.compact(doc, { max: 40_000, part: doc.kind === 'model' && a.part ? String(a.part) : '' });
    return text ? { text } : { text: `No part "${a.part}".`, isError: true };
  }
  async apply_ops(a, run) {
    let ops = a.ops;
    if (typeof ops === 'string') ops = JSON.parse(ops);
    if (ops && !Array.isArray(ops) && typeof ops === 'object') ops = [ops];
    if (!Array.isArray(ops) || !ops.length) return { text: 'ops must be a non-empty list.', isError: true };
    const r = this.svc.applyDraft(run.id, ops, a.note);
    const out = { ok: true, ...(r.created?.length ? { created: r.created } : {}) };
    if(r.doc.kind==='image'){
      out.frames=r.doc.frames.length;
      out.joints=r.doc.layers.filter(l=>l.joint).length;
      out.poses=(r.doc.poses||[]).map(p=>p.name);
      out.actions=r.doc.tags.map(t=>t.name);
    }
    if (r.doc.kind === 'model' && this.svc.worker.available()) {
      const c = await this.svc.check(run.id, 'draft');
      Object.assign(out, { tris: c.tris, size: (c.size || []).map(x => Number(x.toFixed(3))) });
      const bad = c.issues.filter(i => i.level === 'error' && i.code !== 'empty');
      if (bad.length) out.problems = bad.slice(0, 12).map(i => `${i.part ? `${i.part}: ` : ''}${i.text}`);
    }
    return { text: JSON.stringify(out) };
  }
  async render_view(a, run) {
    const doc = this.doc(run), size = Math.round(num(a.size, 192, 1024, 384));
    run.looked = doc;
    if (doc.kind === 'image') {
      if(a.clip){
        const tag=doc.tags.find(t=>t.name===a.clip||t.id===a.clip);
        if(!tag)return {text:'Unknown action',isError:true};
        return this._pic(this.svc.imageSheet(doc,{size,from:tag.from,to:tag.to}),tag.name+' · '+(tag.to-tag.from+1)+' frames');
      }
      if (a.region) { const img = this._flat(doc), b = this._box(doc, a.region); return this._pic(I.encodePng(I.contactSheet([{ img: I.crop(img, b.x, b.y, b.w, b.h), label: `${b.x} ${b.y} ${b.w}x${b.h}` }], { cell: Math.max(size, 512) })), 'Region.'); }
      return this._pic(this.svc.imageSheet(doc, { size }), `${doc.w}x${doc.h}, ${doc.frames.length} frame(s).`);
    }
    if (!doc.parts.some(p => !p.hidden)) return { text: 'Nothing to show yet: the asset has no visible part.' };
    if (a.part && !doc.parts.some(p => p.id === a.part)) return { text: `No part "${a.part}".`, isError: true };
    const mode = ['clay', 'wire'].includes(a.mode) ? a.mode : '';
    if (a.clip) return this._pic(await this.svc.clipSheet(doc, String(a.clip), { size: Math.min(size, 320), view: VIEW[Array.isArray(a.views) ? a.views[0] : ''] || null }), 'Frames over time, left to right.');
    const views = Array.isArray(a.views) && a.views.length ? a.views.slice(0, 9).map(v => this._view(v)) : null;
    if (a.part || views) return this._pic(await this.svc.sheet(doc, { views: (views || [VIEW.three_quarter, VIEW.front, VIEW.right, VIEW.three_quarter_back]).map((v, i) => ({ label: `goc ${i + 1}`, ...v, ...(a.part ? { part: a.part } : {}) })), size, mode }), 'Rendered.');
    return this._pic(await this.svc.sheet(doc, { size, mode }), 'Six standard views.');
  }
  _view(v) {
    if (typeof v === 'string') { if (!Object.hasOwn(VIEW, v)) throw new Error(`unknown view "${v}" (${Object.keys(VIEW).join(', ')})`); return { ...VIEW[v], label: v.replaceAll('_', ' ') }; }
    if (v && typeof v === 'object') return { az: num(v.az, -720, 720, 30), el: num(v.el, -89, 89, 20), zoom: num(v.zoom, .2, 8, 1) };
    throw new Error('views: names or {az, el}');
  }
  _pic(png, text) { return { text, images: [{ data: png, mime: 'image/png' }] }; }
  async check_asset(_a, run) {
    const c = await this.svc.check(run.id, 'draft');
    return { text: JSON.stringify({ ...(c.tris !== undefined ? { tris: c.tris, size: c.size, parts: c.parts.map(p => ({ id: p.id, tris: p.tris })) } : { w: c.w, h: c.h, frames: c.frames }), game: c.game, issues: c.issues }) };
  }
  studio_help(a, run) { return { text: P.refText(a.topic === 'image' ? 'image' : this.doc(run).kind, String(a.topic || 'ops')) }; }
  mesh_create(a) {
    const V = a.verts, F = a.faces;
    if (!Array.isArray(V) || V.length < 3 || V.length > 20_000) throw new Error('verts: 3 to 20000 points.');
    if (!Array.isArray(F) || !F.length || F.length > 40_000) throw new Error('faces: 1 to 40000 faces.');
    const v = V.flatMap((p, i) => { if (!Array.isArray(p) || p.length !== 3 || !p.every(x => Number.isFinite(x) && Math.abs(x) < 1e4)) throw new Error(`verts[${i}] must be [x,y,z].`); return p.map(x => Math.round(x * 1e6) / 1e6); });
    F.forEach((f, i) => { if (!Array.isArray(f) || f.length < 3 || f.length > 64 || new Set(f).size !== f.length || !f.every(n => Number.isInteger(n) && n >= 0 && n < V.length)) throw new Error(`faces[${i}] is invalid.`); });
    const blob = this.svc.store.putBlob(Buffer.from(JSON.stringify({ v, f: F, c: null, uv: null, s: F.map(() => (a.smooth === true ? 1 : 0)), sharp: [] })));
    return { text: JSON.stringify({ blob, verts: V.length, faces: F.length }) };
  }
  texture_make(a) {
    const M = require('./imagedoc.cjs'), io = this.svc.io, from = a.from ? this.svc.image(String(a.from)) : null, n = Math.round(num(a.size, 16, 1024, 128));
    let doc = M.createImage({ title: 'texture', type: 'texture', w: from ? from.w : n, h: from ? from.h : n, pixel: a.pixel === true }), ops = typeof a.ops === 'string' ? JSON.parse(a.ops) : a.ops;
    doc.tile = true;
    if (from) ops = [{ op: 'paste', blob: String(a.from), replace: true }, ...(ops || [])];
    this.svc._checkBlobs(ops);
    doc = M.applyImageOps(doc, ops, { io }).doc;
    const img = M.flatten(doc, null, io), blob = this.svc.putImage(img);
    return this._pic(this.svc.imageSheet(doc, { size: 320 }), JSON.stringify({ blob, w: img.w, h: img.h, seam: Number(R.seamScore(img).toFixed(2)), note: 'seam above 1.6 shows when repeated' }));
  }
  async bake_texture(a, run) {
    this.svc.applyDraft(run.id, await this.svc.paintOps(this.doc(run), String(a.part), { size: num(a.size, 64, 2048, 256), ao: num(a.ao, 0, 1, .6) }), 'Nướng ảnh phủ');
    const p = this.doc(run).parts.find(x => x.id === a.part), m = this.doc(run).materials[p.material];
    return this._pic(this._preview(m.texture), JSON.stringify({ material: p.material, blob: m.texture }));
  }
  async freeze_part(a, run) { this.svc.applyDraft(run.id, await this.svc.freezeOps(this.doc(run), String(a.part)), 'Biến thành lưới'); return { text: 'Done. The part is now a plain mesh.' }; }
  async library(a, run) {
    const rows = this.svc.list().filter(r => r.id !== run.id);
    if (!a.id) return { text: JSON.stringify(rows.slice(0, 80).map(r => ({ id: r.id, name: r.name, kind: r.kind, type: r.type, style: r.style, set: r.set || undefined }))) };
    if (!rows.some(r => r.id === a.id)) throw new Error('no such asset.');
    const doc = this.svc.docOf(String(a.id), 'doc');
    return this._pic(await this.svc.sheet(doc, { size: 384, ...(doc.kind === 'model' ? { views: [VIEW.three_quarter, VIEW.front] } : {}) }), `${doc.name}\n${P.compact(doc.kind === 'model' ? { ...doc, parts: doc.parts.slice(0, 12), clips: [] } : doc, { max: 6000 })}`);
  }
  async save_variant(a, run) {
    let thumb = null;
    try { thumb = await this.svc.thumbOf(this.doc(run), 320); } catch { /* không có ảnh nhỏ vẫn giữ phương án */ }
    const n = this.svc.saveVariant(run.id, a.name, thumb);
    return { text: `Saved version ${n} of ${run.variants}. The asset is back to the original.${n < run.variants ? ' Make the next one.' : ' All versions are done: call finish.'}` };
  }
  finish(a, run) {
    const doc = this.doc(run);
    run.note = String(a.note || '').trim().slice(0, 2000);
    run.finished = true;
    // Chưa từng nhìn bản cuối: nhắc một lần. Vẫn nhận nếu AI gọi lại.
    if (run.mode === 'build' && run.looked !== doc && !run.reminded) { run.reminded = true; run.finished = false; return { text: 'You have not looked at the final state. Call render_view, fix what is wrong, then call finish again.', isError: true }; }
    return { text: 'Done. Do not call more tools.' };
  }

  /* ---------- ảnh do AI vẽ ---------- */
  _flat(doc, frame = null) { return require('./imagedoc.cjs').flatten(doc, frame, this.svc.io); }
  _box(doc, r) {
    if (!r) return { x: 0, y: 0, w: doc.w, h: doc.h };
    const x = Math.round(num(r.x, 0, doc.w - 1, 0)), y = Math.round(num(r.y, 0, doc.h - 1, 0));
    return { x, y, w: Math.round(num(r.w, 1, doc.w - x, doc.w - x)), h: Math.round(num(r.h, 1, doc.h - y, doc.h - y)) };
  }
  /** Việc chậm: chờ một lúc, chưa xong thì trả mã để AI hỏi lại (máy khách MCP có giới hạn thời gian). */
  async _job(run, work) {
    const id = crypto.randomBytes(4).toString('hex'), job = { run: run.id, p: null };
    job.p = work().then(v => ({ v }), e => ({ e }));
    this.jobs.set(id, job);
    return this._settle(id, job);
  }
  async _settle(id, job) {
    let timer;
    const r = await Promise.race([job.p, new Promise(res => { timer = setTimeout(res, this.jobWait, null); })]);
    clearTimeout(timer);
    if (!r) return { text: `Still drawing. Call job_wait with job "${id}".` };
    this.jobs.delete(id);
    if (r.e) throw r.e;
    return r.v;
  }
  job_wait(a, run) { const j = this.jobs.get(String(a.job)); if (!j || j.run !== run.id) throw new Error('no such job.'); return this._settle(String(a.job), j); }
  async _draw(prompt, image, run) {
    const draw = this.art();
    if (!draw) throw new Error('The image AI is not connected.');
    return this.svc.addImage(await draw({ prompt, image, signal: run.signal }));
  }
  _preview(blob) { const img = this.svc.image(blob), k = Math.min(1, 768 / Math.max(img.w, img.h)); return I.encodePng(k < 1 ? I.resize(img, img.w * k, img.h * k) : img); }
  image_generate(a, run) {
    const prompt = String(a.prompt || '').trim().slice(0, 4000), doc = this.doc(run);
    if (!prompt) throw new Error('prompt is empty.');
    const ref = a.use_current === true ? (doc.kind === 'image' ? Promise.resolve(I.encodePng(this._opaque(this._big(this._flat(doc,this.svc.session(run.id).draft?.scope?.frame))))) : this.svc.render(doc, [VIEW.three_quarter], { size: 768 }).then(x => x[0])) : Promise.resolve(null);
    return this._job(run, async () => { const r = await this._draw(prompt, await ref, run); return { ...this._pic(this._preview(r.blob), JSON.stringify({ blob: r.blob, w: r.w, h: r.h })) }; });
  }
  _big(img) { const k = Math.max(1, Math.floor(768 / Math.max(img.w, img.h))); return k > 1 ? I.resize(img, img.w * k, img.h * k, { nearest: true }) : img; }
  /** Bỏ nền xanh đã thêm khi gửi. AI không giữ nền xanh thì để nguyên ảnh, không đoán. */
  _unkey(img, soft) {
    const r = R.removeBackground({ ...img, data: img.data.slice() }, { tolerance: 70, soft }), bg = r.background ? R.rgba(r.background) : null;
    if (!bg || Math.hypot(bg[0] - KEY[0], bg[1] - KEY[1], bg[2] - KEY[2]) > 90) return img;
    const out = { ...img, data: img.data.slice() }, d = out.data;
    R.removeBackground(out, { tolerance: 70, soft });
    for (let i = 0; i < d.length; i += 4) if (Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]) <= 60) d[i + 3] = 0;   // lỗ hổng bên trong hình
    return out;
  }
  _opaque(img) { const out = I.create(img.w, img.h, [...KEY, 255]); return I.blit(out, img, 0, 0); }
  image_edit(a, run) {
    const doc = this.doc(run), scope = this.svc.session(run.id).draft.scope, prompt = String(a.prompt || '').trim().slice(0, 3000);
    if (!prompt) throw new Error('prompt is empty.');
    const want = this._box(doc, a.region || scope?.region), layer = String(a.layer || scope?.layers?.[0] || doc.layers[0].id), frame = String(a.frame || scope?.frame || doc.frames[0].id);
    const f = doc.frames.find(x => x.id === frame), l = doc.layers.find(x => x.id === layer);
    if (!f || !l) throw new Error('no such layer or frame.');
    // Gửi rộng hơn vùng cần sửa để AI vẽ khớp với xung quanh.
    const m = Math.round(Math.max(want.w, want.h) * .35), x0 = Math.max(0, want.x - m), y0 = Math.max(0, want.y - m), box = { x: x0, y: y0, w: Math.min(doc.w, want.x + want.w + m) - x0, h: Math.min(doc.h, want.y + want.h + m) - y0 };
    const cel = f.cels[layer] ? this.svc.image(f.cels[layer]) : I.create(doc.w, doc.h), cut = I.crop(cel, box.x, box.y, box.w, box.h);
    let clear = false;
    for (let i = 3; i < cut.data.length && !clear; i += 4) clear = cut.data[i] < 250;
    const full = `Edit the attached image. ${prompt}\nChange only the part from ${Math.round((want.x - box.x) / box.w * 100)}% to ${Math.round((want.x + want.w - box.x) / box.w * 100)}% of the width and ${Math.round((want.y - box.y) / box.h * 100)}% to ${Math.round((want.y + want.h - box.y) / box.h * 100)}% of the height. Keep everything else, the framing, the aspect ratio and the art style exactly as they are.${clear ? ' Keep the flat green background exactly the same flat green.' : ''}`;
    return this._job(run, async () => {
      const r = await this._draw(full, I.encodePng(this._big(clear ? this._opaque(cut) : cut)), run);
      let img = I.resize(this.svc.image(r.blob), box.w, box.h);
      if (clear) img = this._unkey(img, !doc.pixel);
      const blob = this.svc.putImage(img), ops = [{ op: 'paste', blob, x: box.x, y: box.y, layer, frame, region: want, replace: true }];
      if (doc.pixel) ops.push({ op: 'quantize', layer, frame, region: want, ...(doc.palette.length ? {} : { colors: 24 }) });
      this.svc.applyDraft(run.id, ops, 'Vẽ lại một vùng');
      const now = this.doc(run);
      run.looked = now;
      return this._pic(I.encodePng(I.contactSheet([{ img: I.crop(this._flat(now, frame), box.x, box.y, box.w, box.h), label: 'ket qua' }], { cell: 640 })), 'Region replaced. Look at the result.');
    });
  }
}

module.exports = { StudioTools, DEFS, VIEW };
