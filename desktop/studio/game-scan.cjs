'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gameReader } = require('../workspace.cjs');
const posix = path.posix;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const PNG = 16 * 1024 * 1024;
const media = /\.(png|glb|gltf|obj|fbx|blend|wav|ogg|flac)$/i;
const code = /\.(gd|tscn|tres|[cm]?js|jsx|tsx?|cs|html|css)$/i;
const skip = /^(Library|Temp|Logs|Intermediate|Saved|Binaries|DerivedDataCache|obj|bin|vendor|addons|Pods)$/i;
const marker = /^(project\.godot|package\.json|ProjectVersion\.txt|.+\.uproject|index\.html)$/i;
const parent = (file) => (posix.dirname(file) === '.' ? '' : posix.dirname(file));
const priority = (engine) => (['Godot', 'Unity', 'Unreal'].includes(engine) ? 3 : engine === 'Web' ? 1 : 2);

async function read(reader, file, cap, header = false) {
  const { real, stat } = reader.resolve(file);
  if (!header && stat.size > cap) throw Error('File too large');
  const fd = await fs.open(real, 'r');
  try {
    const data = Buffer.alloc(Math.min(stat.size, cap));
    const { bytesRead } = await fd.read(data, 0, data.length, 0);
    if (bytesRead !== data.length) throw Error('File changed');
    return { data, size: stat.size };
  } finally {
    await fd.close();
  }
}
async function detect(reader, file) {
  const dir = parent(file);
  const name = posix.basename(file).toLowerCase();
  if (name === 'project.godot') {
    const text = (await read(reader, file, 65536, true)).data.toString();
    const w = Number(text.match(/^window\/size\/viewport_width\s*=\s*(\d+)/m)?.[1]);
    const h = Number(text.match(/^window\/size\/viewport_height\s*=\s*(\d+)/m)?.[1]);
    return { dir, engine: 'Godot', viewport: w && h ? [w, h] : null };
  }
  if (/(^|\/)ProjectSettings\/ProjectVersion\.txt$/i.test(file)) return { dir: parent(dir), engine: 'Unity' };
  if (name.endsWith('.uproject')) return { dir, engine: 'Unreal' };
  if (name === 'package.json') {
    const pkg = JSON.parse((await read(reader, file, 180000)).data.toString());
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const engines = { phaser: 'Phaser', 'pixi.js': 'PixiJS', three: 'Three.js', '@babylonjs/core': 'Babylon.js' };
    for (const id of Object.keys(engines)) if (Object.hasOwn(deps, id)) return { dir, engine: engines[id] };
  }
  if (name === 'index.html') return { dir, engine: 'Web' };
}
async function discover(root, live) {
  const reader = gameReader(root),
    candidates = new Map(),
    files = [],
    queue = [''];
  let truncated = false,
    visited = 0;
  outer: for (const dir of queue) {
    live();
    let entries;
    try {
      entries = await fs.readdir(path.join(reader.base, dir), { withFileTypes: true });
    } catch {
      truncated = true;
      continue;
    }
    for (const e of entries) {
      if (++visited > 18000) {
        truncated = true;
        break outer;
      }
      const file = posix.join(dir, e.name);
      if (e.isSymbolicLink() || !reader.allowed(file, e.isDirectory())) continue;
      if (e.isDirectory()) {
        if (skip.test(e.name)) continue;
        if (file.split('/').length > 10) truncated = true;
        else queue.push(file);
      } else if (e.isFile()) {
        if (marker.test(e.name)) {
          try {
            const game = await detect(reader, file);
            if (
              game &&
              (!candidates.has(game.dir) || priority(game.engine) > priority(candidates.get(game.dir).engine))
            ) {
              const { stat } = reader.resolve(file);
              candidates.set(game.dir, { ...game, marker: file, modified: stat.mtimeMs, bytes: stat.size });
            }
          } catch {
            truncated = true;
          }
        }
        if (media.test(file) || code.test(file)) files.push(file);
      }
    }
  }
  const games = [...candidates.values()].filter(
    (g) =>
      g.engine !== 'Web' ||
      !g.dir ||
      ![...candidates.values()].some((p) => p !== g && (!p.dir || g.dir.startsWith(p.dir + '/'))),
  );
  if (!games.length) games.push({ dir: '', engine: 'Generic' });
  games.sort((a, b) => a.dir.localeCompare(b.dir));
  return { reader, games, files, truncated };
}
async function analyze(index, game, live) {
  const { reader, games, files } = index,
    prefix = game.dir ? game.dir + '/' : '';
  const sub = games.filter((g) => g.dir !== game.dir && g.dir.startsWith(prefix)).map((g) => g.dir + '/');
  const own = files.filter((f) => f.startsWith(prefix) && !sub.some((p) => f.startsWith(p)));
  const inventory = [],
    refs = new Map(),
    hashes = new Map(),
    sizes = new Map();
  let truncated = index.truncated,
    budget = 64 * 1024 * 1024,
    sourceBytes = 4 * 1024 * 1024,
    checked = 0;
  const seen = new Set(own.map((f) => f.slice(prefix.length)));
  for (const file of own) {
    live();
    const rel = file.slice(prefix.length);
    try {
      if (code.test(file)) {
        if (checked >= 300 || sourceBytes <= 0) {
          truncated = true;
          continue;
        }
        const { data } = await read(reader, file, Math.min(sourceBytes, 180000));
        sourceBytes -= data.length;
        checked++;
        for (const hit of data
          .toString()
          .matchAll(
            /["']((?:res:\/\/|\/(?!\/)|(?=[\w.\-]))[^"'\r\n<>:*?\\]{1,220}\.(?:png|glb|gltf|obj|fbx|wav|ogg|flac))["']/gi,
          )) {
          const p = hit[1];
          const rootPath = posix.normalize(p.replace(/^(res:\/\/|\/)/, ''));
          const local = posix.join(parent(rel), p);
          const key =
            p.startsWith('.') || (!p.startsWith('/') && !p.startsWith('res://') && seen.has(local)) ? local : rootPath;
          if (refs.size >= 2000) {
            truncated = true;
            break;
          }
          if (
            !key.startsWith('../') &&
            !sub.some((dir) => (prefix + key).startsWith(dir)) &&
            key
              .split('/')
              .every((_, i, parts) => reader.allowed(prefix + parts.slice(0, i + 1).join('/'), i < parts.length - 1))
          )
            refs.set(key, rel);
        }
        continue;
      }
      if (inventory.length >= 2000) {
        truncated = true;
        continue;
      }
      const row = { file: rel, bytes: reader.resolve(file).stat.size };
      if (/\.png$/i.test(file)) {
        const full = row.bytes <= Math.min(PNG, budget);
        const { data } = await read(reader, file, full ? row.bytes : 33, !full);
        if (full) budget -= data.length;
        if (
          data.length < 33 ||
          data.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452' ||
          !data.readUInt32BE(16) ||
          !data.readUInt32BE(20)
        )
          row.invalid = true;
        else {
          row.w = data.readUInt32BE(16);
          row.h = data.readUInt32BE(20);
          if (full) {
            row.hash = sha(data);
            row.duplicate = hashes.get(row.hash);
            hashes.set(row.hash, row.duplicate || rel);
          } else truncated = true;
          if (!row.duplicate && row.w <= 512 && row.h <= 512) {
            const size = row.w + 'x' + row.h;
            sizes.set(size, (sizes.get(size) || 0) + 1);
          }
        }
      }
      inventory.push(row);
    } catch {
      truncated = true;
    }
  }
  const missing = Array.from(refs, ([file, source]) => ({ file, source })).filter(
    (x) => !seen.has(x.file) && !seen.has('public/' + x.file),
  );
  for (const row of inventory) row.source = refs.get(row.file) || refs.get(row.file.replace(/^public\//, ''));
  const typical = [...sizes]
    .sort((a, b) => b[1] - a[1])[0]?.[0]
    .split('x')
    .map(Number);
  return { inventory: inventory.sort((a, b) => b.bytes - a.bytes), missing, checked, truncated, typical };
}
async function readSprite(root, game, row) {
  if (!row?.w || row.w > 4096 || row.h > 4096 || row.bytes > PNG) throw Error('Invalid sprite');
  const { data } = await read(gameReader(root), posix.join(game.dir, row.file), PNG);
  if (row.hash && row.hash !== sha(data)) throw Error('PNG changed. Scan again.');
  if (data.length < 33 || data.readUInt32BE(16) !== row.w || data.readUInt32BE(20) !== row.h)
    throw Error('PNG changed. Scan again.');
  return data;
}
module.exports = { discover, analyze, readSprite, sha };
