'use strict';
/**
 * Bộ tool cho agent. Mỗi tool có:
 *   kind:    'read' (tự chạy) | 'edit' (cần duyệt, trừ khi bật tự duyệt sửa file) |
 *            'exec' (cần duyệt, trừ khi người dùng bật chế độ toàn quyền; lệnh nguy hiểm luôn cần duyệt) | 'control' (do vòng lặp xử lý)
 *   prepare: kiểm tra + tính trước (diff...) KHÔNG có tác dụng phụ
 *   run:     thực thi thật
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { killTree, onProcessEnd } = require('./process-end.cjs');
const workspace = require('./workspace.cjs');
const { unifiedDiff, diffExtras } = require('./diff.cjs');
const { parsePlanBody, MAX_ITEMS } = require('./plan.cjs');
const git = require('./git.cjs');
const { navigationTool } = require('./code-navigation.cjs');
const { validateUrl } = require('./web-preview.cjs');

const READ_MAX_LINES = 400;
const READ_MAX_CHARS = 24_000;
const READ_SINGLE_MAX_LINES = 700;
const READ_SINGLE_MAX_CHARS = 36_000;
const CMD_MAX_OUTPUT = 60_000;

function bool(v) { return /^(true|yes|1|on)$/i.test(String(v == null ? '' : v).trim()); }
function int(v, dflt, min, max) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}
function normPath(p) {
  return String(p == null ? '' : p).trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^["'`]|["'`]$/g, '');
}
function needPath(args) {
  const p = normPath(args.path);
  if (!p) throw new Error('Thiếu tham số "path".');
  return p;
}
/** Thư mục chạy lệnh: tham số `folder` chọn một thư mục mở kèm, bỏ trống = thư mục chính. */
function commandFolder(ctx, args) {
  const at = workspace.folderRoot(ctx.root, args.folder);
  workspace.assertWritable(at.mount);
  return { cwd: at.root, name: at.mount ? at.mount.alias : path.basename(ctx.root), label: at.mount ? ` [${at.mount.alias}]` : '' };
}
function eolOf(text) { return text.includes('\r\n') ? '\r\n' : '\n'; }
function toLF(text) { return text.replace(/\r\n/g, '\n'); }
function fromLF(text, eol) { return eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text; }
function numbered(lines, startLine) {
  const width = String(startLine + lines.length).length;
  return lines.map((l, i) => `${String(startLine + i).padStart(width, ' ')} | ${l}`).join('\n');
}

/* ---------- read_file ---------- */
const read_file = {
  name: 'read_file', kind: 'read',
  description: 'Đọc nội dung một file văn bản trong dự án (có số dòng). Tối đa 400 dòng mỗi lần (700 dòng nếu lượt đó chỉ đọc 1 file); dùng start_line/end_line để đọc phần khác.',
  usage: 'tool: read_file\npath: src/App.tsx\nstart_line: 1      (tuỳ chọn)\nend_line: 200      (tuỳ chọn)\nstart_column: 1    (vị trí UTF-16 trên dòng đầu, dùng khi đọc tiếp)',
  prepare(ctx, args) { return { label: needPath(args) }; },
  async run(ctx, args) {
    const rel = needPath(args);
    const { real } = workspace.resolveInside(ctx.root, rel);
    const start = int(args.start_line, 1, 1, Number.MAX_SAFE_INTEGER);
    const startColumn = int(args.start_column, 1, 1, Number.MAX_SAFE_INTEGER);
    const maxLines = ctx.singleRead ? READ_SINGLE_MAX_LINES : READ_MAX_LINES;
    const last = int(args.end_line, start + maxLines - 1, start, start + maxLines - 1);
    let remaining = Math.max(2, Math.min(ctx.singleRead ? READ_SINGLE_MAX_CHARS : READ_MAX_CHARS,
      (ctx.resultBudget || Infinity) - rel.length - 160));
    const rows = [];
    let line = 1, column = 1, lastShown = 0, next = null;
    let pendingCR = '', endedWithNewline = false;
    function consume(part, newline) {
      if (line >= start && line <= last && !next) {
        const skip = Math.max(0, (line === start ? startColumn : 1) - column);
        const piece = part.slice(skip);
        if (piece.length || (newline && !part && column === 1)) {
          const prefix = lastShown === line ? '' : (rows.length ? '\n' : '') + line + ' | ';
          if (remaining <= prefix.length) next = {line,column:column + skip};
          else {
            remaining -= prefix.length;
            let take = Math.min(remaining,piece.length);
            if (take < piece.length && /[\uD800-\uDBFF]/.test(piece[take-1] || '')) take--;
            rows.push(prefix + piece.slice(0,take));
            remaining -= take;
            lastShown = line;
            if (take < piece.length) next = {line,column:column + skip + take};
          }
        }
      }
      column += part.length;
      if (newline) { line++; column = 1; }
    }
    for await (const chunk of fs.createReadStream(real,{encoding:'utf8',signal:ctx.signal})) {
      if (chunk.includes('\0')) throw new Error('Binary file cannot be previewed');
      let text = pendingCR + chunk;
      pendingCR = text.endsWith('\r') ? '\r' : '';
      if (pendingCR) text = text.slice(0,-1);
      const parts = text.split('\n');
      for (let i=0; i<parts.length-1; i++) consume(parts[i].replace(/\r$/,''),true);
      consume(parts.at(-1),false);
      endedWithNewline = chunk.endsWith('\n');
    }
    if (pendingCR) consume(pendingCR,false);
    const total = endedWithNewline ? line-1 : line;
    if (lastShown < start && !next) return {output:`FILE ${rel} · không có nội dung tại dòng ${start}, cột ${startColumn} / ${total} dòng`};
    if (!next && lastShown < total) next = {line:lastShown+1,column:1};
    const more = next ? ` · còn nữa, start_line: ${next.line}, start_column: ${next.column}` : '';
    return {output:`FILE ${rel} · dòng ${start}-${lastShown} / ${total}${more}\n${rows.join('')}`};
  }
};

