export interface ProjectFile { path:string; name:string; size:number; }
/** Thư mục mở kèm thư mục chính; file trong đó có đường dẫn `alias:/…`. */
export interface WorkspaceFolder { alias: string; name: string; root: string; fileCount: number; readOnly: boolean; missing: boolean; }
export interface WorkspaceActivity { roots: string[]; profiles: string[]; phase?: 'running' | 'approval' | 'idle'; }
export interface WorkspaceInfo { name:string; root:string; files:ProjectFile[]; directories?:string[]; skipped:number; truncated:boolean; folders?: WorkspaceFolder[]; }
export interface ProjectAction { name: string; command: string; }
export interface LocalProject {
  id: string;
  name: string;
  folders: string[]; // Thư mục chính đứng đầu.
  together?: string[]; // Các thư mục mở cùng lúc; rỗng khi chỉ mở một thư mục.
  pinned: boolean;
  section: string;
  order: number | null;
  lastOpened: number;
  actions: ProjectAction[];
}
export interface ProjectLibrary { projects: LocalProject[]; active: { projectId: string; root: string } | null; }
export interface ProjectPatch { name?: string; pinned?: boolean; section?: string; primary?: string; actions?: ProjectAction[]; }
export interface ProjectSearchResult { hits: (SearchMatch & { root: string })[]; unavailable: string[]; }
export interface ProjectHistoryRow {
  id: string; nativeId: string; kind: 'agent' | 'cli'; root: string; title: string; updatedAt: number; slot: string;
}
export interface ProjectsApi {
  history?(): Promise<ProjectHistoryRow[]>;
  openHistory?(project: string, root: string, id: string): Promise<{ slot?: string; transcript?: string }>;
  onHistory?(callback: (row: ProjectHistoryRow) => void): () => void;
  list(): Promise<ProjectLibrary>;
  open(id: string, root?: string): Promise<{ workspace: WorkspaceInfo; projects: ProjectLibrary }>;
  addFolders(id: string): Promise<ProjectLibrary>;
  edit(id: string, patch: ProjectPatch): Promise<ProjectLibrary>;
  reorder(id: string, direction: -1 | 1): Promise<ProjectLibrary>;
  removeFolder(id: string, root: string): Promise<ProjectLibrary>;
  setTogether?(id: string, root: string, on: boolean): Promise<ProjectLibrary>;
  onActivity?(callback: (activity: WorkspaceActivity) => void): () => void;
  onWorkspace?(callback: (index: WorkspaceInfo | null) => void): () => void;
  remove(id: string): Promise<ProjectLibrary>;
  reveal(id: string, root?: string): Promise<boolean>;
  search(id: string, query: string): Promise<ProjectSearchResult>;
  runAction(id: string, index: number): Promise<unknown>;
}
export interface ExtensionCompat { status:'unknown'|'ok'|'outdated'|'newer'; version:string; protocol:number; }
export interface BridgeConnection { url:string; connected:boolean; appVersion?:string; protocol?:number; extension?:ExtensionCompat; browser?:'chrome'|'edge'|''; competingClients?:number; }
export interface FolderStats { included: number; omitted: number; characters: number }
export interface Prepared { prompt:string; included:string[]; pinned?:string[]; totalFiles:number; truncated:boolean; characters:number; }
export interface SearchMatch { path:string; line:number; snippet:string; }
export type JobStatus = 'queued'|'dispatched'|'sent'|'streaming'|'final'|'error'|'cancelled';
/** Tệp Gemini tạo ra (ảnh/video/nhạc/tài liệu) đã lưu trong Amee — chỉ metadata, byte đọc qua window.studio.received.read(id). */
export interface ReceivedFile { id:string; name:string; mime:string; size:number; kind:'image'|'video'|'audio'|'file'; }
/** Cách prompt đã vào Gemini Web: gửi thẳng, kèm tệp .txt, hoặc định kèm tệp nhưng phải quay về gửi thẳng. */
export type PromptDelivery = 'inline' | 'file' | 'inline_fallback';
export interface Job { id:string; question:string; included:string[]; status:JobStatus; answer?:string; characters?:number; files?:ReceivedFile[]; fileErrors?:number; thoughts?:string[]; thinkingMs?:number; suggestions?:Suggestions; delivery?:PromptDelivery | ''; deliveryPlanned?:'inline' | 'file'; fileChars?:number; }
/** Gợi ý bước tiếp theo Gemini đưa ra cuối câu trả lời. */
export interface Suggestions { title:string; items:string[]; }
export interface ReplyChoices extends Suggestions { replyTo: string; prompt?: string }
/** Công cụ của menu "+" trên Gemini Web (khớp TOOL_IDS ở desktop/bridge.cjs). */
export type GeminiTool = 'search'|'image'|'video'|'music'|'canvas'|'deep_research'|'guided';
export type UploadSource = 'drive'|'photos'|'notebook'|'code';
/** Trạng thái lưu trữ: tệp tạm tự xoá lúc expiresAt (24 giờ sau khi nhận); kept = người dùng đã Lưu, không tự xoá. */
export interface ReceivedInfo { id:string; name:string; mime:string; kind:ReceivedFile['kind']; size:number; kept:boolean; expiresAt:number|null; }
export interface ReceivedApi {
  read(id:string):Promise<{id:string;name:string;mime:string;kind:ReceivedFile['kind'];size:number;kept?:boolean;expiresAt?:number|null;data:Uint8Array}>;
  /** null = tệp tạm đã tự xoá hoặc không còn. Có thể vắng ở bản cũ. */
  info?(id:string):Promise<ReceivedInfo|null>;
  open(id:string):Promise<boolean>;
  reveal(id:string):Promise<boolean>;
  save(id:string):Promise<string|null>;
}

