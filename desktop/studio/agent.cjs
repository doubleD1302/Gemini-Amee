'use strict';
/**
 * Agent của Studio: nhận một câu từ khung chat, cho AI làm trên bản nháp, kiểm bằng mã, nhờ một phiên AI khác xem ảnh và chấm,
 * đưa lỗi lại cho AI sửa, rồi báo người dùng. Mỗi asset một lượt tại một thời điểm, nhiều asset chạy cùng lúc được.
 */
const path = require('node:path');
const crypto = require('node:crypto');
const { CliBrain, GeminiBrain, GeminiLink } = require('./brains.cjs');
const { StudioTools, VIEW } = require('./tools.cjs');
const { StudioMcp } = require('./mcp.cjs');
const { pairedRefs } = require('./concepts.cjs');
const P = require('./prompts.cjs');

const MAX_ROUNDS = 5;
const PATCH_MS = 400;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const errors = c => c.issues.filter(i => i.level === 'error');

class StudioAgent {
  /** deps: { svc, dir, profiles, bridge, received, lang(), delivery(), env, spawnImpl, version, cli?() } */
  constructor(deps) {
    Object.assign(this, { svc: deps.svc, dir: deps.dir, profiles: deps.profiles, lang: deps.lang || (() => 'auto'), env: deps.env, spawnImpl: deps.spawnImpl });
    this.onFinished = deps.onFinished || (() => {});
    this.onCliEnd = deps.onCliEnd || (() => {});   // một lượt CLI vừa xong: đọc lại hạn mức tài khoản đó
    this.cliActive = new Set();                    // phiên CLI đang làm việc cho Studio
    this.control = deps.control;
    this.link = new GeminiLink({ bridge: deps.bridge, received: deps.received, delivery: deps.delivery });
    this.tools = new StudioTools(this.svc, { art: () => (!this.control && this.link.ready() ? o => this.link.draw(o) : null), jobWait: deps.jobWait });
    this.mcp = new StudioMcp({ list: run => this.tools.list(run), call: (n, a, run) => this.tools.call(n, a, run) }, { version: deps.version });
    this.runs = new Map();
    this.asking = new Set();
    this.brains = new Map();   // asset → { key, brain }: giữ hội thoại để chat tiếp
  }
  running(id) { return this.runs.has(id); }
  /** Tài khoản CLI Studio đang dùng (bộ theo dõi hạn mức đọc chúng dày hơn). */
  busyProfiles() { return [...this.cliActive].map(s => s.state.profileId).filter(Boolean); }

  /** Chọn AI: { kind:'gemini' } hoặc { kind:'cli', profileId, model, effort }. */
  _make(id, b, sub = '') {
    this.control?.assertAvailable(b);
    if (b.kind === 'gemini') return new GeminiBrain({ link: this.link, tools: this.tools });
    const p = this.profiles.get(String(b.profileId || ''));
    return new CliBrain({ control:this.control,dir: path.join(this.dir, id + sub), profiles: this.profiles, mcp: this.mcp, env: this.env, spawnImpl: this.spawnImpl, active: this.cliActive, onCliEnd: ev => this.onCliEnd(ev), profileId: p.id, model: b.model, effort: b.effort, label: p.name ? `${{ codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' }[p.kind] || p.kind} · ${p.name}` : p.id });
  }
  _brain(id, b, starting = false) {
    if(this.control && this.profiles.describe?.(this.profiles.get(b.profileId))?.loggedIn===false)throw new Error('Chưa chọn AI.');
    const key = JSON.stringify([b.kind, b.kind === 'gemini' ? '' : b.profileId, b.model || '', b.effort || '']), old = this.brains.get(id);
    if (old && old.key === key && !(starting && this.control?.shouldRenew(id,old.brain))) return old.brain;
    old?.brain.dispose();
    const brain = this._make(id, b);
    this.brains.set(id, { key, brain });
    return brain;
  }

