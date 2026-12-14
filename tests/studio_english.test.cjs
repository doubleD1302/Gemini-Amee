'use strict';
/** Mọi chữ tiếng Việt trên giao diện Studio phải có bản tiếng Anh. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const DIR = path.join(__dirname, '..', 'src', 'studio');
const VI = /[À-ỹđĐ]/;
const load = file => { const m = { exports: {} }; new Function('module', 'exports', ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(m, m.exports); return m.exports.en; };

test('Studio: mọi chữ trên giao diện có bản tiếng Anh, giữ đúng chỗ điền', () => {
  const en = { ...load(path.join(DIR, 'en.ts')), ...load(path.join(DIR, '..', 'i18n.en.ts')) };
  const used = new Map(), use = (text, where) => { if (VI.test(text)) used.set(text, where); };
  for (const f of fs.readdirSync(DIR).filter(x => /\.tsx?$/.test(x) && x !== 'en.ts')) {
    const src = ts.createSourceFile(f, fs.readFileSync(path.join(DIR, f), 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const walk = n => {
      if (ts.isStringLiteralLike(n)) use(n.text.trim() === '×' ? '' : n.text, f);
      else if (ts.isJsxText(n) && VI.test(n.text.replaceAll('×', ''))) assert.fail(`${f}: chữ viết thẳng không qua t(): "${n.text.trim()}"`);
      ts.forEachChild(n, walk);
    };
    walk(src);
  }
  const labels = (v, k, where) => { if (typeof v === 'string') { if (['name', 'hint', 'label'].includes(k)) use(v, where); } else if (v && typeof v === 'object') for (const [a, b] of Object.entries(v)) labels(b, a, where); };
  const { TYPES, STYLES } = require('../desktop/studio/catalog.cjs'), { SOURCES, MODS } = require('../desktop/studio/schema.cjs');
  labels([TYPES, STYLES], '', 'catalog'); labels([SOURCES, MODS], '', 'schema');
  const R = require('../desktop/studio/rigs.cjs'); labels([R.motionList(), R.rigList()], '', 'rigs');
  assert.ok(used.size > 300, `quét được ${used.size} chữ`);
  assert.deepEqual([...used].filter(([k]) => !Object.hasOwn(en, k)).map(([k, f]) => `${f}: ${k}`), []);
  const holes = s => (s.match(/\{\w+\}/g) || []).sort().join();
  assert.deepEqual([...used.keys()].filter(k => holes(k) !== holes(en[k])), []);
});

test('Studio: các lỗi desktop và Blender có bản dịch, giữ tham số và dịch được lỗi lồng nhau', () => {
  const read = (file, imports = {}) => {
    const m = {exports:{}};
    const js = ts.transpileModule(fs.readFileSync(path.join(DIR, file), 'utf8'), {
      compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}
    }).outputText;
    new Function('module', 'exports', 'require', js)(m, m.exports, name => imports[name]);
    return m.exports;
  };
  const {diagnostics} = read('en.ts');
  let lang = 'en';
  const {diagnostic} = read('diagnostic.ts', {'./en':{diagnostics}, '../i18n':{getUiLanguage:()=>lang}});
  const found = require('./helpers/studio-diagnostics.cjs')();
  assert.ok(found.length >= 330);
  const slots = s => (s.match(/\{\d+\}/g) || []).sort();
  for (const source of found) {
    const en = diagnostics[source];
    assert.ok(en && en !== source, source);
    assert.deepEqual(slots(en), slots(source), source);
    const fill = s => s.replace(/\{(\d+)\}/g, (_, i) => 'X' + i);
    assert.equal(diagnostic(fill(source)), fill(en), source);
  }
  const msg = 'Lệnh 3 (set_part): Bộ phận "cánh" đang khoá.';
  assert.equal(diagnostic(msg), 'Operation 3 (set_part) — Part "cánh" is locked.');
  assert.equal(diagnostic('src.r: nhỏ nhất là 0.001'), 'src.r: minimum is 0.001');
  assert.equal(diagnostic('Unknown failure: $&'), 'Unknown failure: $&');
  assert.equal(diagnostic('Thiếu tên sự kiện.'), 'Missing event name.');
  assert.equal(diagnostic('Godot không mở được tệp. Không có lưới nào trong tệp.'), 'Godot could not open the file. No mesh was found in the file.');
  lang = 'vi';
  assert.equal(diagnostic(msg), msg);
});
