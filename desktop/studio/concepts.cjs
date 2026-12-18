'use strict';

// A preview has no asset id, draft, MCP tools or library entry. Only the chosen
// PNG crosses into the asset store, when the user submits its one-use key.
const I = require('./images.cjs');
const R = require('./raster.cjs');
const C = require('./catalog.cjs');
const invalid = () => new Error('Hãy chọn và chốt một mẫu trước khi tạo asset.');
const badArt = () => new Error('AI chưa vẽ được đủ mẫu khác nhau. Hãy thử lại.');
const clean = (s, n) => typeof s === 'string' ? s.trim().slice(0, n) : '';

function render(sample) {
  const layers = sample?.layers;
  if (!Array.isArray(layers) || layers.length < 2 || layers.length > 48) throw badArt();
  const image = I.create(320, 320);
  for (const layer of layers) {
    if (!Array.isArray(layer) || layer.length !== 2) throw badArt();
    const [fill, d] = layer;
    // A small subset of vector paths, never run arbitrary SVG, HTML or Studio ops.
    if (typeof fill !== 'string' || !/^#[a-f\d]{6}$/i.test(fill) || typeof d !== 'string' ||
        d.length > 700 || !/^M[MLHVCQZ\d.,\s-]+$/.test(d) || /Z[\s,]*[-.\d]|\d{5}/.test(d)) throw badArt();
    R.drawShape(image, { shape: 'path', fill, d });
  }
  const box = I.opaqueBox(image);
  if (!box || box.w < 24 || box.h < 24) throw badArt();
  return { title: clean(sample.title, 60), detail: clean(sample.detail, 480), layers, png: I.encodePng(image) };
}

function samples(text, count) {
  const s = String(text);
  if (s.length > 120000) throw badArt();
  let list;
  try { list = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)).samples; } catch { throw badArt(); }
  if (!Array.isArray(list) || list.length !== count) throw badArt();
  let result;
  try { result = list.map(render); } catch { throw badArt(); }
  if (result.some((x, i) => result.slice(0, i).some(y => y.png.equals(x.png)))) throw badArt();
  return result;
}

function prompt(session, parent, change) {
  return [
    'You are a concept artist. Draw visual previews ONLY. Do not use tools, create files, write scripts or build the asset.',
    session.description, 'User brief: ' + JSON.stringify(session.text),
    parent ? 'The FIRST picture is the selected concept. Draw ONE updated version, preserving its identity and all unchanged details. ' +
      JSON.stringify({ design: parent.detail, priorEdits: parent.edits.join('\n').slice(-2400), requestedChange: change,
        originalLayers: JSON.stringify(parent.layers).length <= 9000 ? parent.layers : undefined })
      : 'Draw THREE genuinely different designs for the same brief. Vary silhouette, composition, palette and detailing. Respect all attached references.',
    'For a set, show its main pieces together in each design. For motion show key poses. For 3D use a shaded three-quarter view.',
    'Return ONLY valid JSON with a "samples" array of ' + (parent ? 'one object.' : 'three objects.') +
      ' Each object has "title" (short name), "detail" (precise design notes for the artist), and "layers" (array of pairs such as ["#f6812c","M90 80 L160 20 L230 80 Z"]).',
    'Write title and detail in ' + (session.english ? 'English' : 'Vietnamese') + '. Each sample is a complete illustration on a transparent 320x320 canvas, origin top left.',
    'Use 12-32 overlapping solid filled layers per drawing, back to front. Each layer is a pair [six-digit hex color, closed path]. Only absolute uppercase M L H V Q C Z commands, integer coordinates. No strokes, arcs, text or links. Fill most of the canvas, leave a small margin. Include characteristic details, shadows and highlights.',
  ].join('\n');
}

// One queue per project. Preview tasks are independent of the editor and of
// each other. The renderer can come and go while the CLI finishes its turn.
class Concepts {
  constructor(svc, agent, changed = () => {}) {
    this.svc = svc;
    this.agent = agent;
    this.changed = changed;
    this.jobs = new Map();
    this.waiting = [];
    this.running = null;
  }

