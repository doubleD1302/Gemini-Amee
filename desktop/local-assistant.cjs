'use strict';
/**
 * Trợ lý gợi ý cục bộ — chạy HOÀN TOÀN trên máy: không gọi mạng, không gọi model, không gửi gì cho Gemini.
 *
 * Đọc đặc điểm thư mục đang mở (ngôn ngữ, framework, test, README, CI, file lớn, ghi chú TODO/FIXME,
 * thay đổi git chưa commit, kế hoạch Agent còn dở, câu đã hỏi gần đây) rồi dựng:
 *   - lời chào + một dòng tình trạng riêng cho thư mục đó;
 *   - 3–4 gợi ý prompt chấm điểm theo tín hiệu, tránh trùng câu đã hỏi;
 *   - file liên quan khi đang gõ (BM25 có sẵn trong workspace).
 * Học từ lượt bấm: đếm số lần hiện/bấm từng loại gợi ý theo dự án (khoá = băm đường dẫn, không lưu đường dẫn)
 * trong userData/assistant.json — NGOÀI project. Chỉ khi người dùng bấm Gửi thì nội dung prompt mới rời máy.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_TODO_FILES = 400;
const MAX_TODO_BYTES = 6 * 1024 * 1024;
const MAX_SUGGESTIONS = 4;
const SHOWN_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_STATS_PROJECTS = 200;
const MAX_STATS_BYTES = 256 * 1024;

const SOURCE_EXT = new Set(['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'vue', 'svelte', 'py', 'rs', 'go', 'java', 'kt', 'cs', 'cpp', 'cc', 'c', 'h', 'hpp', 'rb', 'php', 'swift', 'dart', 'scala', 'lua']);
const LANG_NAME = { js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript', vue: 'Vue', svelte: 'Svelte', py: 'Python', rs: 'Rust', go: 'Go', java: 'Java', kt: 'Kotlin', cs: 'C#', cpp: 'C++', cc: 'C++', c: 'C', h: 'C', hpp: 'C++', rb: 'Ruby', php: 'PHP', swift: 'Swift', dart: 'Dart', scala: 'Scala', lua: 'Lua' };
// Chỉ đếm ghi chú nằm trong chú thích (//, #, /*, *, <!--, --), không đếm chữ TODO trong chuỗi/mã.
const TODO_RE = /(?:\/\/|#|\/\*|^\s*\*|<!--|--)\s*(?:TODO|FIXME|HACK|XXX)\b/gm;
const TEST_RE = /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i;

const clip = (s, n) => { const t = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const extOf = p => { const m = /\.([a-z0-9]+)$/i.exec(p); return m ? m[1].toLowerCase() : ''; };
const projectKey = root => crypto.createHash('sha256').update(String(root).toLowerCase()).digest('hex').slice(0, 16);

function readSmall(root, rel, max = 256 * 1024) {
  try {
    const full = path.join(root, rel);
    const st = fs.lstatSync(full);
    if (!st.isFile() || st.size > max) return null;
    const buf = fs.readFileSync(full);
    return buf.includes(0) ? null : buf.toString('utf8');
  } catch { return null; }
}

/** Đặc điểm dự án — chỉ dùng danh sách file đã lọc của workspace (bỏ .env/khoá/thư mục build), đọc tệp văn bản nhỏ. */
function profileProject(root, index, opts = {}) {
  const files = Array.isArray(index && index.files) ? index.files : [];
  const paths = new Set(files.map(f => f.path));
  const has = p => paths.has(p);
  const langCount = {};
  const source = [];
  for (const f of files) {
    const ext = extOf(f.path);
    if (!SOURCE_EXT.has(ext)) continue;
    source.push(f);
    const name = LANG_NAME[ext];
    if (name) langCount[name] = (langCount[name] || 0) + f.size;
  }
  const languages = Object.entries(langCount).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n);

  let pkg = null;
  if (has('package.json')) { try { pkg = JSON.parse(readSmall(root, 'package.json') || 'null'); } catch { pkg = null; } }
  const deps = pkg && typeof pkg === 'object' ? { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) } : {};
  const dep = n => Object.prototype.hasOwnProperty.call(deps, n);
  const scripts = pkg && pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  const pyText = (readSmall(root, 'pyproject.toml') || '') + '\n' + (readSmall(root, 'requirements.txt') || '');
  const py = name => new RegExp(`(^|[^a-z0-9_-])${name}([^a-z0-9_-]|$)`, 'im').test(pyText);
  let extManifest = null;
  for (const m of ['manifest.json', 'extension/manifest.json', 'public/manifest.json']) {
    if (!has(m)) continue;
    try { const j = JSON.parse(readSmall(root, m) || 'null'); if (j && j.manifest_version) { extManifest = m; break; } } catch { /* không phải manifest extension */ }
  }

  const stack = [];
  const add = (id, label, on) => { if (on) stack.push({ id, label }); };
  add('electron', 'Electron', dep('electron'));
  add('next', 'Next.js', dep('next'));
  add('react', 'React', dep('react'));
  add('vue', 'Vue', dep('vue'));
  add('svelte', 'Svelte', dep('svelte') || dep('@sveltejs/kit'));
  add('angular', 'Angular', dep('@angular/core'));
  add('express', 'Express', dep('express'));
  add('fastify', 'Fastify', dep('fastify'));
  add('nest', 'NestJS', dep('@nestjs/core'));
  add('vite', 'Vite', dep('vite'));
  add('tailwind', 'Tailwind', dep('tailwindcss'));
  add('typescript', 'TypeScript', dep('typescript') || has('tsconfig.json'));
  add('chrome-ext', 'Chrome extension', !!extManifest);
  add('django', 'Django', py('django'));
  add('fastapi', 'FastAPI', py('fastapi'));
  add('flask', 'Flask', py('flask'));
  add('python', 'Python', !!pyText.trim() || languages.includes('Python'));
  add('rust', 'Rust', has('Cargo.toml'));
  add('go', 'Go', has('go.mod'));
  add('java', 'Java', has('pom.xml') || has('build.gradle') || has('build.gradle.kts'));
  add('dotnet', '.NET', files.some(f => /\.(csproj|sln)$/i.test(f.path)));
  add('flutter', 'Flutter', has('pubspec.yaml'));
  add('docker', 'Docker', has('Dockerfile') || has('docker-compose.yml') || has('compose.yaml'));

  const testFiles = files.filter(f => TEST_RE.test(f.path));
  const testCmd = scripts.test && !/no test specified/i.test(scripts.test) ? 'npm test' : (has('Cargo.toml') ? 'cargo test' : has('go.mod') ? 'go test ./...' : (testFiles.some(f => f.path.endsWith('.py')) ? 'pytest' : ''));
  const readme = files.find(f => /^readme(\.[a-z]+)?$/i.test(f.path));
  let ci = false;
  try { ci = fs.readdirSync(path.join(root, '.github', 'workflows')).some(n => /\.ya?ml$/i.test(n)); } catch { ci = false; }

  // File nguồn lớn nhất (đếm dòng thật cho vài file to nhất, không tính test/bản dựng sẵn)
  const big = source.filter(f => !TEST_RE.test(f.path) && !/\.min\.|(^|\/)(vendor|generated|dist)\//i.test(f.path))
    .sort((a, b) => b.size - a.size).slice(0, 3)
    .map(f => { const t = readSmall(root, f.path, 2 * 1024 * 1024); return { path: f.path, lines: t ? t.split('\n').length : Math.round(f.size / 40) }; })
    .sort((a, b) => b.lines - a.lines);

  // Ghi chú TODO/FIXME (giới hạn số tệp và tổng dung lượng đọc)
  let todoCount = 0, todoTop = null, readBytes = 0, scanned = 0;
  for (const f of source) {
    if (scanned >= (opts.maxTodoFiles || MAX_TODO_FILES) || readBytes + f.size > (opts.maxTodoBytes || MAX_TODO_BYTES)) break;
    scanned++; readBytes += f.size;
    const t = readSmall(root, f.path, 512 * 1024);
    if (!t) continue;
    const n = (t.match(TODO_RE) || []).length;
    if (!n) continue;
    todoCount += n;
    if (!todoTop || n > todoTop.count) todoTop = { path: f.path, count: n };
  }

  return {
    name: (index && index.name) || path.basename(root),
    fileCount: files.length, sourceCount: source.length, languages, stack,
    description: clip(pkg && typeof pkg.description === 'string' ? pkg.description : '', 140),
    hasReadme: !!readme, hasTests: testFiles.length > 0, testFileCount: testFiles.length, testCmd, ci,
    big, todoCount, todoTop, extManifest
  };
}