  /**
   * opt: { text, brain, judge?, scope?, faces?, images?: [blob], variants?, auto?, mode?: 'build'|'edit', review?: bool }
   * Trả ngay ảnh chụp trạng thái; tiến độ đi qua sự kiện của asset.
   */
  start(id, opt) {
    const text = String(opt.text || '').trim().slice(0, 12_000);
    if (!text) throw new Error('Hãy viết bạn muốn làm gì.');
    const s = this.svc.session(id), doc = s.draft ? s.draft.doc : s.doc;
    if (doc.kind === 'model' && !this.svc.worker.available()) throw new Error('Chưa tìm thấy Blender nên chưa dựng được model.');
    const job = { ...opt, text, scope: this._scope(doc, opt.scope), variants: Math.min(6, Math.max(1, Number(opt.variants) || 1)), images: (opt.images || []).filter(b => this.svc.store.hasBlob(b)).slice(0, 3) };
    if (job.concept) {
      if (!this.svc.store.hasBlob(job.concept.blob)) throw new Error('Hãy chọn và chốt một mẫu trước khi tạo asset.');
      const refs = job.images.filter(b => b !== job.concept.blob);
      if (refs.length > 2) {
        const [, sheet] = pairedRefs(refs.map(b => this.svc.store.getBlob(b)));
        refs.splice(1, refs.length - 1, this.svc.store.putBlob(sheet));
      }
      job.images = [...refs, job.concept.blob];
      job.variants = 1;
    }
    this.control?.assertAvailable(job.brain);
    if (job.judge) this.control?.assertAvailable(job.judge);
    const cur = this.runs.get(id);
    if (cur) {
      if (cur.queue.length >= 20) throw new Error('Hàng đợi đã đầy.');
      job.msg = this.svc.addChat(id, { role: 'user', text, images: job.images, status: 'queued' }).id;
      cur.queue.push(job);
      return this.svc.snapshot(id);
    }
    this._brain(id, job.brain, true);   // báo lỗi chọn AI trước khi ghi gì vào chat
    this._launch(id, job, []);
    return this.svc.snapshot(id);
  }
  _scope(doc, scope) {
    if (!scope) return null;
    const out = {};
    if (doc.kind === 'model') {
      const parts = (scope.parts || []).filter(p => doc.parts.some(x => x.id === p));
      const clips = (scope.clips || []).filter(c => doc.clips.some(x => x.id === c));
      if (parts.length) out.parts = parts;
      if (clips.length) out.clips = clips;
    } else {
      const layers = (scope.layers || []).filter(l => doc.layers.some(x => x.id === l));
      if (layers.length) out.layers = layers;
      if (scope.frame !== undefined) {
        if (!doc.frames.some(f=>f.id===scope.frame) || (scope.mask && !this.svc.store.hasBlob(scope.mask)) ||
            (scope.layers?.length && !layers.length)) throw new Error('Vùng sửa nằm ngoài phạm vi được giao.');
        out.frame=scope.frame;
      }
      if (scope.region) out.region = this.tools._box(doc, scope.region);
      if (scope.mask && this.svc.store.hasBlob(scope.mask)) out.mask = scope.mask;
    }
    return Object.keys(out).length ? out : null;
  }
  _launch(id, job, queue) {
    const run = { id, job, queue, variants: job.variants, mode: job.mode || 'edit', stopped: false, finished: false, note: '', title: job.text, abort: new AbortController() };
    run.signal = run.abort.signal;
    this.runs.set(id, run);
    try {
      this.svc.beginDraft(id, { by: '', scope: job.scope, note: job.text });
      if (job.msg) this.svc.patchChat(id, job.msg, { status: undefined });
      else this.svc.addChat(id, { role: 'user', text: job.text, images: job.images });
      run.msg = this.svc.addChat(id, { role: 'agent', text: '', status: 'running' }).id;
    } catch (e) { this.runs.delete(id); throw e; }
    run.done = this._go(run).catch(e => ({ error: e })).then(r => this._end(run, r || {}));
    return run;
  }
  stop(id) {
    const run = this.runs.get(id);
    if (!run) return false;
    run.stopped = true;
    run.abort.abort();
    this.brains.get(id)?.brain.stop();
    run.judge?.stop();
    return true;
  }
  /** Đổi dự án / thoát app: dừng ngay, phần đã làm nằm lại trong bản nháp. */
  closeAll() {
    for (const run of this.runs.values()) {
      run.closed = true;
      this.stop(run.id);
      for (const q of run.queue) this.svc.patchChat(run.id, q.msg, { status: 'dropped' });
      this.svc.patchChat(run.id, run.msg, { status: 'stopped', step: undefined });
    }
    this.runs.clear();
    for (const { brain } of this.brains.values()) brain.dispose();
    this.brains.clear();
    for (const q of this.asking) { q.abort.abort(); q.brain.stop(); }
  }
  async stopAll() { const all = [...this.runs.values()]; for (const r of all) { r.queue.length = 0; this.stop(r.id); } await Promise.allSettled(all.map(r => r.done)); }
  async dispose() { await this.stopAll(); for (const { brain } of this.brains.values()) brain.dispose(); this.brains.clear(); await this.mcp.stop(); }
  /** Quên hội thoại (người dùng xoá chat hoặc đóng asset). */
  forget(id) { if (this.runs.has(id)) return; this.brains.get(id)?.brain.dispose(); this.brains.delete(id); }

