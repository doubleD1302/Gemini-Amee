'use strict';
/**
 * Nối Studio vào Electron: IPC `asset:*` + sự kiện `studio:asset`. main.cjs chỉ gọi registerStudio() và các hàm trả về.
 * Giao diện chỉ làm việc theo mã asset/mã dữ liệu, không bao giờ nhận hay gửi đường dẫn trên máy (trừ kết quả xuất, là đường
 * dẫn tương đối trong dự án).
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { StudioService } = require('./service.cjs');
const { BlenderWorker, findBlender, blenderEnv, MIN_VERSION } = require('./blender.cjs');
const { writeAtomic } = require('./store.cjs');
const { StudioAgent } = require('./agent.cjs');
const { StudioBatch } = require('./batch.cjs');
const { findGodot } = require('./godot.cjs');
const { Image3D, missing } = require('./image3d.cjs');

const IMPORT_FILTERS = [
  { name: 'Asset', extensions: ['glb', 'gltf', 'obj', 'fbx', 'stl', 'blend', 'ameeasset', 'png', 'jpg', 'jpeg'] },
  { name: 'Model 3D', extensions: ['glb', 'gltf', 'obj', 'fbx', 'stl', 'blend'] },
  { name: 'Ảnh', extensions: ['png', 'jpg', 'jpeg'] },
  { name: 'Gói Amee', extensions: ['ameeasset'] }
];
const MAX_IMAGE = 40 * 1024 * 1024;

function blenderVersion(exe) {
  return new Promise((resolve, reject) => execFile(exe, ['--version'], { timeout: 20_000, windowsHide: true, env: blenderEnv() }, (err, out) => {
    const m = /^Blender (\d+)\.(\d+)/m.exec(String(out || ''));
    if (err || !m) reject(new Error('Tệp này không phải Blender.')); else resolve(Number(m[1]) * 100 + Number(m[2]));
  }));
}

/** deps: { ipcMain, dialog, shell, nativeImage, getWindow, send, dir, getRoot, writeTarget, downloads, profiles, bridge, received, lang, delivery, onFinished, version } */
function registerStudio(deps) {
  const { ipcMain, dir, getRoot } = deps;
  const configFile = path.join(dir, 'config.json');
  let config = {};
  try { const c = JSON.parse(fs.readFileSync(configFile, 'utf8')); if (c && typeof c === 'object') config = c; } catch { /* lần đầu */ }
  const saveConfig = patch => { config = { ...config, ...patch }; writeAtomic(configFile, JSON.stringify(config)); };
  let exe = null;
  const getExe = () => { if (exe === null || (exe && !fs.existsSync(exe))) exe = findBlender(process.env, typeof config.blender === 'string' ? config.blender : ''); return exe; };
  const worker = new BlenderWorker({ dir: path.join(dir, 'blender'), blobs: path.join(dir, 'blobs'), getExe });
  const toPng = buf => {
    const img = deps.nativeImage && deps.nativeImage.createFromBuffer(buf);
    if (!img || img.isEmpty()) throw new Error('Không đọc được ảnh này. Hãy đổi sang PNG hoặc JPEG.');
    return img.toPNG();
  };
  // Đăng ký IPC một lần. Các tác vụ giữ nguyên thư viện gốc khi người dùng đổi dự án.
  const folders = new Map();
  const shared = { worker, toPng, getExe, config: () => config, saveConfig, setExe: value => { exe = value; } };
  const current = () => {
    const root = getRoot();
    if (!folders.has(root)) folders.set(root, createStudio(deps, shared, root));
    return folders.get(root);
  };
  for (const name of current().handlers.keys()) {
    ipcMain.handle('asset:' + name, (_event, ...args) => current().handlers.get(name)(...args));
  }
  const sweep = setTimeout(() => { try { current().service.sweep(); } catch { /* lần mở sau */ } }, 30_000);
  sweep.unref?.();
  const disposeRoot = root => { folders.get(root)?.dispose(); folders.delete(root); };
  return {
    busyProfiles: () => [...folders.values()].flatMap(folder => folder.busyProfiles()),
    running: root => folders.get(root)?.running() || false,
    refresh: () => current().refresh(),
    disposeRoot,
    dispose() {
      clearTimeout(sweep);
      for (const root of folders.keys()) disposeRoot(root);
      worker.kill();
    }
  };
}

