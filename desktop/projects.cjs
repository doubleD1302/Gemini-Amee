'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const MAX_PROJECTS = 100;
const MAX_FOLDERS = 12;
const MAX_ACTIONS = 12;
const MAX_BYTES = 6 * 1024 * 1024;
const ID = /^[a-f0-9-]{36}$/i;
const asList = value => Array.isArray(value) ? value : [];
const line = (value, limit) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit) : '';
const folderKey = value => process.platform === 'win32' ? path.normalize(value).toLowerCase() : path.normalize(value);
const sameFolder = (a, b) => typeof a === 'string' && typeof b === 'string' && folderKey(a) === folderKey(b);
const saneFolder = value => typeof value === 'string' && value.length <= 2048 && !/[\u0000-\u001f]/.test(value) && path.isAbsolute(value);

function resolveFolder(value, saved = false) {
  if (!saneFolder(value)) throw new Error('Đường dẫn thư mục không hợp lệ.');
  try {
    const root = fs.realpathSync(value);
    if (!fs.statSync(root).isDirectory() || (saved && !sameFolder(root, value))) throw new Error();
    return root;
  } catch {
    throw new Error('Không mở được thư mục đã chọn. Nếu đã đổi vị trí, hãy thêm lại thư mục vào dự án.');
  }
}

function readState(file) {
  let raw;
  try {
    if (fs.statSync(file).size <= MAX_BYTES) raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* phiên bản đầu tiên hoặc file hỏng */ }
  if (!raw || raw.version !== 1) return { projects: [], active: null };
  const usedIds = new Set();
  const usedFolders = new Set();
  const projects = [];
  for (const project of asList(raw.projects).slice(0, MAX_PROJECTS)) {
    if (!project || typeof project.id !== 'string' || !ID.test(project.id) || usedIds.has(project.id)) continue;
    const folders = [];
    for (const folder of asList(project.folders).slice(0, MAX_FOLDERS)) {
      if (!saneFolder(folder) || usedFolders.has(folderKey(folder))) continue;
      folders.push(folder);
      usedFolders.add(folderKey(folder));
    }
    if (!folders.length) continue;
    projects.push({
      id: project.id, name: line(project.name, 100) || path.basename(folders[0]) || folders[0],
      folders, pinned: project.pinned === true,
      section: line(project.section, 60),
      order: Number.isInteger(project.order) && project.order >= 0 && project.order < MAX_PROJECTS ? project.order : null,
      lastOpened: Number.isSafeInteger(project.lastOpened) && project.lastOpened > 0 ? project.lastOpened : 0,
      actions: asList(project.actions).slice(0, MAX_ACTIONS).map(action => ({
        name: line(action?.name, 80), command: line(action?.command, 2000)
      })).filter(action => action.name && action.command)
    });
    usedIds.add(project.id);
  }
  const project = projects.find(item => item.id === raw.active?.projectId);
  const root = project?.folders.find(folder => sameFolder(folder, raw.active.root));
  return { projects, active: root ? { projectId: project.id, root } : null };
}

class ProjectStore {
  constructor(file) {
    this.file = file;
    this.state = readState(file);
  }

  snapshot() {
    return structuredClone(this.state);
  }