  _say(run, text, { force = false, status } = {}) {
    const now = Date.now();
    run.live = { text, status };
    if (!force && now - (run.saidAt || 0) < PATCH_MS) return;
    run.saidAt = now;
    this.svc.patchChat(run.id, run.msg, { text: String(text).slice(0, 4000), status: 'running', ...(status !== undefined ? { step: status } : {}) });
  }
  _prompts(run, brain, build) {
    const svc = this.svc, doc = () => svc.docOf(run.id, 'draft'), job = run.job;
    const system = () => P.system(doc(), { lang: this.lang(), styles: svc.customStyles }) + (job.brain.kind === 'gemini' ? `\n\n${P.gemTools(this.tools.list(run))}` : '');
    // Ngữ cảnh cho hội thoại mới: hướng dẫn + trạng thái hiện tại + vài tin gần nhất. Hội thoại đang có: chỉ trạng thái + yêu cầu.
    return full => {
      const sys = full ? system() : '', chat = svc.session(run.id).chat.filter(m => m.id !== run.msg && m.status !== 'queued' && m.status !== 'dropped'), hist = full ? P.chatHistory((this.control?.history(run.id,chat) || chat).slice(0, -1), brain.maxPrompt() < 40_000 ? 2500 : 6000) : '';
      const room = brain.maxPrompt() - sys.length - job.text.length - hist.length - 3500;
      if (room < 2500) throw new Error('Yêu cầu quá dài cho AI này. Hãy viết ngắn hơn hoặc chọn AI khác.');
      return [sys, build(doc(), Math.min(60_000, room), hist)].filter(Boolean).join('\n\n');
    };
  }
  async _turn(run, brain, build, images = []) {
    const make = this._prompts(run, brain, build), r = await brain.turn({ prompt: make(brain.fresh()), images, run, rebuild: () => make(true), onText: t => this._say(run, t) });
    return r;
  }
  _check(run) { return this.svc.check(run.id, 'draft'); }