// ---- Chữ (vi/en). Nhãn ngắn hiện trên màn hình chào; prompt đầy đủ chỉ được đưa vào khung nhập. ----
const TXT = {
  vi: {
    morning: ['Chào buổi sáng', 'Buổi sáng tốt lành'], noon: ['Chào buổi trưa'], afternoon: ['Chào buổi chiều', 'Buổi chiều năng suất nhé'],
    evening: ['Chào buổi tối', 'Tối nay làm gì đây?'], late: ['Khuya rồi đấy', 'Vẫn còn thức à?'],
    subPlan: n => `Kế hoạch Agent còn ${n} việc dở`, subDirty: n => `${n} file đang thay đổi, chưa commit`, subFirst: name => `Lần đầu với ${name}? Bắt đầu bằng một câu hỏi tổng quan`,
    subTodo: n => `${n} ghi chú TODO/FIXME đang chờ`, subStack: s => s,
    resume: t => `Tiếp tục: ${t}`, resumeP: (goal, items) => `Tiếp tục kế hoạch đang dở${goal ? ` cho mục tiêu "${goal}"` : ''}. Các việc còn lại:\n${items.map(i => `- ${i}`).join('\n')}`,
    review: n => `Review ${n} thay đổi chưa commit`, reviewP: fs => `Hãy review các thay đổi chưa commit trong các file sau, tìm lỗi và rủi ro, rồi đề xuất một commit message ngắn gọn:\n${fs.map(f => `- @${f}`).join('\n')}`,
    todo: n => `Xử lý ${n} ghi chú TODO/FIXME`, todoP: (n, top) => `Dự án có ${n} ghi chú TODO/FIXME${top ? `, nhiều nhất ở @${top.path} (${top.count})` : ''}. Hãy liệt kê chúng theo mức ưu tiên và đề xuất cách xử lý từng cái.`,
    testsAdd: 'Dựng bộ test đầu tiên', testsAddP: (stack, big) => `Dự án chưa có test. Đề xuất bộ khung test phù hợp với ${stack || 'dự án này'}, rồi viết test đầu tiên${big ? ` cho @${big}` : ''}.`,
    testsRun: cmd => `Chạy ${cmd} và sửa lỗi`, testsRunP: cmd => `Chạy \`${cmd}\`, phân tích các test lỗi (nếu có) và sửa cho đến khi qua hết.`,
    split: (f, n) => `Tách ${f} (${n} dòng)`, splitP: (f, n) => `File @${f} dài ${n} dòng. Đề xuất cách tách thành các module nhỏ hơn, giữ nguyên hành vi, kèm thứ tự thực hiện an toàn.`,
    readme: 'Viết README cho dự án', readmeP: 'Dự án chưa có README. Hãy đọc mã nguồn và viết README gồm: mục đích, cài đặt, chạy, test, cấu trúc thư mục.',
    ci: 'Thêm CI chạy test tự động', ciP: cmd => `Dự án có test nhưng chưa có CI. Hãy thêm workflow GitHub Actions chạy \`${cmd || 'test'}\` cho mỗi push và pull request.`,
    overview: 'Dự án này làm gì và tổ chức ra sao?', overviewP: 'Hãy giải thích tổng quan dự án này làm gì, kiến trúc chính gồm các thành phần nào và luồng hoạt động ra sao.',
    setup: 'Cài đặt, chạy và test thế nào?', setupP: 'Hãy hướng dẫn tôi cách cài đặt môi trường và các lệnh chạy thử, kiểm thử dự án này từng bước.',
    bugs: 'Có lỗi tiềm ẩn hay chỗ nào cần sửa?', bugsP: 'Phân tích các lỗi tiềm ẩn, rủi ro bảo mật và các điểm chưa tối ưu trong dự án này kèm giải pháp khắc phục cụ thể.',
    stack: {
      electron: ['Rà soát bảo mật IPC và preload', 'Rà soát bảo mật Electron của dự án: contextIsolation, sandbox, preload chỉ mở API cần thiết, kiểm tra tham số IPC từ renderer, chặn điều hướng và mở cửa sổ lạ.'],
      'chrome-ext': ['Rà soát quyền và CSP của extension', 'Rà soát extension: quyền trong manifest có thừa không, CSP, cách nhận dữ liệu từ trang web và tin nhắn giữa content script với background.'],
      next: ['Rà soát Server/Client component', 'Rà soát cách dùng Server Component và Client Component, data fetching, cache và các chỗ "use client" không cần thiết.'],
      react: ['Tìm component nên tách hoặc render thừa', 'Tìm các React component quá lớn hoặc re-render thừa; đề xuất cách tách, memo hoá và tổ chức state hợp lý hơn.'],
      express: ['Kiểm tra validate input ở các route', 'Rà soát các route API: validate input, xử lý lỗi, xác thực/phân quyền và các chỗ có thể bị injection.'],
      fastify: ['Kiểm tra schema và xử lý lỗi route', 'Rà soát các route Fastify: schema validate, xử lý lỗi, xác thực và hiệu năng.'],
      nest: ['Rà soát module, DTO và guard', 'Rà soát cấu trúc NestJS: module, DTO validate, guard phân quyền và xử lý ngoại lệ.'],
      django: ['Rà soát model, migration và view', 'Rà soát dự án Django: model và migration, bảo mật view (CSRF, phân quyền), truy vấn N+1.'],
      fastapi: ['Rà soát endpoint và model Pydantic', 'Rà soát các endpoint FastAPI: model Pydantic, dependency, xử lý lỗi và bảo mật.'],
      flask: ['Rà soát route và cấu hình Flask', 'Rà soát ứng dụng Flask: route, xử lý lỗi, cấu hình bí mật và bảo mật form.'],
      python: ['Thêm type hints và xử lý lỗi', 'Đề xuất thêm type hints ở các hàm chính và rà soát cách xử lý ngoại lệ trong dự án Python này.'],
      rust: ['Giảm unwrap()/expect() có thể panic', 'Tìm các chỗ unwrap()/expect() có thể panic trong mã Rust và đề xuất xử lý lỗi bằng Result phù hợp.'],
      go: ['Rà soát xử lý lỗi và goroutine', 'Rà soát mã Go: lỗi bị bỏ qua, goroutine có thể rò rỉ, dùng context và đóng tài nguyên.'],
      typescript: ['Tìm chỗ dùng any và kiểu lỏng', 'Tìm các chỗ dùng any, ép kiểu as hoặc kiểu quá lỏng trong mã TypeScript và đề xuất kiểu chặt hơn.'],
      docker: ['Tối ưu Dockerfile', 'Tối ưu Dockerfile: thứ tự layer để tận dụng cache, multi-stage build, giảm kích thước image và chạy bằng user không phải root.']
    }
  },
  en: {
    morning: ['Good morning', 'Morning'], noon: ['Good afternoon'], afternoon: ['Good afternoon', 'Hope the afternoon goes well'],
    evening: ['Good evening', 'What are we building tonight?'], late: ['Working late', 'Still up?'],
    subPlan: n => `The Agent plan has ${n} unfinished step${n === 1 ? '' : 's'}`, subDirty: n => `${n} changed file${n === 1 ? '' : 's'} not committed yet`, subFirst: name => `New to ${name}? Start with an overview question`,
    subTodo: n => `${n} TODO/FIXME note${n === 1 ? '' : 's'} waiting`, subStack: s => s,
    resume: t => `Continue: ${t}`, resumeP: (goal, items) => `Continue the unfinished plan${goal ? ` for the goal "${goal}"` : ''}. Remaining steps:\n${items.map(i => `- ${i}`).join('\n')}`,
    review: n => `Review ${n} uncommitted change${n === 1 ? '' : 's'}`, reviewP: fs => `Review the uncommitted changes in these files, look for bugs and risks, then suggest a short commit message:\n${fs.map(f => `- @${f}`).join('\n')}`,
    todo: n => `Work through ${n} TODO/FIXME notes`, todoP: (n, top) => `The project has ${n} TODO/FIXME notes${top ? `, most in @${top.path} (${top.count})` : ''}. List them by priority and suggest how to handle each one.`,
    testsAdd: 'Set up the first tests', testsAddP: (stack, big) => `The project has no tests. Suggest a test setup that fits ${stack || 'this project'}, then write the first test${big ? ` for @${big}` : ''}.`,
    testsRun: cmd => `Run ${cmd} and fix failures`, testsRunP: cmd => `Run \`${cmd}\`, analyse any failing tests and fix them until everything passes.`,
    split: (f, n) => `Split ${f} (${n} lines)`, splitP: (f, n) => `@${f} is ${n} lines long. Suggest how to split it into smaller modules without changing behaviour, with a safe order of steps.`,
    readme: 'Write a README', readmeP: 'The project has no README. Read the code and write one covering purpose, setup, running, testing and folder structure.',
    ci: 'Add CI to run the tests', ciP: cmd => `The project has tests but no CI. Add a GitHub Actions workflow that runs \`${cmd || 'the tests'}\` on every push and pull request.`,
    overview: 'What does this project do and how is it organised?', overviewP: 'Explain what this project does, its main components and how they work together.',
    setup: 'How do I set up, run and test it?', setupP: 'Walk me through setting up the environment and the commands to run and test this project, step by step.',
    bugs: 'Any hidden bugs or things to fix?', bugsP: 'Analyse likely bugs, security risks and weak spots in this project, with concrete fixes.',
    stack: {
      electron: ['Review Electron IPC and preload security', 'Review the Electron security setup: contextIsolation, sandbox, a minimal preload API, validation of IPC arguments from the renderer, and blocking unexpected navigation or windows.'],
      'chrome-ext': ['Review extension permissions and CSP', 'Review the extension: unnecessary manifest permissions, CSP, how page data is received and messaging between content script and background.'],
      next: ['Review Server/Client components', 'Review the use of Server and Client Components, data fetching, caching and unnecessary "use client" directives.'],
      react: ['Find components to split or re-renders to cut', 'Find React components that are too large or re-render needlessly; suggest how to split them, memoise and organise state better.'],
      express: ['Check input validation on routes', 'Review the API routes: input validation, error handling, authentication/authorisation and possible injection points.'],
      fastify: ['Check route schemas and error handling', 'Review the Fastify routes: schema validation, error handling, authentication and performance.'],
      nest: ['Review modules, DTOs and guards', 'Review the NestJS structure: modules, DTO validation, authorisation guards and exception handling.'],
      django: ['Review models, migrations and views', 'Review the Django project: models and migrations, view security (CSRF, permissions) and N+1 queries.'],
      fastapi: ['Review endpoints and Pydantic models', 'Review the FastAPI endpoints: Pydantic models, dependencies, error handling and security.'],
      flask: ['Review Flask routes and config', 'Review the Flask app: routes, error handling, secret configuration and form security.'],
      python: ['Add type hints and error handling', 'Suggest type hints for the main functions and review exception handling in this Python project.'],
      rust: ['Reduce unwrap()/expect() panics', 'Find unwrap()/expect() calls that could panic in the Rust code and suggest proper Result-based handling.'],
      go: ['Review error handling and goroutines', 'Review the Go code: ignored errors, possible goroutine leaks, context use and resource cleanup.'],
      typescript: ['Find any and loose types', 'Find uses of any, as-casts and overly loose types in the TypeScript code and suggest stricter types.'],
      docker: ['Optimise the Dockerfile', 'Optimise the Dockerfile: layer order for caching, multi-stage builds, smaller images and a non-root user.']
    }
  }
};
const STACK_SCORE = { electron: 58, 'chrome-ext': 56, next: 54, react: 50, express: 56, fastify: 54, nest: 54, django: 56, fastapi: 55, flask: 54, python: 46, rust: 55, go: 54, typescript: 42, docker: 44 };