/* ---------- list_dir ---------- */
const list_dir = {
  name: 'list_dir', kind: 'read',
  description: 'Liệt kê file/thư mục dưới một thư mục (đã loại node_modules, file bí mật, mục trong .gitignore).',
  usage: 'tool: list_dir\npath: src          (tuỳ chọn, mặc định thư mục gốc)\noffset: 0 (dùng số trả về để xem trang kế tiếp)\ndepth: 2           (tuỳ chọn, 1-5)',
  prepare(ctx, args) { return { label: normPath(args.path) || '.' }; },
  async run(ctx, args) {
    const base = normPath(args.path) || '.';
    const depth = int(args.depth, 2, 1, 5);
    const offset = int(args.offset, 0, 0, Number.MAX_SAFE_INTEGER);
    const lines = [];
    let visited = 0, characters = 0;
    for await (const entry of workspace.projectEntries(ctx.root,base,depth,ctx.signal)) {
      if (visited++ < offset) continue;
      if (lines.length === 300) break;
      const rel = base === '.' ? entry.path : path.posix.relative(base,entry.path) || path.posix.basename(entry.path);
      const size = entry.directory ? null : (await fs.promises.stat(workspace.absolutePath(ctx.root,entry.path))).size;
      const item = entry.directory ? rel + '/' : `${rel}  (${size} B)`;
      if (lines.length && characters + item.length + base.length + 100 > (ctx.resultBudget || 24000)) break;
      lines.push(item);
      characters += item.length + 1;
    }
    if (!lines.length && !offset) throw new Error(`Không có gì dưới "${base}" (hoặc bị loại trừ).`);
    const more = visited > offset + lines.length ? ` · tiếp tục với offset: ${offset + lines.length}` : '';
    return {output:`${base}:${more}\n${lines.join('\n')}`};
  }
};

/* ---------- grep ---------- */
const grep = {
  name: 'grep', kind: 'read',
  description: 'Tìm văn bản (hoặc regex) trong các file của dự án. Trả về path:dòng: nội dung.',
  usage: 'tool: grep\npattern: loginUser\nregex: false             (tuỳ chọn)\npath: src                (tuỳ chọn, giới hạn thư mục)\ncase_sensitive: false    (tuỳ chọn)\nmax: 40                  (tuỳ chọn, tối đa 100)\ncursor: 0:0              (dùng cursor trả về để đọc trang tiếp theo)',
  prepare(ctx, args) {
    if (!String(args.pattern || '').trim()) throw new Error('Thiếu tham số "pattern".');
    return { label: String(args.pattern).slice(0, 80) };
  },
  async run(ctx, args) {
    const max = int(args.max, 40, 1, 100);
    const page = await workspace.grepPage(ctx.root, args.pattern, {
      regex: bool(args.regex), caseSensitive: bool(args.case_sensitive), pathPrefix: normPath(args.path),
      max, signal: ctx.signal, cursor: args.cursor || '0:0', charLimit: (ctx.resultBudget || 24000) - 250
    });
    const scope = `Phạm vi ${args.path || '.'} · đã xét ${page.scanned} file trong trang này`;
    const more = page.next ? ` · còn nữa, cursor: ${page.next}` : ' · hết phạm vi';
    const skipped = page.skipped ? ` · bỏ qua nội dung ${page.skipped} file nhị phân hoặc không đọc được` : '';
    const hits = page.results.map(r => r.line ? `${r.path}:${r.line}: ${r.snippet}` : `${r.path}: (tên file khớp)`);
    return { output: [scope + more + skipped, hits.join('\n') || 'Không có kết quả khớp trong trang này.'].join('\n') };
  }
};

/* ---------- search_code (BM25 + ký hiệu) ---------- */
const search_code = {
  name: 'search_code', kind: 'read',
  description: 'Tìm trong dự án theo ý (xếp hạng BM25 trên nội dung, tên hàm/lớp/kiểu và đường dẫn; hiểu camelCase/snake_case, bỏ dấu tiếng Việt). Trả về file liên quan nhất kèm đoạn khớp nhất; dùng khi chưa biết file nào chứa chức năng cần sửa. Để tìm đúng một chuỗi hãy dùng grep.',
  usage: 'tool: search_code\nquery: xử lý đăng nhập khi mật khẩu rỗng\nmax: 8     (tuỳ chọn, tối đa 20)',
  prepare(ctx, args) {
    if (!String(args.query || args.body || '').trim()) throw new Error('Thiếu tham số "query".');
    return { label: String(args.query || args.body).trim().slice(0, 80) };
  },
  async run(ctx, args) {
    const query = String(args.query || args.body || '').trim().slice(0, 300);
    const r = workspace.searchCode(ctx.root, query, { limit: int(args.max, 8, 1, 20) });
    if (!r.terms.length) return { output: 'Câu truy vấn không có từ khoá hữu ích (chỉ gồm từ quá phổ biến/ngắn). Hãy nêu tên hàm, biến hoặc khái niệm cụ thể.' };
    if (!r.results.length) return { output: `Không có file nào khớp (${r.terms.join(', ')}). Thử từ khoá khác hoặc dùng grep.${r.partial ? ' (chỉ mục mới lập một phần)' : ''}` };
    const lines = r.results.map((x, i) => {
      const where = x.window ? ` · dòng ${x.window.start}-${x.window.end}` : '';
      const syms = x.symbols.length ? ` · ký hiệu: ${x.symbols.map(s => `${s.name}@${s.line}`).join(', ')}` : '';
      const snip = x.snippet ? '\n' + x.snippet.split('\n').map(l => '    ' + l).join('\n') : '';
      return `${i + 1}. ${x.path} (điểm ${x.score})${where}${syms}${snip}`;
    });
    return { output: `Từ khoá: ${r.terms.join(', ')} · đã lập chỉ mục ${r.indexed} file${r.partial ? ' (một phần)' : ''}\n${lines.join('\n')}` };
  }
};

/* ---------- write_file ---------- */
function readIfExists(root, rel, overlay) {
  const { dest } = workspace.resolveWriteTarget(root, rel);
  if (overlay && overlay.has(rel)) return { dest, existing: overlay.get(rel) }; // chỉ dùng trong prepare (xem trước nhóm edit)
  if (!fs.existsSync(dest)) return { dest, existing: null };
  const st = fs.lstatSync(dest);
  if (!st.isFile() || st.isSymbolicLink()) throw new Error('Đích không phải file thường.');
  if (st.size > workspace.limits.MAX_TEXT_BYTES * 4) throw new Error('File quá lớn để sửa qua agent.');
  const buf = fs.readFileSync(dest);
  if (buf.includes(0)) throw new Error('File nhị phân, không thể sửa.');
  return { dest, existing: buf.toString('utf8') };
}
function verifyPreview(existing, ctx) {
  if (Object.hasOwn(ctx, 'expectedBefore') && existing !== ctx.expectedBefore) {
    const error = new Error('File đã thay đổi sau khi xem trước. Cần duyệt lại bản diff mới.');
    error.code = 'STALE_PREVIEW';
    throw error;
  }
}
function finalizeNewContent(body, existing) {
  let content = String(body == null ? '' : body);
  const eol = existing ? eolOf(existing) : '\n';
  content = toLF(content);
  const endsNl = existing === null ? true : /\n$/.test(existing);
  if (endsNl && !content.endsWith('\n') && content !== '') content += '\n';
  return fromLF(content, eol);
}
const write_file = {
  name: 'write_file', kind: 'edit',
  description: 'Tạo file mới hoặc VIẾT ĐÈ toàn bộ file. Với thay đổi nhỏ hãy dùng edit_file.',
  usage: 'tool: write_file\npath: src/new.ts\n---\n<toàn bộ nội dung file, viết nguyên văn, không escape>',
  prepare(ctx, args) {
    const rel = needPath(args);
    if (typeof args.body !== 'string') throw new Error('Thiếu nội dung: đặt dòng "---" rồi nội dung file ngay bên dưới.');
    const { existing } = readIfExists(ctx.root, rel, ctx.overlay);
    const next = finalizeNewContent(args.body, existing);
    const d = unifiedDiff(existing === null ? '' : toLF(existing), toLF(next), { label: rel });
    if (existing !== null && !d.changed) throw new Error('Nội dung giống hệt file hiện tại, không có gì để ghi.');
    return { label: rel, summary: existing === null ? `Tạo file mới (${next.length} ký tự)` : `Ghi đè file (+${d.added} −${d.removed})`, diff: d.diff, ...diffExtras(d.diff), created: existing === null, before: existing, next };
  },
  async run(ctx, args) {
    const rel = needPath(args);
    const { existing } = readIfExists(ctx.root, rel);
    verifyPreview(existing, ctx);
    const next = finalizeNewContent(args.body, existing);
    const res = workspace.writeProjectFile(ctx.root, rel, next);
    const cp = ctx.checkpoints ? ctx.checkpoints.record(ctx.root, res.path, res.previous, next, { source: ctx.source || 'agent', note: 'write_file', milestoneId: ctx.milestone?.id, milestoneLabel: ctx.milestone?.label }) : null;
    return { output: `OK: đã ${res.created ? 'tạo' : 'ghi đè'} ${res.path} (${res.size} bytes)${cp ? ` · checkpoint=${cp.id}` : ''}`, checkpoint: cp ? cp.id : null, path: res.path };
  }
};

