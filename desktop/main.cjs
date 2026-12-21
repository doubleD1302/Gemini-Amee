'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const { app, BrowserWindow, dialog, ipcMain, shell, clipboard, Notification, powerMonitor, nativeImage } = require('electron');
const { Notifier } = require('./notify.cjs');
const workspace = require('./workspace.cjs');
const tools = require('./tools.cjs');
const { Bridge, loadOrCreateState, saveState } = require('./bridge.cjs');
const { SettingsStore, budgetCharsFromSettings, DEFAULTS: SETTING_DEFAULTS, RANGES: SETTING_RANGES, RESTART_KEYS, LABELS: SETTING_LABELS, validateCheckpointDir } = require('./settings.cjs');
const { REPLY_LANGUAGES } = require('./language.cjs');
const { checkForUpdate, safeReleaseUrl, RELEASES_URL } = require('./update-check.cjs');
const { UpdateManager } = require('./updater.cjs');
const { Inbox } = require('./inbox.cjs');
const { LocalAssistant } = require('./local-assistant.cjs');
const APP_VERSION = require('../package.json').version;
// Same identity as the NSIS shortcuts. Set it before Electron creates a window.
if (process.platform === 'win32' && app.isPackaged) app.setAppUserModelId('local.geminiprojectstudio.app');
const { CheckpointStore } = require('./checkpoints.cjs');
const { AgentRunner } = require('./agent.cjs');
const { SessionStore } = require('./sessions.cjs');
const { openInEditor } = require('./editor.cjs');
const { webUrl, openReplyPath } = require('./reply-links.cjs');
const { RulesStore } = require('./project-rules.cjs');
const { ProjectStore, resolveFolder, sameFolder } = require('./projects.cjs');
const git = require('./git.cjs');
const { TerminalManager } = require('./terminal.cjs');
const { WebPreview } = require('./web-preview.cjs');
const { CliProfileStore } = require('./cli-profiles.cjs');
const { CliWatcher } = require('./cli-watch.cjs');
const { UsageHistory } = require('./cli-history.cjs');
const { parseCodexRateLimits, CliService, cliHistoryId, MAX_CLI_SESSIONS, KIND_NAME: CLI_KIND_NAME } = require('./cli-runner.cjs');
const { WorkHistory, ChatHistory } = require('./work-history.cjs');
const attachmentsLib = require('./attachments.cjs');
const { planDelivery } = require('./delivery.cjs');
const { ReceivedStore } = require('./received.cjs');
const { RemoteServer, loadOrCreateToken, saveToken, newToken, lanAddresses, liteAgent } = require('./remote.cjs');
const { registerStudio } = require('./studio/ipc.cjs');
let studio = null;            // Studio tạo asset (userData/asset-studio)
let cliProfiles = null;
let received = null;          // tệp Gemini tạo ra (userData/received, NGOÀI dự án)
let cli = null;
let cliWatch = null;
let cliHistory = null;
let remote = null;            // điều khiển từ điện thoại (LAN); chỉ chạy khi bật trong Cài đặt
let remoteTokenFile = '';
const remoteAgentTimers = new Map();
/** Đẩy trạng thái Agent sang điện thoại, gộp tối đa ~3 lần/giây mỗi phiên. */
function remoteAgentPush(sid) {
  if (!remote || !remote.isRunning() || remoteAgentTimers.has(sid)) return;
  remoteAgentTimers.set(sid, setTimeout(() => {
    remoteAgentTimers.delete(sid);
    const r = activeWorkspace.runners.get(sid);
    if (r && remote) { remote.broadcast('agent', liteAgent(r.snapshot(), sid)); remote.broadcast('sessions', listSessions()); }
  }, 300));
}
/** Profile gửi sang điện thoại: không kèm thư mục và tài khoản. */
function remoteProfiles() { return cliProfiles.list().map(p => ({ id: p.id, kind: p.kind, name: p.name, loggedIn: p.loggedIn, defaults: p.defaults })); }
function remoteController() {
  const cliSid = id => { const s = String(id); return s; };
  const needAgent = sid => { const r = activeWorkspace.runners.get(sid); if (!r) throw new Error('Không có phiên Agent này.'); return r; };
  return {
    // Điện thoại mở trang ⇒ cũng bật tự cập nhật hạn mức.
    state: async () => { cliWatch.start(); return {
      app: 'Amee', version: APP_VERSION,
      workspace: currentRoot ? { name: path.basename(currentRoot) } : null,
      agents: listSessions(),
      cli: { sessions: [...cli.sessions.values()].map(x => ({ id: x.id, status: x.state.status, kind: x.state.kind, title: (x.state.items.find(i => i.role === 'user') || {}).text || '' })), profiles: remoteProfiles(), quotas: cliWatch.snapshot() },
      model: bridge ? { current: bridge.modelState().current, thinking: bridge.modelState().thinkingCurrent, connected: bridge.isConnected() } : null
    }; },
    agent: async sid => liteAgent(needAgent(sid).snapshot(), sid),
    agentStart: async (sid, text) => { requireWorkspace(); return liteAgent(needAgent(sid).start(text), sid); },
    agentReply: async (sid, text, replyTo) => liteAgent(needAgent(sid).reply(text, { replyTo }), sid),
    agentApprove: async (sid, id, decision, reason) => { await needAgent(sid).approve(id, decision, reason); return liteAgent(needAgent(sid).snapshot(), sid); },
    agentCancel: async sid => liteAgent(needAgent(sid).cancel(), sid),
    cli: async sid => cli.session(cliSid(sid)).snapshot(),
    cliSend: async (sid, prompt, o) => { requireWorkspace(); cli.session(cliSid(sid)).send(prompt, o); return cli.session(cliSid(sid)).snapshot(); },
    cliCancel: async sid => { cli.session(cliSid(sid)).cancel(); return cli.session(cliSid(sid)).snapshot(); },
    cliReset: async sid => cli.session(cliSid(sid)).reset(),
    cliModels: async pid => cli.models(pid),
    cliQuota: async (pid, refresh) => cli.quota(pid, { refresh })
  };
}
function remoteInfo() {
  const cfg = settingsStore.get();
  const running = !!(remote && remote.isRunning());
  const token = remote ? remote.token : '';
  return {
    enabled: cfg.remoteEnabled === true, running, port: cfg.remotePort, error: remote ? remote.error : '',
    urls: running ? lanAddresses().map(a => ({ name: a.name, address: a.address, url: `http://${a.address}:${cfg.remotePort}/#k=${token}` })) : [],
    connections: remote ? remote.streams.size : 0
  };
}
/** Bật/tắt/đổi cổng theo cài đặt; áp dụng ngay. */
async function applyRemoteSettings(s) {
  if (!remote) return;
  const want = s.remoteEnabled === true;
  if (!want || remote.port !== s.remotePort) await remote.stop();
  remote.port = s.remotePort;
  if (want && !remote.isRunning()) { try { await remote.start(); } catch { /* lỗi hiển thị qua remoteInfo().error */ } }
  send('studio:remote', remoteInfo());
}
let bridge = null;
let sessionStore = null;
const workspaces = new Map(); // root -> phiên sống, kể cả các thư mục đang chạy nền
let activeWorkspace = null;
let nextWorkspaceId = 0;
const EXTRA_SLOTS = ['s2', 's3'];
let checkpoints = null;
let settingsStore = null;
let defaultCheckpointDir = '';
let rulesStore = null;
let mainWindow = null;
let currentRoot = null;
let projects = null;
let restoreWarning = '';
const chatJobs = new Map(); // jobId -> ngữ cảnh thư mục lúc gửi, kể cả khi phải gửi lại
// Thông báo hệ thống khi cửa sổ không được focus (Gemini trả lời xong, Agent cần duyệt/hỏi/xong).
// Mỗi thông báo có `kind` cũng được ghi vào hộp thông báo trong app (chuông trên thanh trên cùng) để xem lại.
let inbox = null;
let assistant = null;   // trợ lý gợi ý cục bộ (lời chào + gợi ý riêng cho thư mục), không gọi mạng
let updater = null;
const notifier = new Notifier({
  Notification, getWindow: () => mainWindow,
  record: item => inbox?.add(item),
  onOpenUpdate: key => send('studio:open-update', key),
  artDir: process.platform === 'win32'
    ? (app.isPackaged ? path.join(process.resourcesPath, 'notices') : path.join(__dirname, '../build/notices'))
    : null
});