export type MessageRole = 'user' | 'assistant';

export interface ChatMessage {
  id: string;
  role: MessageRole;
  text: string;
  jobId?: string;
  status?: JobStatus | 'manual';
  included?: string[];
  preparedPrompt?: string;
  timestamp?: number;
  /** Tệp đã đính kèm khi gửi (chỉ thông tin hiển thị, không có dữ liệu). */
  attachments?: { name: string; kind: 'image' | 'text'; size: number }[];
  /** Công cụ Gemini đã bật khi gửi tin nhắn này (chỉ để hiển thị). */
  tool?: GeminiTool;
  /** Tệp Gemini tạo ra trong câu trả lời này. */
  files?: ReceivedFile[];
  /** Số tệp extension không chuyển về được. */
  fileErrors?: number;
  /** Các bước suy nghĩ Gemini hiển thị khi trả lời (văn bản thuần). */
  thoughts?: string[];
  /** ms Gemini suy nghĩ trước khi viết chữ đầu tiên */
  thinkingMs?: number;
  /** Gợi ý bước tiếp theo (bấm để hỏi tiếp). */
  suggestions?: Suggestions;
  /** ms từ lúc gửi tới chữ đầu tiên của Gemini */
  firstTokenMs?: number;
  /** ms từ lúc gửi tới khi câu trả lời hoàn tất */
  durationMs?: number;
  /** Cách prompt đã vào Gemini Web (desktop/delivery.cjs). */
  delivery?: PromptDelivery;
  /** Số ký tự đã chuyển vào tệp .txt. */
  fileChars?: number;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  workspaceRoot?: string;
  workspaceName?: string;
  pinned?: boolean;
  archived?: boolean;
  model?: string;
  mode?: string;
  messages: ChatMessage[];
}
export type AgentStatus = 'idle'|'running'|'waiting_approval'|'waiting_user'|'done'|'error'|'cancelled';
export interface DiffRow { k: 'ctx'|'chg'|'del'|'add'; l: { n: number; s: string }|null; r: { n: number; s: string }|null; }
export interface DiffHunkView { header: string; rows: DiffRow[]; }
export interface EditGroup { path: string; count: number; diff: string; view: DiffHunkView[]; line: number; summary: string; }
export interface BuildCheck {
  command: string; attempt: number; edits: string[];
  errors: Array<{ file: string; line: number; code: string; message: string; streak: number }>;
}
export interface AgentStep {
  buildCheck?: BuildCheck;
  id: string; at: number;
  type: 'info'|'user'|'assistant'|'tool'|'error';
  text?: string; tool?: string; label?: string; summary?: string; diff?: string; view?: DiffHunkView[]; line?: number; output?: string;
  status?: 'running'|'waiting_approval'|'done'|'failed'|'rejected'|'error'|'expired'|'interrupted';
  checkpoint?: string;
}
export interface AgentPending { id: string; tool: string; label: string; summary: string; diff: string; view?: DiffHunkView[]; line?: number; group?: EditGroup|null; kind: 'edit'|'exec'; source: 'agent'|'vibe'; createdAt: number; }
export interface PreviousSession {
  queued?: number;
  id: string; goal: string; recoveredFromBackup?: boolean; savedAt: number; status: string; turn: number; stepCount: number;
  filesChanged: string[]; interrupted: boolean; expiredApprovals: number; chatIndex: number;
}
export type AgentContextPart = 'system' | 'toolDefs' | 'tree' | 'rules' | 'user' | 'attachments' | 'tools' | 'recap' | 'assistant' | 'other';
export interface AgentContext {
  chars: number; tokens: number; budgetChars: number; budgetTokens: number; ratio: number;
  chatIndex: number; rotations: number; turnsInChat: number; rotateRequested: boolean;
  /** Ký tự theo nguồn (ước lượng; tổng = chars). Bản cũ có thể thiếu. */
  parts?: Partial<Record<AgentContextPart, number>>;
  charsPerToken?: number;
}
export type AgentPlanStatus = 'pending'|'in_progress'|'done';
export interface AgentPlanItem { text: string; status: AgentPlanStatus; }
/** Kế hoạch do model xuất (tool `plan`): chỉ để hiển thị, văn bản mục là dữ liệu không tin cậy → render dạng text thuần. */
export interface AgentPlan { items: AgentPlanItem[]; updatedAt: number; }
/** Tệp đính kèm chờ gửi ở tin nhắn kế tiếp (chỉ thông tin, không có dữ liệu). */
export interface AgentAttachment { id: string; name: string; kind: 'image'|'text'; size: number; }
export interface AgentQueuedPrompt { id: string; text: string; createdAt: number; }
export interface AgentWorktreeInfo { path: string; branch: string; slot?: string; }
export interface WorktreeDiffFile { path: string; status: 'added'|'modified'|'deleted'; added: number; removed: number; diff: string; }
export interface WorktreeDiffResult { files: WorktreeDiffFile[]; diff: string; }
export interface SessionInfo { id: string; runId?: string | null; goal: string; status: AgentStatus; turn: number; pending: number; queued?: number; worktree?: AgentWorktreeInfo; }
export interface SessionsApi {
  list(): Promise<SessionInfo[]>;
  create(opts?: { worktree?: boolean }): Promise<string>;
  close(id: string): Promise<SessionInfo[]>;
  onChange(fn: (list: SessionInfo[]) => void): () => void;
}
export interface AgentState {
  choices?: ReplyChoices | null;
  sessionId?: string;
  id: string|null; goal: string; status: AgentStatus; turn: number; maxTurns: number;
  conversationUrl: string|null; jobId: string|null; liveText: string; error: string; question: string;
  plan: AgentPlan|null;
  requirements?: string;
  attachments: AgentAttachment[];
  queue?: AgentQueuedPrompt[];
  worktree?: AgentWorktreeInfo|null;
  policy: { autoEdits: boolean; autoExec?: boolean };
  context: AgentContext;
  steps: AgentStep[]; pending: AgentPending[];
}
export interface CheckpointInfo {
  id: string; path: string; created: boolean; deleted?: boolean; hasNext?: boolean;
  at: number; source: string; note: string; milestoneId?: string; milestoneLabel?: string; undone: boolean;
}
export interface MilestoneUndoResult { milestoneId: string; label: string; count: number; paths: string[]; }
/** Lịch sử Chat mang sang khi chuyển Chat → Agent (chỉ chữ; main lọc và kẹp lại). */
export interface AgentChatHistory { title: string; messages: { role: 'user' | 'assistant'; text: string }[] }
export interface AgentSendOptions { chatHistory?: AgentChatHistory; replyTo?: string }

