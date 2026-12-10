'use strict';
/**
 * Git tích hợp (Giai đoạn 3, mục 4): xem status/diff, tạo commit CÓ CHỦ ĐÍCH.
 *
 * An toàn:
 *  - Chỉ chạy `git` bằng execFile với danh sách tham số cố định (không shell, không ghép chuỗi lệnh).
 *  - Các lệnh ĐỌC được làm cứng chống cấu hình độc trong repo lạ: `-c core.fsmonitor=false` (fsmonitor là một lệnh chạy khi
 *    `git status`), `--no-ext-diff --no-textconv` cho diff, không mở pager, không hỏi mật khẩu, GIT_OPTIONAL_LOCKS=0.
 *  - Không bao giờ: push, pull, fetch, reset, checkout, clean, rebase, merge, `add -A`, `--no-verify`.
 *  - Commit chỉ gồm các đường dẫn được liệt kê TƯỜNG MINH, phải có trong `git status` hiện tại, nằm trong project, không phải
 *    file nhạy cảm/bị chặn và không đi qua symlink ra ngoài. Dùng `git commit -- <paths>` nên KHÔNG kéo theo file khác đang staged.
 *  - Mặc định TẮT git hook của repo (hook là mã chạy tuỳ ý, có thể đến từ cấu hình repo lạ); người dùng phải bật rõ ràng.
 *  - Việc commit luôn cần người dùng duyệt (nút trong Amee, hoặc thẻ duyệt `run_command`-cấp cho tool git_commit của agent).
 */
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const workspace = require('./workspace.cjs');
const { unifiedDiff } = require('./diff.cjs');

const sha256 = s => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');

const READ_TIMEOUT_MS = 20_000;
const COMMIT_TIMEOUT_MS = 60_000;
const MAX_BUFFER = 8 * 1024 * 1024;
const MAX_DIFF_CHARS = 60_000;
const MAX_FILES = 500;
const MAX_COMMIT_PATHS = 200;
const MAX_MESSAGE = 4000;

// Luôn áp dụng cho MỌI lệnh git: tắt cơ chế cấu hình repo có thể chạy lệnh ngoài.
const HARDEN = ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-c', 'protocol.ext.allow=never'];

function gitEnv() {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_PAGER: 'cat', GIT_ASKPASS: '', GCM_INTERACTIVE: 'never' };
  delete env.GIT_EXTERNAL_DIFF;
  return env;
}

function run(root, args, { timeout = READ_TIMEOUT_MS, env } = {}) {
  return new Promise((resolve, reject) => {
    execFile('git', [...HARDEN, ...args], { cwd: root, timeout, maxBuffer: MAX_BUFFER, windowsHide: true, env: env || gitEnv(), encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err && err.code === 'ENOENT') return reject(new Error('Không tìm thấy lệnh `git` trên máy. Hãy cài Git (git-scm.com) rồi mở lại Amee.'));
      if (err && err.killed) return reject(new Error('Lệnh git quá thời gian cho phép và đã bị dừng.'));
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || ''), code: err ? (typeof err.code === 'number' ? err.code : 1) : 0 });
    });
  });
}

const CODE_LABEL = { M: 'sửa', A: 'thêm', D: 'xoá', R: 'đổi tên', C: 'sao chép', T: 'đổi kiểu', U: 'xung đột' };

/** Đường dẫn bị chặn vì nhạy cảm/không an toàn (cùng luật với workspace). */
function isBlockedPath(root, rel) {
  try { workspace.resolveWriteTarget(root, rel); return false; } catch { return true; }
}

