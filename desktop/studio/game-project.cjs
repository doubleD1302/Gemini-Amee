'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { writeAtomic } = require('./store.cjs');
const { discover, analyze, readSprite, sha } = require('./game-scan.cjs');
const I = require('./images.cjs');
const M = require('./imagedoc.cjs');
const R = require('./raster.cjs');
const { gameReader } = require('../workspace.cjs');
const Kit = require('./game-kit.cjs');
const defaults = { side: 2048, mib: 16, tris: 12000 };
function limits(settings = {}) {
  const get = (k, min, max) =>
    Number.isInteger(settings[k]) && settings[k] >= min && settings[k] <= max ? settings[k] : defaults[k];
  return { side: get('side', 16, 8192), mib: get('mib', 1, 256), tris: get('tris', 12, 2000000) };
}
const stale = () => {
  throw new Error('Dự án đã thay đổi. Hãy quét lại.');
};
const key = (dir) => sha(dir).slice(0, 24);
function target(game) {
  const folder = game.engine === 'Unity' ? 'Assets/Amee' : game.engine === 'Unreal' ? 'Content/Amee' : 'assets/amee';
  const engine = ['Godot', 'Unity', 'Unreal'].includes(game.engine) ? game.engine.toLowerCase() : '';
  return { folder: path.posix.join(game.dir, folder), image: engine ? engine + '2d' : 'sheet', model: engine || 'glb' };
}