/* ---------- edit_file ---------- */
function findExact(text, search) {
  const idxs = [];
  let at = text.indexOf(search);
  while (at !== -1) { idxs.push(at); at = text.indexOf(search, at + Math.max(1, search.length)); }
  return idxs;
}
function minIndentCols(lines) {
  let min = Infinity;
  for (const l of lines) {
    if (!l.trim()) continue;
    const cols = /^[ \t]*/.exec(l)[0].replace(/\t/g, '  ').length;
    if (cols < min) min = cols;
  }
  return Number.isFinite(min) ? min : 0;
}
function stripIndentCols(line, cols) {
  if (!line.trim()) return '';
  if (cols <= 0) return line;
  let c = 0, idx = 0;
  while (idx < line.length && c < cols) {
    if (line[idx] === '\t') c += 2;
    else if (line[idx] === ' ') c += 1;
    else break;
    idx++;
  }
  return line.slice(idx);
}
function shiftIndent(lines, deltaCols, useTabs = false) {
  if (deltaCols === 0) return lines;
  return lines.map(l => {
    if (!l.trim()) return '';
    if (deltaCols < 0) return stripIndentCols(l, -deltaCols);
    const pad = useTabs && deltaCols % 2 === 0 ? '\t'.repeat(deltaCols / 2) : ' '.repeat(deltaCols);
    return pad + l;
  });
}
function closestRegionHint(tl, sl) {
  if (!tl.length || !sl.length) return '';
  const needles = sl.map(l => l.trim()).filter(Boolean);
  if (!needles.length) return '';
  const tokens = [...new Set(needles.join(' ').toLowerCase().match(/[a-z0-9_$]{3,}/g) || [])].slice(0, 16);
  let bestIdx = -1, bestScore = 0;
  for (let i = 0; i < tl.length; i++) {
    const trimmed = tl[i].trim();
    if (!trimmed) continue;
    let score = 0;
    for (const n of needles) {
      if (trimmed === n) { score += 5; break; }
      if (n.length >= 6 && (trimmed.includes(n) || n.includes(trimmed))) { score += 3; break; }
    }
    if (!score && tokens.length) {
      const low = trimmed.toLowerCase();
      for (const tok of tokens) if (low.includes(tok)) score += 1;
    }
    if (score > bestScore) { bestScore = score; bestIdx = i; }
  }
  if (bestIdx < 0 || bestScore < 2) return '';
  const half = Math.max(10, Math.min(15, sl.length));
  const from = Math.max(0, bestIdx - 6);
  const to = Math.min(tl.length, Math.max(bestIdx + half, from + 20));
  return `\nĐoạn gần giống nhất trong file (dòng ${from + 1}-${to} / ${tl.length}):\n${numbered(tl.slice(from, to), from + 1)}`;
}
function applyOne(text, edit, replaceAll) {
  const search = toLF(edit.search), replace = toLF(edit.replace);
  if (!search.trim()) throw new Error('Đoạn SEARCH rỗng. Dùng write_file để tạo file mới.');
  const exact = findExact(text, search);
  if (exact.length === 1 || (exact.length > 1 && replaceAll)) {
    let out = '', last = 0;
    for (const at of exact) { out += text.slice(last, at) + replace; last = at + search.length; }
    return { text: out + text.slice(last), count: exact.length };
  }
  if (exact.length > 1) throw new Error(`Đoạn SEARCH khớp ${exact.length} chỗ; hãy thêm ngữ cảnh để khớp duy nhất (hoặc đặt "replace_all: true").`);
  // Khớp "lỏng" bậc 1: bỏ khác biệt khoảng trắng cuối dòng và dòng trống đầu/cuối của khối SEARCH.
  const tl = text.split('\n');
  const norm = tl.map(l => l.replace(/\s+$/, ''));
  let sl = search.split('\n').map(l => l.replace(/\s+$/, ''));
  while (sl.length && sl[0] === '') sl.shift();
  while (sl.length && sl[sl.length - 1] === '') sl.pop();
  const starts = [];
  for (let i = 0; i + sl.length <= norm.length; i++) {
    let ok = true;
    for (let k = 0; k < sl.length; k++) if (norm[i + k] !== sl[k]) { ok = false; break; }
    if (ok) starts.push(i);
  }
  if (starts.length === 1 || (starts.length > 1 && replaceAll)) {
    let rl = replace.split('\n');
    while (rl.length && rl[rl.length - 1] === '' && replace.endsWith('\n')) rl.pop();
    let out = [], i = 0;
    const set = new Set(starts);
    while (i < tl.length) {
      if (set.has(i)) { out.push(...rl); i += sl.length; } else { out.push(tl[i]); i++; }
    }
    return { text: out.join('\n'), count: starts.length };
  }
  if (starts.length > 1) throw new Error(`Đoạn SEARCH khớp ${starts.length} chỗ (sau khi bỏ qua khoảng trắng cuối dòng); hãy thêm ngữ cảnh.`);
  // Khớp "lỏng" bậc 2: chuẩn hoá độ thụt lề tương đối của cả khối (chỉ áp dụng khi khớp duy nhất hoặc replace_all).
  const searchBase = minIndentCols(sl);
  const searchRel = sl.map(l => stripIndentCols(l, searchBase));
  const indentStarts = [];
  for (let i = 0; i + sl.length <= norm.length; i++) {
    const win = norm.slice(i, i + sl.length);
    const winBase = minIndentCols(win);
    let ok = true;
    for (let k = 0; k < sl.length; k++) {
      if (stripIndentCols(win[k], winBase) !== searchRel[k]) { ok = false; break; }
    }
    if (ok) indentStarts.push({ index: i, base: winBase });
  }
  if (indentStarts.length === 1 || (indentStarts.length > 1 && replaceAll)) {
    let rl = replace.split('\n');
    while (rl.length && rl[rl.length - 1] === '' && replace.endsWith('\n')) rl.pop();
    const byIdx = new Map(indentStarts.map(h => [h.index, h.base]));
    const firstNonEmpty = sl.findIndex(l => l.trim());
    let out = [], i = 0;
    while (i < tl.length) {
      if (byIdx.has(i)) {
        const winBase = byIdx.get(i);
        const useTabs = firstNonEmpty >= 0 && tl[i + firstNonEmpty].startsWith('\t');
        out.push(...shiftIndent(rl, winBase - searchBase, useTabs));
        i += sl.length;
      } else {
        out.push(tl[i]);
        i++;
      }
    }
    return { text: out.join('\n'), count: indentStarts.length };
  }
  if (indentStarts.length > 1) {
    throw new Error(`Đoạn SEARCH khớp ${indentStarts.length} chỗ (khác độ thụt lề tại dòng ${indentStarts.slice(0, 4).map(h => h.index + 1).join(', ')}); hãy thêm ngữ cảnh.`);
  }
  const first = sl.find(l => l.trim()) || '';
  const near = closestRegionHint(tl, sl);
  const hint = near || (first.trim() ? ` Dòng đầu của SEARCH: "${first.trim().slice(0, 80)}". Hãy read_file lại để lấy đúng nội dung hiện tại.` : '');
  throw new Error('Không tìm thấy đoạn SEARCH trong file.' + hint);
}
function computeEdit(root, args, overlay, ctx = {}) {
  const rel = needPath(args);
  if (!Array.isArray(args.edits) || !args.edits.length) {
    throw new Error('Thiếu khối <<<<<<< SEARCH / ======= / >>>>>>> REPLACE.');
  }
  const { existing } = readIfExists(root, rel, overlay);
  verifyPreview(existing, ctx);
  if (existing === null) throw new Error(`File "${rel}" không tồn tại. Dùng write_file để tạo mới.`);
  const eol = eolOf(existing);
  let text = toLF(existing);
  const replaceAll = bool(args.replace_all);
  let total = 0;
  args.edits.forEach((e, i) => {
    try { const r = applyOne(text, e, replaceAll); text = r.text; total += r.count; }
    catch (err) { throw new Error(`Chỉnh sửa #${i + 1}: ${err.message}`); }
  });
  const next = fromLF(text, eol);
  return { rel, existing, next, replaced: total };
}
const edit_file = {
  name: 'edit_file', kind: 'edit',
  description: 'Sửa file bằng một hoặc nhiều khối SEARCH/REPLACE (đoạn SEARCH phải khớp duy nhất trong file).',
  usage: 'tool: edit_file\npath: src/a.ts\n<<<<<<< SEARCH\nđoạn cũ nguyên văn\n=======\nđoạn mới\n>>>>>>> REPLACE\n(có thể lặp nhiều khối; thêm dòng "replace_all: true" ở header nếu muốn thay mọi chỗ khớp)',
  prepare(ctx, args) {
    const { rel, existing, next, replaced } = computeEdit(ctx.root, args, ctx.overlay);
    const d = unifiedDiff(toLF(existing), toLF(next), { label: rel });
    if (!d.changed) throw new Error('Sau khi áp dụng, nội dung không đổi.');
    return { label: rel, summary: `Sửa ${replaced} chỗ (+${d.added} −${d.removed})`, diff: d.diff, ...diffExtras(d.diff), before: existing, next };
  },
  async run(ctx, args) {
    const { rel, next } = computeEdit(ctx.root, args, undefined, ctx);
    const res = workspace.writeProjectFile(ctx.root, rel, next);
    const cp = ctx.checkpoints ? ctx.checkpoints.record(ctx.root, res.path, res.previous, next, { source: ctx.source || 'agent', note: 'edit_file', milestoneId: ctx.milestone?.id, milestoneLabel: ctx.milestone?.label }) : null;
    return { output: `OK: đã sửa ${res.path}${cp ? ` · checkpoint=${cp.id}` : ''}`, checkpoint: cp ? cp.id : null, path: res.path };
  }
};