/** Parse đầu ra `git status --porcelain=v1 -z -b`. Thuần hàm để test. */
function parseStatus(raw, prefix = '') {
  const recs = String(raw || '').split('\0');
  const out = { branch: '', detached: false, ahead: 0, behind: 0, noCommits: false, files: [], outside: 0 };
  const pre = prefix ? prefix.replace(/\\/g, '/') : '';
  const strip = p => (pre ? (p.startsWith(pre) ? p.slice(pre.length) : null) : p);
  let i = 0;
  while (i < recs.length) {
    const rec = recs[i++];
    if (!rec) continue;
    if (rec.startsWith('## ')) {
      const b = rec.slice(3);
      if (/^No commits yet on /.test(b)) { out.noCommits = true; out.branch = b.replace(/^No commits yet on /, ''); }
      else if (/^HEAD \(no branch\)/.test(b)) { out.detached = true; out.branch = 'HEAD (không thuộc nhánh nào)'; }
      else {
        out.branch = b.split('...')[0].split(' ')[0];
        const a = /ahead (\d+)/.exec(b), bh = /behind (\d+)/.exec(b);
        out.ahead = a ? parseInt(a[1], 10) : 0;
        out.behind = bh ? parseInt(bh[1], 10) : 0;
      }
      continue;
    }
    if (rec.length < 4) continue;
    const xy = rec.slice(0, 2);
    const full = rec.slice(3);
    let orig = null;
    if (/[RC]/.test(xy)) orig = recs[i++] || null;
    const p = strip(full);
    if (p === null) { out.outside++; continue; }
    const origRel = orig === null ? null : strip(orig);
    if (out.files.length >= MAX_FILES) { out.truncated = true; continue; }
    const untracked = xy === '??';
    const conflict = xy === 'DD' || xy === 'AU' || xy === 'UD' || xy === 'UA' || xy === 'DU' || xy === 'AA' || xy === 'UU';
    const code = untracked ? '??' : (xy[0] !== ' ' && xy[0] !== '?' ? xy[0] : xy[1]);
    out.files.push({
      path: p, origPath: origRel, xy, untracked, conflict,
      staged: !untracked && xy[0] !== ' ' && xy[0] !== '?',
      unstaged: !untracked && xy[1] !== ' ' && xy[1] !== '?',
      label: untracked ? 'mới (chưa theo dõi)' : conflict ? 'xung đột' : (CODE_LABEL[code] || code)
    });
  }
  return out;
}

async function repoInfo(root) {
  const inside = await run(root, ['rev-parse', '--is-inside-work-tree']);
  if (inside.code !== 0 || inside.stdout.trim() !== 'true') return null;
  const pre = await run(root, ['rev-parse', '--show-prefix']);
  return { prefix: pre.code === 0 ? pre.stdout.trim() : '' };
}

/** Trạng thái kho: { repo:false } nếu không phải kho git. */
async function status(root) {
  const info = await repoInfo(root);
  if (!info) return { repo: false, files: [], reason: 'Thư mục dự án không nằm trong một kho git.' };
  const r = await run(root, ['status', '--porcelain=v1', '-z', '-b', '--untracked-files=all']);
  if (r.code !== 0) throw new Error(`git status lỗi: ${r.stderr.trim() || 'không rõ'}`);
  const s = parseStatus(r.stdout, info.prefix);
  s.files = s.files.map(f => ({ ...f, blocked: isBlockedPath(root, f.path) }));
  return { repo: true, prefix: info.prefix, ...s };
}

function clipDiff(text) {
  return text.length > MAX_DIFF_CHARS ? text.slice(0, MAX_DIFF_CHARS) + `\n… [đã cắt ${text.length - MAX_DIFF_CHARS} ký tự]` : text;
}