  write(projects, active = this.state.active) {
    const next = { projects, active };
    const data = JSON.stringify({ version: 1, ...next }, null, 2);
    if (Buffer.byteLength(data) > MAX_BYTES) throw new Error('Danh sách dự án đã đạt giới hạn lưu trữ.');
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = this.file + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(temp, data, { encoding: 'utf8', flag: 'wx' });
      fs.renameSync(temp, this.file);
    } finally {
      try { fs.rmSync(temp, { force: true }); } catch { /* giữ nguyên lỗi ghi nếu có */ }
    }
    this.state = next;
    return this.snapshot();
  }

  get(id) {
    const project = this.state.projects.find(item => item.id === id);
    if (!project) throw new Error('Dự án không còn trong danh sách.');
    return project;
  }

  folder(id, requested) {
    const project = this.get(id);
    const root = requested === undefined ? project.folders[0] : project.folders.find(folder => sameFolder(folder, requested));
    if (!root) throw new Error('Thư mục chưa được thêm vào dự án.');
    return resolveFolder(root, true);
  }

  restore() {
    const active = this.state.active;
    if (!active) return null;
    return this.folder(active.projectId, active.root);
  }

  openFolder(value) {
    const root = resolveFolder(value);
    const project = this.state.projects.find(item => item.folders.some(folder => sameFolder(folder, root)));
    if (project) return this.activate(project.id, root);
    if (this.state.projects.length >= MAX_PROJECTS) throw new Error('Đã đạt giới hạn số dự án.');
    const id = randomUUID();
    const entry = { id, name: path.basename(root) || root, folders: [root], pinned: false, section: '', order: null, lastOpened: Date.now(), actions: [] };
    return this.write([...this.state.projects, entry], { projectId: id, root });
  }

  activate(id, requested) {
    const root = this.folder(id, requested);
    return this.write(this.state.projects.map(item => item.id === id ? { ...item, lastOpened: Date.now() } : item), { projectId: id, root });
  }

  addFolders(id, values) {
    const project = this.get(id);
    const folders = [...project.folders];
    for (const value of values) {
      const root = resolveFolder(value);
      if (folders.some(folder => sameFolder(folder, root))) continue;
      if (this.state.projects.some(item => item.id !== id && item.folders.some(folder => sameFolder(folder, root)))) {
        throw new Error('Thư mục này đã thuộc một dự án khác.');
      }
      folders.push(root);
    }
    if (folders.length > MAX_FOLDERS) throw new Error('Mỗi dự án có thể chứa tối đa 12 thư mục.');
    return this.replace({ ...project, folders });
  }

  update(id, patch) {
    const project = this.get(id);
    if (!patch || typeof patch !== 'object') throw new Error('Cài đặt dự án không hợp lệ.');
    let next = { ...project };
    if (patch.name !== undefined) {
      const name = line(patch.name, 100);
      if (!name) throw new Error('Hãy nhập tên dự án.');
      next.name = name;
    }
    if (typeof patch.pinned === 'boolean') next.pinned = patch.pinned;
    if (patch.section !== undefined) next.section = line(patch.section, 60);
    if (next.pinned !== project.pinned || next.section !== project.section) next.order = null;
    if (patch.primary !== undefined) {
      const primary = this.folder(id, patch.primary);
      next.folders = [primary, ...next.folders.filter(folder => !sameFolder(folder, primary))];
    }
    if (patch.actions !== undefined) {
      if (!Array.isArray(patch.actions) || patch.actions.length > MAX_ACTIONS) throw new Error('Mỗi dự án có thể chứa tối đa 12 lệnh.');
      const actions = patch.actions.map(action => ({ name: line(action?.name, 80), command: line(action?.command, 2000) }));
      if (actions.some(action => !action.name || !action.command)) throw new Error('Mỗi lệnh cần có tên và câu lệnh.');
      next = { ...next, actions };
    }
    return this.replace(next);
  }

  removeFolder(id, root) {
    const project = this.get(id);
    if (project.folders.length <= 1) throw new Error('Hãy thêm thư mục khác trước khi gỡ thư mục cuối cùng.');
    if (!project.folders.some(folder => sameFolder(folder, root))) throw new Error('Thư mục chưa được thêm vào dự án.');
    if (this.state.active?.projectId === id && sameFolder(this.state.active.root, root)) {
      throw new Error('Hãy chuyển sang thư mục khác trước khi gỡ thư mục đang mở.');
    }
    return this.replace({ ...project, folders: project.folders.filter(folder => !sameFolder(folder, root)) });
  }

  replace(project) {
    return this.write(this.state.projects.map(item => item.id === project.id ? project : item));
  }

  reorder(id, direction) {
    if (direction !== -1 && direction !== 1) throw new Error('Hướng sắp xếp không hợp lệ.');
    const project = this.get(id);
    const peers = this.state.projects.filter(item => item.pinned === project.pinned && (project.pinned || item.section === project.section))
      .sort((a, b) => (a.order ?? MAX_PROJECTS) - (b.order ?? MAX_PROJECTS) || b.lastOpened - a.lastOpened || a.name.localeCompare(b.name));
    const from = peers.findIndex(item => item.id === id);
    const to = from + direction;
    if (to < 0 || to >= peers.length) return this.snapshot();
    [peers[from], peers[to]] = [peers[to], peers[from]];
    const ranks = new Map(peers.map((item, index) => [item.id, index]));
    return this.write(this.state.projects.map(item => ranks.has(item.id) ? { ...item, order: ranks.get(item.id) } : item));
  }

  remove(id) {
    this.get(id);
    const active = this.state.active?.projectId === id ? null : this.state.active;
    return this.write(this.state.projects.filter(item => item.id !== id), active);
  }
}

module.exports = { ProjectStore, resolveFolder, sameFolder };