export interface AgentApi {
  setRequirements(text: string, runId: string|null): Promise<AgentState>;
  state(): Promise<AgentState>;
  start(goal: string, opts?: AgentSendOptions): Promise<AgentState>;
  reply(text: string, opts?: AgentSendOptions): Promise<AgentState>;
  /** Gửi ngay, kể cả khi Agent đang làm việc (ngắt câu trả lời đang chờ; không giết thao tác đang chạy). */
  sendNow?(text: string, opts?: AgentSendOptions): Promise<AgentState>;
  sendQueuedNow?(id: string): Promise<AgentState>;
  queue?(text: string, opts?: { startIfIdle?: boolean }): Promise<AgentState>;
  unqueue?(id: string): Promise<AgentState>;
  clearQueue?(): Promise<AgentState>;
  runQueued?(): Promise<AgentState>;
  retry(): Promise<AgentState>;
  rotateNext(): Promise<AgentState>;
  previous(): Promise<PreviousSession|null>;
  openInEditor(rel: string, line: number, editor: string): Promise<{ opened: 'url'|'path'|'none'; fallback: boolean; editor: string; line: number; error?: string }>;
  resume(opts?: { continueRun?: boolean }): Promise<AgentState>;
  discardPrevious(): Promise<boolean>;
  attach(name: string, base64: string): Promise<AgentAttachment>;
  detach(id: string): Promise<boolean>;
  cancel(): Promise<AgentState>;
  reset(): Promise<AgentState>;
  proposeWrite(relPath: string, content: string): Promise<{ id: string; path: string }>;
  approve(id: string, decision: 'approve'|'reject'|'approve_all_edits'|'approve_group', reason?: string): Promise<{ ok: boolean }>;
  setPolicy(policy: { autoEdits?: boolean; autoExec?: boolean }): Promise<{ autoEdits: boolean; autoExec?: boolean }>;
  jobPrompt(id: string): Promise<string|null>;
  checkpoints(): Promise<CheckpointInfo[]>;
  undo(id: string, force?: boolean): Promise<CheckpointInfo>;
  redo?(id: string, force?: boolean): Promise<CheckpointInfo>;
  undoMilestone?(milestoneId: string, force?: boolean): Promise<MilestoneUndoResult>;
  redoMilestone?(milestoneId: string, force?: boolean): Promise<MilestoneUndoResult>;
  worktreeDiff?(): Promise<WorktreeDiffResult>;
  worktreeApply?(): Promise<{ applied: number; paths: string[]; milestoneId: string }>;
  onState(fn: (state: AgentState) => void): () => void;
}
export interface AppSettings { maxTurns: number; contextBudgetTokens: number; contextFiles: number; contextChars: number; bridgePort: number; checkpointDir: string; replyLanguage: string; autoApplyEdits?: boolean; autoRunCommands?: boolean; cliAutoSwitch?: boolean; remoteEnabled?: boolean; remotePort?: number; autoUpdate?: boolean; promptDelivery?: 'auto' | 'inline' | 'file'; fileDeliveryThreshold: number; }
export interface SettingsPayload {
  settings: AppSettings; defaults: AppSettings; ranges: Record<string, [number, number]>; labels: Record<string, string>; restartKeys: string[];
  languages?: { id: string; label: string }[];
  version: string; checkpointDirInUse: string; restartRequired?: string[];
}
/** Trạng thái tự cập nhật (desktop/updater.cjs). `canInstall` = đã tải + xác minh xong và bản đang chạy là bản đã cài. */
export interface UpdateState {
  status: 'idle' | 'checking' | 'latest' | 'available' | 'downloading' | 'ready' | 'error';
  current: string; latest: string; notes: string; url: string; progress: number; message: string; canInstall: boolean; checkedAt: number;
}
export interface UpdatesApi {
  get(): Promise<UpdateState>;
  check(): Promise<UpdateState>;
  install(): Promise<{ ok: boolean; message?: string }>;
  onChange(callback: (state: UpdateState) => void): () => void;
}
/** Một thông báo trong hộp thông báo của app (desktop/inbox.cjs). */
export interface InboxItem {
  id: string; at: number; title: string; body: string; kind: 'update' | 'agent' | 'cli' | 'chat' | 'info';
  release?: { notes: string; publishedAt: string; url: string };
  key: string; action: '' | 'install' | 'release'; version: string; read: boolean;
}
export interface InboxSnapshot { items: InboxItem[]; unread: number }
export interface InboxApi {
  get(): Promise<InboxSnapshot>;
  onOpenUpdate?(callback: (key: string) => void): () => void;
  markRead(id?: string): Promise<InboxSnapshot>;
  remove(id: string): Promise<InboxSnapshot>;
  clear(): Promise<InboxSnapshot>;
  onChange(callback: (snap: InboxSnapshot) => void): () => void;
}
/** Trợ lý gợi ý cục bộ (desktop/local-assistant.cjs): chạy trên máy, không gọi mạng. */
export interface AssistantSuggestion { id: string; label: string; prompt: string; mode: 'chat' | 'agent'; why: string }
export interface AssistantWelcome {
  greeting: { title: string; subtitle: string };
  stack: string[]; suggestions: AssistantSuggestion[]; project: string; fileCount: number; local: true;
}
export interface AssistantApi {
  welcome(opts: { recentQuestions?: string[]; lang?: 'vi' | 'en' }): Promise<AssistantWelcome | null>;
  picked(kind: string): Promise<boolean>;
  related(query: string, exclude?: string[]): Promise<string[]>;
}
export interface UpdateResult { status: 'latest'|'update'|'unknown'; current: string; latest: string; url: string; message: string; }
export interface SettingsApi {
  get(): Promise<SettingsPayload>;
  set(patch: Partial<AppSettings>): Promise<SettingsPayload>;
  reset(): Promise<SettingsPayload>;
  pickDir(): Promise<string>;
  checkUpdate(): Promise<UpdateResult>;
  openRelease(url: string): Promise<string>;
}
export interface PreviewStatus { open: boolean; url: string; }
export interface PreviewLogEntry { at: number; level: 'error'|'warning'|'info'; message: string; source: string; line: number; }
export interface PreviewLogsInfo { open: boolean; url: string; total: number; errorCount: number; entries: PreviewLogEntry[]; }
export interface PreviewApi {
  status(): Promise<PreviewStatus>;
  logs?(opts?: { errorsOnly?: boolean; limit?: number }): Promise<PreviewLogsInfo>;
  clearLogs?(): Promise<PreviewLogsInfo>;
  open(url: string): Promise<PreviewStatus>;
  close(): Promise<PreviewStatus>;
  comparisonShot?(): Promise<{ data: string; url: string }>;
  attachPair?(sessionId: string, reference: string, actual: string): Promise<void>;
  captureAttach(sessionId?: string): Promise<AgentAttachment & { width: number; height: number; url: string }>;
  onChange(fn: (st: PreviewStatus) => void): () => void;
}
export interface TermProc { id: string; name: string; command: string; source: 'user'|'agent'; status: 'running'|'exited'|'stopped'; exitCode: number|null; startedAt: number; endedAt: number; total: number; dropped: number; }
export interface TermRead extends TermProc { text: string; from: number; to: number; lost: boolean; }
export interface TerminalApi {
  list(): Promise<TermProc[]>;
  start(command: string, name?: string, folder?: string): Promise<TermProc>;
  read(id: string, since?: number, tail?: number): Promise<TermRead>;
  send(id: string, input: string): Promise<{ id: string; sent: number }>;
  stop(id: string): Promise<TermProc>;
  stopAll(): Promise<boolean>;
  onUpdate(fn: (list: TermProc[]) => void): () => void;
}
export interface GitFile { path: string; origPath: string|null; xy: string; untracked: boolean; conflict: boolean; staged: boolean; unstaged: boolean; label: string; blocked: boolean; }
export interface GitStatus { repo: boolean; reason?: string; branch: string; detached: boolean; ahead: number; behind: number; noCommits: boolean; files: GitFile[]; outside: number; truncated?: boolean; prefix?: string; }
export interface GitApi {
  status(folder?: string): Promise<GitStatus>;
  diff(path: string, staged?: boolean, folder?: string): Promise<{ path: string; untracked: boolean; diff: string }>;
  commit(req: { message: string; paths: string[]; hooks?: boolean; folder?: string }): Promise<{ ok: boolean; hash: string; summary: string; output: string; files: number }>;
}
export interface ProjectSkill { name: string; file: string; description: string; text: string; }
export interface ProjectRules {
  status: 'none'|'trusted'|'review'; rules: string; skills: ProjectSkill[]; warnings: string[]; hash: string;
  limits: { rulesChars: number; skillChars: number; skills: number };
}
export interface RulesApi {
  get(): Promise<ProjectRules>;
  save(text: string): Promise<{ path: string; status: string }>;
  saveSkill(name: string, text: string): Promise<{ path: string; status: string }>;
  deleteSkill(name: string): Promise<ProjectRules>;
  trust(hash: string): Promise<ProjectRules>;
  revoke(): Promise<ProjectRules>;
}
export interface ChatSendOptions {
  workspaceRoot?: string;
  sessionId?: string;
  attachments?: { name: string; base64: string }[];
  priorMessages?: Array<{ role: MessageRole; text: string }>;
  /** Công cụ của menu "+" Gemini bật hộ trước khi gửi ('' / vắng = không công cụ). */
  tool?: GeminiTool | '';
  /** "Trí thông minh cá nhân" (Labs): vắng = giữ nguyên trên Gemini Web. */
  personal?: boolean;
}
export interface GeminiWebModelItem {
  id: string;
  label: string;
  description: string;
  selected: boolean;
}
export type ModelSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';
export interface GeminiThinkingLevel { label: string; description: string; selected: boolean; }
export interface GeminiModelState {
  desired: string;
  current: string;
  available: GeminiWebModelItem[];
  /** Cấp độ tư duy Amee muốn đặt ('' = theo Gemini Web) */
  thinkingDesired?: string;
  /** Cấp độ tư duy đang hiển thị trên Gemini Web ('' = model không có) */
  thinkingCurrent?: string;
  thinkingLevels?: GeminiThinkingLevel[];
  syncStatus: ModelSyncStatus;
  syncError: string;
  lastSyncAt: number;
  connected: boolean;
}
export interface ModelApi {
  get(): Promise<GeminiModelState>;
  select(target: string): Promise<GeminiModelState>;
  scan(): Promise<GeminiModelState>;
  thinking(level: string): Promise<GeminiModelState>;
  onChange(fn: (state: GeminiModelState) => void): () => void;
}
/* ---------- CLI (Codex / Antigravity / OpenCode) ---------- */
export type CliKind = 'codex' | 'agy' | 'opencode';
export interface CliProfile { id: string; kind: CliKind; kindLabel: string; name: string; home: string; exists: boolean; loggedIn: boolean; system?: boolean; accounts?: string[]; defaults: { model: string; effort: string; speed: boolean }; }
export interface CliModel { id: string; label: string; efforts: string[]; defaultEffort: string; speed: string; group?: string; }
export interface CliModels { models: CliModel[]; efforts: string[]; note?: string; defaultModel?: string; }
export interface CliQuotaWindow { label: string; usedPercent: number; resetsAt: number | null; group?: string; }
export type SelectorMode = 'inspect' | 'test' | 'apply' | 'undo';
export interface SelectorReport { current: Record<string,string>; matched: Record<string,boolean>; valid?: boolean; canUndo: boolean }
export interface GeminiUsageWindow { used: number | null; reset: string }
export type GeminiUsage = { session: GeminiUsageWindow; week: GeminiUsageWindow; checkedAt: number; zone: string }
  | { error: 'offline' | 'timeout' | 'unavailable' };