/* ---------- delete_file ---------- */
const delete_file = {
  name: 'delete_file', kind: 'edit',
  description: 'Xoá MỘT file trong dự án (không xoá thư mục). Nội dung cũ được lưu checkpoint để hoàn tác.',
  usage: 'tool: delete_file\npath: src/cu-khong-dung.ts',
  prepare(ctx, args) {
    const rel = needPath(args);
    const { existing } = readIfExists(ctx.root, rel, ctx.overlay);
    if (existing === null) throw new Error(`File "${rel}" không tồn tại.`);
    const d = unifiedDiff(toLF(existing), '', { label: rel });
    return { label: rel, summary: `Xoá file (−${d.removed} dòng)`, diff: d.diff, ...diffExtras(d.diff), deleted: true, before: existing, next: '' };
  },
  async run(ctx, args) {
    const rel = needPath(args);
    const { existing } = readIfExists(ctx.root, rel);
    verifyPreview(existing, ctx);
    if (existing === null) throw new Error(`File "${rel}" không tồn tại.`);
    const cp = ctx.checkpoints ? ctx.checkpoints.record(ctx.root, rel, existing, '', { source: ctx.source || 'agent', note: 'delete_file', deleted: true, milestoneId: ctx.milestone?.id, milestoneLabel: ctx.milestone?.label }) : null;
    workspace.removeProjectFile(ctx.root, rel);
    return { output: `OK: đã xoá ${rel}${cp ? ` · checkpoint=${cp.id}` : ''}`, checkpoint: cp ? cp.id : null, path: rel };
  }
};

/* ---------- lệnh nguy hiểm ---------- */
/**
 * Lệnh có sức phá huỷ ngoài phạm vi dự án hoặc không thể hoàn tác (xoá ổ đĩa/thư mục người dùng, format, tắt máy,
 * ép push...). Ngay cả ở chế độ toàn quyền, các lệnh này vẫn phải hỏi người dùng.
 * @returns {string} lý do ('' = không nguy hiểm)
 */