function timeSlot(hour) {
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 14) return 'noon';
  if (hour >= 14 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 23) return 'evening';
  return 'late';
}
/** Chọn ổn định theo ngày + dự án: không nhảy chữ mỗi lần vẽ lại, nhưng đổi qua từng ngày. */
function pick(list, seed) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}
const words = s => new Set(String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').split(/[^a-z0-9]+/).filter(w => w.length > 2));
function overlap(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}

/**
 * Dựng lời chào + gợi ý từ đặc điểm dự án và các tín hiệu khác. Hàm thuần (dễ test).
 * signals: { dirty: string[], plan: {goal, items:string[]}, recentQuestions: string[] }
 * stats: { project: {kind: {shown, picked}}, global: {kind: {shown, picked}} }
 */
function buildSuggestions(profile, signals = {}, stats = {}, { lang = 'vi', now = new Date(), key = '' } = {}) {
  const T = TXT[lang === 'en' ? 'en' : 'vi'];
  const dirty = Array.isArray(signals.dirty) ? signals.dirty.slice(0, 8) : [];
  const planItems = signals.plan && Array.isArray(signals.plan.items) ? signals.plan.items.filter(Boolean).slice(0, 8) : [];
  const recent = Array.isArray(signals.recentQuestions) ? signals.recentQuestions.filter(q => typeof q === 'string' && q.trim()).slice(0, 20) : [];
  const stackLabel = profile.stack.filter(s => !['python'].includes(s.id) || profile.stack.length === 1).slice(0, 3).map(s => s.label).join(' · ') || profile.languages.join(' · ');
  const cands = [];
  const push = (kind, label, prompt, mode, base, why) => cands.push({ kind, label: clip(label, 64), prompt, mode, base, why });

  if (planItems.length) push('resume-plan', T.resume(clip(planItems[0], 48)), T.resumeP(clip(signals.plan.goal || '', 120), planItems), 'agent', 96, 'plan');
  if (dirty.length) push('review-changes', T.review(dirty.length), T.reviewP(dirty), 'chat', 82 + Math.min(8, dirty.length), 'git');
  if (profile.todoCount > 0) push('todos', T.todo(profile.todoCount), T.todoP(profile.todoCount, profile.todoTop), 'chat', 58 + Math.min(18, profile.todoCount), 'todo');
  if (!profile.hasTests && profile.sourceCount > 3) push('tests-add', T.testsAdd, T.testsAddP(stackLabel, profile.big[0] && profile.big[0].path), 'agent', 66, 'tests');
  if (profile.hasTests && profile.testCmd) push('tests-run', T.testsRun(profile.testCmd), T.testsRunP(profile.testCmd), 'agent', 52, 'tests');
  const big = profile.big[0];
  if (big && big.lines >= 600) push('split-big', T.split(path.posix.basename(big.path), big.lines), T.splitP(big.path, big.lines), 'chat', 48 + Math.min(14, Math.floor(big.lines / 300)), 'size');
  if (!profile.hasReadme && profile.sourceCount > 0) push('readme', T.readme, T.readmeP, 'agent', 64, 'docs');
  if (profile.hasTests && !profile.ci) push('ci', T.ci, T.ciP(profile.testCmd), 'agent', 38, 'ci');
  let stackAdded = 0;
  for (const s of profile.stack) {
    const tpl = T.stack[s.id];
    if (!tpl || stackAdded >= 2) continue;
    push('stack:' + s.id, tpl[0], tpl[1], 'chat', STACK_SCORE[s.id] || 45, 'stack');
    stackAdded++;
  }
  push('overview', T.overview, T.overviewP, 'chat', recent.length ? 30 : 70, 'generic');
  push('setup', T.setup, T.setupP, 'chat', 32, 'generic');
  push('bugs', T.bugs, T.bugsP, 'chat', 36, 'generic');

  // Học từ lượt bấm + tránh lặp câu đã hỏi gần đây
  const projStats = (stats && stats.project) || {};
  const globalStats = (stats && stats.global) || {};
  for (const c of cands) {
    const p = projStats[c.kind] || { shown: 0, picked: 0 };
    const g = globalStats[c.kind] || { shown: 0, picked: 0 };
    let score = c.base;
    score += 16 * (p.picked / (p.picked + 2));                       // hay bấm ở dự án này
    score += 6 * (g.picked / (g.picked + 4));                        // thói quen chung
    score -= Math.min(18, 2 * Math.max(0, p.shown - 3 * p.picked - 4)); // hiện nhiều lần mà không bấm ⇒ lùi dần
    const asked = recent.reduce((m, q) => Math.max(m, overlap(q, c.prompt)), 0);
    if (asked >= 0.6) score -= 30;                                   // vừa hỏi điều tương tự
    c.score = Math.round(score);
  }
  cands.sort((a, b) => b.score - a.score);
  const out = [];
  const usedWhy = new Map();
  for (const c of cands) {
    if (out.length >= MAX_SUGGESTIONS) break;
    const n = usedWhy.get(c.why) || 0;
    if (n >= (c.why === 'generic' ? 2 : 1)) continue;               // đa dạng: mỗi loại tín hiệu một gợi ý
    usedWhy.set(c.why, n + 1);
    out.push({ id: c.kind, label: c.label, prompt: c.prompt, mode: c.mode, why: c.why });
  }

  const slot = timeSlot(now.getHours());
  const seed = `${key}:${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const title = pick(T[slot], seed);
  const subtitle = planItems.length ? T.subPlan(planItems.length)
    : dirty.length ? T.subDirty(signals.dirtyCount || dirty.length)
    : !recent.length ? T.subFirst(profile.name)
    : profile.todoCount >= 5 ? T.subTodo(profile.todoCount)
    : T.subStack(stackLabel);
  return {
    greeting: { title, subtitle: clip(subtitle, 120) },
    stack: profile.stack.slice(0, 4).map(s => s.label),
    suggestions: out
  };
}

/** Thống kê học từ lượt bấm, lưu NGOÀI project; dữ liệu đĩa được kiểm tra lại khi đọc. */
class AssistantStats {
  constructor(file, { now = () => Date.now() } = {}) {
    this.file = file;
    this.now = now;
    this.data = { projects: {}, global: {}, shownAt: {} };
    this._load();
  }
  _load() {
    try {
      const st = fs.statSync(this.file);
      if (st.size > MAX_STATS_BYTES) return;
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const cleanMap = m => {
        const out = {};
        if (!m || typeof m !== 'object') return out;
        for (const [k, v] of Object.entries(m).slice(0, 64)) {
          if (!/^[a-z][a-z0-9:-]{0,40}$/.test(k) || !v || typeof v !== 'object') continue;
          const n = x => (Number.isInteger(x) && x >= 0 && x < 1e6 ? x : 0);
          out[k] = { shown: n(v.shown), picked: n(v.picked) };
        }
        return out;
      };
      for (const [pk, m] of Object.entries(raw.projects || {}).slice(0, MAX_STATS_PROJECTS)) if (/^[0-9a-f]{16}$/.test(pk)) this.data.projects[pk] = cleanMap(m);
      this.data.global = cleanMap(raw.global);
    } catch { /* tệp hỏng/không có ⇒ bắt đầu lại */ }
  }
  _save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ projects: this.data.projects, global: this.data.global }));
      fs.renameSync(tmp, this.file);
    } catch { /* không lưu được thì thôi, gợi ý vẫn chạy */ }
  }
  forProject(pk) { return { project: this.data.projects[pk] || {}, global: this.data.global }; }
  _bump(pk, kind, field) {
    if (!/^[0-9a-f]{16}$/.test(pk) || !/^[a-z][a-z0-9:-]{0,40}$/.test(kind)) return false;
    const proj = this.data.projects[pk] || (this.data.projects[pk] = {});
    const keys = Object.keys(this.data.projects);
    if (keys.length > MAX_STATS_PROJECTS) delete this.data.projects[keys[0]];
    for (const m of [proj, this.data.global]) { const e = m[kind] || (m[kind] = { shown: 0, picked: 0 }); e[field]++; }
    return true;
  }
  /** Ghi "đã hiện" tối đa mỗi 10 phút cho một dự án, để vẽ lại giao diện không làm sai thống kê. */
  shown(pk, kinds) {
    const t = this.now();
    if (this.data.shownAt[pk] && t - this.data.shownAt[pk] < SHOWN_COOLDOWN_MS) return false;
    this.data.shownAt[pk] = t;
    let any = false;
    for (const k of kinds) any = this._bump(pk, k, 'shown') || any;
    if (any) this._save();
    return any;
  }
  picked(pk, kind) {
    const ok = this._bump(pk, kind, 'picked');
    if (ok) this._save();
    return ok;
  }
}

/** Ghép mọi thứ cho main.cjs. Không ném lỗi ra ngoài: thiếu tín hiệu nào thì bỏ tín hiệu đó. */
class LocalAssistant {
  constructor({ workspace, git, sessions, statsFile, now = () => new Date() }) {
    this.workspace = workspace;
    this.git = git;
    this.sessions = sessions;
    this.stats = new AssistantStats(statsFile);
    this.now = now;
    this.cache = new Map();   // root → { at, profile }
  }
  _profile(root) {
    const hit = this.cache.get(root);
    if (hit && Date.now() - hit.at < 60 * 1000) return hit.profile;
    const profile = profileProject(root, this.workspace.scanProject(root));
    this.cache.set(root, { at: Date.now(), profile });
    if (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value);
    return profile;
  }
  async welcome(root, { recentQuestions = [], lang = 'vi' } = {}) {
    if (!root) return null;
    const profile = this._profile(root);
    const signals = { recentQuestions: (Array.isArray(recentQuestions) ? recentQuestions : []).slice(0, 20).map(q => clip(q, 300)) };
    try {
      const st = await Promise.race([this.git.status(root), new Promise(r => setTimeout(() => r(null), 2500))]);
      if (st && st.repo && Array.isArray(st.files)) {
        const files = st.files.filter(f => !f.blocked).map(f => f.path);
        signals.dirty = files.slice(0, 8);
        signals.dirtyCount = files.length;
      }
    } catch { /* không phải repo git / git lỗi */ }
    try {
      const saved = this.sessions && this.sessions.load(root, '');
      const finished = saved && saved.run && saved.run.status === 'done';
      const items = saved && !finished && saved.plan && Array.isArray(saved.plan.items) ? saved.plan.items.filter(i => i.status !== 'done').map(i => i.text) : [];
      if (items.length) signals.plan = { goal: (saved.run && saved.run.goal) || saved.stageGoal || '', items };
    } catch { /* không có phiên lưu */ }
    const pk = projectKey(root);
    const result = buildSuggestions(profile, signals, this.stats.forProject(pk), { lang, now: this.now(), key: pk });
    this.stats.shown(pk, result.suggestions.map(s => s.id));
    return { ...result, project: profile.name, fileCount: profile.fileCount, local: true };
  }
  picked(root, kind) { return root ? this.stats.picked(projectKey(root), String(kind || '')) : false; }
  /** File liên quan tới câu đang gõ (BM25 của workspace); bỏ file đã ghim. */
  related(root, query, exclude = []) {
    const q = String(query || '').trim();
    if (!root || q.length < 8) return [];
    try {
      const skip = new Set(Array.isArray(exclude) ? exclude : []);
      const hits = this.workspace.searchCode(root, q.slice(0, 400), { limit: 6 });
      const list = Array.isArray(hits) ? hits : (hits && hits.results) || [];
      const top = list.length && Number.isFinite(list[0].score) ? list[0].score : 0;
      return list.filter(h => !Number.isFinite(h.score) || h.score >= top * 0.5).map(h => h.path).filter(p => typeof p === 'string' && !skip.has(p)).slice(0, 3);
    } catch { return []; }
  }
}

module.exports = { LocalAssistant, AssistantStats, profileProject, buildSuggestions, projectKey, timeSlot, MAX_SUGGESTIONS };