/** Diff của một file (hoặc toàn bộ nếu không có path). File mới chưa theo dõi: dựng diff "từ rỗng". */
async function diff(root, { path: rel = '', staged = false } = {}) {
  const info = await repoInfo(root);
  if (!info) throw new Error('Thư mục dự án không nằm trong một kho git.');
  const relPath = String(rel || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (relPath) {
    if (isBlockedPath(root, relPath)) throw new Error('Đường dẫn này bị chặn vì lý do riêng tư/an toàn.');
    const st = await status(root);
    const f = st.files.find(x => x.path === relPath);
    if (f && f.untracked) {
      const { content } = workspace.readProjectFile(root, relPath);
      const d = unifiedDiff('', content.replace(/\r\n/g, '\n'), { label: relPath });
      return { path: relPath, untracked: true, diff: clipDiff(d.diff) };
    }
  }
  const args = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', ...(staged ? ['--cached'] : []), ...(relPath ? ['--', relPath] : [])];
  const r = await run(root, args);
  if (r.code !== 0) throw new Error(`git diff lỗi: ${r.stderr.trim() || 'không rõ'}`);
  return { path: relPath, untracked: false, diff: clipDiff(r.stdout) };
}

/** Kiểm tra yêu cầu commit và trả về danh sách đường dẫn chính xác sẽ được commit. KHÔNG có tác dụng phụ. */
async function planCommit(root, { message, paths }) {
  const msg = String(message == null ? '' : message).replace(/\r\n/g, '\n').trim();
  if (!msg) throw new Error('Thiếu thông điệp commit.');
  if (msg.length > MAX_MESSAGE) throw new Error(`Thông điệp commit quá dài (tối đa ${MAX_MESSAGE} ký tự).`);
  if (msg.includes('\0')) throw new Error('Thông điệp commit không hợp lệ.');
  if (!Array.isArray(paths) || !paths.length) throw new Error('Hãy chọn ít nhất một file để commit (liệt kê tường minh từng đường dẫn).');
  if (paths.length > MAX_COMMIT_PATHS) throw new Error(`Tối đa ${MAX_COMMIT_PATHS} file mỗi commit.`);
  const st = await status(root);
  if (!st.repo) throw new Error(st.reason);
  const byPath = new Map(st.files.map(f => [f.path, f]));
  const chosen = [];       // đường dẫn đưa vào `git commit -- ...` (gồm cả phía cũ của đổi tên)
  const addPaths = [];     // chỉ những file còn thay đổi CHƯA staged/chưa theo dõi mới cần `git add` (đã staged hoàn toàn thì add sẽ lỗi pathspec)
  const seen = new Set();
  for (const raw of paths) {
    const p = String(raw == null ? '' : raw).trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!p || p.includes('\0')) throw new Error('Đường dẫn trống hoặc không hợp lệ.');
    const f = byPath.get(p);
    if (!f) throw new Error(`"${p}" không có thay đổi nào trong git status (hoặc nằm ngoài project).`);
    if (f.blocked) throw new Error(`"${p}" bị chặn vì lý do riêng tư/an toàn (file nhạy cảm hoặc đi qua symlink) nên không được commit qua Amee.`);
    if (f.conflict) throw new Error(`"${p}" đang xung đột; hãy giải quyết xung đột trước.`);
    for (const q of [p, f.origPath]) if (q && !seen.has(q)) { seen.add(q); chosen.push(q); }
    if ((f.untracked || f.unstaged) && !addPaths.includes(p)) addPaths.push(p);
  }
  return { message: msg, paths: chosen, addPaths, files: paths.map(p => byPath.get(String(p).trim().replace(/\\/g, '/').replace(/^\.\//, ''))), branch: st.branch, detached: st.detached };
}

let emptyHooksDir = null;
function noHooksDir() {
  if (!emptyHooksDir) {
    emptyHooksDir = path.join(os.tmpdir(), 'gps-empty-hooks');
    try { fs.mkdirSync(emptyHooksDir, { recursive: true }); } catch { /* dùng tạm đường dẫn này; git bỏ qua nếu không tồn tại */ }
  }
  return emptyHooksDir;
}

/**
 * Tạo commit. Người gọi PHẢI đã có sự duyệt của người dùng. Không push. Hook mặc định tắt (hooks=true để bật).
 * @returns {{ ok:boolean, hash:string, summary:string, output:string, files:number }}
 */
async function commit(root, { message, paths, hooks = false }) {
  const plan = await planCommit(root, { message, paths });
  if (plan.addPaths.length) {
    const add = await run(root, ['add', '--', ...plan.addPaths], { timeout: COMMIT_TIMEOUT_MS });
    if (add.code !== 0) throw new Error(`git add lỗi: ${add.stderr.trim() || add.stdout.trim() || 'không rõ'}`);
  }
  const hookArgs = hooks ? [] : ['-c', `core.hooksPath=${noHooksDir()}`];
  const c = await run(root, [...hookArgs, 'commit', '-m', plan.message, '--', ...plan.paths], { timeout: COMMIT_TIMEOUT_MS });
  const output = (c.stdout + (c.stderr ? '\n' + c.stderr : '')).trim();
  if (c.code !== 0) throw new Error(`git commit lỗi (exit ${c.code}): ${output || 'không rõ'}`);
  const head = await run(root, ['rev-parse', '--short', 'HEAD']);
  workspace.clearScanCache();
  return { ok: true, hash: head.code === 0 ? head.stdout.trim() : '', summary: plan.message.split('\n')[0].slice(0, 120), output: output.slice(0, 4000), files: plan.paths.length };
}

/* ---------- git worktree cô lập cho phiên Agent song song (nằm NGOÀI thư mục dự án) ---------- */
function assertOutsideProject(mainRoot, targetDir) {
  if (!mainRoot || !targetDir || !path.isAbsolute(targetDir)) throw new Error('Đường dẫn worktree không hợp lệ.');
  let realMain = path.resolve(mainRoot);
  try { realMain = fs.realpathSync(mainRoot); } catch { /* ignore */ }
  const absTarget = path.resolve(targetDir);
  const rel1 = path.relative(realMain, absTarget);
  const rel2 = path.relative(absTarget, realMain);
  if (rel1 === '' || (!rel1.startsWith('..') && !path.isAbsolute(rel1)) || rel2 === '' || (!rel2.startsWith('..') && !path.isAbsolute(rel2))) {
    throw new Error('Thư mục worktree phải nằm hoàn toàn NGOÀI thư mục dự án.');
  }
  return absTarget;
}

/** Gỡ sạch một worktree tạm ngoài dự án (không chạm vào nhánh hay working tree của dự án chính). */
async function removeWorktree(mainRoot, targetDir) {
  const absTarget = assertOutsideProject(mainRoot, targetDir);
  if (mainRoot && fs.existsSync(mainRoot)) {
    try { await run(mainRoot, ['worktree', 'remove', '--force', absTarget], { timeout: COMMIT_TIMEOUT_MS }); } catch { /* ignore */ }
    try { await run(mainRoot, ['worktree', 'prune'], { timeout: READ_TIMEOUT_MS }); } catch { /* ignore */ }
  }
  try { fs.rmSync(absTarget, { recursive: true, force: true }); } catch { /* ignore */ }
  return true;
}

/**
 * Tạo một git worktree cô lập tại `targetDir` (ngoài project, detached HEAD), đồng bộ cả các file đang sửa chưa commit
 * từ `mainRoot` (qua bộ lọc an toàn của workspace.scanProject) và chụp bảng băm `baseline` để biết chính xác file nào do phiên này sửa.
 */
async function createWorktree(mainRoot, targetDir) {
  const absTarget = assertOutsideProject(mainRoot, targetDir);
  const st = await status(mainRoot);
  if (!st.repo) throw new Error(st.reason || 'Dự án không phải kho git nên chưa tạo được git worktree cô lập.');
  if (st.noCommits) throw new Error('Kho git chưa có commit đầu tiên (HEAD) nên chưa tạo được worktree cô lập.');
  if (fs.existsSync(absTarget)) throw new Error(`Worktree đã tồn tại, bản sửa được giữ tại ${absTarget}.`);
  fs.mkdirSync(path.dirname(absTarget), { recursive: true });
  const add = await run(mainRoot, ['worktree', 'add', '--detach', absTarget, 'HEAD'], { timeout: COMMIT_TIMEOUT_MS });
  if (add.code !== 0) throw new Error(`Không tạo được git worktree: ${add.stderr.trim() || add.stdout.trim() || 'không rõ'}`);

  // Đồng bộ trạng thái working tree hiện tại (các file văn bản an toàn trong chỉ mục) sang worktree để phiên mới thấy đúng code mới nhất.
  const mainIndex = workspace.scanProject(mainRoot);
  const mainSet = new Set();
  const baseline = {};
  for (const f of mainIndex.files) {
    let content;
    try { content = workspace.readProjectFile(mainRoot, f.path).content; } catch { continue; }
    mainSet.add(f.path);
    let wtContent = null;
    try { wtContent = workspace.readProjectFile(absTarget, f.path).content; } catch { wtContent = null; }
    if (wtContent !== content) {
      try { workspace.writeProjectFile(absTarget, f.path, content); } catch { continue; }
    }
    baseline[f.path] = sha256(content);
  }
  const wtIndex = workspace.scanProject(absTarget);
  for (const f of wtIndex.files) {
    if (!mainSet.has(f.path)) {
      try { workspace.removeProjectFile(absTarget, f.path); } catch { /* ignore */ }
    }
  }
  workspace.clearScanCache();
  return { path: absTarget, branch: st.branch, baseline };
}

/**
 * So sánh những file đã bị thay đổi trong worktree (so với `baseline` lúc mở worktree) đối chiếu với `mainRoot` hiện tại.
 */
function diffWorktree(mainRoot, wtDir, baseline = {}) {
  const absTarget = assertOutsideProject(mainRoot, wtDir);
  if (!fs.existsSync(absTarget)) throw new Error('Thư mục worktree không còn tồn tại.');
  workspace.clearScanCache();
  const wtIndex = workspace.scanProject(absTarget);
  const wtMap = new Map();
  for (const f of wtIndex.files) {
    try { wtMap.set(f.path, workspace.readProjectFile(absTarget, f.path).content); } catch { /* skip binary/excluded */ }
  }
  const candidatePaths = new Set([...Object.keys(baseline || {}), ...wtMap.keys()]);
  const files = [];
  const diffs = [];
  for (const rel of [...candidatePaths].sort()) {
    const baseHash = baseline && baseline[rel] ? baseline[rel] : null;
    const wtContent = wtMap.has(rel) ? wtMap.get(rel) : null;
    const wtHash = wtContent !== null ? sha256(wtContent) : null;
    // Bỏ qua những file mà phiên worktree này không hề đụng tới.
    if (wtHash === baseHash) continue;
    let mainContent = null;
    try { mainContent = workspace.readProjectFile(mainRoot, rel).content; } catch { mainContent = null; }
    if (mainContent === wtContent) continue;
    const kind = mainContent === null ? 'added' : wtContent === null ? 'deleted' : 'modified';
    const d = unifiedDiff((mainContent || '').replace(/\r\n/g, '\n'), (wtContent || '').replace(/\r\n/g, '\n'), { label: rel });
    files.push({ path: rel, status: kind, added: d.added, removed: d.removed, diff: clipDiff(d.diff) });
    if (d.diff) diffs.push(d.diff);
  }
  return { files, diff: clipDiff(diffs.join('\n')) };
}

/**
 * Áp dụng các thay đổi từ worktree cô lập vào thư mục dự án chính, ghi checkpoint theo một mốc chung để hoàn tác được 1 chạm.
 */
function applyWorktree(mainRoot, wtDir, baseline = {}, checkpoints = null, slot = 's2') {
  const changes = diffWorktree(mainRoot, wtDir, baseline);
  if (!changes.files.length) throw new Error('Worktree này chưa có thay đổi nào khác với thư mục dự án chính.');
  const milestoneId = `ms_wt_${Date.now().toString(36)}`;
  const milestoneLabel = `Áp dụng worktree phiên ${slot}`;
  const paths = [];
  for (const f of changes.files) {
    if (f.status === 'deleted') {
      let existing = null;
      try { existing = workspace.readProjectFile(mainRoot, f.path).content; } catch { existing = null; }
      if (existing !== null) {
        if (checkpoints) checkpoints.record(mainRoot, f.path, existing, '', { source: 'worktree', note: `worktree ${slot}`, deleted: true, milestoneId, milestoneLabel });
        workspace.removeProjectFile(mainRoot, f.path);
      }
      delete baseline[f.path];
    } else {
      const wtContent = workspace.readProjectFile(wtDir, f.path).content;
      const res = workspace.writeProjectFile(mainRoot, f.path, wtContent);
      if (checkpoints) checkpoints.record(mainRoot, res.path, res.previous, wtContent, { source: 'worktree', note: `worktree ${slot}`, milestoneId, milestoneLabel });
      baseline[f.path] = sha256(wtContent);
    }
    paths.push(f.path);
  }
  workspace.clearScanCache();
  return { applied: paths.length, paths, milestoneId };
}

module.exports = { status, diff, planCommit, commit, createWorktree, removeWorktree, diffWorktree, applyWorktree, parseStatus, isBlockedPath, HARDEN, MAX_COMMIT_PATHS, MAX_MESSAGE };
