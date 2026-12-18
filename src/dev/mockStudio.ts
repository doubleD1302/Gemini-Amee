/**
 * Mock `window.studio` CHỈ để xem giao diện trong trình duyệt thường khi phát triển (vite dev, không có Electron/preload).
 * Không được nạp trong bản build (main.tsx chỉ import khi import.meta.env.DEV và thiếu window.studio). Dữ liệu hoàn toàn giả.
 */
import type { AgentState, AppSettings, ChatSession, InboxItem, InboxSnapshot, LocalProject, ProjectLibrary, ProjectsApi, SettingsPayload, StudioApi, UpdateState } from '../types';

const files = [
  { path: 'README.md', name: 'README.md', size: 1800 },
  { path: 'package.json', name: 'package.json', size: 900 },
  { path: 'src/App.tsx', name: 'App.tsx', size: 5200 },
  { path: 'src/auth/login.ts', name: 'login.ts', size: 2100 },
  { path: 'src/auth/session.ts', name: 'session.ts', size: 1700 },
  { path: 'src/utils/format.ts', name: 'format.ts', size: 640 },
  { path: 'tests/login.test.ts', name: 'login.test.ts', size: 1200 }
];
const content: Record<string, string> = {
  'src/auth/login.ts': "import { createSession } from './session';\n\nexport async function loginUser(name: string, password: string) {\n  if (!name) throw new Error('Thiếu tên đăng nhập');\n  if (!password) throw new Error('Mật khẩu rỗng');\n  return createSession(name);\n}\n",
  'README.md': '# Demo\n\nMột dự án nhỏ để xem giao diện.\n\n- Đăng nhập\n- Phiên làm việc\n'
};

const noop = () => undefined;
const projectDemoKey = 'gps.mockProjects';
const demoProject: LocalProject = { id: 'demo', name: 'Demo app', folders: ['C:/demo-app'], pinned: true, section: '', order: null, lastOpened: 1, actions: [{ name: 'Test', command: 'npm test' }] };
let projectDemo: ProjectLibrary = { projects: [demoProject], active: { projectId: demoProject.id, root: demoProject.folders[0] } };
try {
  const saved: ProjectLibrary | null = JSON.parse(localStorage.getItem(projectDemoKey) || 'null');
  if (saved) projectDemo = { ...saved, projects: saved.projects.map(project => ({ ...project, section: project.section ?? '', order: project.order ?? null })) };
} catch { /* dùng dữ liệu giả mặc định */ }
function demoLibrary() { return structuredClone(projectDemo); }
function saveDemoLibrary() {
  try { localStorage.setItem(projectDemoKey, JSON.stringify(projectDemo)); } catch { /* dùng bộ nhớ */ }
  return demoLibrary();
}
function demoProjectById(id: string) {
  const project = projectDemo.projects.find(p => p.id === id);
  if (!project) throw new Error('Dự án không còn trong danh sách.');
  return project;
}
function demoWorkspace() {
  const root = projectDemo.active?.root;
  if (!root) return null;
  const project = projectDemo.projects.find(p => p.id === projectDemo.active?.projectId);
  const folders = (project?.together ?? []).filter(folder => folder !== root).map(folder => {
    const name = folder.split('/').pop() || folder;
    return { alias: name, name, root: folder, fileCount: files.length, readOnly: false, missing: false };
  });
  return {
    name: root.split('/').pop() || root, root, skipped: 3, truncated: false, folders,
    files: [...files, ...folders.flatMap(folder => files.map(file => ({ ...file, path: folder.alias + ':/' + file.path })))]
  };
}
const workspaceListeners = new Set<(index: ReturnType<typeof demoWorkspace>) => void>();
function saveDemoFolders() { const saved = saveDemoLibrary(); workspaceListeners.forEach(fn => fn(demoWorkspace())); return saved; }
const demoProjectApi: ProjectsApi = {
  list: async () => demoLibrary(),
  open: async (id, root) => {
    const project = demoProjectById(id);
    const folder = root ?? project.folders[0];
    if (!project.folders.includes(folder)) throw new Error('Thư mục chưa được thêm vào dự án.');
    project.lastOpened = Date.now();
    projectDemo.active = { projectId: id, root: folder };
    return { workspace: demoWorkspace()!, projects: saveDemoLibrary() };
  },
  addFolders: async id => {
    const project = demoProjectById(id);
    const folder = 'C:/demo-folder-' + crypto.randomUUID().slice(0, 4);
    project.folders.push(folder);
    project.together = [...(project.together?.length ? project.together : [projectDemo.active?.root ?? project.folders[0]]), folder];
    return saveDemoFolders();
  },
  setTogether: async (id, root, on) => {
    const project = demoProjectById(id);
    const group = project.together?.length ? project.together : [projectDemo.active?.root ?? project.folders[0]];
    const next = on ? [...group, root] : group.filter(folder => folder !== root);
    project.together = next.length > 1 ? next : [];
    return saveDemoFolders();
  },
  onWorkspace: callback => { workspaceListeners.add(callback); return () => { workspaceListeners.delete(callback); }; },
  edit: async (id, patch) => {
    const project = demoProjectById(id);
    if (patch.name) project.name = patch.name;
    const pinned = patch.pinned ?? project.pinned;
    const section = patch.section?.trim() ?? project.section;
    if (pinned !== project.pinned || section !== project.section) project.order = null;
    project.pinned = pinned;
    project.section = section;
    if (patch.primary && project.folders.includes(patch.primary)) {
      project.folders = [patch.primary, ...project.folders.filter(folder => folder !== patch.primary)];
    }
    if (patch.actions) project.actions = patch.actions;
    return saveDemoLibrary();
  },
  reorder: async (id, direction) => {
    const project = demoProjectById(id);
    const peers = projectDemo.projects.filter(item => item.pinned === project.pinned && (project.pinned || item.section === project.section))
      .sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || b.lastOpened - a.lastOpened || a.name.localeCompare(b.name));
    const from = peers.indexOf(project);
    const to = from + direction;
    if (to < 0 || to >= peers.length) return demoLibrary();
    [peers[from], peers[to]] = [peers[to], peers[from]];
    peers.forEach((item, index) => { item.order = index; });
    return saveDemoLibrary();
  },
  removeFolder: async (id, root) => {
    const project = demoProjectById(id);
    if (project.folders.length < 2 || projectDemo.active?.root === root) throw new Error('Không thể gỡ thư mục này.');
    project.folders = project.folders.filter(folder => folder !== root);
    project.together = project.together?.filter(folder => folder !== root);
    return saveDemoFolders();
  },
  remove: async id => {
    projectDemo.projects = projectDemo.projects.filter(project => project.id !== id);
    if (projectDemo.active?.projectId === id) projectDemo.active = null;
    return saveDemoLibrary();
  },
  reveal: async () => true,
  search: async (id, query) => ({
    hits: demoProjectById(id).folders.flatMap(root => files.filter(file => file.path.toLowerCase().includes(query.toLowerCase()))
      .map(file => ({ root, path: file.path, line: 1, snippet: file.name }))),
    unavailable: []
  }),
  runAction: async () => true,
};
const agentState: AgentState = {
  id: 'run_demo', goal: 'Sửa lỗi đăng nhập khi mật khẩu rỗng rồi chạy test', status: 'waiting_approval', turn: 3, maxTurns: 25,
  conversationUrl: 'https://gemini.google.com/app/demo', jobId: null, liveText: '', error: '', question: '',
  plan: { updatedAt: Date.now(), items: [
    { text: 'Đọc src/auth/login.ts', status: 'done' },
    { text: 'Thêm kiểm tra mật khẩu rỗng', status: 'in_progress' },
    { text: 'Chạy npm test', status: 'pending' }
  ] },
  attachments: [{ id: 'a1', name: 'loi-dang-nhap.png', kind: 'image', size: 182000 }],
  policy: { autoEdits: false, autoExec: true },
  context: { chars: 96000, tokens: 27428, budgetChars: 240000, budgetTokens: 68572, ratio: 0.4, chatIndex: 1, rotations: 0, turnsInChat: 3, rotateRequested: false, charsPerToken: 3.5, parts: { system: 9200, toolDefs: 14800, tree: 3400, rules: 1200, user: 600, attachments: 0, tools: 52300, recap: 0, assistant: 13900, other: 600 } },
  steps: [
    { id: 's1', at: 1, type: 'info', text: 'Mục tiêu: Sửa lỗi đăng nhập khi mật khẩu rỗng rồi chạy test' },
    { id: 's2', at: 2, type: 'assistant', text: 'Mình sẽ đọc file đăng nhập trước, rồi thêm kiểm tra **mật khẩu rỗng**.' },
    { id: 's3', at: 3, type: 'tool', tool: 'read_file', label: 'src/auth/login.ts', status: 'done', output: 'FILE src/auth/login.ts · dòng 1-7 / 7' },
    { id: 's4', at: 4, type: 'info', text: 'Cập nhật kế hoạch: 1/3 xong' },
    { id: 's5', at: 5, type: 'tool', tool: 'edit_file', label: 'src/auth/login.ts', summary: 'Sửa 1 chỗ (+1 −0)', status: 'waiting_approval', diff: "--- a/src/auth/login.ts\n+++ b/src/auth/login.ts\n@@ -3,3 +3,4 @@\n   if (!name) throw new Error('Thiếu tên đăng nhập');\n+  if (!password) throw new Error('Mật khẩu rỗng');\n   return createSession(name);" }
  ],
  pending: [{ id: 'act1', tool: 'edit_file', label: 'src/auth/login.ts', summary: 'Sửa 1 chỗ (+1 −0)', kind: 'edit', source: 'agent', createdAt: Date.now(), diff: "--- a/src/auth/login.ts\n+++ b/src/auth/login.ts\n@@ -3,3 +3,4 @@\n   if (!name) throw new Error('Thiếu tên đăng nhập');\n+  if (!password) throw new Error('Mật khẩu rỗng');\n   return createSession(name);" }]
};

