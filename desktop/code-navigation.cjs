'use strict';
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const workspace = require('./workspace.cjs');

function locate({ root, file, line, column, mode, compiler }) {
  const ts = require(compiler);
  const base = '/project';
  const index = workspace.scanProject(root);
  const files = new Map(index.files.filter(f => /\.[cm]?[jt]sx?$/i.test(f.path)).map(f => [base + '/' + f.path, f.path]));
  const filename = base + '/' + file;
  if (!files.has(filename)) throw new Error('Chọn một file JavaScript hoặc TypeScript trong chỉ mục dự án.');
  const texts = new Map();
  const readFile = name => {
    if (!files.has(name)) return undefined;
    if (!texts.has(name)) texts.set(name, workspace.readProjectFile(root, files.get(name)).content);
    return texts.get(name);
  };
  const options = { allowJs: true, jsx: ts.JsxEmit.Preserve, noLib: true, types: [], moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext };
  for (const config of ['tsconfig.json', 'jsconfig.json']) {
    if (!index.files.some(f => f.path === config)) continue;
    const raw = ts.parseConfigFileTextToJson(config, workspace.readProjectFile(root, config).content).config?.compilerOptions;
    if (raw && (raw.baseUrl || raw.paths)) {
      options.baseUrl = path.posix.resolve(base, typeof raw.baseUrl === 'string' ? raw.baseUrl : '.');
      options.paths = raw.paths;
    }
    break;
  }
  const host = {
    getCompilationSettings: () => options, getScriptFileNames: () => [...files.keys()],
    getCurrentDirectory: () => base, getDefaultLibFileName: () => '/empty.d.ts',
    getScriptVersion: () => '0', fileExists: name => files.has(name), readFile,
    getScriptSnapshot(name) {
      const source = readFile(name);
      return source === undefined ? undefined : ts.ScriptSnapshot.fromString(source);
    }
  };
  const service = ts.createLanguageService(host);
  try {
    const src = service.getProgram().getSourceFile(filename);
    const lines = src.text.split(/\r\n|\n|\r/);
    if (line > lines.length || column > lines[line - 1].length) throw new Error('Vị trí nằm ngoài file.');
    const pos = src.getPositionOfLineAndCharacter(line - 1, column - 1);
    const locations = (mode === 'find_definition' ? service.getDefinitionAtPosition(filename, pos) : service.getReferencesAtPosition(filename, pos)) || [];
    const output = [];
    for (const entry of locations) {
      if (!files.has(entry.fileName)) continue;
      const target = service.getProgram().getSourceFile(entry.fileName);
      const at = target.getLineAndCharacterOfPosition(entry.textSpan.start);
      output.push(files.get(entry.fileName) + ':' + (at.line + 1) + ':' + (at.character + 1));
    }
    if (index.truncated || output.length > 200) output.splice(200, Infinity, '… kết quả giới hạn theo chỉ mục.');
    return [...new Set(output)].join('\n') || 'Không tìm thấy ký hiệu tại vị trí này trong mã nguồn dự án.';
  } finally { service.dispose(); }
}

function navigationTool(name, description) {
  return {
    name, kind: 'read', description, usage: 'tool: ' + name + '\npath: src/app.ts\nline: 10\ncolumn: 5',
    prepare(ctx, args) {
      if (![args.line, args.column].every(v => Number.isSafeInteger(Number(v)) && Number(v) >= 1)) throw new Error('Dòng và cột bắt đầu từ 1.');
      workspace.readProjectFile(ctx.root, args.path);
      return { label: [args.path, args.line, args.column].join(':') };
    },
    async run(ctx, args) {
      this.prepare(ctx, args);
      const at = workspace.locate(ctx.root, args.path);
      const compiler = process.versions.electron && require('electron').app.isPackaged
        ? path.join(process.resourcesPath, 'compiler', 'typescript.js') : require.resolve('typescript');
      const result = await new Promise((resolve, reject) => {
        // Tra cứu trong đúng thư mục chứa file (worker không biết các thư mục mở kèm).
        const worker = new Worker(__filename, { workerData: { root: at.root, file: at.rel.replaceAll('\\', '/'), line: Number(args.line), column: Number(args.column), mode: name, compiler }, resourceLimits: { maxOldGenerationSizeMb: 384 } });
        const timer = setTimeout(() => { reject(new Error('Tra cứu vượt thời gian.')); void worker.terminate(); }, 25000);
        worker.once('message', resolve);
        worker.once('error', reject);
        worker.once('exit', code => { clearTimeout(timer); if (code) reject(new Error('Tra cứu đã dừng.')); });
      });
      return { output: at.prefix ? result.replace(/^(?=.+:\d+:\d+$)/gm, at.prefix) : result };
    }
  };
}

if (!isMainThread && workerData?.compiler) parentPort.postMessage(locate(workerData));
module.exports = { navigationTool };