  list() {
    return [...this.jobs.values()].map(s => ({
      key: s.key, target: s.request.target, id: s.request.id ?? null,
      text: s.text.slice(0, 200), model: s.request.options.brain?.model || '',
      stage: s.stage, task: s.task, created: s.created, started: s.started, ended: s.ended,
      position: this.waiting.indexOf(s) + 1, error: s.error, received: s.received,
      chars: s.chars, count: s.items.length, selected: s.selected, note: s.revision?.text,
    }));
  }
  emit() { this.changed(this.list()); }
  details(key) {
    const s = this.jobs.get(key);
    if (!s) throw invalid();
    return { items: publicImages(s.items), plan: s.plan };
  }
  drop(key) {
    const s = this.jobs.get(key);
    if (!s) return;
    this.jobs.delete(key);
    this.waiting = this.waiting.filter(job => job !== s);
    s.abort.abort();
    s.reject?.(invalid());
    this.emit();
  }
  close() { for (const key of this.jobs.keys()) this.drop(key); }

  preview(key, request, revision) {
    if (typeof key !== 'string' || !/^[a-f0-9-]{36}$/.test(key)) throw invalid();
    const svc = this.svc;
    let state = this.jobs.get(key);
    if (request) {
      if (state || revision) throw invalid();
      const { target, id, options: o } = request;
      if (!['chat', 'set', 'restyle'].includes(target)) throw invalid();
      const source = target === 'restyle' ? svc.session(o.ids[0]).doc : null;
      const session = id ? svc.session(id) : null;
      const doc = session && (session.draft?.doc || session.doc);
      const targetDoc = doc || o.create || source || o;
      const kind = targetDoc.kind === 'model' ? 'model' : 'image';
      const style = C.styleOf(o.style || targetDoc.style, kind, svc.customStyles);
      const text = source ? 'Restyle this set: ' + o.ids.map(x => svc.session(x).doc.name).join(', ') : clean(o.text, 12000);
      if (!text) throw new Error('Hãy viết bạn muốn làm gì.');
      const description = [kind === 'image' ? '2D' : '3D', target === 'chat' ? C.typeOf(targetDoc.type, kind).name : 'Asset set',
        style.name, style.guide, targetDoc.design?.traits, targetDoc.w && targetDoc.w + '×' + targetDoc.h].filter(Boolean).join(' · ');
      const refs = [...new Set([...(o.images || o.refs || []), targetDoc.design?.blob, ...(style.refs || [])])]
        .filter(b => b && svc.store.hasBlob(b)).slice(0, 3);
      state = { key, request, text, description, english: request.english, items: [],
        abort: new AbortController(), refs, doc, source, selected: 0 };
      this.jobs.set(key, state);
    } else {
      if (!state || state.busy || state.plan || state.approved) throw invalid();
      const change = clean(revision?.text, 1200);
      if (!revision || !Number.isInteger(revision.index) || !state.items[revision.index] || !change) throw invalid();
      state.revision = { index: revision.index, text: change };
      state.selected = revision.index;
    }
    return this.enqueue(state);
  }
  retry(key) {
    const s = this.jobs.get(key);
    if (s?.stage !== 'error' || s.busy) throw invalid();
    return this.enqueue(s);
  }
  enqueue(s) {
    Object.assign(s, { stage: 'queued', task: s.approved ? 'plan' : s.revision ? 'revise' : 'draw',
      created: Date.now(), started: 0, ended: 0, error: '', received: 0, chars: 0, busy: true });
    const promise = new Promise((resolve, reject) => { s.resolve = resolve; s.reject = reject; });
    this.waiting.push(s);
    this.emit();
    this.pump();
    return promise;
  }
  async pump() {
    if (this.running || !this.waiting.length) return;
    const s = this.running = this.waiting.shift();
    s.started = Date.now();
    s.stage = 'prepare';
    this.emit();
    try {
      const result = await this.run(s);
      if (s.abort.signal.aborted) return;
      s.stage = s.plan ? 'planned' : 'ready';
      s.resolve(result);
    } catch (e) {
      s.stage = 'error';
      s.error = String(e.message || e).slice(0, 800);
      s.reject(e);
    } finally {
      s.busy = false;
      s.ended = Date.now();
      s.resolve = s.reject = null;
      this.running = null;
      this.emit();
      this.pump();
    }
  }
  async run(s) {
    const { signal } = s.abort;
    let last = 0;
    const onText = text => {
      if (signal.aborted || !text || s.stage === 'render') return;
      const now = Date.now();
      if (now - last < 240) return;
      last = now;
      s.chars = text.length;
      s.received = s.approved ? 0 : countComplete(text);
      s.stage = 'receiving';
      this.emit();
    };
    if (s.approved) {
      s.stage = 'drawing';
      this.emit();
      const plan = await s.makePlan(s.approved, signal, onText);
      signal.throwIfAborted();
      const { text, kind, style, refs } = s.approved;
      s.plan = { ...plan, brief: text, kind, style, refs, ticket: require('node:crypto').randomUUID() };
      return s.plan;
    }
    // Resolve full-size reference data only while a task is running.
    const refs = s.refs.map(b => this.svc.store.getBlob(b));
    const base = s.source || s.doc;
    if (!refs.length && base && (base.kind === 'model' ? base.parts.length : base.frames.some(f => Object.keys(f.cels).length)))
      refs.push(await this.svc.thumbOf(base, 384));
    signal.throwIfAborted();
    const change = s.revision?.text, parent = s.revision && s.items[s.revision.index];
    const images = parent ? [parent.png, ...pairedRefs(refs)] : refs;
    s.stage = 'drawing';
    this.emit();
    const raw = await this.agent.ask(s.request.options.brain, prompt(s, parent, change), images, signal, onText);
    signal.throwIfAborted();
    s.chars = raw.length;
    s.stage = 'render';
    s.received = countComplete(raw);
    this.emit();
    const result = samples(raw, parent ? 1 : 3);
    if (parent && result[0].png.equals(parent.png)) throw badArt();
    const edits = parent ? [...parent.edits, change] : [];
    s.selected = s.items.length;
    s.items.push(...result.map(item => ({ ...item, edits })));
    s.received = result.length;
    return publicImages(result);
  }