/** Bản đã cài bằng bộ cài NSIS (có trình gỡ cài bên cạnh exe) — chỉ bản này tự cập nhật được. */
function isInstalledBuild() {
  if (process.platform !== 'win32' || !app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return false;
  try { return fs.readdirSync(path.dirname(process.execPath)).some(name => /^Uninstall .+\.exe$/i.test(name)); } catch { return false; }
}
/** Ngôn ngữ người dùng chọn trong bộ cài ('vi' | 'en' | '') — app dùng làm ngôn ngữ giao diện ở lần mở đầu tiên. */
function installLanguage() {
  try {
    const v = fs.readFileSync(path.join(process.resourcesPath || '', 'install-language'), 'utf8').trim();
    return v === 'vi' || v === 'en' ? v : '';
  } catch { return ''; }
}
const CONV_RE = /^https:\/\/gemini\.google\.com\/(?:u\/\d+\/)?app\/[A-Za-z0-9_-]+/;

function publicBridgeInfo() {
  const { url, connected, appVersion, protocol, extension, browser, competingClients } = bridge.info();
  if (browser || competingClients > 1) {
    return { url, connected, appVersion, protocol, extension, ...(browser ? { browser } : {}), ...(competingClients > 1 ? { competingClients } : {}) };
  }
  return { url, connected, appVersion, protocol, extension };
}
function toUI(index) {
  return { name:index.name, root:index.root, files:index.files, directories:index.folders, skipped:index.skipped, truncated:index.truncated, folders:index.extras || [] };
}
/** Dấu hiệu các thư mục mở kèm hiện tại; đổi ⇒ lượt Chat kế tiếp gửi lại đầy đủ ngữ cảnh trong chat mới. */
function foldersKey(root = currentRoot) { return workspace.extraFolders(root).map(f => f.root).join('|'); }
function applyFolders(ctx) {
  if (!ctx.root || !fs.existsSync(ctx.root)) return;
  const list = projects.companions(ctx.projectId, ctx.root).filter(folder => !workspace.overlaps(folder, checkpoints.dir));
  workspace.setExtraFolders(ctx.root, list);
  for (const r of ctx.runners.values()) {
    const dir = r._worktreeMeta?.path;
    if (dir && fs.existsSync(dir)) workspace.setExtraFolders(dir, list, { readOnly: true });
  }
}
// Cập nhật quyền truy cập thư mục mở kèm cho cả các phiên đang chạy nền.
function foldersChanged(id) {
  const before = foldersKey();
  for (const ctx of workspaces.values()) if (ctx.projectId === id) applyFolders(ctx);
  if (foldersKey() !== before) send('studio:workspace', currentIndex());
}
function currentIndex(refresh = false) {
  if (!currentRoot) return null;
  try { return toUI(workspace.scanProject(resolveFolder(currentRoot, true), refresh)); } catch { return null; }
}
function requireWorkspace() {
  if (!currentRoot) throw new Error('Open a project folder first');
  return resolveFolder(currentRoot, true);
}
function R(sid) {
  const r = activeWorkspace.runners.get(sid == null || sid === '' ? 'main' : String(sid));
  if (!r) throw new Error('Phiên không tồn tại (có thể đã bị đóng).');
  return r;
}
function listSessions() {
  return [...activeWorkspace.runners.entries()].map(([id, r]) => ({
    id, runId: r.run.id, goal: r.run.goal, status: r.run.status, turn: r.run.turn, pending: r.pending.length,
    queued: r.queue ? r.queue.length : 0,
    ...(r.worktreeInfo ? { worktree: { path: r.worktreeInfo.path, branch: r.worktreeInfo.branch } } : {})
  }));
}
/** Cài đặt áp dụng ngay (không cần mở lại ứng dụng). */
function applyLiveSettings(s) {
  workspace.configureContext({ files: s.contextFiles, chars: s.contextChars, replyLanguage: s.replyLanguage });
  applyRemoteSettings(s).catch(() => {});
  for (const ctx of workspaces.values()) for (const r of ctx.runners.values()) {
    r.setLimits({ maxTurns: s.maxTurns, contextBudgetChars: budgetCharsFromSettings(s) });
    r.setReplyLanguage(s.replyLanguage);
    if (typeof s.autoApplyEdits === 'boolean' && r.defaultAutoEdits !== s.autoApplyEdits) r.setDefaultAutoEdits(s.autoApplyEdits);
    if (typeof s.autoRunCommands === 'boolean' && r.defaultAutoExec !== s.autoRunCommands) r.setDefaultAutoExec(s.autoRunCommands);
  }
}
/** Cách gửi prompt dài hiện hành (Cài đặt, áp dụng ngay). */
function deliveryPolicy() {
  const s = settingsStore ? settingsStore.get() : SETTING_DEFAULTS;
  return { mode: s.promptDelivery, threshold: s.fileDeliveryThreshold };
}
/** Kế hoạch gửi kèm tệp .txt cho một prompt Chat (null = gửi thẳng). `data` là các đoạn dữ liệu có thật trong prompt. */
function chatFileDelivery(prompt, data, { force = false } = {}) {
  const plan = planDelivery(prompt, { ...deliveryPolicy(), data, force });
  return plan.mode === 'file' ? { prompt: plan.prompt, file: plan.file } : null;
}
function settingsPayload(extra = {}) {
  const languages = Object.entries(REPLY_LANGUAGES).map(([id, { label }]) => ({ id, label }));
  return { settings: settingsStore.get(), defaults: SETTING_DEFAULTS, ranges: SETTING_RANGES, labels: SETTING_LABELS, languages, restartKeys: RESTART_KEYS, version: APP_VERSION, checkpointDirInUse: checkpoints ? checkpoints.dir : '', ...extra };
}
function makeRunner(slot, opts = {}, ctx = activeWorkspace) {
  const { root: mainRoot, runners, terminal, preview } = ctx;
  const sid = slot || 'main';
  const cfg = settingsStore ? settingsStore.get() : SETTING_DEFAULTS;
  const wt = opts.worktree || null;
  const activeRoot = wt ? wt.path : mainRoot;
  const worktreeInfo = wt ? { path: wt.path, branch: wt.branch || '', slot: sid } : null;
  // Mỗi Agent lắng nghe job trên cùng một bridge, kể cả khi chạy nền.
  if (bridge.listenerCount('job') >= bridge.getMaxListeners() - 1) bridge.setMaxListeners(bridge.getMaxListeners() + 10);
  const r = new AgentRunner({ defaultAutoEdits: cfg.autoApplyEdits === true, defaultAutoExec: cfg.autoRunCommands === true, maxTurns: cfg.maxTurns, contextBudgetChars: budgetCharsFromSettings(cfg), replyLanguage: cfg.replyLanguage, bridge, workspace, tools, checkpoints, getRoot: () => activeRoot, sessions: sessionStore, rules: rulesStore, terminal, preview, slot, bridgeSession: ctx.id + '-' + sid, isMulti: () => workspaces.size > 1 || runners.size > 1, worktreeInfo, deliveryPolicy });
  if (wt) {
    r._worktreeMeta = { mainRoot, path: wt.path, baseline: wt.baseline || {} };
    workspace.setExtraFolders(wt.path, workspace.extraFolders(mainRoot).map(f => f.root), { readOnly: true });
  }
  let lastStatus = '';
  let lastPendingIds = '';
  r.on('state', snapshot => {
    if (ctx === activeWorkspace) {
      send('studio:agent', { ...snapshot, sessionId: sid });
      send('studio:sessions', listSessions());
      remoteAgentPush(sid);
    }
    if (snapshot.status !== lastStatus) publishActivity();
    // Báo khi Agent chuyển sang trạng thái cần người dùng (chỉ khi cửa sổ không được focus — Notifier tự kiểm tra).
    const label = ctx !== activeWorkspace && mainRoot ? path.basename(mainRoot) : runners.size > 1 ? (sid === 'main' ? 'Phiên 1' : `Phiên ${sid.slice(1)}`) : '';
    const agentPending = (snapshot.pending || []).filter(p => p.source === 'agent');
    const pendingIds = agentPending.map(p => p.id).join(',');
    if (snapshot.status === 'waiting_approval' && pendingIds && pendingIds !== lastPendingIds) {
      notifier.agentAttention({ kind: 'proposal', id: pendingIds, path: agentPending[0].label }, label);
    } else if (snapshot.status !== lastStatus && lastStatus === 'running') {
      if (snapshot.status === 'waiting_user') notifier.agentAttention({ kind: 'question', id: `${snapshot.id || ''}:${snapshot.turn || 0}`, text: snapshot.question || '' }, label);
      else if (snapshot.status === 'done') notifier.agentAttention({ kind: 'done', id: `${snapshot.id || ''}:${snapshot.turn || 0}`, text: snapshot.goal || '' }, label);
    }
    lastStatus = snapshot.status;
    lastPendingIds = pendingIds;
  });
  r.on('file-written', data => { workspace.clearScanCache(); if (ctx === activeWorkspace) send('studio:file-written', data); });
  r.on('attention', info => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) mainWindow.flashFrame(true);
    if (info && info.kind === 'proposal') notifier.agentAttention(info, '');
    if (ctx === activeWorkspace) send('studio:attention', { ...(info && typeof info === 'object' ? info : {}), sessionId: sid });
  });
  runners.set(sid, r);
  return r;
}
async function closeSession(id) {
  const { runners } = activeWorkspace;
  const r = runners.get(id);
  if (!r) return;
  if (r._worktreeMeta) {
    const wt = r._worktreeMeta;
    const answer = await dialog.showMessageBox(mainWindow, { type: 'question', message: 'Đóng phiên và xóa bản làm việc riêng?', detail: wt.path, buttons: ['Giữ phiên', 'Đóng và xóa worktree'], defaultId: 0, cancelId: 0 });
    if (answer.response !== 1 || runners.get(id) !== r) return;
  }
  try { r.cancel(); } catch { /* ignore */ }
  r.dispose();
  runners.delete(id);
  if (r._worktreeMeta) {
    await git.removeWorktree(r._worktreeMeta.mainRoot, r._worktreeMeta.path).catch(() => {});
    sessionStore.clear(r._worktreeMeta.path, id);
    fs.rmSync(r._worktreeMeta.path + '.json', { force: true });
  } else if (r.getRoot() && sessionStore) {
    sessionStore.clear(r.getRoot(), id);
  }
}
function worktreePath(root, slot) {
  const key = require('node:crypto').createHash('sha1').update(String(root)).digest('hex').slice(0, 12);
  return path.join(app.getPath('userData'), 'worktrees', `${key}-${slot}`);
}
function saveWorktree(wt) {
  const file = wt.path + '.json';
  fs.writeFileSync(file + '.tmp', JSON.stringify({ root: wt.mainRoot, branch: wt.branch, baseline: wt.baseline }));
  fs.renameSync(file + '.tmp', file);
}
function startProjectRunners() {
  makeRunner('');
  if (currentRoot) {
    for (const slot of EXTRA_SLOTS) {
      const dir = worktreePath(currentRoot, slot);
      if (fs.existsSync(dir + '.json')) {
        try {
          const saved = JSON.parse(fs.readFileSync(dir + '.json', 'utf8'));
          if (saved.root !== currentRoot || !saved.baseline || !fs.existsSync(path.join(dir, '.git'))) throw new Error(dir);
          makeRunner(slot, { worktree: { path: dir, branch: saved.branch, baseline: saved.baseline } });
        } catch { restoreWarning = `Không khôi phục được worktree. Kiểm tra thư mục ${dir}.`; }
      } else if (sessionStore.load(currentRoot, slot)) makeRunner(slot);
    }
  }
}
function createWorkspace(root) {
  const ctx = {
    root, id: ++nextWorkspaceId, projectId: projects.snapshot().active?.projectId,
    runners: new Map(), creatingSessions: new Set(), terminal: new TerminalManager(),
    chat: { generation: 0, active: false, url: null, sessionId: null, language: 'auto', folders: '' },
    preview: new WebPreview({ createWindow: opts => new BrowserWindow(opts), onChange: st => {
      if (activeWorkspace === ctx) send('studio:preview', st);
    } })
  };
  ctx.terminal.on('update', list => {
    if (activeWorkspace === ctx) send('studio:terminal', list);
    publishActivity();
  });
  workspaces.set(root, ctx);
  return ctx;
}
function disposeWorkspace(ctx) {
  for (const [id, meta] of chatJobs) if (meta.ctx === ctx) {
    if (!meta.finished) bridge.cancel(id);
    chatJobs.delete(id);
  }
  cli?.disposeRoot(ctx.root);
  studio?.disposeRoot(ctx.root);
  ctx.preview.close();
  ctx.terminal.dispose();
  for (const r of ctx.runners.values()) {
    r.dispose();
    r.removeAllListeners();
    if (r._worktreeMeta && fs.existsSync(r.getRoot())) workspace.setExtraFolders(r.getRoot(), []);
  }
  if (ctx.root && fs.existsSync(ctx.root)) workspace.setExtraFolders(ctx.root, []);
  workspaces.delete(ctx.root);
}
function activity() {
  const roots = new Set(), profiles = new Set();
  let running = false, approval = false;
  for (const ctx of workspaces.values()) {
    const runners = [...ctx.runners.values()];
    if (studio?.running(ctx.root) || ctx.creatingSessions.size || runners.some(r => r.run.status === 'running')
        || ctx.terminal.list().some(p => p.status === 'running')) {
      running = true;
      roots.add(ctx.root);
    }
    if (runners.some(r => r.run.status === 'waiting_approval')) {
      approval = true;
      roots.add(ctx.root);
    }
  }
  for (const s of cli.allSessions()) if (s.state.status === 'running') {
    running = true;
    roots.add(s.getRoot());
    profiles.add(s.state.profileId);
  }
  for (const meta of chatJobs.values()) if (!meta.finished) {
    running = true;
    roots.add(meta.ctx.root);
  }
  // Studio can work without a project. An approval keeps its folder busy but is not processing.
  return { roots: [...roots].filter(Boolean), profiles: [...profiles], phase: running ? 'running' : approval ? 'approval' : 'idle' };
}
let lastActivity = '';
function publishActivity() {
  const next = activity();
  const key = JSON.stringify(next);
  if (key === lastActivity) return;
  lastActivity = key;
  send('studio:activity', next);
}
function ensureRemovable(roots) {
  if (activity().roots.some(root => roots.some(folder => sameFolder(root, folder)))) {
    throw new Error('Thư mục đang có phiên chạy. Hãy dừng phiên trước khi gỡ.');
  }
}
function activateWorkspace(index) {
  restoreWarning = '';
  const nextRoot = index?.root || null;
  if (nextRoot === currentRoot || sameFolder(nextRoot, currentRoot)) return currentIndex();
  for (const timer of remoteAgentTimers.values()) clearTimeout(timer);
  remoteAgentTimers.clear();
  try {
    if (nextRoot && checkpoints.dir !== defaultCheckpointDir) validateCheckpointDir(checkpoints.dir, nextRoot);
  } catch { checkpoints.dir = defaultCheckpointDir; }
  if (!currentRoot && !studio?.running(null)) disposeWorkspace(activeWorkspace);
  const existing = workspaces.get(nextRoot) || [...workspaces.values()].find(ctx => sameFolder(ctx.root, nextRoot));
  activeWorkspace = existing || createWorkspace(nextRoot);
  currentRoot = activeWorkspace.root;
  if (currentRoot) foldersChanged(activeWorkspace.projectId);
  workspace.clearScanCache();
  if (!existing) startProjectRunners();
  send('studio:sessions', listSessions());
  send('studio:terminal', activeWorkspace.terminal.list());
  send('studio:preview', activeWorkspace.preview.status());
  if (remote) remote.broadcast('sessions', listSessions());
  if (studio) studio.refresh();
  return index ? currentIndex() : null;
}
function createWindow() {
  const iconPath = path.join(__dirname, '../public/icon128.png');
  mainWindow = new BrowserWindow({
    width: 1480, height: 920, minWidth: 960, minHeight: 640,
    ...(process.platform === 'win32' ? {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#101012', symbolColor: '#e8e8ea', height: 44 }
    } : {}),
    backgroundColor: '#141416', title: 'Amee',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation:true, nodeIntegration:false, sandbox:true,
      webSecurity:true
    }
  });
  if (process.platform !== 'darwin') mainWindow.removeMenu();
  if (process.platform === 'win32') {
    const contents = mainWindow.webContents;
    const appUrl = process.env.GPS_DEV_URL ? new URL(process.env.GPS_DEV_URL).href
      : pathToFileURL(path.join(__dirname, '../dist/index.html')).href;
    // getDisplayMedia needs a video source. Limit it to Amee's own frame, never the desktop.
    // Only a click in the trusted renderer may start Windows output analysis.
    contents.session?.setDisplayMediaRequestHandler((request, grant) => {
      const { frame, userGesture, audioRequested, videoRequested } = request;
      if (!userGesture || !audioRequested || !videoRequested || !frame || contents.isDestroyed() ||
          frame !== contents.mainFrame || frame.url !== appUrl) return grant({});
      grant({ video: frame, audio: 'loopback' });
    });
  }
  // Start maximized and keep the Windows taskbar accessible.
  mainWindow.once('ready-to-show', () => { mainWindow.maximize(); mainWindow.show(); });
  // A captured renderer can report itself visible even while Windows has minimized it.
  for (const event of ['minimize', 'hide']) mainWindow.on(event, () => send('studio:window-hidden', true));
  for (const event of ['restore', 'show']) mainWindow.on(event, () => send('studio:window-hidden', false));
  // Quay lại cửa sổ: số liệu hạn mức cũ hơn 30 giây được đọc lại ngay.
  for (const ev of ['focus', 'restore', 'show']) mainWindow.on(ev, () => { if (cliWatch) cliWatch.refreshAll(30_000); });
  mainWindow.webContents.setWindowOpenHandler(({url}) => {
    const target = webUrl(url);
    if (target) void shell.openExternal(target);
    return { action:'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const dev = process.env.GPS_DEV_URL;
    if (dev && url.startsWith(dev)) return;
    if (!dev && url.startsWith('file:')) return;
    event.preventDefault();
  });
  if (process.env.GPS_DEV_URL) mainWindow.loadURL(process.env.GPS_DEV_URL);
  else mainWindow.loadFile(path.join(__dirname,'../dist/index.html'));
}
function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}
function notifyJob(job) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('studio:job', job);
}
function notifyStatus() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('studio:connection', publicBridgeInfo());
}
app.whenReady().then(async () => {
  const userData = app.getPath('userData');
  // Token + cổng được lưu lại: không phải ghép nối lại extension mỗi lần mở app.
  settingsStore = new SettingsStore(path.join(userData, 'settings.json'));
  inbox = new Inbox(path.join(userData, 'notifications.json'), { onChange: snap => send('studio:inbox', snap) });
  inbox.retireUpdateActions();   // nút "cài" của lần chạy trước không còn hiệu lực; bản đã tải sẽ được xác minh lại
  if (app.isPackaged) inbox.noteInstalled(APP_VERSION);
  updater = new UpdateManager({
    current: APP_VERSION,
    dir: path.join(userData, 'updates'),
    canInstall: isInstalledBuild,
    enabled: () => settingsStore.get().autoUpdate,
    onChange: snap => {
      if (snap.status === 'latest') inbox.fillPublicationTime(snap.latest, snap.publishedAt);
      send('studio:update', snap);
    },
    onEvent: event => notifier.update(event),
    quit: () => app.quit()
  });
  if (app.isPackaged) updater.start();   // chạy từ mã nguồn/test: không tự hỏi GitHub
  projects = new ProjectStore(path.join(userData, 'projects.json'));
  try {
    const root = projects.restore();
    if (root) { workspace.scanProject(root); currentRoot = root; }
  } catch (error) { restoreWarning = error.message; }
  const settings = settingsStore.get();
  const stateFile = path.join(userData, 'bridge-state.json');
  const state = loadOrCreateState(stateFile);
  if (settings.bridgePort !== state.port) { state.port = settings.bridgePort; delete state.fallbackPort; }
  bridge = new Bridge({ token: state.token, port: state.port, fallbackPort: state.fallbackPort, trustedExtensions: state.trustedExtensions, lastBrowser: state.lastBrowser });
  powerMonitor?.on('suspend', () => bridge.suspend());
  powerMonitor?.on('resume', () => bridge.resume());
  // Ghép nối tự động: extension chưa có token xin kết nối → hỏi người dùng bằng hộp thoại hệ thống (không tự cho phép).
  bridge.onPairRequest = async ({ extensionId, version }) => {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
    if (win) { try { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } catch { /* vẫn hỏi dù không đưa được cửa sổ lên trước */ } }
    const opts = {
      type: 'question', buttons: ['Cho phép', 'Từ chối'], defaultId: 1, cancelId: 1, noLink: true,
      title: 'Ghép nối extension',
      message: 'Một extension trình duyệt muốn kết nối với Amee',
      detail: `ID extension: ${extensionId}${version ? ` · phiên bản ${version}` : ''}\n\nChỉ bấm "Cho phép" nếu bạn vừa cài hoặc tải lại extension "Amee Bridge". Extension được phép sẽ nhận prompt từ Amee, gửi sang Gemini Web và trả câu trả lời về đây.`
    };
    const choice = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
    return choice.response === 0;
  };
  bridge.on('pair-trusted', list => {
    state.trustedExtensions = list;
    try { saveState(stateFile, state); } catch { /* vẫn chạy; lần sau extension phải xin lại */ }
  });
  bridge.on('browser-detected', browser => {
    if (browser && state.lastBrowser !== browser) {
      state.lastBrowser = browser;
      try { saveState(stateFile, state); } catch { /* vẫn chạy */ }
    }
    notifyStatus();
  });
  // Tệp Gemini tạo ra (ảnh/video/nhạc/tài liệu): kiểm tra loại bằng magic bytes, lưu ngoài dự án; giao diện chỉ thấy metadata.
  // Nhận về vào thư mục tạm media-temp (tự xoá sau 24 giờ); chỉ tệp người dùng bấm Lưu mới chuyển sang received và được giữ.
  received = new ReceivedStore(path.join(userData, 'received'), { tempDir: path.join(userData, 'media-temp') });
  bridge.onReceiveFile = ({ name, data }) => received.save({ name, data });
  try { received.purge(); } catch { /* thử lại ở lượt dọn sau */ }
  setInterval(() => { try { received.purge(); } catch { /* thử lại lần sau */ } }, 60 * 60 * 1000).unref();
  bridge.on('ui', ev => send('studio:ui', ev));
  await bridge.start();
  state.fallbackPort = bridge.portFallback ? bridge.port : undefined;
  try { saveState(stateFile, state); } catch { /* bridge remains available for this run */ }
  defaultCheckpointDir = path.join(userData, 'checkpoints');
  let cpDir = defaultCheckpointDir;
  if (settings.checkpointDir) { try { cpDir = validateCheckpointDir(settings.checkpointDir, currentRoot); } catch { cpDir = defaultCheckpointDir; } }
  checkpoints = new CheckpointStore(cpDir);
  activeWorkspace = createWorkspace(currentRoot);
  applyFolders(activeWorkspace);
  rulesStore = new RulesStore(path.join(userData, 'rules'));
  const history = new WorkHistory(path.join(userData, 'work-history'), row => send('studio:work-history', row));
  sessionStore = new SessionStore(path.join(userData, 'sessions'), (root, slot, data) => {
    const owner = [...workspaces.values()].find(ctx => ctx.runners.get(slot)?._worktreeMeta?.path === root);
    history.save(owner?.root ?? root, 'agent', slot, root, data);
  });
  // CLI (Codex / Antigravity / OpenCode): profile lưu ở userData; mỗi profile một thư mục đăng nhập riêng trong thư mục người dùng.
  assistant = new LocalAssistant({ workspace, git, sessions: sessionStore, statsFile: path.join(userData, 'assistant.json') });
  cliProfiles = new CliProfileStore(path.join(userData, 'cli-profiles.json'));
  cli = new CliService({ profiles: cliProfiles, getRoot: () => currentRoot, getFolders: root => workspace.extraFolders(root), attachDir: path.join(userData, 'cli-attachments'), sessionDir: path.join(userData, 'cli-sessions'),
    onSave: (root, slot, data) => history.save(root, 'cli', slot, root, data), progress: true,
    autoSwitch: () => !settingsStore || settingsStore.get().cliAutoSwitch !== false });
  // Studio: model 3D, ảnh 2D, hoạt hình. Dữ liệu làm việc nằm trong userData; chỉ tệp xuất mới vào dự án.
  // Lượt CLI vừa tiêu hạn mức của tài khoản này (khung CLI và Studio dùng chung).
  const cliTurnEnded = info => { cli.invalidateQuota(info.profileId); cliHistory.addTokens(info.profileId, info.usage); void cliWatch.refresh(info.profileId); };
  studio = registerStudio({ onActivity: publishActivity, onCliEnd: cliTurnEnded, ipcMain, dialog, shell, nativeImage, getWindow: () => mainWindow, send, dir: path.join(userData, 'asset-studio'), getRoot: () => currentRoot,
    writeTarget: (root, rel) => workspace.resolveWriteTarget(root, rel, { image: true }).dest, downloads: () => app.getPath('downloads'),
    profiles: cliProfiles, version: APP_VERSION, lang: () => settingsStore.get().replyLanguage,
    isOut: (id, model) => cli.switcher.isOut(id, model), windowOf: (id, model) => cli._contextWindow(id, model),
    onFinished: r => notifier.notify({ kind: 'agent', icon: r.status === 'done' ? 'done' : r.status === 'error' ? 'error' : 'agent', key: `studio:${r.id}`, title: r.status === 'done' ? 'Studio đã làm xong' : r.status === 'error' ? 'Studio gặp lỗi' : 'Studio đã dừng', body: r.error || r.name || '' }) });
  cliHistory = new UsageHistory({ file: path.join(userData, 'cli-usage.json'), parseWindows: parseCodexRateLimits });
  cliWatch = new CliWatcher({
    service: cli,
    busy: () => (studio ? studio.busyProfiles() : []),
    isVisible: () => (!!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()) || (!!remote && remote.streams.size > 0),
    onQuota: (id, entry) => { if (entry) cliHistory.record(id, entry); else cliHistory.breakLine(id); const ev = { id, entry }; send('studio:cli-quota', ev); if (remote) remote.broadcast('cli-quota', ev); },
    onProfiles: list => { send('studio:cli-profiles', list); if (remote) remote.broadcast('cli-profiles', remoteProfiles()); }
  });
  cli.emitNew = s => {
    // Giao diện nhận phần thay đổi; điện thoại nhận bản đủ, thưa hơn (transcript dài qua Wi-Fi).
    let phoneTimer = null;
    const toPhone = () => { phoneTimer = null; if (remote?.streams.size && cli.sessions.get(s.id) === s) remote.broadcast('cli', s.snapshot()); };
    s.on('update', up => {
      publishActivity();
      if (cli.sessions.get(s.id) !== s) return;
      send('studio:cli', up);
      if (!remote?.streams.size) return;
      if (up.status !== 'running') { clearTimeout(phoneTimer); toPhone(); }
      else phoneTimer ??= setTimeout(toPhone, 500);
    });
    s.on('finished', info => {
      cliTurnEnded(info);
      const cliName = [s.getRoot() !== currentRoot && path.basename(s.getRoot()), CLI_KIND_NAME[info.kind] || 'CLI'].filter(Boolean).join(' · ');
      if (info.status === 'done') notifier.agentAttention({ kind: 'done', id: `cli:${info.sessionId}:${Date.now()}` }, cliName);
      else if (info.status === 'error') notifier.agentAttention({ kind: 'cli-error', id: `cli:${info.sessionId}:${Date.now()}` }, cliName);
    });
  };
  // Điều khiển từ điện thoại: mã ghép nối riêng (userData), server chỉ chạy khi bật trong Cài đặt.
  remoteTokenFile = path.join(userData, 'remote-state.json');
  remote = new RemoteServer({ token: loadOrCreateToken(remoteTokenFile), port: settings.remotePort, uiDir: path.join(__dirname, 'remote-ui'), controller: remoteController() });
  if (settings.remoteEnabled) { try { await remote.start(); } catch { /* lỗi hiển thị trong Cài đặt */ } }
  startProjectRunners();
  workspace.configureContext({ files: settings.contextFiles, chars: settings.contextChars, replyLanguage: settings.replyLanguage });
  bridge.on('job', job => {
    if (job.kind === 'chat') {
      const meta = chatJobs.get(job.id);
      if (!meta) {
        notifyJob(job);
        return;
      }
      const { chat, root } = meta.ctx;
      const current = meta.generation === chat.generation;
      if (current) {
        const m = job.conversationUrl && CONV_RE.exec(job.conversationUrl);
        if (m && job.status !== 'queued') chat.url = m[0];
        if (job.status === 'final') chat.active = true;
      }
      // Gửi lại kèm TOÀN BỘ ngữ cảnh trong chat mới (bản cũ làm mất snapshot) khi:
      // - tab Gemini đang ở cuộc trò chuyện khác;
      // - lượt bị treo (extension báo 'stalled'): chat cũ còn câu hỏi chưa trả lời, gửi lại bằng tệp .txt (phép đo 10/12/2026).
      const retryable = job.code === 'conversation_mismatch' || (job.code === 'stalled' && !meta.media);
      if (current && job.status === 'error' && retryable && !meta.retried && (root || meta.media)) {
        meta.retried = true;
        try {
          const ctx = meta.media ? { prompt: meta.question, dataSections: [] } : workspace.buildContext(resolveFolder(root, true), meta.question, { activePath: meta.activePath, priorMessages: meta.priorMessages, replyLanguage: meta.replyLanguage });
          const prompt = ctx.prompt + (meta.attText || '');
          const data = meta.attText ? [...ctx.dataSections, { label: 'Tệp người dùng đính kèm', text: meta.attText }] : ctx.dataSections;
          chat.url = null; chat.active = false;
          chat.language = meta.media ? 'auto' : meta.replyLanguage;
          chat.folders = meta.media ? '' : foldersKey(root);
          bridge.requeue(job.id, { prompt, newChat: true, fileDelivery: meta.media ? null : chatFileDelivery(prompt, data, { force: job.code === 'stalled' }) });
          return;
        } catch { /* rơi xuống: báo lỗi như bình thường */ }
      }
      if ((job.status === 'final' || job.status === 'error') && meta && !meta.notified) { meta.notified = true; notifier.chatDone(job, String(meta.question).split('\n\n').pop()); }  // phần cuối = câu hỏi gốc (bỏ chỉ dẫn chế độ)
      if (['final', 'error', 'cancelled'].includes(job.status)) {
        meta.finished = true;
        publishActivity();
        setTimeout(() => chatJobs.delete(job.id), 60_000).unref();
      }
    }
    notifyJob(job);
  });
  bridge.on('heartbeat', notifyStatus);
  bridge.on('model', state => send('studio:model', state));
  // Trình duyệt chỉ được ĐỀ XUẤT ghi file; người dùng duyệt (kèm diff) trong Amee.
  bridge.onProposeWrite = (relPath, content) => R().proposeExternalWrite(relPath, content);
  bridge.onGetWorkspace = async () => { const { folders, directories, ...index } = currentIndex() || {}; return index.root ? index : null; };
  ipcMain.handle('studio:init', (_event, refresh) => ({ workspace: currentIndex(refresh === true), connection: publicBridgeInfo(), projects: projects.snapshot(), activity: activity(), restoreWarning }));
  ipcMain.handle('projects:list', () => projects.snapshot());
  const chats = new ChatHistory(userData);
  ipcMain.on('history:chats', event => {
    try { event.returnValue = { data: chats.load() }; }
    catch (error) { event.returnValue = { error: error.message }; }
  });
  ipcMain.on('history:save-chats', (event, ids, changed) => {
    try {
      chats.save(ids, changed);
      event.returnValue = { ok: true };
    } catch (error) { event.returnValue = { error: error.message }; }
  });
  const imported = new Set();
  ipcMain.handle('projects:history', () => projects.snapshot().projects.flatMap(project => project.folders.flatMap(root => {
    const rows = history.summaries(root);
    if (!imported.has(root)) {
      for (const slot of ['main', ...EXTRA_SLOTS]) {
        const sources = slot === 'main' ? [root] : [root, worktreePath(root, slot)];
        for (const source of sources) {
          const data = sessionStore.load(source, slot === 'main' ? '' : slot);
          if (data?.run.id && ![...rows.values()].some(r => r.nativeId === data.run.id && r.sourceRoot === source)) history.save(root, 'agent', slot, source, data);
        }
      }
      const dir = path.join(cli.sessionDir, require('node:crypto').createHash('sha256').update(root).digest('hex'));
      if (fs.existsSync(dir)) for (const name of fs.readdirSync(dir)) {
        if (!/^cli\d{1,3}\.json$/.test(name)) continue;
        const slot = name.slice(0, -5);
        try {
          const file = path.join(dir, name);
          const data = JSON.parse(fs.readFileSync(file, 'utf8'));
          if (data.root !== root) continue;
          data.historyId = cliHistoryId(data, slot);
          data.savedAt ||= fs.statSync(file).mtimeMs;
          if (![...rows.values()].some(r => r.nativeId === data.historyId && r.kind === 'cli')) history.save(root, 'cli', slot, root, data);
        } catch { /* A damaged legacy slot does not hide other sessions. */ }
      }
      imported.add(root);
    }
    return [...rows.values()];
  })));
  ipcMain.handle('projects:open-history', (_event, projectId, root, id) => {
    if (projects.folder(projectId, root) !== currentRoot) throw new Error('Dự án đang mở đã thay đổi.');
    const { row, data } = history.read(currentRoot, id);
    if (row.kind === 'agent') {
      const { runners, creatingSessions } = activeWorkspace;
      const candidates = [...runners.values()].filter(r => r.getRoot() === row.sourceRoot);
      const live = candidates.find(r => r.run.id === row.nativeId);
      if (live) return { slot: live.slot || 'main' };
      const saved = candidates.find(r => !r.run.id && r.previousSession()?.id === row.nativeId);
      if (saved) { saved.resume({ continueRun: false }); return { slot: saved.slot || 'main' }; }
      if (row.sourceRoot !== currentRoot) return { transcript: data.steps.map(s => s.text || s.output || s.label).filter(Boolean).join('\n\n') };
      let target = candidates.find(r => !r.run.id && !r.queue.length && !r.pending.length);
      if (!target) {
        const slot = EXTRA_SLOTS.find(s => !runners.has(s) && !creatingSessions.has(s));
        target = slot ? makeRunner(slot) : candidates.find(r => !r._running && !r.queue.length && !r.pending.length);
      }
      if (!target) throw new Error('Các phiên Agent đang bận. Hãy mở lại sau khi một phiên hoàn thành.');
      target.flushSession(true);
      target.reset();
      sessionStore.save(currentRoot, data, target.slot);
      target.resume({ continueRun: false });
      return { slot: target.slot || 'main' };
    }
    const original = cli.sessions.get(row.slot) || (cli.sessions.size < MAX_CLI_SESSIONS ? cli.session(row.slot) : null);
    const live = [...cli.sessions.values()].find(s => s.state.historyId === row.nativeId);
    if (live) return { slot: live.id };
    let target = original;
    // Mã phiên cũ có thể đã được dùng cho hội thoại khác. Chỉ khôi phục vào phiên trống.
    const blank = s => s && s.state.status !== 'running' && !s.state.thread && !s.state.pending && !s.state.queue.length && !s.state.items.length;
    if (!blank(target)) target = [...cli.sessions.values()].find(blank);
    for (let i = 1; !target && i <= MAX_CLI_SESSIONS && cli.sessions.size < MAX_CLI_SESSIONS; i++) {
      if (cli.sessions.has('cli' + i)) continue;
      const candidate = cli.session('cli' + i);
      if (candidate.state.historyId === row.nativeId) return { slot: candidate.id };
      if (blank(candidate)) target = candidate;
    }
    if (!target) throw new Error('Hãy đóng một phiên CLI để mở lại hội thoại này.');
    target._saveQueue();
    target.restoreSaved(currentRoot, { ...data, queue: [] });
    target._emit(true);
    return { slot: target.id };
  });
  ipcMain.handle('projects:open', (_event, id, root) => {
    const index = workspace.scanProject(projects.folder(id, root));
    projects.activate(id, index.root);
    return { workspace: activateWorkspace(index), projects: projects.snapshot() };
  });
  ipcMain.handle('projects:add-folders', async (_event, id) => {
    projects.get(id);
    const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'multiSelections'], title: 'Thêm thư mục vào dự án' });
    if (result.canceled || !result.filePaths.length) return projects.snapshot();
    const list = projects.addFolders(id, result.filePaths);
    foldersChanged(id);
    return list;
  });
  // Bật/tắt một thư mục trong nhóm mở cùng lúc. Chỉ nhận thư mục người dùng đã thêm vào dự án qua hộp thoại.
  ipcMain.handle('projects:together', (_event, id, root, on) => {
    const list = projects.setTogether(id, root, on === true);
    foldersChanged(id);
    return list;
  });
  ipcMain.handle('projects:edit', (_event, id, patch) => projects.update(id, patch));
  ipcMain.handle('projects:reorder', (_event, id, direction) => projects.reorder(id, direction));
  ipcMain.handle('projects:remove-folder', (_event, id, root) => {
    ensureRemovable([root]);
    const list = projects.removeFolder(id, root);
    for (const ctx of workspaces.values()) if (sameFolder(ctx.root, root)) disposeWorkspace(ctx);
    foldersChanged(id);
    return list;
  });
  ipcMain.handle('projects:remove', (_event, id) => {
    const wasActive = projects.snapshot().active?.projectId === id;
    ensureRemovable(projects.get(id).folders);
    const list = projects.remove(id);
    if (wasActive && currentRoot) activateWorkspace(null);
    for (const ctx of workspaces.values()) if (ctx.projectId === id) disposeWorkspace(ctx);
    if (wasActive) restoreWarning = '';
    return list;
  });
  ipcMain.handle('projects:reveal', async (_event, id, root) => {
    const error = await shell.openPath(projects.folder(id, root));
    if (error) throw new Error(error);
    return true;
  });
  ipcMain.handle('projects:search', async (_event, id, rawQuery) => {
    const query = typeof rawQuery === 'string' ? rawQuery.trim().slice(0, 160) : '';
    const project = projects.get(id);
    const hits = [];
    const unavailable = [];
    if (query.length < 2) return { hits, unavailable };
    for (const folder of project.folders) {
      try {
        const root = projects.folder(id, folder);
        const matches = await workspace.grepProject(root, query, { max: 20, single: true });
        hits.push(...matches.map(match => ({ ...match, root })));
      } catch { unavailable.push(folder); }
    }
    return { hits, unavailable };
  });
  ipcMain.handle('projects:run-action', (_event, id, index) => {
    if (projects.snapshot().active?.projectId !== id) throw new Error('Hãy mở dự án trước khi chạy lệnh.');
    const action = Number.isInteger(index) ? projects.get(id).actions[index] : null;
    if (!action) throw new Error('Lệnh đã lưu không còn tồn tại.');
    return activeWorkspace.terminal.start(projects.folder(id), action.command, { name: action.name, source: 'user' });
  });
  ipcMain.handle('model:get', () => bridge.modelState());
  ipcMain.handle('model:select', (_event, target) => bridge.requestModelSwitch(String(target == null ? '' : target)));
  ipcMain.handle('model:scan', () => bridge.requestModelScan());
  ipcMain.handle('model:thinking', (_event, level) => bridge.requestThinking(String(level == null ? '' : level)));
  ipcMain.handle('studio:choose-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'], title: 'Mở thư mục dự án' });
    if (result.canceled || !result.filePaths[0]) return null;
    const index = workspace.scanProject(resolveFolder(result.filePaths[0]));
    projects.openFolder(index.root);
    return activateWorkspace(index);
  });
  ipcMain.handle('studio:read-file', (_event, relative) => workspace.readProjectFile(requireWorkspace(), relative));
  ipcMain.handle('studio:open-reply-path', (_event, value, expectedRoot, sid, preview) => {
    if (expectedRoot !== currentRoot) throw new Error('Dự án đang mở đã thay đổi.');
    const root = sid ? R(sid).getRoot() : currentRoot;
    return openReplyPath(shell, root, value, preview === true && root === currentRoot);
  });
  ipcMain.handle('studio:write-file', (_event, relative, content) => {
    const root = requireWorkspace();
    const res = workspace.writeProjectFile(root, relative, content);
    const cp = checkpoints.record(root, res.path, res.previous, content, { source: 'editor', note: 'Sửa trong trình soạn thảo' });
    return { path: res.path, size: res.size, backup: null, checkpoint: cp.id };
  });
  ipcMain.handle('studio:search', (_event, query) => workspace.grepProject(requireWorkspace(), String(query).slice(0,200)));
  // Tạo ảnh/video/nhạc (công cụ Gemini): chỉ gửi đúng câu mô tả, không kèm mã nguồn dự án.
  const isMediaTool = opts => !!(opts && ['image', 'video', 'music'].includes(opts.tool));
  ipcMain.handle('studio:folder-preview', (_event, question, activePath, isFollowUp, sessionId, agentId) => {
    const root = agentId ? R(agentId).getRoot() : requireWorkspace();
    const { chat } = activeWorkspace;
    const sameSession = !sessionId || !chat.sessionId || sessionId === chat.sessionId;
    const followUp = !agentId && isFollowUp && chat.active && sameSession && settingsStore.get().replyLanguage === chat.language && foldersKey() === chat.folders;
    return workspace.buildContext(root, question, { activePath: agentId ? '' : activePath, isFollowUp: followUp, pinsOnly: !!agentId }).folderStats;
  });
  // Hàng đợi có thể tiếp tục ở nền, nhưng chỉ trong phiên đã mở ở thư mục đó.
  function chatWorkspace(opts) {
    if (!opts?.workspaceRoot || sameFolder(opts.workspaceRoot, currentRoot)) return activeWorkspace;
    const ctx = workspaces.get(opts.workspaceRoot);
    if (!ctx || !opts.sessionId || ctx.chat.sessionId !== opts.sessionId) throw new Error('Phiên trò chuyện đã thay đổi.');
    return ctx;
  }
  ipcMain.handle('studio:prepare', (_event, question, activePath='', isFollowUp=false, opts=null) => {
    const owner = chatWorkspace(opts);
    const priorMessages = opts && Array.isArray(opts.priorMessages) ? opts.priorMessages : undefined;
    const ctx = isMediaTool(opts)
      ? { prompt: String(question), included: [], pinned: [], totalFiles: 0, truncated: false, characters: String(question).length }
      : workspace.buildContext(resolveFolder(owner.root, true), question, { activePath, isFollowUp, priorMessages });
    // Tệp văn bản đính kèm nằm trong prompt (để sao chép thủ công cũng có); ảnh chỉ đi qua extension.
    const list = attachmentsLib.normalizeList(opts && opts.attachments);
    const extra = attachmentsLib.renderTextSection(list);
    return extra ? { ...ctx, prompt: ctx.prompt + extra, characters: ctx.characters + extra.length } : ctx;
  });
  ipcMain.handle('studio:send', (_event, question, activePath='', isFollowUp=false, opts=null) => {
    const sessionId = opts && typeof opts.sessionId === 'string' ? opts.sessionId : null;
    const replyLanguage = settingsStore.get().replyLanguage;
    const media = isMediaTool(opts);
    const owner = chatWorkspace(opts);
    const priorMessages = opts && Array.isArray(opts.priorMessages) ? opts.priorMessages : undefined;
    const { chat } = owner;
    const sameSession = !sessionId || !chat.sessionId || sessionId === chat.sessionId;
    // Chỉ coi là follow-up khi lần chạy app này THỰC SỰ có một cuộc chat Gemini đang diễn ra cho đúng phiên này.
    // Mở lại lịch sử cũ sau khi khởi động lại app → Gemini chưa có snapshot → gửi lại đầy đủ trong chat mới.
    const followUp = !!isFollowUp && chat.active && sameSession && (media || (replyLanguage === chat.language && foldersKey(owner.root) === chat.folders));
    const list = attachmentsLib.normalizeList(opts && opts.attachments);   // kiểm tra TRƯỚC khi xếp hàng
    const attText = attachmentsLib.renderTextSection(list);
    const images = attachmentsLib.imagePayload(list);
    const context = media
      ? { prompt: String(question), included: [], characters: String(question).length }
      : workspace.buildContext(resolveFolder(owner.root, true), question, { activePath, isFollowUp: followUp, priorMessages: followUp ? undefined : priorMessages });
    if (!followUp) {
      chat.url = null;
      chat.active = false;
      chat.generation++;
    }
    if (sessionId) chat.sessionId = sessionId;
    const fullPrompt = context.prompt + attText;
    // Prompt dài: chuyển phần dữ liệu (mã nguồn, lịch sử, tệp văn bản đính kèm) sang tệp .txt; câu hỏi + chỉ dẫn ở lại ô chat.
    const fileDelivery = media ? null : chatFileDelivery(fullPrompt, [...(context.dataSections || []), ...(attText ? [{ label: 'Tệp người dùng đính kèm', text: attText }] : [])]);
    const queued = bridge.enqueue(String(question), fullPrompt, context.included, { kind: 'chat', newChat: !followUp, navigate: workspaces.size > 1, fileDelivery, expectConversation: followUp ? chat.url : null, attachments: images, tool: opts && opts.tool, personal: opts && typeof opts.personal === 'boolean' ? opts.personal : undefined });
    if (!media || !followUp) { chat.language = media ? 'auto' : replyLanguage; chat.folders = media ? '' : foldersKey(owner.root); }
    chatJobs.set(queued.id, { ctx: owner, question: String(question), activePath, priorMessages, attText, media, replyLanguage, generation: chat.generation, retried: false });
    publishActivity();
    return { ...queued, characters: context.characters + attText.length, attachmentCount: list.length };
  });
  // ---- Tệp nhận từ Gemini: chỉ theo id đã kiểm tra (ReceivedStore.get), không nhận đường dẫn từ giao diện ----
  const receivedOrThrow = id => { const meta = received && received.get(String(id || '')); if (!meta) throw new Error('Không tìm thấy tệp (có thể đã bị xoá).'); return meta; };
  ipcMain.handle('received:read', (_event, id) => {
    const r = received && received.read(String(id || ''));
    if (!r) throw new Error('Không tìm thấy tệp (có thể đã bị xoá).');
    return { id: r.id, name: r.name, mime: r.mime, kind: r.kind, size: r.size, kept: r.kept, expiresAt: r.expiresAt, data: new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength) };
  });
  // null = tệp tạm đã tự xoá (quá 24 giờ) hoặc không còn.
  ipcMain.handle('received:info', (_event, id) => (received ? received.info(String(id || '')) : null));
  ipcMain.handle('received:open', async (_event, id) => { const err = await shell.openPath(receivedOrThrow(id).path); if (err) throw new Error(err); return true; });
  ipcMain.handle('received:reveal', (_event, id) => { shell.showItemInFolder(receivedOrThrow(id).path); return true; });
  ipcMain.handle('received:save', async (_event, id) => {
    const meta = receivedOrThrow(id);
    const res = await dialog.showSaveDialog(mainWindow, { title: 'Lưu tệp từ Gemini', defaultPath: path.join(app.getPath('downloads'), meta.name) });
    if (res.canceled || !res.filePath) return null;
    fs.copyFileSync(meta.path, res.filePath);
    // Đã Lưu ⇒ giữ cả bản trong Amee (không tự xoá) để tin nhắn vẫn hiển thị được tệp này.
    try { received.keep(meta.id); } catch { /* bản người dùng chọn đã chép xong */ }
    return res.filePath;
  });
  // Mở bộ chọn Drive/Photos/Sổ ghi chú/Nhập mã trong tab Gemini (người dùng chọn tệp ở đó).
  ipcMain.handle('gemini:upload-source', (_event, target) => bridge.requestUiAction('upload', String(target || '')));
  ipcMain.handle('gemini:selectors', (_event, mode, rules) => bridge.repairSelectors(mode, rules));
  ipcMain.handle('gemini:usage', (_event, language) => bridge.checkUsage(language));
  ipcMain.handle('studio:cancel', (_event, id) => {
    chatJobs.delete(String(id || ''));
    publishActivity();
    return bridge.cancel(String(id || ''));
  });
  ipcMain.handle('studio:reset-chat', () => {
    const { chat } = activeWorkspace;
    chat.url = null;
    chat.active = false;
    chat.sessionId = null;
    chat.generation++;
    return true;
  });
  ipcMain.handle('studio:connection',() => publicBridgeInfo());
  ipcMain.handle('studio:pair-info',() => JSON.stringify({ url:bridge.info().url, token:bridge.token }, null, 2));
  ipcMain.handle('studio:copy',(_event, value) => { clipboard.writeText(String(value).slice(0,350_000)); return true; });
  ipcMain.handle('studio:read-clipboard', () => clipboard.readText());
  ipcMain.handle('studio:open-gemini', (_event, targetBrowser) => {
    const url = 'https://gemini.google.com/app';
    const resolved = (!targetBrowser || targetBrowser === 'default') ? (bridge.preferredBrowser() || 'default') : targetBrowser;
    if (resolved === 'edge') {
      const edgePath1 = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
      const edgePath2 = 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe';
      const edgeBin = fs.existsSync(edgePath1) ? edgePath1 : (fs.existsSync(edgePath2) ? edgePath2 : 'msedge');
      try {
        require('node:child_process').spawn(edgeBin, [url], { detached: true, stdio: 'ignore' }).unref();
        return true;
      } catch {
        shell.openExternal(url);
        return false;
      }
    }
    if (resolved === 'chrome') {
      const chromePath1 = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
      const chromePath2 = 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe';
      const chromeBin = fs.existsSync(chromePath1) ? chromePath1 : (fs.existsSync(chromePath2) ? chromePath2 : 'chrome');
      try {
        require('node:child_process').spawn(chromeBin, [url], { detached: true, stdio: 'ignore' }).unref();
        return true;
      } catch {
        shell.openExternal(url);
        return false;
      }
    }
    shell.openExternal(url);
    return true;
  });
  ipcMain.handle('studio:show-extension',() => {
    const extensionPath = app.isPackaged ? path.join(process.resourcesPath,'extension') : path.join(__dirname,'../extension');
    shell.showItemInFolder(path.join(extensionPath,'manifest.json'));
    return extensionPath;
  });
  ipcMain.handle('studio:import-reply',(_event,id,text) => bridge.completeManually(id, text));
  // ----- Quy tắc & kỹ năng theo project (.gps) -----
  ipcMain.handle('rules:get', () => rulesStore.get(requireWorkspace()));
  ipcMain.handle('rules:save', (_event, text) => rulesStore.saveRules(requireWorkspace(), String(text == null ? '' : text)));
  ipcMain.handle('rules:save-skill', (_event, name, text) => rulesStore.saveSkill(requireWorkspace(), String(name || ''), String(text == null ? '' : text)));
  ipcMain.handle('rules:delete-skill', (_event, name) => rulesStore.deleteSkill(requireWorkspace(), String(name || '')));
  ipcMain.handle('rules:trust', (_event, hash) => rulesStore.trust(requireWorkspace(), String(hash || '')));
  ipcMain.handle('rules:revoke', () => rulesStore.revoke(requireWorkspace()));
  // ----- Cài đặt + kiểm tra cập nhật (chỉ khi người dùng bấm; không tự tải/cài) -----
  ipcMain.handle('settings:get', () => settingsPayload());
  ipcMain.handle('remote:info', () => remoteInfo());
  ipcMain.handle('remote:rotate', () => {
    const t = saveToken(remoteTokenFile, newToken());
    remote.setToken(t);
    const info = remoteInfo();
    send('studio:remote', info);
    return info;
  });
  ipcMain.handle('settings:set', (_event, patch) => {
    if (patch?.checkpointDir) for (const ctx of workspaces.values()) {
      if (ctx.root) validateCheckpointDir(patch.checkpointDir, ctx.root);
      for (const f of workspace.extraFolders(ctx.root)) validateCheckpointDir(patch.checkpointDir, f.root);
    }
    const r = settingsStore.set(patch, { projectRoot: currentRoot });
    applyLiveSettings(r.settings);
    if (patch && patch.autoUpdate === true && app.isPackaged) void updater.check({ manual: false });
    return settingsPayload({ restartRequired: r.restartRequired });
  });
  ipcMain.handle('settings:reset', () => { settingsStore.reset(); applyLiveSettings(settingsStore.get()); return settingsPayload({ restartRequired: RESTART_KEYS }); });
  ipcMain.handle('settings:pick-dir', async () => {
    const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'], title: 'Chọn thư mục lưu checkpoint (ngoài dự án)' });
    return result.canceled || !result.filePaths[0] ? '' : result.filePaths[0];
  });
  ipcMain.handle('app:check-update', () => checkForUpdate(APP_VERSION));
  // ----- Tự cập nhật qua GitHub Releases: kiểm tra/tải ngầm, CHỈ cài khi người dùng bấm "Khởi động lại để cập nhật" -----
  ipcMain.handle('update:get', () => updater.snapshot());
  ipcMain.handle('update:check', () => updater.check({ manual: true }));
  ipcMain.handle('update:install', () => updater.installAndRestart());
  // ----- Hộp thông báo trong app -----
  ipcMain.handle('inbox:get', () => inbox.snapshot());
  // Trợ lý gợi ý cục bộ: chỉ phân tích thư mục đang mở trên máy; không gửi gì đi đâu.
  ipcMain.handle('assistant:welcome', async (_event, opts) => {
    if (!currentRoot || !assistant) return null;
    const o = opts && typeof opts === 'object' ? opts : {};
    const recent = Array.isArray(o.recentQuestions) ? o.recentQuestions.filter(q => typeof q === 'string').slice(0, 20) : [];
    try { return await assistant.welcome(resolveFolder(currentRoot, true), { recentQuestions: recent, lang: o.lang === 'en' ? 'en' : 'vi' }); } catch { return null; }
  });
  ipcMain.handle('assistant:picked', (_event, kind) => {
    if (!currentRoot || !assistant || typeof kind !== 'string') return false;
    try { return assistant.picked(resolveFolder(currentRoot, true), kind.slice(0, 48)); } catch { return false; }
  });
  ipcMain.handle('assistant:related', (_event, query, exclude) => {
    if (!currentRoot || !assistant || typeof query !== 'string') return [];
    const skip = Array.isArray(exclude) ? exclude.filter(p => typeof p === 'string').slice(0, 16) : [];
    try { return assistant.related(resolveFolder(currentRoot, true), query.slice(0, 2000), skip); } catch { return []; }
  });
  ipcMain.handle('inbox:read', (_event, id) => inbox.markRead(typeof id === 'string' ? id : undefined));
  ipcMain.handle('inbox:remove', (_event, id) => inbox.remove(String(id || '')));
  ipcMain.handle('inbox:clear', () => inbox.clear());
  ipcMain.on('app:install-language', event => { event.returnValue = installLanguage(); });
  ipcMain.handle('app:open-release', (_event, url) => {
    const safe = safeReleaseUrl(url) || RELEASES_URL;
    shell.openExternal(safe);
    return safe;
  });
  // ----- Xem trước web (chỉ localhost). Mở/chụp do người dùng bấm; agent phải qua thẻ duyệt (preview_open/preview_screenshot) -----
  ipcMain.handle('preview:status', () => activeWorkspace.preview.status());
  ipcMain.handle('preview:logs', (_event, opts) => activeWorkspace.preview.logs(opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('preview:clear-logs', () => activeWorkspace.preview.clearLogs());
  ipcMain.handle('preview:open', (_event, url) => activeWorkspace.preview.open(String(url || '')));
  ipcMain.handle('preview:close', () => { activeWorkspace.preview.close(); return activeWorkspace.preview.status(); });
  ipcMain.handle('preview:comparison-shot', async () => {
    const shot = await activeWorkspace.preview.capture({ originalSize: true });
    return { data: shot.png.toString('base64'), url: shot.url };
  });
  ipcMain.handle('preview:attach-pair', (_event, sid, reference, actual) => {
    const runner = R(sid);
    const first = attachmentsLib.normalize({ name: 'anh-mau.png', base64: reference }, runner.attachments);
    const second = attachmentsLib.normalize({ name: 'localhost.png', base64: actual }, [...runner.attachments, first]);
    if (first.mime !== 'image/png' || second.mime !== 'image/png') throw Error('Cần hai ảnh PNG.');
    runner.attachments.push(first, second);
    runner.emitState();
  });
  ipcMain.handle('preview:capture-attach', async (_event, sid) => {
    const target = R(sid);
    const shot = await activeWorkspace.preview.capture();
    const info = target.attach('xem-truoc.png', shot.png.toString('base64'));   // vào hàng đính kèm; chỉ rời máy khi bạn gửi tin nhắn
    return { ...info, width: shot.width, height: shot.height, url: shot.url };
  });
  // ----- Terminal (tiến trình nền): người dùng tự bấm = tự duyệt; agent phải qua thẻ duyệt (process_start/process_send) -----
  ipcMain.handle('term:list', () => activeWorkspace.terminal.list());
  // `folder` = tên một thư mục mở kèm (vắng = thư mục chính).
  ipcMain.handle('term:start', (_event, command, name, folder) => activeWorkspace.terminal.start(workspace.folderRoot(requireWorkspace(), folder).root, String(command || ''), { name: String(name || ''), source: 'user' }));
  ipcMain.handle('term:read', (_event, id, since, tail) => activeWorkspace.terminal.read(String(id), { since: since === undefined ? null : since, tail }));
  ipcMain.handle('term:send', (_event, id, input) => activeWorkspace.terminal.send(String(id), String(input == null ? '' : input), { newline: true }));
  ipcMain.handle('term:stop', (_event, id) => activeWorkspace.terminal.stop(String(id)));
  ipcMain.handle('term:stop-all', () => { activeWorkspace.terminal.stopAll(); return true; });
  // ----- Git: xem status/diff; commit cần xác nhận bằng hộp thoại hệ thống (không push) -----
  ipcMain.handle('git:status', (_event, folder) => git.status(workspace.folderRoot(requireWorkspace(), folder).root));
  ipcMain.handle('git:diff', (_event, rel, staged, folder) => git.diff(workspace.folderRoot(requireWorkspace(), folder).root, { path: String(rel || ''), staged: !!staged }));
  ipcMain.handle('git:commit', async (_event, req) => {
    const r = req && typeof req === 'object' ? req : {};
    const { root, mount } = workspace.folderRoot(requireWorkspace(), r.folder);
    const hooks = r.hooks === true;
    const plan = await git.planCommit(root, { message: r.message, paths: Array.isArray(r.paths) ? r.paths.map(String) : [] });   // ném lỗi nếu không hợp lệ, chưa có tác dụng phụ
    const list = plan.files.map(f => `${f.path} (${f.label})`);
    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'question', buttons: ['Tạo commit', 'Huỷ'], defaultId: 1, cancelId: 1, noLink: true, title: 'Xác nhận commit git',
      message: `Tạo commit trên nhánh "${plan.branch}"${mount ? ` của thư mục "${mount.alias}"` : ''}?`,
      detail: [plan.message.split('\n')[0], '', ...list.slice(0, 20), list.length > 20 ? `… +${list.length - 20} file` : '', '', `Git hook: ${hooks ? 'BẬT (chạy mã của repo)' : 'tắt'} · Amee không push.`].filter((x, k, a) => !(x === '' && a[k - 1] === '')).join('\n')
    });
    if (!choice || choice.response !== 0) throw new Error('Đã huỷ commit.');
    return git.commit(root, { message: r.message, paths: r.paths.map(String), hooks });
  });
  // ----- Agent -----
  ipcMain.handle('agent:state', (_event, sid) => R(sid).snapshot());
  ipcMain.handle('agent:set-requirements', (_event, text, runId, sid) => R(sid).setRequirements(text, runId));
  // Hỗ trợ cả (text, sid) và (text, opts, sid). Bấm lựa chọn không kèm lịch sử Chat.
  const agentArgs = (opts, sid) => {
    if (typeof opts === 'string' && sid === undefined) return [{}, opts];
    if (typeof opts?.replyTo === 'string' && opts.replyTo) return [{ replyTo: opts.replyTo }, sid];
    return [opts?.chatHistory ? { chatHistory: opts.chatHistory } : {}, sid];
  };
  ipcMain.handle('agent:start', (_event, goal, opts, sid) => { const [o, s] = agentArgs(opts, sid); return R(s).start(goal, o); });
  ipcMain.handle('agent:reply', (_event, text, opts, sid) => { const [o, s] = agentArgs(opts, sid); return R(s).reply(text, o); });
  ipcMain.handle('agent:send-now', (_event, text, opts, sid) => { const [o, s] = agentArgs(opts, sid); return R(s).steer(text, o); });
  ipcMain.handle('agent:send-queued-now', (_event, qid, sid) => R(sid).sendQueuedNow(qid));
  ipcMain.handle('agent:queue', (_event, text, opts, sid) => R(sid).enqueuePrompt(text, opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('agent:unqueue', (_event, qid, sid) => R(sid).removeQueued(qid));
  ipcMain.handle('agent:clear-queue', (_event, sid) => R(sid).clearQueue());
  ipcMain.handle('agent:run-queued', (_event, sid) => R(sid).runNextQueued());
  ipcMain.handle('agent:retry', (_event, sid) => R(sid).retry());
  ipcMain.handle('agent:rotate-next', (_event, sid) => R(sid).rotateNext());
  ipcMain.handle('agent:previous', (_event, sid) => R(sid).previousSession());
  ipcMain.handle('agent:open-in-editor', (_event, rel, line, editor) => {
    if (!currentRoot) throw new Error('Hãy mở thư mục dự án trước.');
    return openInEditor(shell, { root: currentRoot, rel: String(rel || ''), line, editor: String(editor || 'vscode') });
  });
  ipcMain.handle('agent:resume', (_event, opts, sid) => R(sid).resume({ continueRun: !(opts && opts.continueRun === false) }));
  ipcMain.handle('agent:discard-previous', (_event, sid) => R(sid).discardPrevious());
  ipcMain.handle('agent:attach', (_event, name, base64, sid) => R(sid).attach(String(name || ''), String(base64 || '')));
  ipcMain.handle('agent:detach', (_event, id, sid) => R(sid).detach(String(id)));
  ipcMain.handle('agent:cancel', (_event, sid) => R(sid).cancel());
  ipcMain.handle('agent:reset', (_event, sid) => R(sid).reset({ clearSaved: true }));
  ipcMain.handle('agent:propose-write', async (_event, relPath, content, sid) => ({
    pending: true,
    ...(await R(sid).proposeExternalWrite(String(relPath || ''), String(content == null ? '' : content)))
  }));
  ipcMain.handle('agent:approve', (_event, id, decision, reason, sid) => R(sid).approve(String(id), String(decision), String(reason || '')));
  ipcMain.handle('agent:set-policy', (_event, policy, sid) => {
    const out = R(sid).setPolicy(policy);
    // Công tắc "Tự ghi file" trong khung nhập được nhớ qua các lần mở app (lưu vào Cài đặt, áp dụng cho mọi phiên).
    if (policy && typeof policy.autoEdits === 'boolean' && settingsStore && settingsStore.get().autoApplyEdits !== policy.autoEdits) {
      try { applyLiveSettings(settingsStore.set({ autoApplyEdits: policy.autoEdits }).settings); } catch { /* bỏ qua: vẫn áp dụng cho phiên hiện tại */ }
    }
    if (policy && typeof policy.autoExec === 'boolean' && settingsStore && settingsStore.get().autoRunCommands !== policy.autoExec) {
      try { applyLiveSettings(settingsStore.set({ autoRunCommands: policy.autoExec }).settings); } catch { /* bỏ qua */ }
    }
    return out;
  });
  ipcMain.handle('agent:job-prompt', (_event, id) => R().getJobPrompt(id));   // job id là toàn cục (chung một bridge)
  ipcMain.handle('agent:checkpoints', (_event, sid) => R(sid).listCheckpoints());
  ipcMain.handle('agent:undo', (_event, id, force, sid) => R(sid).undo(String(id), !!force));
  ipcMain.handle('agent:redo', (_event, id, force, sid) => R(sid).redo(String(id), !!force));
  ipcMain.handle('agent:undo-milestone', (_event, milestoneId, force, sid) => R(sid).undoMilestone(String(milestoneId), !!force));
  ipcMain.handle('agent:redo-milestone', (_event, milestoneId, force, sid) => R(sid).redoMilestone(String(milestoneId), !!force));
  // ----- Nhiều phiên song song: mỗi phiên một AgentRunner + một cuộc trò chuyện Gemini; tuỳ chọn cô lập bằng git worktree ngoài project -----
  ipcMain.handle('agent:sessions', () => listSessions());
  ipcMain.handle('agent:new-session', async (_event, opts) => {
    const ctx = activeWorkspace;
    const { runners, creatingSessions } = ctx;
    const mainRoot = requireWorkspace();
    const slot = EXTRA_SLOTS.find(x => !runners.has(x) && !creatingSessions.has(x));
    if (!slot) throw new Error('Tối đa 3 phiên song song. Hãy đóng bớt một phiên.');
    let wt = null;
    if (opts && opts.worktree === true) {
      creatingSessions.add(slot);
      publishActivity();
      try {
        wt = await git.createWorktree(mainRoot, worktreePath(mainRoot, slot));
        saveWorktree({ ...wt, mainRoot });
      } finally { creatingSessions.delete(slot); publishActivity(); }
    }
    makeRunner(slot, { worktree: wt }, ctx);
    if (ctx !== activeWorkspace) throw new Error('Đã đổi dự án. Worktree được lưu trong dự án ban đầu.');
    send('studio:sessions', listSessions());
    return slot;
  });
  ipcMain.handle('agent:close-session', async (_event, sid) => {
    const id = String(sid || '');
    if (id === 'main' || !activeWorkspace.runners.has(id)) throw new Error('Không đóng được phiên này.');
    await closeSession(id);
    send('studio:sessions', listSessions());
    return listSessions();
  });
  ipcMain.handle('agent:worktree-diff', (_event, sid) => {
    const r = R(sid);
    if (!r._worktreeMeta) throw new Error('Phiên này không chạy trong git worktree cô lập.');
    return git.diffWorktree(r._worktreeMeta.mainRoot, r._worktreeMeta.path, r._worktreeMeta.baseline);
  });
  ipcMain.handle('agent:worktree-apply', (_event, sid) => {
    const r = R(sid);
    if (!r._worktreeMeta) throw new Error('Phiên này không chạy trong git worktree cô lập.');
    const res = git.applyWorktree(r._worktreeMeta.mainRoot, r._worktreeMeta.path, r._worktreeMeta.baseline, checkpoints, sid || 's2');
    saveWorktree({ ...r._worktreeMeta, branch: r.worktreeInfo.branch });
    for (const p of res.paths) send('studio:file-written', { path: p });
    return res;
  });
  // ----- CLI: Codex CLI / Antigravity CLI / OpenCode CLI -----
  ipcMain.handle('cli:profiles', async (_event, refresh) => {
    // OpenCode lưu đăng nhập trong opencode.db ⇒ hỏi `opencode auth list` (có bộ nhớ đệm 60s), chờ tối đa 4s.
    await Promise.race([cli.refreshAuth(null, { force: refresh === true }).catch(() => {}), new Promise(r => setTimeout(r, 4000))]);
    return cliProfiles.list();
  });
  ipcMain.handle('cli:installed', () => cli.installed());
  // Hạn mức tự cập nhật: giao diện lấy ảnh chụp hiện có rồi nghe sự kiện studio:cli-quota.
  ipcMain.handle('cli:quotas', (_event, refresh) => { cliWatch.start(); if (refresh === true) { cliWatch.profilesChanged(); cliWatch.refreshAll(); } return cliWatch.snapshot(); });
  ipcMain.handle('cli:available-profiles', () => cliProfiles.available());
  ipcMain.handle('cli:add-profile', (_event, kind, name) => { const p = cliProfiles.add(String(kind || ''), String(name || '')); cliWatch.profilesChanged(); return p; });
  ipcMain.handle('cli:remove-profile', (_event, id) => {
    for (const s of cli.allSessions()) if (s.isRunning() && s.state.profileId === String(id)) throw new Error('Profile đang chạy trong một phiên CLI.');
    const r = cliProfiles.remove(String(id || ''));
    cliHistory.remove(String(id || ''));
    return r;
  });
  // Biểu đồ trong dashboard Profile: lịch sử hạn mức + token của mọi profile (chỉ con số, không có đường dẫn).
  ipcMain.handle('cli:history', async () => {
    const out = {};
    for (const p of cliProfiles.list()) out[p.id] = await cliHistory.snapshot(p);
    return out;
  });
  ipcMain.handle('cli:open-folder', async (_event, id) => {
    const err = await shell.openPath(cliProfiles.get(String(id || '')).home);
    if (err) throw new Error(err);
    return { ok: true };
  });
  ipcMain.handle('cli:login', (_event, id) => cli.login(String(id || '')));
  ipcMain.handle('cli:models', (_event, id, refresh) => cli.models(String(id || ''), { refresh: refresh === true }));
  ipcMain.handle('cli:quota', (_event, id, refresh) => cli.quota(String(id || ''), { refresh: refresh === true }));
  ipcMain.handle('cli:state', (_event, sid) => cli.session(sid).snapshot());
  const cliSend = (method, sid, prompt, opts) => {
    requireWorkspace();
    const o = opts && typeof opts === 'object' ? opts : {};
    return cli.session(sid)[method](String(prompt == null ? '' : prompt), { profileId: String(o.profileId || ''), model: String(o.model || ''), effort: String(o.effort || ''), speed: o.speed === true, newThread: o.newThread === true, attachments: Array.isArray(o.attachments) ? o.attachments : undefined,
      replyTo: method === 'send' && typeof o.replyTo === 'string' ? o.replyTo : undefined });
  };
  ipcMain.handle('cli:send', (_event, sid, prompt, opts) => cliSend('send', sid, prompt, opts));
  ipcMain.handle('cli:send-now', (_event, sid, prompt, opts) => cliSend('sendNow', sid, prompt, opts));
  ipcMain.handle('cli:send-queued-now', (_event, sid, qid) => { requireWorkspace(); return cli.session(sid).sendQueuedNow(qid); });
  ipcMain.handle('cli:queue', (_event, sid, prompt, opts) => {
    requireWorkspace();
    const o = opts && typeof opts === 'object' ? opts : {};
    return cli.session(sid).enqueue(String(prompt == null ? '' : prompt), { profileId: String(o.profileId || ''), model: String(o.model || ''), effort: String(o.effort || ''), speed: o.speed === true, queueOnly: o.queueOnly === true });
  });
  ipcMain.handle('cli:unqueue', (_event, sid, qid) => cli.session(sid).removeQueued(String(qid || '')));
  ipcMain.handle('cli:clear-queue', (_event, sid) => cli.session(sid).clearQueue());
  ipcMain.handle('cli:run-next', (_event, sid) => cli.session(sid).runNextQueued());
  ipcMain.handle('cli:fresh-next', (_event, sid, on) => cli.session(sid).setFreshNext(on === true));
  ipcMain.handle('cli:cancel', (_event, sid) => cli.session(sid).cancel());
  ipcMain.handle('cli:reset', (_event, sid) => cli.session(sid).reset());
  ipcMain.handle('cli:close', (_event, sid) => cli.closeSession(String(sid || '')));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length===0) createWindow(); });
});
app.on('window-all-closed', () => { if(process.platform!=='darwin') app.quit(); });
app.on('before-quit', () => { if (updater) updater.stop(); if (remote) remote.stop().catch(() => {}); if (cliWatch) cliWatch.stop(); if (cliHistory) cliHistory.flush(); for (const ctx of workspaces.values()) disposeWorkspace(ctx); if (studio) studio.dispose(); if (cli) cli.disposeAll(); if (bridge) bridge.stop().catch(()=>{}); });