export interface CliQuota { windows: CliQuotaWindow[]; at: number | null; note?: string; source?: string; today?: string; plan?: string; }
/** points: [thời điểm, còn lại %, giờ hồi]; còn lại = null ⇒ ngắt đường (đăng nhập lại). */
export interface CliHistorySeries { label: string; group: string; points: [number, number | null, number | null][]; }
export interface CliHistory { series: CliHistorySeries[]; days: { day: string; tokens: number }[]; }
/** Số liệu hạn mức gần nhất của một profile; error ≠ '' ⇒ lần đọc mới nhất lỗi, quota là số liệu cũ (hoặc null). */
export interface CliQuotaEntry { quota: CliQuota | null; error: string; checkedAt: number; }
/** Một file CLI đã đổi. Không rõ số dòng ⇒ không có added/removed. viaShell = không qua công cụ sửa file của CLI. */
export interface CliChange { path: string; kind: string; added?: number; removed?: number; from?: string; viaShell?: boolean }
export interface CliItem { id: string; at: number; role: 'user' | 'assistant' | 'thinking' | 'tool' | 'file' | 'plan' | 'changes' | 'info' | 'error'; text?: string; title?: string; detail?: string; status?: string; exitCode?: number; meta?: string; changes?: CliChange[]; total?: number; attachments?: { name: string; kind: 'image' | 'text'; size: number }[]; items?: { text: string; done: boolean; status?: AgentPlanStatus }[]; }
export interface CliQueuedPrompt { id: string; text: string; createdAt: number; files?: number; }
export interface CliSessionState { id: string; historyId?: string; status: 'idle' | 'running' | 'done' | 'error' | 'cancelled'; profileId: string; kind: CliKind | ''; model: string; effort: string; speed: boolean; thread: string; items: CliItem[]; queue?: CliQueuedPrompt[]; usage: Record<string, number> | null; error: string; startedAt: number; finishedAt: number; root: string;
  choices?: ReplyChoices | null;
  /** Tin "Gửi ngay" đang chờ lượt cũ dừng. */
  pending?: { text: string; files: number } | null;
  /** Lần gần nhất Amee tự chuyển profile vì hết hạn mức. */
  switched?: { from: string; to: string; at: number } | null;
  /** Ngữ cảnh hội thoại CLI đang chiếm (số CLI báo). window = null ⇒ CLI không báo giới hạn. */
  context?: { used: number; window: number | null; at: number } | null;
  /** Tin nhắn kế tiếp mở hội thoại mới kèm tóm tắt. */
  freshNext?: boolean;
  /** Lần cuối CLI báo tiến độ. */
  activeAt?: number;
  seq?: number;
  /** Có ⇒ `items` chỉ gồm mục đã đổi so với bản `base`; ghép bằng applyCliUpdate. */
  patch?: { base: number; first: string; count: number };
}
export interface CliSendOptions { profileId: string; model?: string; effort?: string; speed?: boolean; newThread?: boolean; queueOnly?: boolean; replyTo?: string; attachments?: { name: string; base64: string }[]; }
export interface CliApi {
  profiles(refresh?: boolean): Promise<CliProfile[]>;
  /** CLI nào đã cài trên máy. */
  installed(): Promise<Record<CliKind, boolean>>;
  addProfile(kind: CliKind, name: string): Promise<CliProfile>;
  removeProfile(id: string): Promise<{ ok: boolean }>;
  login(id: string): Promise<{ ok: boolean; hint: string }>;
  models(id: string, refresh?: boolean): Promise<CliModels>;
  quota(id: string, refresh?: boolean): Promise<CliQuota>;
  /** Hạn mức mới nhất của mọi profile (bật tự cập nhật ở lần gọi đầu); refresh = đọc lại tất cả ngay. */
  quotas?(refresh?: boolean): Promise<Record<string, CliQuotaEntry>>;
  onQuota?(fn: (ev: { id: string; entry: CliQuotaEntry | null }) => void): () => void;
  onProfiles?(fn: (list: CliProfile[]) => void): () => void;
  /** Thư mục profile có sẵn trên máy nhưng chưa có trong danh sách. */
  availableProfiles?(): Promise<{ kind: CliKind; name: string }[]>;
  /** Lịch sử hạn mức + token 7 ngày của mọi profile. */
  history?(): Promise<Record<string, CliHistory>>;
  openFolder?(id: string): Promise<{ ok: boolean }>;
  state(sid: string): Promise<CliSessionState>;
  send(sid: string, prompt: string, opts: CliSendOptions): Promise<{ ok: boolean }>;
  /** Gửi ngay: dừng lượt đang chạy rồi gửi tiếp trong cùng hội thoại. */
  sendNow?(sid: string, prompt: string, opts: CliSendOptions): Promise<{ ok: boolean; interrupted?: boolean }>;
  sendQueuedNow?(sid: string, qid: string): Promise<CliSessionState>;
  queue?(sid: string, prompt: string, opts: CliSendOptions): Promise<{ ok: boolean; queued?: boolean }>;
  unqueue?(sid: string, qid: string): Promise<CliSessionState>;
  clearQueue?(sid: string): Promise<CliSessionState>;
  runNext?(sid: string): Promise<{ ok: boolean }>;
  /** Tin nhắn kế tiếp mở hội thoại CLI mới kèm tóm tắt (bật/tắt). */
  freshNext?(sid: string, on: boolean): Promise<CliSessionState>;
  cancel(sid: string): Promise<{ ok: boolean }>;
  reset(sid: string): Promise<CliSessionState>;
  close(sid: string): Promise<{ ok: boolean }>;
  onState(fn: (st: CliSessionState) => void): () => void;
}

