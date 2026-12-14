'use strict';
// Sinh desktop/studio/anim.cjs từ src/studio/anim.ts để tiến trình chính và giao diện dùng đúng một cách tính.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '..');
function build() {
  const src = fs.readFileSync(path.join(root, 'src', 'studio', 'anim.ts'), 'utf8').replace(/\r\n/g, '\n');
  const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, removeComments: true } }).outputText.replace(/\r\n/g, '\n').replace(/^"use strict";\n/, '');
  return `'use strict';\n// SINH TỰ ĐỘNG từ src/studio/anim.ts. Đừng sửa tay: chạy \`node scripts/make-studio-anim.cjs\`.\n${out}`;
}
if (require.main === module) { fs.writeFileSync(path.join(root, 'desktop', 'studio', 'anim.cjs'), build()); console.log('Đã ghi desktop/studio/anim.cjs'); }
module.exports = { build };