function createStudio(deps, shared, root) {
  const { dialog, shell, getWindow, dir, writeTarget } = deps;
  const { worker, toPng, getExe, saveConfig } = shared;
  const getRoot = () => root;
  const send = (channel, event) => {
    if (deps.getRoot() === root) deps.send(channel, event);
    deps.onActivity?.();
  };
  const svc = new StudioService({ dir, worker, getRoot, writeTarget, toPng, emit: (type, payload) => send('studio:asset', { type, payload }) });
  // Kho tệp tạm, style và cấu hình phần mềm là tài nguyên chung.
  svc._busyTmp = shared.busyTmp ??= svc._busyTmp;
  svc.customStyles = shared.styles ??= svc.customStyles;
  const agent = deps.profiles ? new StudioAgent({ svc, dir: path.join(dir, 'agent'), profiles: deps.profiles, bridge: deps.bridge, received: deps.received, lang: deps.lang, delivery: deps.delivery, onFinished: deps.onFinished, onCliEnd: deps.onCliEnd, version: deps.version, env: deps.env, spawnImpl: deps.spawnImpl }) : null;
  let godot = null;
  const getGodot = () => { if (godot === null || (godot && !fs.existsSync(godot))) godot = findGodot(deps.env || process.env); return godot; };
  const batchFile = path.join(dir, 'bo-' + svc.lib() + '.json');
  const legacy = path.join(dir, 'bo.json');
  if (!fs.existsSync(batchFile) && fs.existsSync(legacy)) {
    try {
      if ((JSON.parse(fs.readFileSync(legacy, 'utf8')).root || null) === root) fs.renameSync(legacy, batchFile);
    } catch { /* bỏ qua tệp cũ bị hỏng */ }
  }
  const batch = agent ? new StudioBatch({ svc, agent, file: batchFile, emit: (type, payload) => send('studio:asset', { type, payload }), check: id => svc.engineCheck(id, getGodot()), onFinished: deps.onFinished }) : null;
  const image3d = new Image3D({ svc, dir: path.join(dir, 'image3d'), getHome: () => (typeof shared.config().image3d === 'string' ? shared.config().image3d : ''), emit: s => send('studio:asset', { type: 'image3d', payload: s }) });
  const handlers = new Map();
  const on = (name, fn) => handlers.set(name, fn);
  on('catalog', () => { getExe(); return svc.catalog(); });
  on('list', () => svc.list());
  on('game-scan', (id,dir) => svc.games.inspect(id,dir));
  on('game-save', (ticket,settings,id,link) => svc.games.save(ticket,settings,id,link));
  on('game-create', (ticket,options) => svc.games.create(ticket,options));
  on('game-kit', (ticket,options) => require('./game-kit.cjs').saveKit(svc.games,ticket,options));
  on('game-playable', async (ticket,id,receipt) => {
    const report=svc.games.tested(ticket,id,receipt);
    const name=require('./document.cjs').slug(report.doc.name)+'.html';
    const r=await dialog.showSaveDialog(getWindow(),{defaultPath:name,filters:[{name:'HTML',extensions:['html']}]});
    if(r.canceled||!r.filePath)return false;
    if(path.extname(r.filePath).toLowerCase()!=='.html')throw new Error('Expected .html');
    const checked=svc.games.tested(ticket,id,receipt);
    writeAtomic(r.filePath,require('./game-kit.cjs').playable(checked));
    return true;
  });
  on('game-test', (ticket,id,rig) => svc.games.test(ticket,id,rig===true));
  on('game-audit', ticket => svc.games.audit(ticket));
  on('game-godot', (ticket,id,receipt) => svc.games.godot(ticket,id,receipt,getGodot()));
  on('game-close', ticket => {if(ticket===svc.games.ticket)svc.games.reset();});
  on('game-optimize', (ticket,id,receipt) => svc.games.optimize(ticket,id,receipt));
  on('game-export', (ticket,id,receipt,replace) => svc.games.export(ticket,id,receipt,replace===true));
  on('create', opts => svc.create(opts && typeof opts === 'object' ? opts : {}));
  on('open', id => svc.snapshot(id));
  on('close', id => { svc.close(id); return { ok: true }; });
  on('chat', (id, opts) => {
    const o = opts && typeof opts === 'object' ? opts : {}, b = v => (v && typeof v === 'object' ? { kind: v.kind === 'gemini' ? 'gemini' : 'cli', profileId: String(v.profileId || ''), model: String(v.model || ''), effort: String(v.effort || '') } : null);
    if (!b(o.brain)) throw new Error('Chưa chọn AI.');
    return agent.start(id, { text: o.text, brain: b(o.brain), judge: b(o.judge), scope: o.scope, faces: o.faces && typeof o.faces.part === 'string' && Array.isArray(o.faces.faces) ? { part: o.faces.part, faces: o.faces.faces.filter(Number.isInteger).slice(0, 5000) } : null, images: Array.isArray(o.images) ? o.images : [], variants: o.variants, auto: o.auto === true, mode: o.mode === 'build' ? 'build' : 'edit', review: o.review === true });
  });
  on('stop', id => { agent.stop(id); return svc.snapshot(id); });
  on('preview-ops', (id, ops) => svc.previewOps(id, ops));
  on('apply', (id, ops, opts) => svc.apply(id, ops, opts || {}));
  on('undo', (id, n) => svc.undo(id, n));
  on('redo', id => svc.redo(id));
  on('sync', (id, have, which) => svc.sync(id, (Array.isArray(have) ? have : []).filter(k => typeof k === 'string').slice(0, 5000), which));
  on('check', (id, which) => svc.check(id, which));
  on('preview-lod', id => svc.previewLod(id));
  on('blender-copy', (id, action) => svc.blenderCopy(id, action));
  on('freeze', (id, part) => svc.freeze(id, part));
  on('prepare-paint', (id, part, opt) => svc.preparePaint(id, String(part), opt && typeof opt === 'object' ? { size: opt.size, ao: opt.ao } : {}));
  on('describe-style', (blobs, brain, kind) => { if (!agent) throw new Error('Chưa chọn AI.'); return agent.describeStyle((Array.isArray(blobs) ? blobs : []).filter(b => svc.store.hasBlob(b)).slice(0, 4), brain && typeof brain === 'object' ? { kind: brain.kind === 'gemini' ? 'gemini' : 'cli', profileId: String(brain.profileId || ''), model: String(brain.model || ''), effort: String(brain.effort || '') } : null, kind === 'image' ? 'image' : 'model'); });
  on('duplicate', (id, name) => svc.duplicate(id, name));
  on('remove', id => svc.remove(id));
  on('restore', token => svc.restore(token || {}));
  on('thumb', id => svc.thumb(id));
  on('blob', id => (svc.store.hasBlob(id) ? svc.store.getBlob(id) : null));
  on('put-image', bytes => { const b = Buffer.from(bytes || []); if (b.length > MAX_IMAGE) throw new Error('Ảnh quá lớn (tối đa 40 MB).'); return svc.addImage(b); });
  on('import-image', (bytes, name, opts) => { const b = Buffer.from(bytes || []); if (b.length > MAX_IMAGE) throw new Error('Ảnh quá lớn (tối đa 40 MB).'); return svc.importImage(b, String(name || 'Ảnh').slice(0, 80), opts && typeof opts === 'object' ? { type: opts.type, style: opts.style, pixel: opts.pixel, set: opts.set } : {}); });
  on('keep', (id, only) => svc.keepDraft(id, Array.isArray(only) ? only.map(String) : null));
  on('discard', id => svc.discardDraft(id));
  on('pick', (id, i) => svc.pickVariant(id, Number(i)));
  on('clear-chat', id => { const s = svc.clearChat(id); agent?.forget(id); return s; });
  on('save-style', s => svc.saveStyle(s));
  on('remove-style', id => svc.removeStyle(String(id)));
  on('palette', (blobs, n) => svc.paletteOf((Array.isArray(blobs) ? blobs : []).filter(b => svc.store.hasBlob(b)), Math.max(2, Math.min(64, Number(n) || 12))));

  const B = fn => (...a) => { if (!batch) throw new Error('Chưa chọn AI.'); return fn(...a); }, obj = o => (o && typeof o === 'object' ? o : {});
  on('batch', () => batch?.get() || null);
  on('batch-plan', B(o => batch.plan(obj(o))));
  on('batch-start', B(o => batch.start(obj(o))));
  on('batch-restyle', B(o => batch.restyle(obj(o))));
  on('batch-stop', B(() => batch.stop()));
  on('batch-resume', B(() => batch.resume()));
  on('batch-retry', B(i => batch.retry(Number(i))));
  on('batch-clear', B(() => batch.clear()));
  on('engine-check', id => svc.engineCheck(id, getGodot()));

  on('import', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { properties: ['openFile', 'multiSelections'], title: 'Nhập vào Studio', filters: IMPORT_FILTERS });
    const out = { opened: [], errors: [] };
    if (r.canceled) return out;
    for (const f of r.filePaths.slice(0, 50)) { try { out.opened.push((await svc.importFile(f)).id); } catch (e) { out.errors.push(`${path.basename(f)}: ${e.message}`); } }
    return out;
  });
  /** Xuất ra nơi người dùng chọn. */
  on('save-webm', async bytes => {
    if (!ArrayBuffer.isView(bytes) || bytes.byteLength>128*1024*1024) throw new Error('Invalid WebM size');
    if (!bytes.byteLength) throw new Error('Empty WebM');
    const video=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if (video.subarray(0,4).toString('hex')!=='1a45dfa3') throw new Error('Invalid WebM header');
    const r=await dialog.showSaveDialog(getWindow(),{defaultPath:'Amee.webm',filters:[{name:'WebM',extensions:['webm']}]});
    if (r.canceled || !r.filePath) return false;
    if (path.extname(r.filePath).toLowerCase()!=='.webm') throw new Error('Expected .webm');
    writeAtomic(r.filePath,video);
    return true;
  });
  on('export-file', async (id, format) => {
    const files = await svc.build(id, String(format)), base = deps.downloads ? deps.downloads() : '';
    if (files.length === 1) {
      const r = await dialog.showSaveDialog(getWindow(), { title: 'Xuất asset', defaultPath: path.join(base, files[0].name) });
      if (r.canceled || !r.filePath) return { canceled: true };
      writeAtomic(r.filePath, files[0].data);
      return { files: [path.basename(r.filePath)] };
    }
    const r = await dialog.showOpenDialog(getWindow(), { properties: ['openDirectory', 'createDirectory'], title: `Chọn thư mục để lưu ${files.length} tệp`, defaultPath: base });
    if (r.canceled || !r.filePaths[0]) return { canceled: true };
    const clash = files.filter(f => fs.existsSync(path.join(r.filePaths[0], f.name)));
    if (clash.length) {
      const c = await dialog.showMessageBox(getWindow(), { type: 'question', buttons: ['Ghi đè', 'Huỷ'], defaultId: 1, cancelId: 1, noLink: true, title: 'Xuất asset', message: `${clash.length} tệp đã có trong thư mục này. Ghi đè?`, detail: clash.slice(0, 10).map(f => f.name).join('\n') });
      if (c.response !== 0) return { canceled: true };
    }
    for (const f of files) writeAtomic(path.join(r.filePaths[0], f.name), f.data);
    return { files: files.map(f => f.name) };
  });
  on('export-project', (id, format, folder) => svc.exportToProject(id, String(format), typeof folder === 'string' && folder.trim() ? folder.trim() : undefined));
  on('undo-export', token => svc.undoExport(token));
  on('reveal', rel => {
    const root = getRoot();
    if (!root) throw new Error('Chưa mở dự án.');
    const p = writeTarget(root, String(rel || ''));
    if (!fs.existsSync(p)) throw new Error('Tệp không còn ở đó.');
    shell.showItemInFolder(p);
    return { ok: true };
  });
  on('image3d', () => image3d.state());
  on('image3d-preview', o => image3d.preview(obj(o)));
  on('image3d-run', o => image3d.run(obj(o)));
  on('image3d-stop', () => { image3d.stop(); return image3d.state(); });
  on('image3d-choose', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { properties: ['openDirectory'], title: 'Chọn thư mục TripoSG đã cài' });
    if (r.canceled || !r.filePaths[0]) return image3d.state();
    const miss = missing(r.filePaths[0]);
    if (miss) throw new Error(`Thư mục này chưa cài đủ TripoSG (thiếu ${miss}).`);
    saveConfig({ image3d: r.filePaths[0] });
    return image3d.state();
  });
  on('choose-blender', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { properties: ['openFile'], title: 'Chọn blender.exe', ...(process.platform === 'win32' ? { filters: [{ name: 'Blender', extensions: ['exe'] }] } : {}) });
    if (r.canceled || !r.filePaths[0]) return svc.catalog();
    const p = r.filePaths[0];
    if (!/^blender(\.exe)?$/i.test(path.basename(p))) throw new Error('Hãy chọn tệp blender.exe.');
    if (await blenderVersion(p) < MIN_VERSION) throw new Error('Studio cần Blender 4.2 trở lên.');
    saveConfig({ blender: p });
    worker.kill();
    shared.setExe(p);
    return svc.catalog();
  });

  return {
    service: svc, handlers,
    busyProfiles: () => agent?.busyProfiles() || [],
    running: () => !!(agent?.runs.size || agent?.asking.size || batch?.get()?.status === 'running' || image3d.job),
    refresh() { send('studio:asset', { type: 'project', payload: svc.list() }); send('studio:asset', { type: 'batch', payload: batch?.get() || null }); },
    dispose() { image3d.stop(); batch?.close(); agent?.closeAll(); agent?.mcp.stop(); svc.closeAll(); }
  };
}

module.exports = { registerStudio };