  async _go(run) {
    const { id, job } = run, svc = this.svc, brain = this._brain(id, job.brain, !!job.msg), base = svc.docOf(id, 'draft');
    run.name = base.name;
    svc.session(id).draft.by = brain.label;
    svc.patchChat(id, run.msg, { meta: brain.label });
    if (run.mode === 'build' && !base.brief) svc.applyDraft(id, [{ op: 'set_meta', brief: job.text }], 'Ghi yêu cầu');
    const start = svc.docOf(id, 'draft');
    const images = job.images.map(b => svc.store.getBlob(b)), extra = [job.images.length ? `${job.images.length} reference picture(s) from the user are attached.` : '', job.context || ''];
    if (job.concept) extra.push(`Picture ${job.images.length} is the exact concept approved by the user. Build the editable asset to match its silhouette, proportions, colors and specific details. For a set, build only the requested item. Respect the approved revisions over the initial brief. Design notes: ${JSON.stringify(job.concept.detail)}`);
    if (svc.games) extra.push(svc.games.context(id));
    if (start.kind==='image' && start.design) {
      let index=job.images.indexOf(start.design.blob);
      if(index<0 && images.length<3) index=images.push(svc.store.getBlob(start.design.blob))-1;
      extra.push((index<0?'':'Picture '+(index+1)+' is the approved character design. ')+
        'Preserve the identity, proportions and palette '+start.design.palette.join(' ')+'. Identity details: '+start.design.traits);
    }
    const referenceCount=images.length;
    if (job.scope?.region || job.scope?.parts || !job.mode || job.mode === 'edit') {
      // Chỉnh sửa: cho AI thấy hiện trạng ngay từ đầu.
      const empty = start.kind === 'model' ? !start.parts.length : !start.frames.some(f => Object.keys(f.cels).length);
      if (!empty && images.length < 3) { try { images.push(await svc.sheet(start, { size: 320, views: [VIEW.three_quarter, VIEW.front, VIEW.right, VIEW.three_quarter_back].map((v, i) => ({ ...v, label: `goc ${i + 1}` })) })); extra.push('The last attached picture shows the current state.'); } catch { /* AI tự gọi render_view */ } }
    }
    const refs = (svc.customStyles[start.style]?.refs || []).filter(b => svc.store.hasBlob(b)).slice(0, Math.max(0, 3 - images.length));
    if (refs.length && brain.fresh()) { images.splice(referenceCount, 0, ...refs.map(b => svc.store.getBlob(b))); extra.push('Style references only: picture(s) '+refs.map((_,i)=>referenceCount+i+1).join(', ')+'.'); }
    const before = run.mode === 'build' || !svc.worker.available() && start.kind === 'model' ? [] : errors(await this._check(run).catch(() => ({ issues: [] })));
    const first = await this._turn(run, brain, (doc, max, history) => P.task({ doc, text: job.text, scope: job.scope, faces: job.faces, mode: run.mode, variants: run.variants, history, max, extra: extra.filter(Boolean).join(' ') }), images);
    run.reply = run.note || first.text;
    const draft = () => svc.docOf(id, 'draft');
    if (run.variants > 1 || same(draft(), start)) return {};
    return run.mode === 'build' || job.review ? this._improve(run, brain) : this._repair(run, brain, before);
  }
  /** Sửa nhỏ: chỉ chạy lại khi kiểm tra bằng mã thấy lỗi mới do lượt này gây ra. */
  async _repair(run, brain, before) {
    const old = new Set(before.map(i => `${i.code}|${i.part || ''}`)), c = await this._check(run).catch(() => null), bad = c ? errors(c).filter(i => !old.has(`${i.code}|${i.part || ''}`)) : [];
    if (!bad.length) return {};
    this._say(run, run.reply, { force: true, status: 'Sửa lỗi vừa phát sinh' });
    Object.assign(run, { finished: false, note: '' });
    const r = await this._turn(run, brain, (doc, max) => P.revise(null, bad, doc, max, this.lang()));
    run.reply = run.note || run.reply || r.text;
    const left = await this._check(run).catch(() => null);
    return { left: left ? errors(left).filter(i => !old.has(`${i.code}|${i.part || ''}`)).map(i => i.text) : [] };
  }
  /** Làm mới: chấm → sửa, tối đa 5 vòng, dừng khi đạt hoặc hai vòng liền không khá hơn; giữ bản điểm cao nhất. */
  async _improve(run, brain) {
    const svc = this.svc, id = run.id;
    let best = null, flat = 0, out = { rounds: 0 };
    for (let round = 1; round <= MAX_ROUNDS; round++) {
      const doc = svc.docOf(id, 'draft'), check = await this._check(run), bad = errors(check);
      this._say(run, run.reply, { force: true, status: `Đang chấm vòng ${round}` });
      let verdict = null;
      try { verdict = await this._judge(run, doc, check.issues, round); } catch (e) { if (e.stopped) throw e; out.judgeError = e.message; }
      out.rounds = round;
      // Không để một vòng thiếu kết quả chấm thay thế bản đã được chấm.
      if (!verdict && best?.verdict) break;
      const score = (verdict ? verdict.score : 0) - Math.min(3, bad.length);
      if (verdict) svc.patchChat(id, run.msg, { scores: [...(svc.session(id).chat.find(m => m.id === run.msg)?.scores || []), Number(score.toFixed(1))] });
      if (!best || (verdict && !best.verdict) || score > best.score + .2) { best = { doc, score, verdict, bad }; flat = 0; } else flat++;
      if ((verdict ? verdict.pass : true) && !bad.length) break;
      if (flat >= 2 || round === MAX_ROUNDS) break;
      this._say(run, run.reply, { force: true, status: `Đang sửa theo góp ý vòng ${round}` });
      Object.assign(run, { finished: false, note: '', reminded: true });
      const r = await this._turn(run, brain, (d, max) => P.revise(verdict, check.issues, d, max, this.lang()));
      run.reply = run.note || r.text || run.reply;
      if (same(svc.docOf(id, 'draft'), doc)) break;   // AI cho rằng không cần sửa thêm
    }
    if (best && !same(svc.docOf(id, 'draft'), best.doc)) svc.setDraftDoc(id, best.doc, 'Giữ bản điểm cao nhất');
    const v = best?.verdict;
    return { ...out, score: v ? v.score : null, pass: !!v && v.pass && !best.bad.length, left: [...(!v && out.judgeError ? ['Chưa chấm được bằng ảnh.'] : []), ...(best?.bad || []).map(i => i.text), ...(v && !v.pass ? v.issues.map(i => i.problem) : [])].slice(0, 6) };
  }
  /** Nhờ AI nhìn ảnh mẫu rồi viết hướng dẫn phong cách. Không đụng asset nào. */
  async describeStyle(blobs, spec, kind) {
    if (!blobs.length) throw new Error('Thêm ít nhất một ảnh mẫu.');
    return P.parseStyle(await this.ask(spec, P.styleFrom(kind, blobs.length), blobs.map(b => this.svc.store.getBlob(b))));
  }
  /** Hỏi một câu trong phiên mới, không công cụ, không đụng asset nào. */
  async ask(spec, prompt, images = [], signal, onText) {
    if (!spec) throw new Error('Chưa chọn AI.');
    signal?.throwIfAborted();
    const id = `hoi-${crypto.randomBytes(5).toString('hex')}`, abort = new AbortController(), brain = this._make(id, spec), q = { brain, abort };
    this.asking.add(q);
    const cancel = () => { abort.abort(); brain.stop(); };
    signal?.addEventListener('abort', cancel, { once: true });
    try { return (await brain.turn({ prompt, images, run: { id, signal: abort.signal }, rebuild: () => prompt, tools: false, onText })).text; }
    finally { signal?.removeEventListener('abort', cancel); this.asking.delete(q); brain.dispose(); }
  }
  async _judge(run, doc, issues, round) {
    const concept = run.job.concept, spec = run.job.judge || run.job.brain;
    const brief = concept ? run.job.text + '\nMatch the approved design in the last picture. ' + concept.detail : doc.brief || run.job.text;
    const pics = [await this.svc.sheet(doc, { size: 384 })];
    if (doc.kind === 'model') pics.push(await this.svc.sheet(doc, { size: 320, mode: 'clay', views: [{ ...VIEW.three_quarter, label: 'goc 1' }, { ...VIEW.three_quarter_back, label: 'goc 2' }, { ...VIEW.above, label: 'tren' }] }));
    if (concept) pics.push(this.svc.store.getBlob(concept.blob));
    const ask = async again => {
      const judge = run.judge = this._make(run.id, spec, '-cham');   // phiên mới: không bị lời của người làm ảnh hưởng
      try { return P.parseVerdict((await judge.turn({ prompt: P.judge({ doc, brief, issues, round, styles: this.svc.customStyles }) + (again ? '\n\nReturn only the JSON object.' : ''), images: pics, run, tools: false })).text); } finally { run.judge = null; judge.dispose(); }
    };
    const v = await ask(false) || await ask(true);
    if (!v) throw new Error('Không đọc được kết quả chấm.');
    return v;
  }

