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

class Concepts {
  constructor(svc, agent) { this.svc = svc; this.agent = agent; }
  drop(key = this.current?.key) {
    if (this.current?.key !== key) return;
    this.current?.abort.abort();
    this.current = null;
  }
  async preview(key, request, revision) {
    if (typeof key !== 'string' || !/^[a-f0-9-]{36}$/.test(key)) throw invalid();
    const svc = this.svc;
    if (request) {
      this.drop(this.current?.key);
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
      const state = this.current = { key, request, text, description, english: request.english, items: [],
        abort: new AbortController(), refs: refs.map(b => svc.store.getBlob(b)), doc };
      if (!state.refs.length && (source || doc)) {
        const base = source || doc;
        if (base.kind === 'model' ? base.parts.length : base.frames.some(f => Object.keys(f.cels).length))
          state.refs.push(await svc.thumbOf(base, 384));
      }
      if (this.current !== state) throw invalid();
    }
    const state = this.current;
    if (!state || state.key !== key || state.busy) throw invalid();
    const parent = revision && state.items[revision.index], change = clean(revision?.text, 1200);
    if (revision && (!parent || !change || !Number.isInteger(revision.index))) throw invalid();
    state.busy = true;
    try {
      const images = parent ? [parent.png, ...pairedRefs(state.refs)] : state.refs;
      const raw = await this.agent.ask(state.request.options.brain, prompt(state, parent, change), images, state.abort.signal);
      if (this.current !== state) throw invalid();
      const result = samples(raw, parent ? 1 : 3);
      if (parent && result[0].png.equals(parent.png)) throw badArt();
      const edits = parent ? [...parent.edits, change] : [];
      state.items.push(...result.map(item => ({ ...item, edits })));
      return result.map(({ title, detail, png }) => ({ title, detail, image: 'data:image/png;base64,' + png.toString('base64') }));
    } finally { state.busy = false; }
  }

  take(pick, target, id = null) {
    const s = this.current;
    if (!s || s.busy || s.key !== pick?.key || target !== s.request.target || id !== (s.request.id ?? null) ||
        !Number.isInteger(pick.index) || !s.items[pick.index]) throw invalid();
    if (id) {
      const session = this.svc.session(id);
      if ((session.draft?.doc || session.doc) !== s.doc) throw new Error('Asset đã thay đổi. Hãy tạo lại mẫu.');
    }
    const item = s.items[pick.index];
    const concept = { blob: this.svc.store.putBlob(item.png), detail: [item.title, item.detail, ...item.edits].join('\n').slice(-3600) };
    this.drop(s.key);
    return { ...s.request.options, concept };
  }
}

// CLI accepts three images. Keep the first reference and the chosen concept at
// full size, combining additional references into a contact sheet if necessary.
function pairedRefs(refs) {
  if (refs.length <= 2) return refs;
  const tiles = refs.slice(1).map((png, i) => ({ img: I.decodePng(png), label: String(i + 2) }));
  return [refs[0], I.encodePng(I.contactSheet(tiles, { cell: 448 }))];
}

module.exports = { Concepts, samples, pairedRefs };
