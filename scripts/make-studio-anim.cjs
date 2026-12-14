'use strict';
// Sinh desktop/studio/anim.cjs từ src/studio/anim.ts để tiến trình chính và giao diện dùng đúng một cách tính.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '..');
function build(file = 'anim.ts') {
  const src = fs.readFileSync(path.join(root, 'src', 'studio', file), 'utf8').replace(/\r\n/g, '\n');
  const out = ts.transpileModule(src.replace("from '../anim'", "from './anim.cjs'"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, removeComments: true } }).outputText.replace(/\r\n/g, '\n').replace(/^"use strict";\n/, '');
  return `'use strict';\n// SINH TỰ ĐỘNG từ src/studio/${file}. Đừng sửa tay: chạy \`node scripts/make-studio-anim.cjs\`.\n${out}`;
}
if (require.main === module) { fs.writeFileSync(path.join(root, 'desktop', 'studio', 'anim.cjs'), build()); fs.writeFileSync(path.join(root, 'desktop', 'studio', 'motion.cjs'), build('lab/motion.ts')); }
module.exports = { build };