  take(pick, target, id = null, use) {
    const s = this.jobs.get(pick?.key);
    if (!s || s.busy || s.approved || target !== s.request.target || id !== (s.request.id ?? null) ||
        !Number.isInteger(pick.index) || !s.items[pick.index]) throw invalid();
    if (id) {
      const session = this.svc.session(id);
      const current = session.draft?.doc || session.doc;
      if (current !== s.doc && JSON.stringify(current) !== JSON.stringify(s.doc)) throw new Error('Asset đã thay đổi. Hãy tạo lại mẫu.');
    }
    const item = s.items[pick.index];
    const concept = { blob: this.svc.store.putBlob(item.png), detail: [item.title, item.detail, ...item.edits].join('\n').slice(-3600) };
    const options = { ...s.request.options, concept };
    const result = use ? use(options) : options;
    if (!s.approved) this.drop(s.key);
    return result;
  }
  plan(pick, makePlan) {
    return this.take(pick, 'set', null, options => {
      const s = this.jobs.get(pick.key);
      s.approved = options;
      s.selected = pick.index;
      s.makePlan = makePlan;
      return this.enqueue(s);
    });
  }
  startPlan(ticket, start) {
    const s = ticket && [...this.jobs.values()].find(x => x.plan?.ticket === ticket);
    if (!s) throw invalid();
    const result = start(s.approved);
    this.drop(s.key);
    return result;
  }
}

function publicImages(items) {
  return items.map(({ title, detail, png }) => ({ title, detail, image: 'data:image/png;base64,' + png.toString('base64') }));
}

// Only count complete JSON sample objects, ignoring braces inside strings.
function countComplete(text) {
  const prefix = /"samples"\s*:\s*\[/.exec(text);
  if (!prefix) return 0;
  let depth = 0, count = 0, quote = false;
  for (let i = prefix.index + prefix[0].length; i < text.length; i++) {
    const c = text[i];
    if (quote && c === '\\') { i++; continue; }
    if (c === '"') quote = !quote;
    if (quote) continue;
    if (c === '{') depth++;
    if (c === '}' && --depth === 0) count++;
    if (c === ']' && depth === 0) break;
  }
  return Math.min(count, 3);
}

// CLI accepts three images. Keep the first reference and the chosen concept at
// full size, combining additional references into a contact sheet if necessary.
function pairedRefs(refs) {
  if (refs.length <= 2) return refs;
  const tiles = refs.slice(1).map((png, i) => ({ img: I.decodePng(png), label: String(i + 2) }));
  return [refs[0], I.encodePng(I.contactSheet(tiles, { cell: 448 }))];
}

module.exports = { Concepts, samples, pairedRefs };
