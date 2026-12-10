'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loadUiModules() {
  const modules = new Map();
  const storage = new Map();
  const localStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) };
  const document = { documentElement: {} };
  function load(name) {
    if (modules.has(name)) return modules.get(name).exports;
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', name + '.ts'), 'utf8');
    const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    modules.set(name, module);
    new Function('module', 'exports', 'require', 'localStorage', 'document', out)(module, module.exports, load, localStorage, document);
    return module.exports;
  }
  return { load, storage, document };
}

test('UI locale switches independently, persists, and translates with safe fallback and interpolation', () => {
  const { load, storage, document } = loadUiModules();
  const { getUiLanguage, setUiLanguage, t } = load('i18n');
  const { en } = load('i18n.en');
  assert.equal(getUiLanguage(), 'vi');
  assert.equal(t('Cài đặt'), 'Cài đặt');
  setUiLanguage('en');
  assert.equal(storage.get('gps.uiLang'), 'en');
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(t('Cài đặt'), 'Settings');
  assert.equal(t('Phím tắt ({keys})', { keys: 'Ctrl+/' }), 'Shortcuts (Ctrl+/)');
  assert.equal(t('Nhãn chưa dịch'), 'Nhãn chưa dịch');
  assert.equal(t('constructor'), 'constructor');
  for (const [key, translation] of Object.entries(en)) {
    assert.ok(translation.trim().length, key);
    assert.deepEqual(translation.match(/\{\w+\}/g)?.sort(), key.match(/\{\w+\}/g)?.sort(), key);
  }
});

test('shortcuts match Ctrl/Cmd and Shift exactly, without interfering with composition or clipboard commands', () => {
  const { load } = loadUiModules();
  const { comboFromEvent, matchCombo } = load('utils/shortcuts');
  const key = (key, options) => ({ key, ctrlKey: true, ...options });
  assert.ok(matchCombo(key('K'), 'Ctrl+K'));
  assert.ok(matchCombo(key('k', { ctrlKey: false, metaKey: true }), 'Ctrl+K'));
  assert.equal(matchCombo(key('k', { shiftKey: true }), 'Ctrl+K'), false);
  assert.equal(comboFromEvent(key('!', { shiftKey: true, code: 'Digit1' })), 'Ctrl+Shift+1');
  assert.equal(comboFromEvent(key('k', { altKey: true })), '');
  assert.equal(comboFromEvent(key('k', { isComposing: true })), '');
  assert.equal(comboFromEvent(key('v')), '');
});

test('shortcut overrides are persisted, reserve aliases and recover from conflicting storage', () => {
  const { load } = loadUiModules();
  const { combosFor, findShortcut, loadShortcuts, parseShortcuts, saveShortcuts } = load('utils/shortcuts');
  assert.equal(findShortcut('Ctrl+P', {}).id, 'search');
  assert.equal(findShortcut('Ctrl+K', {}, 'search'), undefined);
  assert.deepEqual(parseShortcuts('{invalid'), {});
  assert.deepEqual(parseShortcuts(JSON.stringify({ search: 'Ctrl+N', newChat: 'Ctrl+H' })), {});
  assert.deepEqual(parseShortcuts(JSON.stringify({ newChat: 'Ctrl+V', unexpected: 'Ctrl+U' })), {});
  const overrides = { search: 'Ctrl+N', newChat: 'Ctrl+K' };
  saveShortcuts(overrides);
  assert.deepEqual(loadShortcuts(), overrides);
  assert.deepEqual(combosFor('search', overrides), ['Ctrl+N']);
  assert.equal(findShortcut('Ctrl+P', overrides), undefined);
  saveShortcuts({});
  assert.deepEqual(combosFor('search', loadShortcuts()), ['Ctrl+K', 'Ctrl+P']);
});

test('first launch follows the language chosen in the installer; a saved choice always wins', () => {
  const prev = globalThis.window;
  try {
    globalThis.window = { studio: { installLanguage: () => 'en' } };
    let ui = loadUiModules();
    assert.equal(ui.load('i18n').getUiLanguage(), 'en');
    assert.equal(ui.storage.get('gps.uiLang'), 'en', 'remembered like a normal choice');
    ui = loadUiModules();
    ui.storage.set('gps.uiLang', 'vi');
    assert.equal(ui.load('i18n').getUiLanguage(), 'vi');
    globalThis.window = { studio: { installLanguage: () => 'fr' } };
    ui = loadUiModules();
    assert.equal(ui.load('i18n').getUiLanguage(), 'vi', 'unknown value ⇒ Vietnamese');
    globalThis.window = { studio: {} };
    ui = loadUiModules();
    assert.equal(ui.load('i18n').getUiLanguage(), 'vi', 'source/portable builds have no installer language');
  } finally {
    if (prev === undefined) delete globalThis.window; else globalThis.window = prev;
  }
});
