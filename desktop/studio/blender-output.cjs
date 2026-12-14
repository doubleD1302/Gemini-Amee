'use strict';
// Chỉ nhận đường dẫn tạm do Studio cấp. Tách từng lần chạy để cả .mtl, ảnh,
// bản sao .blend1 và dữ liệu nhập dở không lẫn vào kết quả của lần thành công.
const path = require('node:path');
const fs = require('node:fs');

function stage(op, input) {
  const data = {...input};
  const dirs = new Map();
  function fresh(folder) {
    if (!dirs.has(folder)) {
      // Chỉ chặn khi chính thư mục này là liên kết; thư mục cha có thể là junction (AppData đã chuyển ổ) hoặc tên ngắn 8.3.
      if (fs.lstatSync(folder).isSymbolicLink()) throw new Error('Thư mục bản sao không hợp lệ.');
      dirs.set(folder, fs.mkdtempSync(path.join(folder, 'lan-')));
    }
    return dirs.get(folder);
  }
  const redirect = file => path.join(fresh(path.dirname(file)), path.basename(file));
  function cleanup() {
    for (const dir of dirs.values()) {
      try { fs.rmSync(dir, {recursive:true, force:true, maxRetries:3, retryDelay:50}); }
      catch { /* StudioService._tmp sẽ dọn cả thư mục cha. */ }
    }
  }
  try {
    if (op === 'import') data.dir = fresh(input.dir); // file nguồn chỉ đọc
    if (op === 'render') data.views = input.views.map(v => ({...v,file:redirect(v.file)}));
    if (op === 'freeze' || op === 'export') data.file = redirect(input.file);
    if (op === 'bake') {
      data.color = redirect(input.color);
      if (input.ao) data.ao = redirect(input.ao);
    }
  } catch (e) { cleanup(); throw e; }

  function publish(result) {
    for (const [dest, dir] of dirs) {
      for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
        if (!entry.isFile()) continue;
        const to = path.join(dest, entry.name);
        if (op === 'import' && path.resolve(to) === path.resolve(input.file)) throw new Error('Bản sao Blender không hợp lệ.');
        fs.renameSync(path.join(dir,entry.name),to);
      }
    }
    if (op === 'render') result.files = input.views.map(v=>v.file);
    if (op === 'export') result.file = input.file;
    if (op === 'import') for (const p of result.parts) {
      p.file = path.join(input.dir,path.basename(p.file));
      if (p.material?.texture) p.material.texture = path.join(input.dir,path.basename(p.material.texture));
    }
    return result;
  }
  return {data, publish, cleanup};
}
module.exports = {stage};