function atlas(doc, p) {
  const cols = Math.ceil(Math.sqrt(doc.frames.length)),
    rows = Math.ceil(doc.frames.length / cols);
  const w = doc.w * cols,
    h = doc.h * rows,
    bytes = w * h * 4;
  const scale = Math.min(1, p.side / w, p.side / h, Math.sqrt((p.mib * 1048576) / bytes));
  const tw = Math.floor(doc.w * scale),
    th = Math.floor(doc.h * scale);
  const safe =
    tw > 0 && th > 0 && !doc.layers.some((l) => l.locked) && !doc.grid && !doc.auto && !doc.nine && !doc.world && !doc.mapStudio;
  return {
    w,
    h,
    bytes,
    over: scale < 1,
    resize: scale < 1 && safe ? { w: tw, h: th, bytes: tw * th * cols * rows * 4 } : null,
  };
}
function destination(svc, s, file) {
  const dest = svc.writeTarget(s.root, s.folder + '/' + file.name);
  // A junction inside this workspace can still redirect a write to another game.
  if (
    s.folder.split('/').some((_, i, parts) => {
      const dir = path.join(s.root, ...parts.slice(0, i + 1));
      return fs.existsSync(dir) && !fs.lstatSync(dir).isDirectory();
    })
  )
    stale();
  if (!fs.existsSync(dest)) return '';
  if (!fs.lstatSync(dest).isFile()) stale();
  return sha(fs.readFileSync(dest));
}
class GameProjects {
  constructor(svc) {
    this.svc = svc;
  }
  reset() {
    this.scan = null;
    this.ticket = null;
  }
  config(lib) {
    const file = path.join(this.svc.dir, 'games', lib + '.json');
    let data = { profiles: {}, links: {} };
    if (fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { data, save: () => writeAtomic(file, JSON.stringify(data)) };
  }
  async inspect(id, dir) {
    const svc = this.svc,
      root = svc.getRoot(),
      ticket = (this.ticket = randomUUID());
    this.scan = null;
    if (!root) return null;
    const lib = svc.lib();
    const live = () => {
      if (this.ticket !== ticket || svc.getRoot() !== root) stale();
    };
    const { data } = this.config(lib);
    const index = await discover(root, live);
    const choice = dir ?? data.links[id] ?? data.last;
    if (dir !== undefined && !index.games.some((g) => g.dir === dir)) stale();
    const game = index.games.find((g) => g.dir === choice) || index.games[0];
    const details = await analyze(index, game, live);
    live();
    const profile = limits(data.profiles[key(game.dir)]?.limits);
    const scan = { ticket, root, lib, game, profile, ...details, ...target(game) };
    this.scan = scan;
    const linked = svc.list().filter((a) => data.links[a.id] === game.dir);
    return {
      ...scan,
      root: path.basename(root),
      games: index.games,
      linked: data.links[id] === game.dir,
      linkedDir: data.links[id],
      assets: linked.map(({ id, name, kind }) => ({ id, name, kind })),
      kits: Kit.catalog(svc, lib, linked),
    };
  }
  current(ticket, id) {
    const s = this.scan;
    if (!s || s.ticket !== ticket || s.root !== this.svc.getRoot() || this.ticket !== ticket) stale();
    if (id && this.svc.session(id).lib !== s.lib) stale();
    if (s.game.marker) {
      try {
        const { stat } = gameReader(s.root).resolve(s.game.marker);
        if (stat.mtimeMs !== s.game.modified || stat.size !== s.game.bytes) stale();
      } catch {
        stale();
      }
    }
    return s;
  }
  save(ticket, settings, id, link = true) {
    const s = this.current(ticket, id),
      profile = limits(settings);
    if (Object.keys(profile).some((k) => settings[k] !== profile[k]))
      throw new Error('Hạn mức game phải là số nguyên trong khoảng cho phép.');
    const { data, save } = this.config(s.lib);
    data.last = s.game.dir;
    data.profiles[key(s.game.dir)] = {
      engine: s.game.engine,
      viewport: s.game.viewport,
      limits: profile,
      typical: s.typical,
    };
    if (id) {
      if (link) data.links[id] = s.game.dir;
      else if (data.links[id] === s.game.dir) delete data.links[id];
    }
    save();
    delete s.tested;
    s.profile = profile;
    return profile;
  }

  async create(ticket, { mode, file, name }) {
    const svc = this.svc,
      s = this.current(ticket);
    const row = s.inventory.find((r) => r.file === file);
    const src = file ? I.decodePng(await readSprite(s.root, s.game, row)) : null;
    this.current(ticket);
    const palette = src ? R.extractPalette([src], 12) : [];
    const [w, h] = src ? [src.w, src.h] : s.typical || [64, 64];
    const title = String(name || '').trim() || (file ? path.posix.parse(file).name : 'Scout');
    let doc;
    if (mode === 'scout') {
      const size = Math.max(
        16,
        Math.min(256, w, h, Math.floor(s.profile.side / 5), Math.floor(Math.sqrt((s.profile.mib * 1048576) / 80))),
      );
      doc = require('./game-sprite.cjs').scout(svc.io, title, size, palette);
    } else if (mode === 'model') {
      doc = require('./document.cjs').createModel({ title });
      doc.budget = s.profile.tris;
    } else {
      doc = M.createImage({
        title,
        w,
        h,
        palette,
        pixel: Math.max(w, h) <= 256,
        style: Math.max(w, h) <= 256 ? 'pixel' : 'painted',
      });
      if (mode === 'import' && src)
        doc = M.applyImageOps(doc, [{ op: 'set_cel', layer: 'lop-1', frame: 'f1', blob: svc.io.put(src) }], {
          io: svc.io,
        }).doc;
      else if (mode !== 'blank') throw Error('Invalid sprite');
    }
    const snap = svc._adopt(doc, { set: s.game.dir || path.basename(s.root) });
    this.save(ticket, s.profile, snap.id);
    return snap.id;
  }
  linkedProfile(id) {
    const { data } = this.config(this.svc.session(id).lib);
    if (Object.hasOwn(data.links, id)) return data.profiles[key(data.links[id])];
  }
  dependencies(doc, dir) {
    const lib = this.svc.lib(),
      { data } = this.config(lib);
    return Kit.resolveTeam(this.svc, lib, dir ?? data.links[doc.id], data.links, doc.kit);
  }
  async evaluate(doc, p, dir) {
    const sheet = doc.kind === 'image' ? atlas(doc, p) : null;
    const large = !!sheet && sheet.bytes > 64 * 1048576;
    // Game limits supersede a template's budget without editing the stored model.
    const check = large
      ? { issues: [], w: doc.w, h: doc.h, frames: doc.frames.length }
      : await this.svc.checkDoc(sheet ? doc : { ...doc, budget: p.tris });
    const over = sheet ? sheet.over : check.tris > p.tris;
    if (sheet && over)
      check.issues.push({
        level: 'error',
        code: 'game_atlas',
        text: `Atlas ${sheet.w} × ${sheet.h} px, ${(sheet.bytes / 1048576).toFixed(2)} MiB vượt hạn mức game ${p.side} px, ${p.mib} MiB.`,
      });
    if (large)
      check.issues.push({
        level: 'error',
        code: 'game_memory',
        text: 'Atlas lớn hơn 64 MiB. Đã bỏ qua dựng thử để tránh thiếu bộ nhớ.',
      });
    if (!sheet && over) {
      const issue = check.issues.find((i) => i.code === 'budget');
      if (issue) issue.level = 'error';
    }
    if (doc.mapStudio) {
      const { unit, blocked, routeFor, sideScroller } = require('./mapLayout.cjs');
      const m = doc.mapStudio;
      if (doc.w !== m.cols * unit || doc.h !== m.rows * unit || doc.frames.length !== 1)
        check.issues.push({ level: 'error', code: 'map_size', text: 'Map Studio · Kích thước lưới hoặc số khung không hợp lệ.' });
      if (sideScroller(m.genre) ? [4, 5].some(t => blocked(m, m.objects.indexOf(t))) : !routeFor(m).length)
        check.issues.push({ level: 'error', code: 'map_route', text: 'Map Studio · Kiểm tra điểm đầu, đích và các ô chặn đường.' });
    }
    if (doc.kit?.kind === 'map') {
      try {
        const docs = this.dependencies(doc, dir);
        check.issues.push(...Kit.issues(doc.kit, docs));
        let bytes = 0;
        for (const d of Object.values(docs)) {
          const info = atlas(d, p);
          bytes += info.bytes;
          if (info.over || bytes > 64 * 1048576)
            check.issues.push({
              level: 'error',
              code: 'kit_budget',
              text: `Hãy tối ưu asset liên kết “${d.name}” trước khi xuất map.`,
            });
          else if (this.svc.checkImage(d).issues.some((i) => i.level === 'error'))
            check.issues.push({ level: 'error', code: 'kit_asset', text: `Asset liên kết “${d.name}” có lỗi.` });
        }
        if (!doc.grid || doc.grid.w !== doc.grid.h || doc.grid.w * 20 !== doc.w || doc.grid.h * 12 !== doc.h)
          check.issues.push({ level: 'error', code: 'kit_grid', text: 'Lưới map phải có 20 × 12 ô vuông.' });
      } catch {
        check.issues.push({
          level: 'error',
          code: 'kit_link',
          text: 'Thiếu asset liên kết của map. Hãy chọn lại trong Game Kit.',
        });
      }
    }
    return { ...check, game: { limits: p, sheet, over, large } };
  }
  async audit(ticket) {
    const s = this.current(ticket),
      p = s.profile,
      svc = this.svc;
    const { data } = this.config(s.lib);
    const rows = [];
    for (const { id } of svc.list()) {
      if (data.links[id] !== s.game.dir) continue;
      const open = svc.opened.get(id);
      try {
        const doc = open?.doc || svc.store.load(s.lib, id);
        const check = await this.evaluate(doc, p, s.game.dir);
        const { sheet, over } = check.game;
        rows.push({ id, tris: check.tris, sheet, over, issues: check.issues, draft: !!open?.draft });
      } catch (e) {
        rows.push({ id, issues: [{ level: 'error', code: 'audit', text: e.message }] });
      }
      await new Promise((resolve) => setImmediate(resolve));
      if (this.current(ticket).profile !== p) stale();
    }
    return rows;
  }
  async test(ticket, id, rig = false) {
    const svc = this.svc,
      s = this.current(ticket, id),
      session = svc.session(id),
      doc = session.doc,
      p = s.profile;
    if (session.draft) throw new Error('Hãy giữ hoặc bỏ bản nháp trước khi kiểm thử.');
    delete s.tested;
    const image = doc.kind === 'image',
      format = image ? s.image : s.model;
    const check = await this.evaluate(doc, p, s.game.dir);
    const { sheet, large, over } = check.game;
    const modelOk = !image && !doc.rig && !doc.clips.length && !doc.parts.some((part) => part.locked);
    const canOptimize = image
      ? !!sheet.resize
      : modelOk && over && check.parts.some((part, i) => !doc.parts[i].hidden && part.tris >= 24);
    const files = [];
    let dependencies;
    let bundle = [];
    if (!large && !check.issues.some((i) => i.level === 'error')) {
      bundle = await svc.buildDoc(doc, format);
      if (doc.kit?.kind === 'map') {
        const docs = this.dependencies(doc, s.game.dir);
        dependencies = Kit.revision(docs);
        bundle.push(...(await Kit.packLevel(svc, doc, docs)));
      }
      if (image) {
        const png = bundle.find((f) => f.name.endsWith('.png'));
        const meta = JSON.parse(bundle.find((f) => f.name.endsWith('.json')).data);
        if (
          !png ||
          png.data.readUInt32BE(16) !== sheet.w ||
          png.data.readUInt32BE(20) !== sheet.h ||
          meta.frames.length !== doc.frames.length ||
          meta.frames.some(
            (f, i) =>
              f.ms !== doc.frames[i].ms ||
              f.event !== doc.frames[i].event ||
              JSON.stringify(f.hitbox) !== JSON.stringify(doc.frames[i].hitbox),
          )
        )
          throw Error('Invalid atlas');
        if (rig && format === 'godot2d' && doc.layers.some((l) => l.joint)) {
          const unique = new Set();
          for (const f of doc.frames)
            for (const l of doc.layers) if (f.cels[l.id]) unique.add(f.cels[l.id] + ':' + (l.mask || ''));
          if (unique.size * doc.w * doc.h * 4 > 64 * 1048576) throw Error('Rig textures > 64 MiB');
          bundle.push(...(await svc.buildDoc(doc, 'rig2d')));
        }
      }
      this.current(ticket, id);
      for (const file of bundle) {
        const old = destination(svc, s, file),
          hash = sha(file.data);
        files.push({ name: file.name, bytes: file.data.length, hash, old, replace: !!old && old !== hash });
      }
    }
    this.current(ticket, id);
    if (svc.session(id).doc !== doc || session.draft || p !== s.profile) stale();
    const receipt = randomUUID();
    s.tested = { bundle, receipt, id, doc, p, format, files, canOptimize, check, sheet, over, dependencies };
    return {
      receipt,
      format,
      files,
      issues: check.issues,
      tris: check.tris,
      sheet,
      over,
      canOptimize,
      large: !!large,
      ...(image
        ? {
            frames: doc.frames.length,
            joints: doc.layers.filter((l) => l.joint).length,
            events: doc.frames.filter((f) => f.event).length,
          }
        : {}),
    };
  }
  tested(ticket, id, receipt) {
    const s = this.current(ticket, id),
      r = s.tested,
      session = this.svc.session(id);
    if (!r || r.receipt !== receipt || r.id !== id || r.p !== s.profile || session.doc !== r.doc || session.draft)
      stale();
    if (r.dependencies && Kit.revision(this.dependencies(r.doc, s.game.dir)) !== r.dependencies) stale();
    return r;
  }
  async optimize(ticket, id, receipt) {
    const r = this.tested(ticket, id, receipt),
      svc = this.svc;
    if (!r.canOptimize) stale();
    let ops;
    if (r.sheet) ops = [{ op: 'resize', mode: 'scale', w: r.sheet.resize.w, h: r.sheet.resize.h }];
    else {
      const eligible = r.check.parts.filter((part, i) => !r.doc.parts[i].hidden && part.tris >= 24);
      const adjustable = eligible.reduce((sum, part) => sum + part.tris, 0);
      const ratio = (r.p.tris - (r.check.tris - adjustable)) / adjustable;
      ops = r.doc.parts.flatMap((part, i) => {
        const tris = r.check.parts[i].tris;
        return part.hidden || tris < 24
          ? []
          : [{ op: 'add_mod', part: part.id, mod: { type: 'decimate', ratio: Math.max(0.01, 12 / tris, ratio) } }];
      });
    }
    const next = svc._run(r.doc, ops, { actor: 'agent' }).doc;
    const check = await this.evaluate(next, r.p);
    if (
      check.issues.some((i) => i.level === 'error' && i.code !== 'budget') ||
      (!r.sheet && (check.tris >= r.check.tris || check.parts.some((p, i) => !p.tris && r.check.parts[i].tris)))
    )
      throw Error('Không thể giảm thêm mà vẫn giữ được asset.');
    this.tested(ticket, id, receipt);
    svc.beginDraft(id, { by: 'Studio', note: 'Game budget' });
    svc.setDraftDoc(
      id,
      next,
      r.sheet ? 'RGBA8 · ' + r.sheet.bytes + ' → ' + r.sheet.resize.bytes : '△ ' + r.check.tris + ' → ' + check.tris,
    );
    svc.finishDraft(id);
    return { tris: check.tris, sheet: r.sheet ? atlas(next, r.p) : null };
  }
  async godot(ticket, id, receipt, exe) {
    const r = this.tested(ticket, id, receipt);
    if (!exe) return null;
    if (!r.format.startsWith('godot') || !r.bundle.length || r.over) stale();
    if (!r.sheet) {
      const out = await this.svc.engineCheck(id, exe, r.bundle);
      this.tested(ticket, id, receipt);
      if (out.ok && out.result.tris !== r.check.tris)
        return { ok: false, text: `Godot · ${out.result.tris} △ / Studio · ${r.check.tris} △` };
      return out;
    }
    const { checkInGodot } = require('./godot.cjs'),
      { jointHandle } = require('./anim.cjs');
    const checked = await this.svc._tmp((dir) => checkInGodot(exe, r.bundle, dir));
    this.tested(ticket, id, receipt);
    const errors = new Set(),
      doc = r.doc;
    for (const file of r.bundle.filter((f) => /\.(tres|tscn)$/.test(f.name))) {
      const found = checked.find((c) => c.file === file.name);
      if (!found?.ok || found.errors.length) {
        errors.add(file.name);
        continue;
      }
      const rig = file.name.endsWith('.tscn');
      if (!rig && (found.size?.[0] !== doc.w || found.size?.[1] !== doc.h)) errors.add(file.name);
      for (const tag of require('./engine2d.cjs').actions(doc)) {
        const clip = found.clips.find((c) => c.name === tag.id);
        const frames = doc.frames.slice(tag.from, tag.to + 1);
        const ms = frames.reduce((sum, f) => sum + f.ms, 0);
        if (
          !clip ||
          Math.abs(clip.length * 1000 - ms) > 1 ||
          (rig ? clip.tracks !== doc.layers.length * 3 : clip.count !== frames.length)
        )
          errors.add(file.name + ' · ' + tag.id);
        if (!rig) continue;
        const samples = found.poses?.[tag.id] || [];
        if (!samples.length) errors.add('AnimationPlayer · ' + tag.id);
        for (const sample of samples) {
          let elapsed = 0;
          const f = frames.find((f) => (elapsed += f.ms) > ms * sample.q + 0.001) || frames.at(-1);
          for (const l of doc.layers)
            if (l.joint) {
              const pos = jointHandle(doc, l.joint, f.id),
                xy = sample.nodes['Joint_' + l.id];
              if (!xy || Math.hypot(pos.x - xy[0], pos.y - xy[1]) > 0.05)
                errors.add(tag.id + ' · ' + l.id + ' @ ' + sample.q);
            }
        }
      }
    }
    return {
      ok: !errors.size,
      text: errors.size
        ? [...errors].slice(0, 6).join(', ')
        : r.bundle
            .filter((f) => /\.(tres|tscn)$/.test(f.name))
            .map((f) => f.name)
            .join(' + '),
    };
  }
  async export(ticket, id, receipt, replace) {
    const svc = this.svc,
      s = this.current(ticket, id),
      r = this.tested(ticket, id, receipt);
    if (!r.files.length || r.over || (!replace && r.files.some((f) => f.replace))) stale();
    const files = r.bundle;
    this.tested(ticket, id, receipt);
    if (
      files.length !== r.files.length ||
      files.some((f) => {
        const prev = r.files.find((p) => p.name === f.name);
        return !prev || prev.old !== destination(svc, s, f) || prev.hash !== sha(f.data);
      })
    )
      stale();
    const output = svc.writeFiles(s.root, files, s.folder);
    delete s.tested;
    return output;
  }
  context(id) {
    const p = this.linkedProfile(id);
    if (!p) return '';
    const { side, mib, tris } = limits(p.limits);
    return (
      'Game target ' +
      p.engine +
      (p.viewport ? ' · viewport ' + p.viewport.join('x') : '') +
      (p.typical ? ' · common small PNG ' + p.typical.join('x') : '') +
      '. Keep the exported sprite sheet within ' +
      side +
      ' px per side and ' +
      mib +
      ' MiB RGBA8, or model within ' +
      tris +
      ' triangles. Preserve event timing, hitboxes and rig hierarchy. Validate before finishing.'
    );
  }
}
module.exports = { GameProjects };