const agent = new Proxy({ state: async () => agentState, previous: async () => null, checkpoints: async () => [], onState: () => noop } as Record<string, unknown>, {
  get: (t, k: string) => (k in t ? t[k] : async () => agentState)
});
// Giả lập job chat: trả lời được stream dần qua onJob để xem giao diện streaming trong trình duyệt.
type MockFile = { id: string; name: string; mime: string; size: number; kind: 'image' | 'video' | 'audio' | 'file' };
type MockJob = { id: string; question: string; included: string[]; status: string; answer?: string; files?: MockFile[]; tool?: string; thoughts?: string[]; thinkingMs?: number; suggestions?: { title: string; items: string[] } };
// Ảnh giả (SVG) cho công cụ "Tạo hình ảnh" — chỉ để xem trình xem ảnh/lưới trong trình duyệt.
const mockSvg = (hue: number, label: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},55%,62%)"/><stop offset="1" stop-color="hsl(${hue + 40},45%,30%)"/></linearGradient></defs><rect width="1024" height="1024" fill="url(#g)"/><circle cx="512" cy="470" r="210" fill="rgba(255,255,255,.18)"/><text x="512" y="860" font-family="Segoe UI, sans-serif" font-size="64" fill="#fff" text-anchor="middle">${label}</text></svg>`;
// expiresAt giống ReceivedStore: tệp tạm tự xoá sau 24 giờ; kept = đã bấm Lưu; expired = đã tự xoá (xem trạng thái "Đã tự xoá").
const mockBlobs: Record<string, { mime: string; data: string; name: string; kind: MockFile['kind']; expiresAt: number; kept: boolean; expired?: boolean }> = {};
function mockFile(kind: MockFile['kind'], name: string, mime: string, data: string, opts: { expired?: boolean } = {}): MockFile {
  const id = Math.random().toString(16).slice(2, 10).padEnd(16, '0');
  mockBlobs[id] = { mime, data, name, kind, expiresAt: Date.now() + 24 * 3600 * 1000, kept: false, expired: opts.expired };
  return { id, name, mime, size: data.length, kind };
}
const mockInfo = (id: string) => {
  const b = mockBlobs[id];
  if (!b || b.expired) return null;
  return { id, name: b.name, mime: b.mime, kind: b.kind, size: b.data.length, kept: b.kept, expiresAt: b.kept ? null : b.expiresAt };
};
const jobListeners = new Set<(job: MockJob) => void>();
let mockJobSeq = 0;
const MOCK_ANSWER = '## Kiến trúc (dữ liệu giả)\n\nĐây là **câu trả lời giả lập** từ `mockStudio.ts` để xem giao diện.\n\n- `src/App.tsx` – giao diện chính\n- `src/auth/login.ts` – đăng nhập\n\n```ts\nexport async function loginUser(name: string) {\n  return createSession(name);\n}\n```\n';
const mockJobs = new Map<string, (patch: Partial<MockJob>) => void>();
function simulateJob(job: MockJob) {
  const emit = (patch: Partial<MockJob>) => { if (job.status === 'cancelled') return; Object.assign(job, patch); jobListeners.forEach(fn => fn({ ...job })); };
  let i = 0;
  // Các bước suy nghĩ giả: cùng dạng Gemini Web hiện thật (mỗi bước một dòng, lần lượt).
  const steps = ['Đọc cấu trúc thư mục và package.json', 'Xác định luồng đăng nhập trong src/auth/login.ts', 'Đối chiếu cách App.tsx gọi loginUser', 'Soạn câu trả lời ngắn gọn kèm ví dụ'];
  const thoughts: string[] = [];
  setTimeout(() => emit({ status: 'sent', answer: 'Đã gửi prompt. Đang chờ Gemini phản hồi…' }), 200);
  steps.forEach((st, k) => setTimeout(() => { thoughts.push(st); emit({ status: 'sent', thoughts: thoughts.slice() }); }, 500 + k * 900));
  const started = Date.now();
  setTimeout(() => { const timer = setInterval(() => {
    i = Math.min(MOCK_ANSWER.length, i + 40);
    if (i >= MOCK_ANSWER.length) {
      clearInterval(timer);
      if (job.tool === 'image') emit({ status: 'final', answer: 'Đây là 2 phương án hình ảnh (dữ liệu giả).', files: [mockFile('image', 'gemini-image.svg', 'image/svg+xml', mockSvg(250, 'Amee · phương án 1')), mockFile('image', 'gemini-image-2.svg', 'image/svg+xml', mockSvg(20, 'Amee · phương án 2')), mockFile('image', 'gemini-image-cu.svg', 'image/svg+xml', mockSvg(140, 'Amee · cũ'), { expired: true })] });
      else if (job.tool === 'canvas') emit({ status: 'final', answer: 'Đã tạo tài liệu (dữ liệu giả).', files: [mockFile('file', 'Bao-cao-du-an.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'PK')], });
      else emit({ status: 'final', answer: MOCK_ANSWER, thinkingMs: 3600, suggestions: { title: 'Bạn có thể làm tiếp theo một trong các hướng sau:', items: ['Viết test cho loginUser', 'Thêm kiểm tra mật khẩu rỗng', 'Giải thích luồng tạo session'] } });
    }
    else emit({ status: 'streaming', answer: MOCK_ANSWER.slice(0, i), thinkingMs: Date.now() - started });
  }, 120); }, 500 + steps.length * 900);
  return emit;
}

// Model + cấp độ tư duy giả: CÙNG cấu trúc với menu thật của Gemini Web (chụp 2026-12-09).
const MOCK_MODELS = [
  { id: 'Tự động', label: 'Tự động', description: 'Thích ứng với nhu cầu của bạn' },
  { id: 'Hydrogen', label: 'Trợ giúp hằng ngày', description: '4 Hydrogen' },
  { id: 'Neon', label: 'Phân tích sâu hơn', description: '4 Neon' },
  { id: 'Carbon', label: 'Lập trình và xử lý công việc phức tạp', description: '4 Carbon' }
];
const MOCK_LEVELS = [
  { label: 'Thấp', description: 'Nhanh và hiệu quả' },
  { label: 'Trung bình', description: 'Độ sâu cân bằng' },
  { label: 'Cao', description: 'Cực kỳ kỹ lưỡng' }
];
const mockModel = { current: 'Carbon', desired: '', thinking: 'Cao' };
const modelListeners = new Set<(st: unknown) => void>();
function mockModelState() {
  return {
    desired: mockModel.desired,
    current: mockModel.current,
    available: MOCK_MODELS.map(m => ({ ...m, selected: m.id === mockModel.current })),
    thinkingDesired: '',
    thinkingCurrent: mockModel.current === 'Tự động' ? '' : mockModel.thinking,
    thinkingLevels: mockModel.current === 'Tự động' ? [] : MOCK_LEVELS.map(l => ({ ...l, selected: l.label === mockModel.thinking })),
    syncStatus: 'synced' as const,
    syncError: '',
    lastSyncAt: Date.now(),
    connected: true
  };
}
function emitModel() { const st = mockModelState(); modelListeners.forEach(fn => fn(st)); return st; }

// CLI giả: profile Codex/Antigravity/OpenCode, model, hạn mức, một lượt chạy có lệnh + sửa file.
type MockCliItem = { id: string; at: number; role: string; text?: string; title?: string; detail?: string; status?: string; meta?: string; changes?: { path: string; kind: string; added?: number; removed?: number; from?: string; viaShell?: boolean }[]; items?: { text: string; done: boolean; status: string }[] };
const cliListeners = new Set<(st: unknown) => void>();
const cliProfiles = [
  { id: 'codex:main', kind: 'codex', kindLabel: 'Codex CLI', name: 'main', home: 'C:/Users/demo/.codex-main', exists: true, loggedIn: true, defaults: { model: '', effort: '', speed: true } },
  { id: 'codex:personal', kind: 'codex', kindLabel: 'Codex CLI', name: 'personal', home: 'C:/Users/demo/.codex-personal', exists: true, loggedIn: true, defaults: { model: '', effort: '', speed: true } },
  { id: 'codex:work', kind: 'codex', kindLabel: 'Codex CLI', name: 'work', home: 'C:/Users/demo/.codex-work', exists: true, loggedIn: true, defaults: { model: 'gpt-6.1-terra', effort: 'high', speed: true } },
  { id: 'codex:dev', kind: 'codex', kindLabel: 'Codex CLI', name: 'dev', home: 'C:/Users/demo/.codex-dev', exists: true, loggedIn: false, defaults: { model: '', effort: '', speed: false } },
  { id: 'agy:account1', kind: 'agy', kindLabel: 'Antigravity CLI', name: 'account1', home: 'C:/Users/demo/.agy-account1', exists: true, loggedIn: true, defaults: { model: '', effort: '', speed: false } },
  { id: 'agy:account2', kind: 'agy', kindLabel: 'Antigravity CLI', name: 'account2', home: 'C:/Users/demo/.agy-account2', exists: true, loggedIn: false, defaults: { model: '', effort: '', speed: false } },
  { id: 'opencode:default', kind: 'opencode', kindLabel: 'OpenCode CLI', name: 'default', home: 'C:/Users/demo/.local/share/opencode', exists: true, loggedIn: true, system: true, accounts: ['Google AI Ultra plan'], defaults: { model: '', effort: '', speed: false } },
  { id: 'opencode:zen', kind: 'opencode', kindLabel: 'OpenCode CLI', name: 'zen', home: 'C:/Users/demo/.opencode-zen', exists: true, loggedIn: false, defaults: { model: '', effort: '', speed: false } }
] as { id: string; kind: string; kindLabel: string; name: string; home: string; exists: boolean; loggedIn: boolean; system?: boolean; accounts?: string[]; defaults: { model: string; effort: string; speed: boolean } }[];
// 18 model đọc thật từ OpenCode 2.5.1 (2026-12-10) để xem giao diện chọn model.
const OPENCODE_MOCK_MODELS = [{"id":"google-ai-plan/gemini-3.5-flash-lite","label":"google-ai-plan/gemini-3.5-flash-lite · Gemini 3.5 Flash-Lite","group":"google-ai-plan","efforts":["minimal","low","medium","high"],"defaultEffort":"","speed":""},{"id":"google-ai-plan/gemini-4-carbon","label":"google-ai-plan/gemini-4-carbon · Gemini 4 Carbon","group":"google-ai-plan","efforts":["low","medium","high"],"defaultEffort":"","speed":""},{"id":"google-ai-plan/gemini-4-hydrogen","label":"google-ai-plan/gemini-4-hydrogen · Gemini 4 Hydrogen","group":"google-ai-plan","efforts":["low","medium","high","xhigh"],"defaultEffort":"","speed":""},{"id":"google-ai-plan/gemini-4-neon","label":"google-ai-plan/gemini-4-neon · Gemini 4 Neon","group":"google-ai-plan","efforts":["low","medium","high","xhigh"],"defaultEffort":"","speed":""},{"id":"google-ai-plan/gemini-flash-lite-latest","label":"google-ai-plan/gemini-flash-lite-latest · Gemini Flash-Lite Latest","group":"google-ai-plan","efforts":["minimal","low","medium","high"],"defaultEffort":"","speed":""},{"id":"opencode/big-pickle","label":"opencode/big-pickle · Big Pickle","group":"opencode","efforts":[],"defaultEffort":"","speed":""},{"id":"opencode/deepseek-v4.1-flash-free","label":"opencode/deepseek-v4.1-flash-free · DeepSeek V4.1 Flash Free","group":"opencode","efforts":["low","high","max"],"defaultEffort":"","speed":""},{"id":"opencode/flint-v1.1-free","label":"opencode/flint-v1.1-free · Flint 1.1 Free","group":"opencode","efforts":[],"defaultEffort":"","speed":""},{"id":"opencode/hy4-flash-free","label":"opencode/hy4-flash-free · Hy4 flash Free","group":"opencode","efforts":["none","high"],"defaultEffort":"","speed":""},{"id":"opencode/iceman-free","label":"opencode/iceman-free · Iceman Free","group":"opencode","efforts":[],"defaultEffort":"","speed":""},{"id":"opencode/mimo-v2.6-flash-free","label":"opencode/mimo-v2.6-flash-free · MiMo-V2.6-Flash Free","group":"opencode","efforts":[],"defaultEffort":"","speed":""},{"id":"opencode/muse-ember-1.1-free","label":"opencode/muse-ember-1.1-free · Muse Ember 1.1 Free","group":"opencode","efforts":["minimal","low","medium","high","xhigh","max"],"defaultEffort":"","speed":""},{"id":"opencode/nemotron-3.5-lightning-free","label":"opencode/nemotron-3.5-lightning-free · Nemotron 3.5 Lightning Free","group":"opencode","efforts":[],"defaultEffort":"","speed":""},{"id":"opencode/nemotron-3.5-super-vl-free","label":"opencode/nemotron-3.5-super-vl-free · Nemotron 3.5 Super VL Free","group":"opencode","efforts":["none","minimal","low","medium","high","xhigh"],"defaultEffort":"","speed":""},{"id":"opencode/seaglass-alpha-free","label":"opencode/seaglass-alpha-free · Seaglass Alpha Free","group":"opencode","efforts":["minimal","low","medium","high","xhigh","max"],"defaultEffort":"","speed":""},{"id":"opencode/subq-savant-1.4-free","label":"opencode/subq-savant-1.4-free · SubQ Savant 1.4 Free","group":"opencode","efforts":["low","high","max"],"defaultEffort":"","speed":""},{"id":"opencode/tidepool-alpha-free","label":"opencode/tidepool-alpha-free · Tidepool Alpha Free","group":"opencode","efforts":["minimal","low","medium","high","xhigh","max"],"defaultEffort":"","speed":""},{"id":"opencode/tinsel-alpha-free","label":"opencode/tinsel-alpha-free · Tinsel Alpha Free","group":"opencode","efforts":["max"],"defaultEffort":"","speed":""}];
const MOCK_KIND_LABEL: Record<string, string> = { codex: 'Codex CLI', agy: 'Antigravity CLI', opencode: 'OpenCode CLI' };
const cliState: Record<string, { id: string; status: string; profileId: string; kind: string; model: string; effort: string; speed: boolean; thread: string; items: MockCliItem[]; usage: Record<string, number> | null; error: string; startedAt: number; finishedAt: number; root: string; queue: { id: string; text: string; createdAt: number }[]; context?: { used: number; window: number | null; at: number } | null; freshNext?: boolean; run?: number }> = {};
const cliGet = (sid: string) => (cliState[sid] ||= { id: sid, status: 'idle', profileId: '', kind: '', model: '', effort: '', speed: false, thread: '', items: [], usage: null, error: '', startedAt: 0, finishedAt: 0, root: '', queue: [] });
const cliEmit = (sid: string) => { const st = JSON.parse(JSON.stringify(cliGet(sid))); cliListeners.forEach(fn => fn(st)); };
// Số đã dùng [5 giờ, tuần] và giờ hồi của từng profile Codex giả; lịch sử bên dưới được dựng cho khớp.
const MOCK_CODEX: Record<string, { used: [number, number]; reset: [number, number]; tokens: number[] }> = {
  'codex:main': { used: [62, 38], reset: [1.7, 92], tokens: [210e3, 480e3, 0, 1240e3, 860e3, 330e3, 590e3] },
  'codex:personal': { used: [8, 71], reset: [3.4, 19], tokens: [0, 0, 95e3, 0, 410e3, 720e3, 60e3] },
  'codex:work': { used: [91, 55], reset: [0.6, 61], tokens: [0, 0, 0, 0, 0, 0, 0] }
};
/** Răng cưa 5 giờ: tiêu dần rồi hồi; tuần: bậc thang đi xuống. */
function mockHistory(id: string) {
  const c = MOCK_CODEX[id];
  if (!c) return { series: [], days: [] };
  const now = Date.now(), H = 3600e3, five: [number, number | null, number | null][] = [], week: [number, number | null, number | null][] = [];
  for (let k = 33; k >= 0; k--) {
    const end = now + c.reset[0] * H - k * 5 * H, start = end - 5 * H;
    const busy = k === 0 ? c.used[0] : [0, 35, 82, 18, 0, 64][(k * 7 + id.length) % 6];
    for (let i = 0; i <= 20; i++) { const at = start + i * 0.24 * H; if (at > now - 3 * 60e3) break; const f = k === 0 ? Math.max(0, (at - start) / (now - start)) ** 1.4 : Math.min(1, i / 15); five.push([at, Math.round(100 - busy * f), end]); }
  }
  for (let i = 0; i <= 160; i++) week.push([now - (160 - i) * H, Math.round(100 - c.used[1] * Math.floor(i / 16) / 10), now + c.reset[1] * H]);
  const days = c.tokens.map((tokens, i) => { const d = new Date(now - (6 - i) * 24 * H); return { day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, tokens }; });
  return { series: [{ label: '5 giờ', group: '', points: five }, { label: 'Tuần', group: '', points: week }], days };
}
const cli = {
  history: async () => Object.fromEntries(cliProfiles.map(p => [p.id, mockHistory(p.id)])),
  openFolder: async () => ({ ok: true }),
  profiles: async () => cliProfiles,
  installed: async () => { try { return JSON.parse(localStorage.getItem('mockCliInstalled') || ''); } catch { return { codex: true, agy: true, opencode: false }; } },
  addProfile: async (kind: string, name: string) => { const p = { id: `${kind}:${name}`, kind, kindLabel: MOCK_KIND_LABEL[kind] || kind, name, home: `C:/Users/demo/.${kind}-${name}`, exists: true, loggedIn: false, defaults: { model: '', effort: '', speed: false } }; cliProfiles.push(p); return p; },
  removeProfile: async (id: string) => { const i = cliProfiles.findIndex(p => p.id === id); if (i >= 0) cliProfiles.splice(i, 1); return { ok: true }; },
  login: async () => ({ ok: true, hint: 'Đã mở cửa sổ đăng nhập (giả lập).' }),
  models: async (id: string) => id.startsWith('opencode')
    ? { models: OPENCODE_MOCK_MODELS, efforts: [], defaultModel: 'google-ai-plan/gemini-4-hydrogen' }
    : id.startsWith('codex')
    ? { models: [{ id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'], defaultEffort: 'medium', speed: '1.5x nhanh hơn, tiêu hạn mức nhiều hơn' }, { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', efforts: ['low', 'medium', 'high'], defaultEffort: 'low', speed: '1.5x nhanh hơn' }], efforts: [] }
    : { models: [{ id: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)', efforts: [], defaultEffort: '', speed: '' }, { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)', efforts: [], defaultEffort: '', speed: '' }], efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  availableProfiles: async () => [...['account1', 'account2'].map(name => ({ kind: 'codex', name })), ...[10, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({ kind: 'agy', name: `account${n}` }))].filter(f => !cliProfiles.some(p => p.id === `${f.kind}:${f.name}`)),
  quotas: async () => { const out: Record<string, unknown> = {}; for (const p of cliProfiles) if (p.loggedIn) out[p.id] = { quota: await cli.quota(p.id), error: '', checkedAt: Date.now() }; return out; },
  onQuota: (fn: (ev: unknown) => void) => {
    // Hạn mức giảm dần để thấy giao diện tự cập nhật.
    let used = MOCK_CODEX['codex:main'].used[0];
    const id = setInterval(() => { used = Math.min(99, used + 1); fn({ id: 'codex:main', entry: { quota: { windows: [{ label: '5 giờ', usedPercent: used, resetsAt: Date.now() + 1.7 * 3600e3 }, { label: 'Tuần', usedPercent: 38, resetsAt: Date.now() + 92 * 3600e3 }], at: Date.now(), plan: 'team' }, error: '', checkedAt: Date.now() } }); }, 15000);
    return () => clearInterval(id);
  },
  onProfiles: () => () => undefined,
  quota: async (id: string): Promise<unknown> => id.startsWith('opencode')
    ? { windows: [], at: Date.now(), source: 'OpenCode', today: '15.369 token vào · 112 ra (2 yêu cầu)', note: 'OpenCode không cung cấp hạn mức cho tài khoản của profile này (chỉ gói OpenCode Go/Zen có). Hôm nay: 15.369 token vào · 112 ra (2 yêu cầu).' }
    : id.startsWith('codex')
    ? (c => ({ windows: [{ label: '5 giờ', usedPercent: c.used[0], resetsAt: Date.now() + c.reset[0] * 3600e3 }, { label: 'Tuần', usedPercent: c.used[1], resetsAt: Date.now() + c.reset[1] * 3600e3 }], at: Date.now(), plan: 'team' }))(MOCK_CODEX[id] || { used: [0, 0], reset: [5, 168] })
    : { windows: [{ group: 'Gemini Models', label: 'Tuần', usedPercent: 97, resetsAt: Date.now() + 4 * 86400e3 }, { group: 'Gemini Models', label: '5 giờ', usedPercent: 1, resetsAt: Date.now() + 2 * 3600e3 }, { group: 'Claude and GPT models', label: 'Tuần', usedPercent: 100, resetsAt: Date.now() + 86400e3 }], at: Date.now() },
  state: async (sid: string) => cliGet(sid),
  send: async (sid: string, prompt: string, opts: { profileId: string; model?: string; effort?: string; speed?: boolean }) => {
    const st = cliGet(sid);
    const mk = (x: Omit<MockCliItem, 'id' | 'at'>) => ({ id: `m${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), ...x });
    Object.assign(st, { status: 'running', profileId: opts.profileId, kind: opts.profileId.split(':')[0], model: opts.model || '', effort: opts.effort || '', speed: !!opts.speed });
    st.items.push(mk({ role: 'user', text: prompt, status: 'done', meta: `${opts.profileId.replace(':', ' · ')}${opts.model ? ' · ' + opts.model : ''}${opts.speed ? ' · Fast' : ''}` }));
    if (st.freshNext) { Object.assign(st, { context: null, freshNext: false }); st.items.splice(-1, 0, mk({ role: 'info', text: 'Mở hội thoại mới kèm tóm tắt phần đã làm.', status: 'done' })); }
    cliEmit(sid);
    const run = st.run = (st.run || 0) + 1;
    const limit = { codex: 258_400, opencode: 1_048_576 }[st.kind] || null;
    const grow = (n: number) => { st.context = { used: (st.context?.used || 12_000) + n, window: limit, at: Date.now() }; };
    const todo = ['Đọc luồng đăng nhập hiện tại', 'Chặn mật khẩu rỗng và thêm test', 'Dọn file cũ không còn dùng', 'Chạy lại toàn bộ test'];
    const planItem = mk({ role: 'plan', status: 'done', items: [] });
    const planAt = (n: number) => { planItem.items = todo.map((text, i) => ({ text, done: i < n, status: i < n ? 'done' : i === n ? 'in_progress' : 'pending' })); };
    const steps: (() => void)[] = [
      () => { planAt(0); st.items.push(planItem); },
      () => { planAt(1); st.items.push(mk({ role: 'tool', title: 'rg -n "loginUser" src', detail: 'src/auth/login.ts:3:export async function loginUser', status: 'done' })); },
      () => { planAt(2); st.items.push(mk({ role: 'file', title: 'src/auth/login.ts', changes: [{ path: 'src/auth/login.ts', kind: 'update', added: 12, removed: 3 }, { path: 'tests/login.test.ts', kind: 'add', added: 28, removed: 0 }], status: 'done' })); },
      () => { planAt(3); st.items.push(mk({ role: 'tool', title: 'Remove-Item -LiteralPath src/auth/old-login.ts', status: 'done' })); st.items.push(mk({ role: 'file', title: 'src/auth/session.ts', changes: [{ path: 'src/auth/session.ts', kind: 'rename', from: 'src/auth/sess.ts', added: 0, removed: 0 }], status: 'done' })); },
      () => st.items.push(mk({ role: 'tool', title: 'npm test', detail: '> demo@1.0.0 test\n> node --test\n\n# pass 12\n# fail 0', status: 'done' })),
      () => { st.items.push(mk({ role: 'assistant', text: 'Đã thêm kiểm tra **mật khẩu rỗng** trong `src/auth/login.ts` và một test mới. `npm test`: 12/12 đạt.', status: 'done' })); planAt(4); st.items.push(mk({ role: 'changes', status: 'done', changes: [{ path: 'src/auth/login.ts', kind: 'update', added: 12, removed: 3 }, { path: 'src/auth/old-login.ts', kind: 'delete', added: 0, removed: 41, viaShell: true }, { path: 'src/auth/session.ts', kind: 'rename', from: 'src/auth/sess.ts', added: 0, removed: 0 }, { path: 'tests/login.test.ts', kind: 'add', added: 28, removed: 0 }] })); Object.assign(st, { status: 'done', usage: { input_tokens: 18419, output_tokens: 412 }, thread: '01a256ef-e86e-7640' }); }
    ];
    steps.forEach((f, i) => setTimeout(() => {
      if (st.run !== run || st.status !== 'running') return;
      f(); grow(14_000 + i * 2_500); cliEmit(sid);
      const next = i === steps.length - 1 && st.queue.shift();
      if (next) void cli.send(sid, next.text, opts);
    }, 1500 * (i + 1)));
    return { ok: true };
  },
  sendNow: async (sid: string, prompt: string, opts: { profileId: string }): Promise<unknown> => {
    cliGet(sid).items.push({ id: `i${Date.now()}`, at: Date.now(), role: 'info', text: 'Đã ngắt lượt đang chạy để gửi ngay tin nhắn mới.', status: 'done' });
    return cli.send(sid, prompt, opts);
  },
  queue: async (sid: string, text: string) => { cliGet(sid).queue.push({ id: `q${Math.random().toString(36).slice(2, 8)}`, text, createdAt: Date.now() }); cliEmit(sid); return { ok: true, queued: true }; },
  unqueue: async (sid: string, id: string) => { const st = cliGet(sid); st.queue = st.queue.filter(q => q.id !== id); cliEmit(sid); return st; },
  clearQueue: async (sid: string) => { const st = cliGet(sid); st.queue = []; cliEmit(sid); return st; },
  sendQueuedNow: async (sid: string, id: string) => { const st = cliGet(sid); const q = st.queue.find(x => x.id === id); await cli.unqueue(sid, id); if (q) await cli.sendNow(sid, q.text, { profileId: st.profileId }); return st; },
  freshNext: async (sid: string, on: boolean) => { cliGet(sid).freshNext = on; cliEmit(sid); return cliGet(sid); },
  cancel: async (sid: string) => { Object.assign(cliGet(sid), { status: 'cancelled' }); cliEmit(sid); return { ok: true }; },
  reset: async (sid: string) => { delete cliState[sid]; cliEmit(sid); return cliGet(sid); },
  close: async (sid: string) => { delete cliState[sid]; return { ok: true }; },
  onState: (fn: (st: unknown) => void) => { cliListeners.add(fn); return () => cliListeners.delete(fn); }
};

const remoteInfo = { enabled: false, running: false, port: 47823, error: '', connections: 0, urls: [{ name: 'Wi-Fi', address: '192.168.1.23', url: 'http://192.168.1.23:47823/#k=demo-token-khong-dung-that' }] };
const remoteListeners = new Set<(info: unknown) => void>();
function remoteEmit() { for (const fn of remoteListeners) fn({ ...remoteInfo }); }
const defaultSettings: AppSettings = {
  maxTurns: 25, contextBudgetTokens: 70000, contextFiles: 12, contextChars: 48000,
  bridgePort: 47821, checkpointDir: '', autoApplyEdits: true, autoRunCommands: true,
  remoteEnabled: false, remotePort: 47823, replyLanguage: 'auto', promptDelivery: 'auto', fileDeliveryThreshold: 48000,
};
let mockSettings = { ...defaultSettings };
function settingsPayload(): SettingsPayload {
  return {
    settings: mockSettings, defaults: defaultSettings,
    ranges: { maxTurns: [5, 100], contextBudgetTokens: [6000, 1000000], contextFiles: [1, 40], contextChars: [8000, 200000], fileDeliveryThreshold: [8000, 400000], bridgePort: [1025, 65535] },
    labels: { maxTurns: 'Số lượt tối đa mỗi lần chạy', contextBudgetTokens: 'Ngân sách ngữ cảnh mỗi cuộc trò chuyện (token)', contextFiles: 'Số file tối đa gửi kèm', contextChars: 'Số ký tự tối đa gửi kèm', fileDeliveryThreshold: 'Ngưỡng chuyển sang tệp .txt (ký tự)', promptDelivery: 'Cách gửi prompt dài', bridgePort: 'Cổng bridge', checkpointDir: 'Thư mục checkpoint' },
    languages: [
      { id: 'auto', label: 'Tự động (theo câu hỏi)' }, { id: 'vi', label: 'Tiếng Việt' }, { id: 'en', label: 'English' },
      { id: 'zh', label: '中文（简体）' }, { id: 'ja', label: '日本語' }, { id: 'ko', label: '한국어' },
      { id: 'fr', label: 'Français' }, { id: 'de', label: 'Deutsch' }, { id: 'es', label: 'Español' },
      { id: 'pt', label: 'Português' }, { id: 'th', label: 'ไทย' }, { id: 'id', label: 'Bahasa Indonesia' },
    ],
    restartKeys: ['bridgePort', 'checkpointDir'],
    version: '0.3.0', checkpointDirInUse: 'C:/Users/demo/AppData/Roaming/gps/checkpoints',
  };
}

const mockUpdate: UpdateState = { status: 'ready', current: '0.5.0', latest: '0.6.0', notes: '- Menu phiên\n- Tự cập nhật', url: 'https://github.com/doubleD1302/Gemini-Amee/releases/tag/v0.6.0', progress: 1, message: 'Bản 0.6.0 đã sẵn sàng. Khởi động lại để cập nhật.', canInstall: true, checkedAt: Date.now() };
let mockInbox: InboxItem[] = [
  { id: 'n1', at: Date.now() - 2 * 60e3, title: 'Bản mới 0.6.0 đã sẵn sàng', body: 'Bấm "Khởi động lại để cập nhật" trên thanh trên cùng khi bạn rảnh.', kind: 'update', release: { notes: mockUpdate.notes, publishedAt: '2026-12-10T06:18:39Z', url: mockUpdate.url }, key: 'update:ready:0.6.0', action: 'install', version: '0.6.0', read: false },
  { id: 'n2', at: Date.now() - 40 * 60e3, title: 'Agent đã xong', body: 'Sửa lỗi đăng nhập khi mật khẩu rỗng rồi chạy test', kind: 'agent', key: 'agentd:1', action: '', version: '', read: false },
  { id: 'n3', at: Date.now() - 26 * 3600e3, title: 'Phiên CLI đã chạy xong (Codex)', body: 'Phiên CLI đã chạy xong.', kind: 'cli', key: 'cli:1', action: '', version: '', read: true }
];
const inboxListeners = new Set<(snap: InboxSnapshot) => void>();
const inboxSnap = (): InboxSnapshot => ({ items: mockInbox, unread: mockInbox.filter(i => !i.read).length });
const inboxEmit = () => { const snap = inboxSnap(); inboxListeners.forEach(fn => fn(snap)); return snap; };

const handlers: Record<string, unknown> = {
  systemAudio: undefined,
  onWindowHidden: (notify: (hidden: boolean) => void) => { notify(false); return noop; },
  cli,
  prepare: async (question: string) => ({ prompt: `[prompt giả] ${question}`, included: ['package.json', 'src/App.tsx'], totalFiles: files.length, truncated: false, characters: 1200 }),
  send: async (question: string, _p?: string, _f?: boolean, opts?: { tool?: string }) => {
    const job: MockJob = { id: `mock-${Date.now().toString(36)}-${++mockJobSeq}`, question, included: ['package.json', 'src/App.tsx'], status: 'queued', tool: opts?.tool || '' };
    mockJobs.set(job.id, simulateJob(job));
    return { ...job };
  },
  onJob: (fn: (job: MockJob) => void) => { jobListeners.add(fn); return () => jobListeners.delete(fn); },
  received: {
    read: async (id: string) => { const b = mockBlobs[id]; if (!b || b.expired) throw new Error('Không tìm thấy tệp (giả).'); const data = new TextEncoder().encode(b.data); return { id, name: b.name, mime: b.mime, kind: b.kind, size: data.length, kept: b.kept, expiresAt: b.kept ? null : b.expiresAt, data }; },
    info: async (id: string) => mockInfo(id),
    open: async () => true, reveal: async () => true,
    save: async (id: string) => { const b = mockBlobs[id]; if (!b || b.expired) throw new Error('Không tìm thấy tệp (giả).'); b.kept = true; return 'C:/Users/demo/Downloads/' + b.name; }
  },
  uploadSource: async () => ({ ok: true, id: 'ua_1' }),
  // Trợ lý gợi ý cục bộ giả (dáng giống desktop/local-assistant.cjs).
  assistant: {
    welcome: async () => ({
      greeting: { title: 'Chào buổi chiều', subtitle: '3 file đang thay đổi, chưa commit' },
      stack: ['Electron', 'React', 'TypeScript'],
      suggestions: [
        { id: 'resume-plan', label: 'Tiếp tục: Thêm test cho bộ đếm', prompt: 'Tiếp tục kế hoạch đang dở…', mode: 'agent' as const, why: 'plan' },
        { id: 'review-changes', label: 'Review 3 thay đổi chưa commit', prompt: 'Hãy review các thay đổi chưa commit…\n- @src/App.tsx', mode: 'chat' as const, why: 'git' },
        { id: 'split-big', label: 'Tách App.tsx (3347 dòng)', prompt: 'File @src/App.tsx dài 3347 dòng…', mode: 'chat' as const, why: 'size' },
        { id: 'stack:electron', label: 'Rà soát bảo mật IPC và preload', prompt: 'Rà soát bảo mật Electron…', mode: 'chat' as const, why: 'stack' }
      ],
      project: 'demo', fileCount: 42, local: true as const
    }),
    picked: async () => true,
    related: async (q: string) => (q.length > 12 ? ['src/App.tsx', 'src/utils/mentions.ts'] : [])
  },
  // Cập nhật + hộp thông báo giả: một bản mới đã tải xong và vài thông báo cũ.
  updates: {
    get: async () => mockUpdate,
    check: async () => mockUpdate,
    install: async () => ({ ok: false, message: 'Bản xem trước không thể cài đặt cập nhật.' }),
    onChange: () => noop
  },
  inbox: {
    get: async () => inboxSnap(),
    markRead: async (id?: string) => { mockInbox = mockInbox.map(i => (!id || i.id === id ? { ...i, read: true } : i)); return inboxEmit(); },
    remove: async (id: string) => { mockInbox = mockInbox.filter(i => i.id !== id); return inboxEmit(); },
    clear: async () => { mockInbox = []; return inboxEmit(); },
    onChange: (fn: (snap: InboxSnapshot) => void) => { inboxListeners.add(fn); return () => inboxListeners.delete(fn); }
  },
  // Lịch sử chat giả: lưu trong localStorage của trang dev (bản thật ghi vào userData qua main).
  chatHistory: {
    load: () => { try { const raw = localStorage.getItem('gps.mockChatHistory'); return { data: raw ? JSON.parse(raw) : null }; } catch (err) { return { error: String(err) }; } },
    save: (ids: string[], changed: ChatSession[]) => {
      try {
        const raw = localStorage.getItem('gps.mockChatHistory');
        const byId = new Map<string, ChatSession>((raw ? JSON.parse(raw) as ChatSession[] : []).map(chat => [chat.id, chat]));
        for (const chat of changed) byId.set(chat.id, chat);
        localStorage.setItem('gps.mockChatHistory', JSON.stringify(ids.map(id => byId.get(id)).filter(Boolean)));
        return { ok: true };
      } catch (err) { return { error: String(err) }; }
    }
  },
  init: async () => ({ workspace: demoWorkspace(), projects: demoLibrary(), connection: { url: 'http://127.0.0.1:47821', connected: true, appVersion: '0.3.0', protocol: 2, extension: { status: 'ok', version: '0.5.0', protocol: 2 } } }),
  chooseFolder: async () => {
    const id = crypto.randomUUID().slice(0, 6);
    const root = 'C:/demo-' + id;
    projectDemo.projects.push({ id, name: 'Demo ' + id, folders: [root], pinned: false, section: '', order: null, lastOpened: Date.now(), actions: [] });
    return (await demoProjectApi.open(id)).workspace;
  },
  projects: demoProjectApi,
  readFile: async (p: string) => ({ path: p, content: content[p] || `// ${p}\nexport {};\n`, size: 200 }),
  search: async () => [],
  connection: async () => ({ url: 'http://127.0.0.1:47821', connected: true, appVersion: '0.3.0', protocol: 2, extension: { status: 'ok', version: '0.5.0', protocol: 2 } }),
  pairInfo: async () => '{ "url": "http://127.0.0.1:47821", "token": "…" }',
  copy: async () => true,
  readClipboard: async () => '',
  cancelJob: async (id: string) => { mockJobs.get(id)?.({ status: 'cancelled' }); return true; },
  resetChat: async () => true,
  proposeWrite: async (p: string) => ({ id: 'act_demo', path: p }),
  agent,
  agentFor: () => agent,
  sessions: { list: async () => [{ id: 'main', goal: agentState.goal, status: 'waiting_approval', turn: 3, pending: 1 }], create: async () => 's2', close: async () => [], onChange: () => noop },
  rules: { get: async () => ({ status: 'none', rules: '', skills: [], warnings: [], hash: '', limits: { rulesChars: 8000, skillChars: 20000, skills: 12 } }) },
  git: { status: async () => ({ repo: true, branch: 'main', detached: false, ahead: 0, behind: 0, noCommits: false, outside: 0, files: [{ path: 'src/auth/login.ts', origPath: null, xy: ' M', untracked: false, conflict: false, staged: false, unstaged: true, label: 'sửa', blocked: false }] }) },
  terminal: { list: async () => [], onUpdate: () => noop },
  preview: { status: async () => ({ open: false, url: '' }), onChange: () => noop },
  model: {
    get: async () => mockModelState(),
    select: async (target: string) => { mockModel.current = !target || target === 'auto' ? mockModel.current : target; mockModel.desired = target === 'auto' ? '' : target; return emitModel(); },
    thinking: async (level: string) => { mockModel.thinking = level || mockModel.thinking; return emitModel(); },
    scan: async () => emitModel(),
    onChange: (fn: (st: unknown) => void) => { modelListeners.add(fn); return () => modelListeners.delete(fn); }
  },
  settings: {
    get: async () => settingsPayload(),
    set: async (patch: Partial<AppSettings>) => {
      mockSettings = { ...mockSettings, ...patch };
      if ('remoteEnabled' in patch) { remoteInfo.enabled = remoteInfo.running = patch.remoteEnabled === true; remoteEmit(); }
      return settingsPayload();
    },
    reset: async () => {
      mockSettings = { ...defaultSettings };
      remoteInfo.enabled = remoteInfo.running = false;
      remoteEmit();
      return settingsPayload();
    },
  },
  remote: {
    info: async () => remoteInfo,
    rotate: async () => { remoteInfo.urls = remoteInfo.urls.map(u => ({ ...u, url: u.url.replace(/#k=.*/, '#k=' + Math.random().toString(36).slice(2)) })); remoteEmit(); return remoteInfo; },
    onChange: (fn: (info: unknown) => void) => { remoteListeners.add(fn); return () => remoteListeners.delete(fn); }
  }
};

(window as unknown as { studio: StudioApi }).studio = new Proxy(handlers, {
  get: (t, k: string) => {
    if (k in t) return t[k];
    if (k.startsWith('on')) return () => noop;
    return async () => null;
  }
}) as unknown as StudioApi;