export interface RemoteInfo { enabled: boolean; running: boolean; port: number; error: string; urls: { name: string; address: string; url: string }[]; connections: number; }
export interface RemoteApi { info(): Promise<RemoteInfo>; rotate(): Promise<RemoteInfo>; onChange(fn: (info: RemoteInfo) => void): () => void; }

export interface StudioApi {
  integratedTitlebar?: boolean;
  systemAudio?: boolean;
  onWindowHidden?(callback: (hidden: boolean) => void): () => void;
  cli: CliApi;
  asset?: import('./studio/types').StudioApi;
  remote: RemoteApi;
  projects?: ProjectsApi;
  updates?: UpdatesApi;
  inbox?: InboxApi;
  assistant?: AssistantApi;
  installLanguage?: () => string;
  chatHistory?: { load(): { data?: unknown; error?: string }; save(ids: string[], changed: ChatSession[]): { ok?: boolean; error?: string } };
  init(refresh?:boolean):Promise<{workspace:WorkspaceInfo|null;connection:BridgeConnection;projects?:ProjectLibrary;activity?:WorkspaceActivity;restoreWarning?:string}>;
  chooseFolder():Promise<WorkspaceInfo|null>;
  openReplyPath(value: string, root: string | null, sessionId: string | undefined, preview: boolean): Promise<{ kind: 'preview'; path: string; line?: number } | { kind: 'folder' | 'reveal' }>;
  readFile(path:string):Promise<{path:string;content:string;size:number}>;
  writeFile(path:string,content:string):Promise<{path:string;size:number;backup?:string|null;checkpoint?:string}>;
  search(query:string):Promise<SearchMatch[]>;
  folderPreview?(question:string, activePath:string, isFollowUp:boolean, sessionId:string | undefined, agentId?:string): Promise<FolderStats>;
  prepare(question:string,activePath:string,isFollowUp?:boolean,opts?:ChatSendOptions):Promise<Prepared>;
  send(question:string,activePath:string,isFollowUp?:boolean,opts?:ChatSendOptions):Promise<Job>;
  cancelJob(id:string):Promise<boolean>;
  resetChat():Promise<boolean>;
  proposeWrite(path:string,content:string):Promise<{id:string;path:string}>;
  connection():Promise<BridgeConnection>;
  pairInfo():Promise<string>;
  copy(value:string):Promise<boolean>;
  readClipboard():Promise<string>;
  openGemini(browser?: 'default' | 'edge' | 'chrome'): Promise<boolean | void>;
  showExtension():Promise<string>;
  importReply(id:string,text:string):Promise<boolean>;
  agent: AgentApi;
  agentFor(sessionId: string): AgentApi;
  sessions: SessionsApi;
  rules: RulesApi;
  git: GitApi;
  terminal: TerminalApi;
  preview: PreviewApi;
  settings: SettingsApi;
  model: ModelApi;
  received?: ReceivedApi;
  selectorRepair?(mode: SelectorMode, rules?: Record<string,string>): Promise<SelectorReport>;
  geminiUsage?(language: 'vi' | 'en'): Promise<GeminiUsage>;
  uploadSource?(target:UploadSource):Promise<{ok:boolean;id?:string;error?:string}>;
  onUi?(fn:(ev:{id:string;ok:boolean;error:string})=>void):()=>void;
  onJob(fn:(job:Job)=>void):()=>void;
  onConnection(fn:(conn:BridgeConnection)=>void):()=>void;
  onFileWritten?(fn:(data:{path:string})=>void):()=>void;
  onAttention?(fn:(info:{id?:string;path?:string;sessionId?:string})=>void):()=>void;
}
declare global { interface Window {studio:StudioApi;} }
