'use strict';
/**
 * DOM -> Markdown cho câu trả lời của Gemini Web.
 * Bản cũ dùng innerText nên mất rào chắn ```; không thể nhận diện khối code/tool-call.
 * Chỉ dùng giao diện node tối thiểu (nodeType, tagName, childNodes, textContent, getAttribute)
 * để có thể kiểm thử bằng Node không cần jsdom.
 */
(function (root) {
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'BUTTON', 'MAT-ICON', 'SVG', 'TEXTAREA', 'INPUT', 'ELICITATIONS', 'THINKING-OVERLAY', 'MODEL-THOUGHTS']);
  const HIDDEN_CLASS = /(?:^|\s)(?:cdk-visually-hidden|sr-only|visually-hidden|model-response-label-announcer|screen-reader-model-response-label|thoughts-container)(?:\s|$)/;

  const kids = n => (n && n.childNodes ? Array.from(n.childNodes) : []);
  const tag = n => (n && n.nodeType === 1 && n.tagName ? String(n.tagName).toUpperCase() : '');
  const attr = (n, name) => (n && typeof n.getAttribute === 'function' ? n.getAttribute(name) || '' : '');
  const cls = n => attr(n, 'class');

  function findFirst(node, pred) {
    for (const c of kids(node)) {
      if (c.nodeType !== 1) continue;
      if (pred(c)) return c;
      const deep = findFirst(c, pred);
      if (deep) return deep;
    }
    return null;
  }
  function fenceFor(code) {
    let longest = 2;
    const re = /`{3,}/g;
    let m;
    while ((m = re.exec(code))) longest = Math.max(longest, m[0].length);
    return '`'.repeat(longest + 1);
  }
  function inlineCode(text) {
    const t = String(text);
    let longest = 0;
    const re = /`+/g;
    let m;
    while ((m = re.exec(t))) longest = Math.max(longest, m[0].length);
    const d = '`'.repeat(longest + 1);
    const pad = t.startsWith('`') || t.endsWith('`') ? ' ' : '';
    return d + pad + t + pad + d;
  }
  function codeLanguage(block) {
    const codeEl = findFirst(block, n => tag(n) === 'CODE') || block;
    const m = /(?:^|\s)language-([A-Za-z0-9_+#.-]+)/.exec(cls(codeEl) + ' ' + cls(block));
    if (m) return m[1].toLowerCase();
    const deco = findFirst(block, n => /code-block-decoration/.test(cls(n)));
    if (deco) {
      const span = findFirst(deco, n => tag(n) === 'SPAN') || deco;
      const label = (span.textContent || '').trim().toLowerCase();
      if (/^[a-z0-9_+#.-]{1,24}$/.test(label)) return label;
    }
    return '';
  }
  function renderCodeBlock(block) {
    const pre = tag(block) === 'PRE' ? block : (findFirst(block, n => tag(n) === 'PRE') || block);
    const codeEl = findFirst(pre, n => tag(n) === 'CODE') || pre;
    const code = String(codeEl.textContent || '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    const f = fenceFor(code);
    return `\n\n${f}${codeLanguage(block)}\n${code}\n${f}\n\n`;
  }

  function hidden(n) {
    return SKIP_TAGS.has(tag(n)) || HIDDEN_CLASS.test(cls(n)) || attr(n, 'aria-hidden') === 'true' && tag(n) !== 'SPAN';
  }

  function inline(node, ctx) {
    return kids(node).map(c => render(c, ctx)).join('');
  }
  function compactBlocks(markdown) {
    const lines = [];
    let fenceSize = 0;
    for (const line of markdown.split('\n')) {
      const fence = /^[ \t]*(?:>[ \t]*)*(`{3,})(.*)$/.exec(line);
      if (fenceSize) {
        lines.push(line);
        if (fence && fence[1].length >= fenceSize && !fence[2].trim()) fenceSize = 0;
      } else if (line.trim()) {
        lines.push(line);
        if (fence) fenceSize = fence[1].length;
      } else if (lines.length && lines[lines.length - 1] !== '') {
        lines.push('');
      }
    }
    return lines.join('\n').trim();
  }
  function renderList(node, ordered, ctx) {
    const items = kids(node).filter(c => tag(c) === 'LI');
    if (!items.length) return '';
    const start = attr(node, 'start').trim();
    const first = ordered && /^\d{1,9}$/.test(start) && Number(start) + items.length <= 1e9 ? Number(start) : 1;
    const lines = [];
    items.forEach((li, i) => {
      const prefix = ordered ? `${first + i}. ` : '- ';
      const body = compactBlocks(kids(li).reduce((text, child) => {
        const kind = tag(child);
        const markdown = render(child, ctx);
        if ((kind === 'UL' || kind === 'OL') && markdown) {
          const nested = markdown.trim();
          const separator = kind === 'OL' && !nested.startsWith('1. ') ? '\n\n' : '\n';
          return text.trimEnd() + separator + nested + '\n';
        }
        return text + markdown;
      }, ''));
      const pad = ' '.repeat(prefix.length);
      const bodyLines = body.split('\n');
      lines.push(prefix + bodyLines[0]);
      for (let k = 1; k < bodyLines.length; k++) lines.push(bodyLines[k] === '' ? '' : pad + bodyLines[k]);
    });
    return `\n\n${lines.join('\n')}\n\n`;
  }
  const isRow = n => tag(n) === 'TR' || attr(n, 'role') === 'row';
  const isCell = n => ['TH', 'TD'].includes(tag(n)) || /^(?:columnheader|rowheader|cell|gridcell)$/.test(attr(n, 'role'));

  function tableAlignment(cell) {
    return /^(left|right|center)$/i.exec(attr(cell, 'align').trim())?.[1].toLowerCase()
      || /(?:^|;)\s*text-align\s*:\s*(left|right|center)\b/i.exec(attr(cell, 'style'))?.[1].toLowerCase()
      || '';
  }
  function renderTable(node) {
    const rows = kids(node).flatMap(child => (
      ['THEAD', 'TBODY', 'TFOOT'].includes(tag(child)) || attr(child, 'role') === 'rowgroup' ? kids(child) : [child]
    )).filter(isRow).map(row => kids(row).filter(isCell)).filter(row => row.length);
    if (!rows.length) return '';
    const alignments = [];
    const spanEnds = [];
    const table = rows.map((row, rowIndex) => {
      const cells = [];
      let col = 0;
      for (const cell of row) {
        while (spanEnds[col] > rowIndex) col++;
        const across = Math.max(1, Math.min(100, Number.parseInt(attr(cell, 'colspan') || attr(cell, 'aria-colspan'), 10) || 1));
        const down = Math.max(1, Math.min(rows.length, Number.parseInt(attr(cell, 'rowspan') || attr(cell, 'aria-rowspan'), 10) || 1));
        cells[col] = inline(cell, { inTable: true }).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim();
        const align = tableAlignment(cell);
        for (let offset = 0; offset < across; offset++) {
          if (align && !alignments[col]) alignments[col] = align;
          spanEnds[col++] = rowIndex + down;
        }
      }
      return cells;
    });
    const separators = { left: ':---', center: ':---:', right: '---:' };
    const width = spanEnds.length;
    const rule = Array.from({ length: width }, (_, i) => separators[alignments[i]] || '---');
    table.splice(1, 0, rule);
    return '\n\n' + table.map(row => `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`).join('\n') + '\n\n';
  }
  function renderMath(node, ctx) {
    const data = attr(node, 'data-math');
    const classes = cls(node).split(/\s+/);
    const display = classes.includes('katex-display') || attr(node, 'display') === 'block' || (data && tag(node) === 'DIV');
    if (!data && !display && !classes.includes('katex') && tag(node) !== 'MATH') return null;
    const annotation = findFirst(node, n => tag(n) === 'ANNOTATION' && attr(n, 'encoding') === 'application/x-tex');
    const latex = (annotation?.textContent || data).trim();
    if (!latex) return null;
    const multiline = display && !ctx.inTable;
    const runs = latex.match(/[$]+/g) || [];
    const marker = '$'.repeat(Math.max(multiline ? 2 : 1, ...runs.map(run => run.length + 1)));
    return multiline ? `\n\n${marker}\n${latex}\n${marker}\n\n` : `${marker}${latex.replace(/\s*\n\s*/g, ' ')}${marker}`;
  }

  function render(node, ctx) {
    if (!node) return '';
    if (node.nodeType === 3) return String(node.textContent || '').replace(/\s+/g, ' ');
    if (node.nodeType !== 1) return '';
    const t = tag(node);
    if (hidden(node)) return '';
    if (t === 'CODE-BLOCK' || t === 'PRE') return renderCodeBlock(node);
    const math = renderMath(node, ctx);
    if (math !== null) return math;
    if (attr(node, 'role') === 'table') return renderTable(node);
    if (/^H[1-6]$/.test(t)) return `\n\n${'#'.repeat(Number(t[1]))} ${inline(node, ctx).trim()}\n\n`;
    switch (t) {
      case 'P': return `\n\n${inline(node, ctx).trim()}\n\n`;
      case 'BR': return ctx.inTable ? '<br>' : '  \n';
      case 'HR': return '\n\n---\n\n';
      case 'UL': return renderList(node, false, ctx);
      case 'OL': return renderList(node, true, ctx);
      case 'BLOCKQUOTE': return `\n\n${inline(node, ctx).trim().split('\n').map(l => '> ' + l).join('\n')}\n\n`;
      case 'TABLE': return renderTable(node);
      case 'STRONG': case 'B': { const s = inline(node, ctx).trim(); return s ? `**${s}**` : ''; }
      case 'EM': case 'I': { const s = inline(node, ctx).trim(); return s ? `*${s}*` : ''; }
      case 'DEL': case 'S': case 'STRIKE': { const s = inline(node, ctx).trim(); return s ? `~~${s}~~` : ''; }
      case 'CODE': return inlineCode(node.textContent || '');
      case 'A': {
        const href = attr(node, 'href').trim();
        const text = inline(node, ctx).trim();
        if (!href || /[\x00-\x1f<>]/.test(href) || /^[\\/]{2}/.test(href)) return text;
        const web = /^https?:\/\//i.test(href);
        if (!web && /^[\w+.-]+:/.test(href) && !/^file:\/\/(?:localhost)?\/(?!\/)|^[\w.-]+:[\\/](?![\\/])/i.test(href)) return text;
        const target = web ? href : href.replaceAll('\\', '/');
        const label = (text || href).replace(/[[\]]/g, '\\$&');
        // Angle delimiters preserve spaces and unmatched parentheses in Markdown destinations.
        const destination = /[\s()]/.test(target) ? '<' + target + '>' : target;
        return `[${label}](${destination})`;
      }
      case 'DIV': case 'SECTION': case 'ARTICLE': case 'MESSAGE-CONTENT': case 'LI':
        return inline(node, ctx) + '\n';
      default: return inline(node, ctx);
    }
  }

  function htmlToMarkdown(el) {
    if (!el) return '';
    return compactBlocks(render(el, {}));
  }

  root.__gpsHtmlToMarkdown = htmlToMarkdown;
  if (typeof module !== 'undefined' && module.exports) module.exports = { htmlToMarkdown };
})(typeof globalThis !== 'undefined' ? globalThis : this);
