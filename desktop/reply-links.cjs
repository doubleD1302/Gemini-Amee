'use strict';
const fs = require('node:fs');
const path = require('node:path');
const workspace = require('./workspace.cjs');

// Reply text is untrusted. Only the OS browser receives URLs. Never pass a
// model-supplied filename to openPath (it might launch a program or shortcut).
function webUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\x00-\x20\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.hostname && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function inside(root, file) {
  const rel = path.relative(root, file);
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}

function resolveReplyPath(root, value) {
  if (typeof value !== 'string' || !value || value.length > 4096 || /[\x00-\x1f<>|"?*]/.test(value)) {
    throw new Error('Đường dẫn không hợp lệ.');
  }
  let name = value.replaceAll('\\', '/').replace(/^\/(?=[a-z]:\/)/i, '');
  const position = /(?::(\d+)(?::\d+)?|#L(\d+)(?:C\d+|-(?:L)?\d+)?)$/i.exec(name);
  if (position) name = name.slice(0, position.index);
  const line = position ? Math.max(1, Math.min(1_000_000, Number(position[1] || position[2]))) : undefined;
  const drive = /^[a-z]:\//i.test(name);
  const mounted = /^[\w.-]{2,64}:\/(?!\/)/.test(name);
  if (!name || name.startsWith('//') || name.split('/').includes('..') ||
      name.slice(drive || mounted ? name.indexOf(':') + 1 : 0).includes(':') ||
      (process.platform === 'win32' ? name.startsWith('/') : drive)) {
    throw new Error('Đường dẫn không hợp lệ.');
  }

  let base, dest, prefix = '';
  if (path.isAbsolute(name)) {
    dest = path.resolve(name);
    // Absolute paths to project files still use the normal preview and privacy rules.
    if (root && inside(root, dest)) base = root;
    else if (root) {
      const mount = workspace.extraFolders(root).find(folder => inside(folder.root, dest));
      if (mount) ({ root: base, prefix } = workspace.folderRoot(root, mount.alias));
    }
  } else {
    if (!root) throw new Error('Hãy mở thư mục dự án trước.');
    const at = workspace.locate(root, name);
    base = at.root;
    prefix = at.prefix;
    dest = path.resolve(base, at.rel);
    if (!inside(base, dest)) throw new Error('Đường dẫn nằm ngoài dự án.');
  }
  let real, stat;
  try {
    real = fs.realpathSync(dest);
    stat = fs.statSync(real);
  } catch { throw new Error('Không tìm thấy tệp hoặc thư mục.'); }
  if ((base && !inside(base, real)) || real.startsWith('\\\\') || (!stat.isFile() && !stat.isDirectory())) {
    throw new Error('Đường dẫn không hợp lệ.');
  }
  const rel = base && prefix + path.relative(base, dest).replaceAll('\\', '/');
  return { real, stat, rel, line };
}

async function openReplyPath(shell, root, value, preview) {
  const { real, stat, rel, line } = resolveReplyPath(root, value);
  if (stat.isDirectory()) {
    const error = await shell.openPath(real);
    if (error) throw new Error(error);
    return { kind: 'folder' };
  }
  if (preview && rel) {
    try {
      workspace.readProjectFile(root, rel);
      return { kind: 'preview', path: rel, line };
    } catch { /* Binary, private or large file. Only show its location. */ }
  }
  shell.showItemInFolder(real);
  return { kind: 'reveal' };
}

module.exports = { webUrl, openReplyPath };