const DANGEROUS_PATTERNS = [
  [/\brm(?=[^|;&]*\s-[a-z]*r)[^|;&]*?\s(\/\*?|~\/?\*?|\$HOME\/?\*?|\*|\.\.?\/?)(\s|$)/i, 'xoá đệ quy thư mục gốc/thư mục người dùng/cả dự án'],
  [/\b(rd|rmdir)\s+(\/s|\/q|\s)+\s*["']?([a-z]:\\?|\\|%userprofile%|~)["']?\s*$/i, 'xoá cả ổ đĩa/thư mục người dùng'],
  [/\b(del|erase)\s+.*\/s.*\b[a-z]:\\(\s|\*|$)/i, 'xoá đệ quy trên cả ổ đĩa'],
  [/remove-item\b.*-recurse.*\s["']?([a-z]:\\?|~|\$env:userprofile|\$home)["']?(\s|$)/i, 'xoá đệ quy ổ đĩa/thư mục người dùng'],
  [/\b(format|diskpart|mkfs(\.\w+)?|fdisk)\b/i, 'định dạng/phân vùng ổ đĩa'],
  [/\bdd\s+.*\bof=\/dev\//i, 'ghi thẳng vào thiết bị'],
  [/\b(shutdown|reboot|poweroff|halt)\b|stop-computer|restart-computer/i, 'tắt/khởi động lại máy'],
  [/\bgit\s+push\b.*(--force|-f\b|--mirror|--delete)/i, 'ép push / xoá nhánh từ xa'],
  [/\bgit\s+(clean\s+-[a-z]*f[a-z]*d|reset\s+--hard)/i, 'xoá thay đổi chưa commit không hoàn tác được'],
  [/:\(\)\s*\{\s*:\|:&\s*\};:/, 'fork bomb'],
  [/\breg(\.exe)?\s+(delete|add)\b|\bbcdedit\b|\bvssadmin\b.*delete/i, 'sửa registry/khởi động/xoá bản sao bóng'],
  [/\b(curl|wget|iwr|invoke-webrequest)\b[^|]*\|\s*(sh|bash|iex|invoke-expression|powershell)\b/i, 'tải và chạy mã từ mạng'],
  [/\bcipher\s+\/w\b|\bsdelete\b/i, 'xoá vĩnh viễn dữ liệu']
];
function dangerousCommand(command) {
  const c = String(command || '');
  for (const [re, why] of DANGEROUS_PATTERNS) if (re.test(c)) return why;
  return '';
}

/* ---------- run_command ---------- */
function killCommand(child) {
  if (process.platform === 'win32') return killTree(child);
  try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* ignore */ } }
}
const run_command = {
  name: 'run_command', kind: 'exec', autoExec: true,
  description: 'Chạy một lệnh shell trong thư mục gốc dự án (ví dụ chạy test, build, cài gói). Giới hạn thời gian mặc định 60 giây; với server/tiến trình lâu dài dùng process_start.',
  usage: 'tool: run_command\ncommand: npm test\ntimeout_sec: 60     (tuỳ chọn, tối đa 300)\nfolder: api         (tuỳ chọn, chỉ khi có thư mục mở kèm)',
  prepare(ctx, args) {
    const command = String(args.command || args.body || '').trim();
    if (!command) throw new Error('Thiếu tham số "command".');
    if (command.length > 1000) throw new Error('Lệnh quá dài.');
    const at = commandFolder(ctx, args);
    return { label: command.slice(0, 200) + at.label, summary: `Chạy lệnh trong ${at.name}` };
  },
  async run(ctx, args) {
    const { cwd } = commandFolder(ctx, args);
    const command = String(args.command || args.body || '').trim();
    const timeoutMs = int(args.timeout_sec, 60, 1, 300) * 1000;
    const outputLimit = Math.min(CMD_MAX_OUTPUT, (ctx.resultBudget || Infinity) - 250);
    return new Promise(resolve => {
      let out = '', tail = '', truncated = false, timedOut = false, settled = false;
      let log = null, logWarning = '';
      const child = spawn(command, { cwd, shell: true, windowsHide: true, detached: process.platform !== 'win32', env: process.env });
      const add = text => {
        if (!truncated && out.length + text.length <= outputLimit) { out += text; return; }
        if (ctx.terminal && !logWarning) {
          try {
            if (!log) {
              log = ctx.terminal.openCommandLog(ctx.root);
              ctx.terminal.appendCommandLog(log,out);
            }
            ctx.terminal.appendCommandLog(log,text);
          } catch (error) { logWarning = 'Không lưu được toàn bộ log: ' + error.message; }
        }
        if (!truncated) {
          tail = out;
          out = (out + text).slice(0, Math.floor(outputLimit/2));
          truncated = true;
        }
        tail = (tail + text).slice(-Math.floor(outputLimit/2));
      };
      child.stdout.setEncoding('utf8').on('data', add);
      child.stderr.setEncoding('utf8').on('data', add);
      let giveUp = null;
      // Dừng mà tiến trình không chịu thoát ⇒ vẫn trả kết quả sau 3 giây, không treo phiên Agent.
      const stop = () => { if (giveUp) return; timedOut = true; killCommand(child); giveUp = setTimeout(() => done(null), 3000); };
      const timer = setTimeout(stop, timeoutMs);
      const onAbort = stop;
      if (ctx.signal) ctx.signal.addEventListener('abort', onAbort, { once: true });
      const done = (code, err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(giveUp);
        child.stdout.removeListener('data', add).resume();
        child.stderr.removeListener('data', add).resume();
        if (ctx.signal) ctx.signal.removeEventListener('abort', onAbort);
        const head = err ? `Không chạy được lệnh: ${err.message}` : timedOut ? `Lệnh bị dừng (hết ${timeoutMs / 1000}s hoặc bị huỷ).` : `Exit code: ${code}`;
        if (log && !log.closed) ctx.terminal.closeCommandLog(log);
        const hint = log && !logWarning ? `\nLog đầy đủ: process_logs id: ${log.id}, since: 0, tail: 4000 (${log.length} ký tự).` : '';
        const middle = truncated ? '\n… [lược bớt phần giữa log] …\n' + tail : '';
        resolve({ output: head + hint + (logWarning ? '\n'+logWarning : '') + '\n' + (out || '(không có output)') + middle, exitCode: code, ok: !err && !timedOut && code === 0 });
      };
      child.on('error', err => done(null, err));
      // Lệnh để lại tiến trình nền (Gradle daemon, dev server…) vẫn giữ ống xuất: xong khi chính lệnh đã thoát.
      onProcessEnd(child, code => done(code));
    });
  }
};

/* ---------- control ---------- */
const finish = {
  name: 'finish', kind: 'control',
  description: 'Báo hoàn thành nhiệm vụ và tóm tắt những gì đã làm (file đã đổi, cách kiểm tra).',
  usage: 'tool: finish\n---\n<tóm tắt>',
  prepare(ctx, args) { return { label: 'finish' }; },
  async run(ctx, args) { return { output: String(args.summary || args.body || '').trim() || 'Hoàn thành.' }; }
};
const ask_user = {
  name: 'ask_user', kind: 'control',
  description: 'Hỏi khi thiếu thông tin quan trọng và chờ người dùng trả lời. Nếu có lựa chọn, ghi 2–6 phương án ngắn, mỗi dòng một phương án đánh số sau --- để Amee tạo nút trả lời. Với câu hỏi mở, chỉ ghi question.',
  usage: 'tool: ask_user\nquestion: Bạn muốn dùng thư viện nào?\n---\n1. React\n2. Vue',
  prepare(ctx, args) { return { label: 'ask_user' }; },
  async run(ctx, args) {
    const question = String(args.question || '').trim();
    let body = String(args.body || '').trim();
    // Some replies use a single options header instead of the numbered body.
    if (!body && args.options) {
      const raw = String(args.options).trim();
      let options;
      try { options = JSON.parse(raw); } catch { options = raw.split('|'); }
      body = Array.isArray(options) && options.every(item => typeof item === 'string')
        ? options.map((item, i) => `${i + 1}. ${item.trim()}`).join('\n') : raw;
    }
    return { output: [question, body].filter(Boolean).join('\n\n') };
  }
};

/** Kế hoạch hiển thị: chỉ tính ra dữ liệu; vòng lặp agent lưu vào trạng thái. KHÔNG chạy gì, KHÔNG ghi file, KHÔNG cần duyệt. */
function buildPlan(args) {
  const body = typeof args.body === 'string' ? args.body : '';
  const { items, ignored, overflow } = parsePlanBody(body);
  if (!items.length) throw new Error('Kế hoạch trống hoặc sai định dạng; mỗi dòng bắt đầu bằng `- [ ]`, `- [~]` hoặc `- [x]` (đặt dòng "---" rồi danh sách ngay bên dưới).');
  const done = items.filter(i => i.status === 'done').length;
  const notes = [];
  if (ignored) notes.push(`bỏ qua ${ignored} dòng sai định dạng`);
  if (overflow) notes.push(`bỏ ${overflow} mục vượt giới hạn ${MAX_ITEMS} mục`);
  return { items, done, output: `OK: đã lưu kế hoạch (${items.length} mục, ${done} xong)${notes.length ? ' · ' + notes.join('; ') : ''}` };
}
const plan = {
  name: 'plan', kind: 'control',
  description: 'Lập/cập nhật KẾ HOẠCH nhiều bước để hiển thị cho người dùng dạng checklist. Mỗi lần gọi THAY THẾ toàn bộ kế hoạch. Chỉ để hiển thị: không chạy gì, không cần duyệt, không kết thúc lượt làm việc và có thể đi cùng tool khác.',
  usage: 'tool: plan\n---\n- [x] Đọc src/a.ts\n- [~] Sửa hàm foo\n- [ ] Chạy npm test\n([ ] chưa làm, [~] đang làm, [x] xong; tối đa 30 mục, mỗi mục ≤200 ký tự)',
  prepare(ctx, args) { const p = buildPlan(args); return { label: 'plan', plan: p.items }; },
  async run(ctx, args) { const p = buildPlan(args); return { output: p.output, plan: p.items }; }
};

/* ---------- tiến trình nền / terminal tương tác (start & send cần duyệt trừ khi bật toàn quyền) ---------- */
function needTerminal(ctx) {
  if (!ctx.terminal) throw new Error('Terminal chưa được bật trong ứng dụng này.');
  return ctx.terminal;
}
function fmtProc(p) {
  return `${p.id} [${p.status}${p.exitCode != null ? ` exit ${p.exitCode}` : ''}] ${p.name} — ${p.command}`;
}
const process_start = {
  name: 'process_start', kind: 'exec', autoExec: true,
  description: 'Khởi động một tiến trình CHẠY LÂU ở nền (dev server, watcher, REPL...) trong thư mục gốc dự án; trả về id và đầu ra ban đầu. Dùng process_logs để xem log, process_send để gõ input, process_stop để dừng. Với lệnh chạy xong nhanh hãy dùng run_command.',
  usage: 'tool: process_start\ncommand: npm run dev\nname: dev server        (tuỳ chọn)\nfolder: api             (tuỳ chọn, chỉ khi có thư mục mở kèm)\nwait_sec: 3             (tuỳ chọn, 0-30: chờ đầu ra ban đầu)',
  prepare(ctx, args) {
    const command = String(args.command || args.body || '').trim();
    if (!command) throw new Error('Thiếu tham số "command".');
    if (command.length > 1000) throw new Error('Lệnh quá dài.');
    const t = needTerminal(ctx);
    if (t.list().filter(p => p.status === 'running').length >= 4) throw new Error('Đang có 4 tiến trình chạy; hãy process_stop bớt một tiến trình trước.');
    const at = commandFolder(ctx, args);
    return { label: command.slice(0, 200) + at.label, summary: `Tiến trình nền trong ${at.name} (chạy tới khi bạn/agent dừng hoặc đóng ứng dụng)` };
  },
  async run(ctx, args) {
    const t = needTerminal(ctx);
    const command = String(args.command || args.body || '').trim();
    const info = t.start(commandFolder(ctx, args).cwd, command, { name: args.name, source: 'agent' });
    await t.waitForOutput(info.id, int(args.wait_sec, 3, 0, 30) * 1000);
    const r = t.read(info.id, { tail: 4000 });
    const running = r.status === 'running';
    const ok = running || (r.status === 'exited' && r.exitCode === 0);
    const label = running ? 'OK: đã khởi động' : ok ? 'Đã hoàn tất' : 'Tiến trình dừng hoặc thất bại';
    return { output: `${label} ${fmtProc(r)}\nVị trí log tiếp theo: since=${r.to}\n--- đầu ra ban đầu ---\n${r.text || '(chưa có output)'}`, ok, exitCode: r.exitCode };
  }
};
const process_logs = {
  name: 'process_logs', kind: 'read',
  description: 'Xem log tiến trình nền (id p…) hoặc log đầy đủ của run_command (id cmd-…). since là vị trí ký tự để đọc tiếp. Bỏ id để liệt kê tiến trình nền.',
  usage: 'tool: process_logs\nid: p1             (tuỳ chọn)\nsince: 1234        (tuỳ chọn)\ntail: 4000         (tuỳ chọn, 100-20000)',
  prepare(ctx, args) { return { label: String(args.id || 'tất cả').trim().slice(0, 40) }; },
  async run(ctx, args) {
    const t = needTerminal(ctx);
    const id = String(args.id || '').trim();
    if (id.startsWith('cmd-')) {
      const length = Math.min(int(args.tail,4000,100,20000),(ctx.resultBudget || Infinity)-160);
      const log = t.readCommandLog(ctx.root,id,int(args.since,0,0,Number.MAX_SAFE_INTEGER),length);
      return { output: `Log ${id} · ${log.next}/${log.total}${log.next < log.total ? ' · đọc tiếp với since=' + log.next : ' · hết log'}\n${log.text}` };
    }
    if (!id) {
      const list = t.list();
      return { output: list.length ? list.map(fmtProc).join('\n') : 'Chưa có tiến trình nào.' };
    }
    const r = t.read(id, { since: args.since === undefined || args.since === '' ? null : args.since, tail: int(args.tail, 4000, 100, 20000) });
    return { output: `${fmtProc(r)}\nVị trí log tiếp theo: since=${r.to}${r.lost ? ' (một phần log ở giữa đã bị bỏ do giới hạn bộ đệm)' : ''}\n--- log ---\n${r.text || '(không có output mới)'}` };
  }
};
const process_send = {
  name: 'process_send', kind: 'exec', autoExec: true,
  description: 'Gửi một dòng input vào stdin của tiến trình nền đang chạy (ví dụ trả lời prompt, lệnh trong REPL).',
  usage: 'tool: process_send\nid: p1\n---\nnội dung gửi (thêm xuống dòng ở cuối)',
  prepare(ctx, args) {
    const t = needTerminal(ctx);
    const id = String(args.id || '').trim();
    const p = t.list().find(x => x.id === id);
    if (!p) throw new Error(`Không có tiến trình "${id}".`);
    if (p.status !== 'running') throw new Error(`Tiến trình ${id} đã kết thúc.`);
    const input = String(args.body == null ? '' : args.body);
    if (!input.length) throw new Error('Thiếu nội dung để gửi (đặt dòng "---" rồi nội dung bên dưới).');
    if (input.length > 4000) throw new Error('Input quá dài (tối đa 4000 ký tự).');
    return { label: `${id} ← ${input.replace(/\s+/g, ' ').slice(0, 120)}`, summary: `Gửi input vào stdin của ${fmtProc(p)}` };
  },
  async run(ctx, args) {
    const t = needTerminal(ctx);
    const id = String(args.id || '').trim();
    t.send(id, String(args.body), { newline: true });
    await t.waitForOutput(id, 1500);
    const r = t.read(id, { tail: 3000 });
    return { output: `OK: đã gửi input vào ${id}\nVị trí log tiếp theo: since=${r.to}\n--- log gần nhất ---\n${r.text || '(chưa có output)'}`, ok: true, exitCode: 0 };
  }
};
const process_stop = {
  name: 'process_stop', kind: 'read',
  description: 'Dừng một tiến trình nền do ứng dụng đã khởi động (chỉ các id do process_start/Terminal tạo ra).',
  usage: 'tool: process_stop\nid: p1',
  prepare(ctx, args) { if (!String(args.id || '').trim()) throw new Error('Thiếu tham số "id".'); return { label: String(args.id).trim().slice(0, 40) }; },
  async run(ctx, args) {
    const t = needTerminal(ctx);
    const p = t.stop(String(args.id).trim());
    return { output: `Đã yêu cầu dừng ${fmtProc(p)}` };
  }
};

/* ---------- xem trước web (mở trang + chụp màn hình: LUÔN cần duyệt) ---------- */
function needPreview(ctx) {
  if (!ctx.preview) throw new Error('Xem trước web chưa được bật trong ứng dụng này.');
  return ctx.preview;
}
const preview_open = {
  name: 'preview_open', kind: 'exec',
  description: 'Mở trang web của dự án (chỉ localhost/127.0.0.1, ví dụ dev server đã chạy bằng process_start) trong cửa sổ xem trước của Amee. LUÔN cần người dùng duyệt.',
  usage: 'tool: preview_open\nurl: http://localhost:5173',
  prepare(ctx, args) {
    needPreview(ctx);
    const url = validateUrl(args.url || args.body);   // ném lỗi nếu không phải localhost an toàn
    return { label: url, summary: 'Mở cửa sổ xem trước (sandbox, chỉ localhost, không dùng chung cookie với Amee)' };
  },
  async run(ctx, args) {
    const st = await needPreview(ctx).open(args.url || args.body);
    return { output: `OK: đã mở xem trước ${st.url}`, ok: true, exitCode: 0 };
  }
};
const preview_screenshot = {
  name: 'preview_screenshot', kind: 'exec',
  description: 'Chụp màn hình trang đang mở trong cửa sổ xem trước và ĐÍNH KÈM ảnh vào tin nhắn kế tiếp gửi cho bạn. LUÔN cần người dùng duyệt (ảnh có thể chứa dữ liệu của ứng dụng). Cần preview_open trước.',
  usage: 'tool: preview_screenshot',
  prepare(ctx) {
    const p = needPreview(ctx);
    const st = p.status();
    if (!st.open) throw new Error('Chưa mở trang xem trước: hãy gọi preview_open trước.');
    return { label: `chụp ${st.url}`, summary: 'Chụp màn hình cửa sổ xem trước và gửi ảnh cho Gemini (qua extension)' };
  },
  async run(ctx) {
    const shot = await needPreview(ctx).capture();
    return {
      output: `OK: đã chụp ${shot.url} (${shot.width}×${shot.height}) và đính kèm ảnh vào tin nhắn này. Nếu bạn không thấy ảnh đính kèm, hãy nói rõ thay vì đoán.`,
      attach: { name: 'xem-truoc.png', base64: shot.png.toString('base64') }, ok: true, exitCode: 0
    };
  }
};
const preview_logs = {
  name: 'preview_logs', kind: 'read',
  description: 'Đọc log console và lỗi runtime (JS/React/tải trang) từ cửa sổ xem trước localhost đang mở. Chỉ đọc (không mở trang, không chụp ảnh); dùng để phát hiện lỗi đỏ trên trình duyệt sau khi sửa giao diện.',
  usage: 'tool: preview_logs\nerrors_only: false     (tuỳ chọn, true = chỉ lấy lỗi)\nmax: 30                (tuỳ chọn, tối đa 80)',
  prepare(ctx) {
    const p = needPreview(ctx);
    const st = p.status();
    if (!st.open) throw new Error('Chưa mở trang xem trước: hãy gọi preview_open trước.');
    return { label: `console ${st.url}` };
  },
  async run(ctx, args) {
    const p = needPreview(ctx);
    const st = p.status();
    if (!st.open) throw new Error('Chưa mở trang xem trước: hãy gọi preview_open trước.');
    const errorsOnly = bool(args.errors_only);
    const limit = int(args.max, 30, 1, 80);
    const info = p.logs({ errorsOnly, limit });
    if (!info.entries.length) {
      return { output: `Xem trước ${info.url}: ${errorsOnly ? 'Không có lỗi console/runtime nào.' : 'Chưa có log console nào.'} (tổng lỗi: ${info.errorCount})` };
    }
    const lines = info.entries.map(e => `[${e.level.toUpperCase()}] ${e.message}${e.source ? ` (${e.source}${e.line ? ':' + e.line : ''})` : ''}`);
    return { output: `Console xem trước ${info.url} · ${info.entries.length}/${info.total} dòng (lỗi: ${info.errorCount}):\n${lines.join('\n')}` };
  }
};

/* ---------- git (xem: status/diff tự chạy; commit LUÔN cần duyệt) ---------- */
function commitPaths(args) {
  return String(args.body || '').split('\n').map(s => s.trim()).filter(Boolean);
}
/**
 * Kho git mà thao tác nhắm tới: theo `folder`, hoặc theo tiền tố `tên:/` của các đường dẫn.
 * Mỗi thao tác chỉ thuộc một thư mục (mỗi thư mục có thể là một kho git riêng).
 */
function gitTarget(ctx, args, paths = []) {
  let at = String(args.folder || '').trim() ? workspace.folderRoot(ctx.root, args.folder) : null;
  const rels = paths.map(raw => {
    const p = workspace.locate(ctx.root, normPath(raw));
    if (!p.mount && at?.mount) return p.rel;             // đã nêu folder: đường dẫn tính từ thư mục đó
    if (at && at.prefix !== p.prefix) throw new Error('Các file thuộc nhiều thư mục khác nhau. Hãy tách mỗi thư mục thành một thao tác git riêng.');
    at = at || p;
    return p.rel;
  });
  return { root: at ? at.root : ctx.root, prefix: at ? at.prefix : '', mount: at ? at.mount : null, rels };
}
const git_status = {
  name: 'git_status', kind: 'read',
  description: 'Xem trạng thái git của dự án (nhánh, file đã đổi/mới/xoá). Chỉ đọc.',
  usage: 'tool: git_status\nfolder: api     (tuỳ chọn; bỏ trống = mọi thư mục đang mở)',
  prepare(ctx, args) { return { label: `git status${args && args.folder ? ` [${args.folder}]` : ''}` }; },
  async run(ctx, args = {}) {
    if (args.folder) return this.one(gitTarget(ctx, args));
    const extras = workspace.extraFolders(ctx.root);
    const main = await this.one({ root: ctx.root, prefix: '' });
    if (!extras.length) return main;
    const parts = [`## Thư mục chính\n${main.output}`];
    for (const m of extras) {
      let text;
      try { text = (await this.one(gitTarget(ctx, { folder: m.alias }))).output; } catch (err) { text = err.message; }
      parts.push(`## ${m.alias}:/\n${text}`);
    }
    return { output: parts.join('\n\n') };
  },
  async one({ root, prefix }) {
    const st = await git.status(root);
    if (!st.repo) return { output: st.reason };
    const head = `Nhánh: ${st.branch}${st.ahead ? ` · trước ${st.ahead}` : ''}${st.behind ? ` · sau ${st.behind}` : ''}${st.noCommits ? ' · chưa có commit nào' : ''}`;
    if (!st.files.length) return { output: `${head}\nKhông có thay đổi (working tree sạch).` };
    const lines = st.files.map(f => `- [${f.label}${f.staged ? ', đã staged' : ''}${f.unstaged ? ', chưa staged' : ''}${f.blocked ? ', BỊ CHẶN' : ''}] ${prefix}${f.path}${f.origPath ? ` (từ ${prefix}${f.origPath})` : ''}`);
    return { output: `${head}\n${lines.join('\n')}${st.truncated ? '\n… (danh sách bị cắt)' : ''}` };
  }
};
const git_diff = {
  name: 'git_diff', kind: 'read',
  description: 'Xem diff git của một file (hoặc toàn bộ nếu bỏ path). staged: true để xem phần đã staged. Chỉ đọc.',
  usage: 'tool: git_diff\npath: src/a.ts      (tuỳ chọn)\nstaged: false       (tuỳ chọn)\nfolder: api         (tuỳ chọn, xem diff của một thư mục mở kèm)',
  prepare(ctx, args) { return { label: `git diff ${normPath(args.path) || ''}`.trim() }; },
  async run(ctx, args) {
    const at = gitTarget(ctx, args, normPath(args.path) ? [args.path] : []);
    const d = await git.diff(at.root, { path: at.rels[0] || '', staged: bool(args.staged) });
    return { output: d.diff.trim() ? d.diff : 'Không có thay đổi để hiển thị.' };
  }
};
const git_commit = {
  name: 'git_commit', kind: 'exec',
  description: 'Đề xuất tạo MỘT commit git gồm đúng các file liệt kê (mỗi dòng sau "---" là một đường dẫn có trong git status). LUÔN cần người dùng duyệt. Không push. Mỗi commit chỉ gồm file của một thư mục. Chỉ dùng khi người dùng yêu cầu commit; thông điệp một dòng.',
  usage: 'tool: git_commit\nmessage: Sửa lỗi đăng nhập khi mật khẩu rỗng\n---\nsrc/auth.ts\ntests/auth.test.ts',
  async prepare(ctx, args) {
    const at = gitTarget(ctx, args, commitPaths(args));
    workspace.assertWritable(at.mount);
    const plan = await git.planCommit(at.root, { message: args.message, paths: at.rels });
    const names = plan.files.map(f => `${at.prefix}${f.path} (${f.label})`);
    return {
      label: `git commit: ${plan.message.split('\n')[0].slice(0, 100)}`,
      summary: `${plan.files.length} file → nhánh ${plan.branch}: ${names.slice(0, 8).join(', ')}${names.length > 8 ? `, … +${names.length - 8}` : ''}. Git hook của repo tắt; không push.`
    };
  },
  async run(ctx, args) {
    const at = gitTarget(ctx, args, commitPaths(args));
    workspace.assertWritable(at.mount);
    const r = await git.commit(at.root, { message: args.message, paths: at.rels, hooks: false });
    return { output: `OK: đã commit ${r.hash} — ${r.summary} (${r.files} đường dẫn)`, exitCode: 0, ok: true };
  }
};
const find_definition = navigationTool('find_definition', 'Tìm định nghĩa của ký hiệu JS/TS tại dòng và cột (từ 1).');
const find_references = navigationTool('find_references', 'Tìm các vị trí sử dụng đúng ký hiệu JS/TS tại dòng và cột (từ 1).');
const TOOLS = { read_file, list_dir, grep, search_code, find_definition, find_references, write_file, edit_file, delete_file, run_command, process_start, process_logs, process_send, process_stop, preview_open, preview_screenshot, preview_logs, git_status, git_diff, git_commit, plan, finish, ask_user };
const specs = () => Object.values(TOOLS).map(t => ({ name: t.name, description: t.description, usage: t.usage }));

module.exports = { TOOLS, specs, bool, computeEdit, unifiedDiff, dangerousCommand };
