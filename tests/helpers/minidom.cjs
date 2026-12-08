'use strict';
/**
 * DOM giả tối thiểu (không cần jsdom) để chạy selectors.js trên ảnh chụp cấu trúc thật của Gemini Web.
 * Hỗ trợ selector: tag, .class, [attr], [attr="v"], [attr*="v"], [attr^="v"], [attr$="v"], cờ " i",
 * :not(<compound>), tổ hợp con cháu (dấu cách) và '>' (con trực tiếp), danh sách phân tách bằng dấu phẩy.
 * Selector khác → ném lỗi (giống trình duyệt khi gặp cú pháp không hỗ trợ; selectors.js tự bắt lỗi).
 */

function splitTop(str, sepChar) {
  const out = [];
  let depth = 0, quote = null, cur = '';
  for (const ch of str) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '[' || ch === '(') depth++;
    if (ch === ']' || ch === ')') depth--;
    if (depth === 0 && (sepChar === ' ' ? /\s/.test(ch) : ch === sepChar)) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function parseCompound(src) {
  const c = { tag: null, classes: [], attrs: [], nots: [] };
  let s = src;
  const tagM = /^([a-zA-Z][\w-]*|\*)/.exec(s);
  if (tagM) { if (tagM[1] !== '*') c.tag = tagM[1].toLowerCase(); s = s.slice(tagM[0].length); }
  while (s.length) {
    let m;
    if ((m = /^\.([\w-]+)/.exec(s))) { c.classes.push(m[1]); }
    else if ((m = /^\[\s*([\w-]+)\s*(?:([*^$]?=)\s*"([^"]*)"\s*(i)?)?\s*\]/.exec(s))) { c.attrs.push({ name: m[1], op: m[2] || null, val: m[3], ci: !!m[4] }); }
    else if ((m = /^:not\(([^()]*)\)/.exec(s))) { c.nots.push(parseCompound(m[1].trim())); }
    else throw new Error(`minidom: selector không hỗ trợ: ${src}`);
    s = s.slice(m[0].length);
  }
  return c;
}

function parseComplex(src) {
  // Chèn khoảng trắng quanh '>' rồi tách theo khoảng trắng ở cấp ngoài.
  const parts = splitTop(src.replace(/\s*>\s*/g, ' > '), ' ');
  const steps = [];
  let combinator = ' ';
  for (const p of parts) {
    if (p === '>') { combinator = '>'; continue; }
    steps.push({ comb: combinator, c: parseCompound(p) });
    combinator = ' ';
  }
  if (!steps.length) throw new Error('minidom: selector rỗng');
  return steps;
}

const cache = new Map();
function parse(sel) {
  if (!cache.has(sel)) cache.set(sel, splitTop(sel, ',').map(parseComplex));
  return cache.get(sel);
}

function matchCompound(el, c) {
  if (c.tag && el.tagName.toLowerCase() !== c.tag) return false;
  const cls = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
  for (const k of c.classes) if (!cls.includes(k)) return false;
  for (const a of c.attrs) {
    const raw = el.getAttribute(a.name);
    if (raw == null) return false;
    if (!a.op) continue;
    const v = a.ci ? raw.toLowerCase() : raw, w = a.ci ? a.val.toLowerCase() : a.val;
    if (a.op === '=' && v !== w) return false;
    if (a.op === '*=' && !v.includes(w)) return false;
    if (a.op === '^=' && !v.startsWith(w)) return false;
    if (a.op === '$=' && !v.endsWith(w)) return false;
  }
  for (const n of c.nots) if (matchCompound(el, n)) return false;
  return true;
}

function matchSteps(el, steps, i) {
  if (!matchCompound(el, steps[i].c)) return false;
  if (i === 0) return true;
  if (steps[i].comb === '>') return !!el.parentElement && matchSteps(el.parentElement, steps, i - 1);
  for (let p = el.parentElement; p; p = p.parentElement) if (matchSteps(p, steps, i - 1)) return true;
  return false;
}

function matches(el, sel) { return parse(sel).some(steps => matchSteps(el, steps, steps.length - 1)); }

class Text {
  constructor(t) { this.nodeType = 3; this.textContent = t; this.parentElement = null; }
}

const BLOCK = new Set(['div', 'gem-menu', 'gem-menu-item', 'p', 'li']);

class Element {
  constructor(tag, attrs = {}) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this._attrs = { ...attrs };
    this.childNodes = [];
    this.parentElement = null;
    this.disabled = false;
    this.clicks = 0;
  }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get className() { return this._attrs.class || ''; }
  getAttribute(n) { return Object.prototype.hasOwnProperty.call(this._attrs, n) ? String(this._attrs[n]) : null; }
  setAttribute(n, v) { this._attrs[n] = String(v); }
  hasAttribute(n) { return Object.prototype.hasOwnProperty.call(this._attrs, n); }
  appendChild(n) { n.parentElement = this; this.childNodes.push(n); return n; }
  get textContent() { return this.childNodes.map(n => n.textContent).join(''); }
  get innerText() {
    return this.childNodes.map(n => (n.nodeType === 3 ? n.textContent.trim() : (BLOCK.has(n.tagName.toLowerCase()) ? '\n' : '') + n.innerText)).join(' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
  }
  getBoundingClientRect() { return this._hidden ? { width: 0, height: 0, top: 0 } : { width: 100, height: 24, top: 100 }; }
  *descendants() { for (const c of this.children) { yield c; yield* c.descendants(); } }
  querySelectorAll(sel) { parse(sel); return [...this.descendants()].filter(e => matches(e, sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest(sel) { parse(sel); for (let e = this; e; e = e.parentElement) if (e.nodeType === 1 && matches(e, sel)) return e; return null; }
  click() { this.clicks++; }
}

/** Dựng cây từ dạng [tag, attrs, ...children] (chuỗi = text node). */
function build(spec) {
  if (typeof spec === 'string') return new Text(spec);
  const [tag, attrs, ...kids] = spec;
  const el = new Element(tag, attrs || {});
  for (const k of kids) el.appendChild(build(k));
  return el;
}

/** Tài liệu giả: một thẻ body chứa các cây con. */
function documentFrom(...specs) {
  const body = new Element('body');
  for (const s of specs) body.appendChild(build(s));
  return { body, documentElement: body, querySelectorAll: s => body.querySelectorAll(s), querySelector: s => body.querySelector(s) };
}

/** Bỏ một phần tử khỏi cây (giả lập menu con đóng lại). */
function remove(el) {
  const p = el.parentElement;
  if (!p) return;
  p.childNodes = p.childNodes.filter(n => n !== el);
  el.parentElement = null;
}

module.exports = { build, documentFrom, remove, Element, Text, matches };