  _end(run, r) {
    const { id } = run, svc = this.svc;
    if (run.closed) return null;
    const stop = run.stopped || r.error?.stopped;
    let state = { changed: false, kept: false, conflicts: [] };
    this.runs.delete(id);
    try {
      state = svc.finishDraft(id, { note: run.job.text.slice(0, 200), auto: run.job.auto === true && !r.error && !stop });
      const reply = String(run.reply || run.live?.text || '').trim();
      const patch = { status: stop ? 'stopped' : r.error ? 'error' : 'done', step: undefined, text: reply.slice(0, 8000), changed: state.changed, kept: state.kept };
      if (r.score != null) Object.assign(patch, { score: r.score, pass: r.pass });
      if (r.rounds) patch.rounds = r.rounds;
      if (r.left?.length) patch.left = r.left.map(x => String(x).slice(0, 300));
      if (r.error && !stop) patch.error = String(r.error.message).slice(0, 600);
      if (r.judgeError) patch.judgeError = r.judgeError.slice(0, 300);
      if (state.conflicts.length) patch.conflicts = state.conflicts.slice(0, 20);
      svc.patchChat(id, run.msg, patch);
    } catch (e) { svc.emit('error', { id, message: e.message }); }
    const ended = { id, name: run.name, status: stop ? 'stopped' : r.error ? 'error' : 'done', error: r.error?.message || '', score: r.score ?? null, pass: !!r.pass, left: r.left || [], changed: state.changed };
    // Việc xếp hàng chạy tiếp khi lượt trước xong sạch; lỗi hoặc bấm Dừng thì chờ người dùng.
    const next = run.queue.shift();
    if (next && ended.status === 'done') { try { this._launch(id, next, run.queue); } catch (e) { svc.emit('error', { id, message: e.message }); } }
    else for (const q of next ? [next, ...run.queue] : []) svc.patchChat(id, q.msg, { status: 'dropped' });
    if (!stop && !run.job.quiet) this.onFinished(ended);
    return ended;
  }
}

module.exports = { StudioAgent, MAX_ROUNDS };
