'use strict';
// Sinh desktop/studio/anim.cjs từ src/studio/anim.ts để tiến trình chính và giao diện dùng đúng một cách tính.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '..');
function build(file = 'anim.ts') {
  const src = fs.readFileSync(path.join(root, 'src', 'studio', file), 'utf8').replace(/\r\n/g, '\n');
  const source = src.replace("from '../anim'", "from './anim.cjs'").replace("from './gameplay'", "from './gameplay.cjs'").replace("from './mapLayout'", "from './mapLayout.cjs'").replace("from './mapProjection'", "from './mapProjection.cjs'").replace("from './mapVector'", "from './mapVector.cjs'");
  const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, removeComments: true } }).outputText.replace(/\r\n/g, '\n').replace(/^"use strict";\n/, '');
  return `'use strict';\n// SINH TỰ ĐỘNG từ src/studio/${file}. Đừng sửa tay: chạy \`node scripts/make-studio-anim.cjs\`.\n${out}`;
}
if (require.main === module) {
  for (const file of ['anim.ts', 'lab/motion.ts', 'lab/poses.ts', 'lab/gameplay.ts', 'lab/kitArt.ts', 'lab/mapLayout.ts','lab/mapProjection.ts','lab/mapVector.ts','lab/mapPainting.ts']) {
    fs.writeFileSync(path.join(root, 'desktop', 'studio', path.basename(file, '.ts') + '.cjs'), build(file));
  }
}
module.exports = { build };
