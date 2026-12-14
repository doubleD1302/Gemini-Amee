'use strict';
const { recipes, kinds, validateKit, preset, checkLevel, cols, rows, tone } = require('./gameplay.cjs');
const { art } = require('./kitArt.cjs');
const I = require('./images.cjs');
const M = require('./imagedoc.cjs');
const { slug } = require('./document.cjs');
const { sha } = require('./game-scan.cjs');

function wav(kit) {
  const { rate, samples } = tone(kit);
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF');
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(b.length - 44, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.round(v * 32767), 44 + i * 2));
  return b;
}
const render = (kit, i, w, h) => {
  const src = art(kit, i);
  return w === src.w && h === src.h ? src : I.resize(src, w, h, { nearest: true });
};
function makeDoc(svc, kit, title, p) {
  const name = String(title || '').trim() || recipes[kit.kind].name;
  const { kind } = kit,
    r = recipes[kind],
    src = art(kit);
  const grid = kind === 'map',
    side = Math.ceil(Math.sqrt(r.frames));
  const scale = Math.min(1, p.side / (src.w * side), p.side / (src.h * Math.ceil(r.frames / side)));
  const unit = Math.max(4, Math.floor(16 * scale));
  const w = grid ? cols * unit : Math.max(8, Math.floor(src.w * scale)),
    h = grid ? rows * unit : Math.max(8, Math.floor(src.h * scale));
  const type = grid
    ? 'background'
    : kind === 'hud'
      ? 'ui'
      : ['skill', 'effect'].includes(kind)
        ? 'vfx'
        : ['hero', 'enemy', 'npc'].includes(kind)
          ? 'sprite'
          : 'icon';
  const d = M.createImage({ title: name, w, h, type, palette: [kit.color, '#16192d', '#fff6d8', '#ffc756'] });
  d.kit = kit;
  if (grid) d.grid = { w: unit, h: unit };
  d.layers[0].name = r.name;
  d.frames = Array.from({ length: r.frames }, (_, i) => ({
    id: 'f' + (i + 1),
    ms: r.ms,
    cels: { 'lop-1': svc.io.put(render(kit, i, w, h)) },
    ...(kind === 'skill' && i === 4 ? { event: 'cast' } : {}),
    ...(['enemy', 'hero', 'npc'].includes(kind)
      ? {
          hitbox: {
            x: Math.floor(w * 0.22),
            y: Math.floor(h * 0.25),
            w: Math.floor(w * 0.56),
            h: Math.floor(h * 0.65),
          },
        }
      : {}),
  }));
  const clip = ['hero', 'enemy', 'npc'].includes(kind) ? 'Idle' : kind;
  if (kind === 'hud')
    d.tags = ['Normal', 'Hover', 'Pressed', 'Disabled'].map((state, i) => ({
      name: kit.variant ? state : 'Meter ' + i,
      from: i,
      to: i,
      loop: false,
    }));
  else if (r.frames > 1) d.tags = [{ name: clip, from: 0, to: r.frames - 1, loop: kind !== 'skill' }];
  return M.sanitizeImage(d);
}
const revision = (d) => sha(JSON.stringify(d));
const read = (svc, lib, id) => svc.opened.get(id)?.doc || svc.store.load(lib, id);
function catalog(svc, lib, assets) {
  return assets.flatMap((a) => {
    if (!a.kitKind) return [];
    try {
      const doc = read(svc, lib, a.id);
      return doc.kit ? [{ id: a.id, name: doc.name, kit: doc.kit, revision: revision(doc) }] : [];
    } catch {
      return [];
    }
  });
}
function resolveTeam(svc, lib, dir, links, kit) {
  const docs = {};
  for (const [slot, id] of Object.entries(kit.links || {})) {
    if (links[id] !== dir) throw Error('Game Kit · ' + slot);
    const d = read(svc, lib, id);
    if (d.kit?.kind !== slot) throw Error('Game Kit · ' + slot);
    docs[slot] = d;
  }
  return docs;
}
function saveKit(games, ticket, { kit: input, name, id, revision: base, starter = false }) {
  const svc = games.svc,
    s = games.current(ticket, id),
    kit = validateKit(input);
  const { data } = games.config(s.lib);
  const linked = resolveTeam(svc, s.lib, s.game.dir, data.links, kit);
  if (starter && kit.kind === 'map') {
    const problems = issues(kit, { quest: { kit: preset('quest') }, ...linked });
    if (problems.length) throw Error(problems[0].text);
  }
  if (id) {
    const session = svc.session(id),
      d = session.doc;
    if (starter || d.kit?.kind !== kit.kind || data.links[id] !== s.game.dir || base !== revision(d) || session.draft)
      throw new Error('Asset đã thay đổi hoặc có bản nháp. Hãy mở lại Game Kit.');
    const next = structuredClone(d);
    next.kit = kit;
    next.name = String(name || '').trim() || d.name;
    const manual = () => {
      throw new Error('Ảnh đã được chỉnh tay. Hãy tạo bản sao để giữ nguyên nét vẽ.');
    };
    const visual = (k) =>
      JSON.stringify([
        k.variant,
        k.color,
        k.cells,
        ['effect', 'hud', 'sound', 'map'].includes(k.kind) ? k.stats : null,
      ]);
    if (visual(kit) !== visual(d.kit)) {
      if (
        d.layers[0].id !== 'lop-1' ||
        d.layers[0].locked ||
        d.frames.length !== recipes[kit.kind].frames ||
        d.w * d.h * d.frames.length > 16777216
      )
        manual();
      next.frames.forEach((frame, i) => {
        const old = render(d.kit, i, d.w, d.h);
        const current = frame.cels['lop-1'];
        if (!current || !Buffer.from(svc.io.get(current).data).equals(Buffer.from(old.data))) manual();
        frame.cels['lop-1'] = svc.io.put(render(kit, i, d.w, d.h));
      });
      if (kit.kind === 'hud' && kit.variant !== d.kit.variant) {
        next.tags = makeDoc(svc, kit, next.name, s.profile).tags;
      }
      if (next.palette[0] === d.kit.color) next.palette[0] = kit.color;
    }
    const checked = require('./store.cjs').sanitize(next);
    svc._push(session, 'Game Kit', 'user');
    session.doc = checked;
    session.redo = [];
    svc.save(id);
    svc._later(id, 'thumb');
    svc._changed(id);
    delete s.tested;
    return id;
  }
  const list = [];
  if (starter) {
    if (kit.kind !== 'map') throw Error('Game Kit · map');
    for (const slot of kinds) {
      if (slot === 'map' || kit.links[slot]) continue;
      const d = makeDoc(svc, preset(slot), null, s.profile);
      list.push(d);
      kit.links[slot] = d.id;
    }
  }
  const doc = makeDoc(svc, kit, name, s.profile);
  list.push(doc);
  for (const d of list) {
    const snap = svc._adopt(d, { set: s.game.dir || require('node:path').basename(s.root) });
    games.save(ticket, s.profile, snap.id);
  }
  return doc.id;
}
function issues(k, docs) {
  const team = Object.fromEntries(Object.entries(docs).map(([slot, d]) => [slot, d.kit]));
  const notes = {
    points: 'Map cần đúng một điểm xuất phát và một đích.',
    blocked: 'Không có đường đi từ điểm xuất phát đến đích.',
    goal: 'Không đủ mục tiêu nhiệm vụ có thể tiếp cận.',
    spell: 'Nhiệm vụ dẹp quái cần kỹ năng Sóng sao.',
    mana: 'Chi phí kỹ năng vượt năng lượng tối đa của nhân vật.',
  };
  return checkLevel(k, team).map((code) => ({ level: 'error', code: 'level_' + code, text: notes[code] }));
}
async function packLevel(svc, doc, docs) {
  const base = slug(doc.name);
  const files = [],
    assets = {};
  for (const [slot, d] of Object.entries(docs)) {
    const bundle = await svc.buildDoc(d, 'sheet');
    const meta = JSON.parse(bundle.find((f) => f.name.endsWith('.json')).data);
    const image = base + '.' + slot + '.png',
      sound = slot === 'sound' ? base + '.sound.wav' : undefined;
    files.push({ name: image, data: bundle.find((f) => f.name.endsWith('.png')).data });
    if (sound) files.push({ name: sound, data: bundle.find((f) => f.name.endsWith('.wav')).data });
    assets[slot] = { id: d.id, image, sound, ...meta };
  }
  const level = {
    version: 1,
    name: doc.name,
    cols,
    rows,
    tileSize: doc.grid?.w,
    terrain: base + '.png',
    tiles: ['path', 'rock', 'water', 'start', 'exit', 'item', 'enemy', 'npc', 'shop', 'relic'],
    blocked: [1, 2],
    map: doc.kit,
    assets,
  };
  files.push({ name: base + '.level.json', data: Buffer.from(JSON.stringify(level, null, 2)) });
  return files;
}
// Only the app's own rules run in the HTML player. Project data is encoded as
// JSON, and text fields are inserted with textContent by the player.
function playable(report) {
  if (report.doc.kit?.kind !== 'map' || report.over || !report.files.length) throw Error('Game Kit · map');
  const fs = require('node:fs'),
    path = require('node:path');
  const file = (name) => report.bundle.find((f) => f.name === name).data;
  const level = JSON.parse(report.bundle.find((f) => f.name.endsWith('.level.json')).data);
  const images = { map: file(level.terrain).toString('base64') };
  for (const slot of ['hero', 'skill', 'item', 'relic', 'enemy', 'npc', 'shop', 'effect']) {
    const row = level.assets[slot];
    if (row) images[slot] = file(row.image).toString('base64');
    else {
      const k = preset(slot);
      images[slot] = I.encodePng(art(k, slot === 'skill' ? 4 : 0)).toString('base64');
    }
  }
  const audio = level.assets.sound ? file(level.assets.sound.sound).toString('base64') : null;
  const payload = JSON.stringify({ level, images, audio }).replaceAll('<', '\\u003c');
  const html = fs.readFileSync(path.join(__dirname, 'level.html'), 'utf8');
  const rules = fs.readFileSync(path.join(__dirname, 'gameplay.cjs'), 'utf8');
  return html.replace('/*RULES*/', () => rules).replace('/*DATA*/null', () => payload);
}
module.exports = { saveKit, catalog, wav, resolveTeam, issues, packLevel, revision, playable };
