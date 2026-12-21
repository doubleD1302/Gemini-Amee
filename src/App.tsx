import { ConfirmProvider, useConfirm } from './components/ConfirmDialog';
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ErrorInfo, FormEvent, KeyboardEvent, MouseEvent, ReactNode, UIEvent } from 'react';
import {
  ArrowUp, Bot, BrainCircuit, CircleAlert,
  Check, CheckCircle2, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, ClipboardCopy,
  Code2, Copy, Edit3, ExternalLink, FileCode2, FileJson2, FileText, Folder, Image as ImageIcon,
  FolderOpen, FolderPlus, Folders, Globe2, HelpCircle, History, KeyRound, Layers3,
  Lightbulb, LoaderCircle, LockKeyhole, MessageSquare, PanelLeft, PanelRight, Pin, PlugZap, Plus, RefreshCw, Save, Search,
  Send, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, Square, TerminalSquare, Undo, WandSparkles, Wrench, X, Zap,
  AtSign, GitBranch, ListPlus, MoreHorizontal, Pencil, RotateCcw, Timer
} from 'lucide-react';
import type {
  AgentState,
  CliSessionState,
  BridgeConnection, WorkspaceActivity, WorkspaceFolder, FolderStats, ChatMessage, ChatSession, GeminiModelState,
  GeminiTool, Job, Prepared, ProjectFile, SearchMatch, SessionInfo, UploadSource, WorkspaceInfo
} from './types';
import type { AssistantSuggestion, AssistantWelcome, LocalProject, ProjectHistoryRow, ProjectLibrary } from './types';
import { MarkdownRenderer, ReplyProject } from './components/MarkdownRenderer';
import { indexReplyPaths } from './utils/replyLinks';
import { ProgressiveMarkdown } from './components/ProgressiveText';
import { useFollowOutput } from './components/useFollowOutput';
import { OnboardingModal, type ModelOption, type ModeOption, type TabType } from './components/OnboardingModal';
import { ChatHistoryDrawer } from './components/ChatHistoryDrawer';
import { AgentPanel } from './components/AgentPanel';
import './components/AgentPanel.css';
import { ComposerModelPicker } from './components/ComposerModelPicker';
import { SelectorRepair } from './components/SelectorRepair';
import { GeminiUsageCard } from './components/GeminiUsageCard';
import { AmeeLogo } from './components/AmeeLogo';
import { MusicArt, MusicCanvas, MusicRim } from './music/MusicArt';
import { MusicControl } from './music/MusicControl';
import { TypingEdge } from './effects/WorkEffects';
import { useFolderFeedback } from './effects/useFolderFeedback';
import { folderFeedback } from './effects/gestures';
import { ThinkingSteps, SuggestionChips } from './components/ResponseExtras';
import { ContextIndicator } from './components/ContextUsage';
import { carryOnSwitch, chatHistoryForAgent } from './utils/chatCarry';
import { AgentBackendPicker } from './components/AgentBackendPicker';
import { isCliBackend, type AgentBackend, type CliKindId } from './utils/agentBackend';
import { applyCliUpdate, forgetSession, MAX_CLI_SESSIONS, nextCliId, restoredCliIds, targetSessionForNewTask } from './utils/cliSessions';
import { AttachButton, AttachmentStrip, DropOverlay } from './components/ComposerAttachments';
import { dragHasFiles, filesFromClipboard, readFiles, revokeAll, toPayload, type ComposerFile } from './utils/attachments';
import { QueueList, SendModeToggle } from './components/SendQueue';
import { loadChatQueues, MAX_CHAT_QUEUE, modeForKey, nextChatItem, saveChatQueues, useSendMode, withInterrupted, type ChatQueueItem, type ChatQueues, type SendMode } from './utils/sendMode';
import { CliWorkspace } from './components/CliWorkspace';
import { QuotaChip } from './components/CliQuota';
import { SessionMenu } from './components/SessionMenu';
import { NotificationBell, UpdateButton, useInbox, useUpdates } from './components/UpdateInbox';
import { agentHandoffText, agentMenuItems, chatHandoffText, chatMenuItems, cliMenuItems, forkChatSession, workMenuItems, type SessionMenuAction } from './utils/sessionMenu';
import { GeminiToolsMenu, GeminiToolChip, MEDIA_TOOLS, GEMINI_TOOLS } from './components/GeminiTools';
import { ReceivedFiles } from './components/ReceivedFiles';
import { SettingsPanel } from './components/SettingsPanel';
import { ProjectManager, ProjectSidebar, type ProjectRowTarget } from './components/ProjectsPanel';
import { preferredProjectChat, projectContains, projectFolderKey, rememberProjectChat, sameProjectFolder, sessionForFolder } from './utils/projects';
import { ShortcutDialog } from './components/ShortcutSettings';
import { getUiLanguage, setUiLanguage, t, type UiLanguage } from './i18n';
import { comboFromEvent, combosFor, findShortcut, formatCombo, loadShortcuts, matchCombo, saveShortcuts, type ShortcutId, type ShortcutOverrides } from './utils/shortcuts';
import { ModelSyncCard, friendlyModelLabel } from './components/ModelSwitcher';
import {
  loadChatSessions,
  saveChatSessions,
  loadActiveSessionId,
  saveActiveSessionId,
  createNewSession,
  generateSessionTitle,
  formatRelativeTime,
  formatDuration
} from './utils/historyStorage';
import { applyMention, mentionChoices, extractMentions, findMentionAt, rankMentionFiles, removeMention, type MentionQuery } from './utils/mentions';

/** Studio (3D/2D) nạp khi mở lần đầu để không làm nặng lần mở app. */
const Studio = lazy(() => import('./studio/Studio'));

// Keep the main workspace informed without mounting the editor or receiving images.
function StudioQueueBadge() {
  const [count, setCount] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const studio = window.studio.asset;
    if (!studio?.conceptList) return;
    let serial = 0;
    const accept = (jobs: import('./studio/types').ConceptJob[]) => {
      setCount(jobs.length);
      setReady(jobs.some(job => job.ended));
    };
    const refresh = () => {
      const at = ++serial;
      studio.conceptList().then(jobs => { if (at === serial) accept(jobs); }).catch(() => {});
    };
    refresh();
    const off = studio.onEvent(e => {
      if (e.type === 'concepts') { serial++; accept(e.payload as import('./studio/types').ConceptJob[]); }
      if (e.type === 'project') { accept([]); refresh(); }
    });
    return () => { serial++; off(); };
  }, []);
  return count ? <span className="concept-badge" data-ready={ready} aria-hidden="true">{count}</span> : null;
}

function folderCliIds(root?: string): string[] {
  try {
    const raw = localStorage.getItem('gps.cliSessions:' + projectFolderKey(root)) ?? localStorage.getItem('gps.cliSessions');
    const ids = restoredCliIds(JSON.parse(raw || '[]'));
    if (ids.length) return ids;
  } catch { /* dùng phiên mặc định */ }
  return ['cli1'];
}

const NO_FOLDERS: WorkspaceFolder[] = [];
type Message = ChatMessage;
type InspectorTab = 'preview' | 'agent' | 'bridge' | 'settings';
type FileFilter = 'all' | 'code' | 'docs' | 'config';

function readSavedModel(): ModelOption {
  try {
    const saved = window.localStorage.getItem('gps.selectedModel') || 'auto';
    // Older scans could save a thinking submenu item as the model preference.
    if (/^(gemini-(pro|flash|thinking)|thấp|trung bình|cao|low|medium|high)$/i.test(saved.trim())) {
      window.localStorage.removeItem('gps.selectedModel');
      return 'auto';
    }
    return saved;
  } catch { return 'auto'; }
}

const INITIAL_MODEL_STATE: GeminiModelState = {
  desired: '',
  current: '',
  available: [],
  syncStatus: 'idle',
  syncError: '',
  lastSyncAt: 0,
  connected: false
};

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const v = window.localStorage.getItem(key);
    if (v === null) return fallback;
    return v === '1';
  } catch {
    return fallback;
  }
}

function shortBytes(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

function statusText(status?: Message['status']) {
  switch (status) {
    case 'queued': return t("Đang xếp hàng gửi");
    case 'dispatched': return t("Đang gửi sang Gemini Web");
    case 'sent': return t("Gemini đang chuẩn bị trả lời…");
    case 'streaming': return t("Gemini đang viết câu trả lời…");
    case 'cancelled': return t("Đã huỷ yêu cầu");
    case 'error': return t("Không gửi được");
    case 'manual': return t("Chờ dán câu trả lời thủ công");
    default: return t("Hoàn tất");
  }
}

function isInFlightStatus(status?: Message['status']) {
  return status === 'queued' || status === 'dispatched' || status === 'sent' || status === 'streaming';
}

function fileIcon(file: ProjectFile) {
  if (/\.json$/i.test(file.name)) return <FileJson2 size={14} className="f-ico json" />;
  if (/\.(md|txt|markdown)$/i.test(file.name)) return <FileText size={14} className="f-ico doc" />;
  if (/\.(tsx|ts)$/i.test(file.name)) return <FileCode2 size={14} className="f-ico ts" />;
  if (/\.(css|scss)$/i.test(file.name)) return <FileCode2 size={14} className="f-ico css" />;
  return <FileCode2 size={14} className="f-ico code" />;
}

function normalizedError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');
}

const ANALYSIS_MODES: Array<{ id: ModeOption; label: string; shortLabel: string; desc: string }> = [
  { id: 'general', label: 'Tổng quan & Kiến trúc', shortLabel: 'Tổng quan', desc: 'Giải thích cấu trúc module & luồng dữ liệu' },
  { id: 'vibe-code', label: 'Vibe Coding (Code + Diff)', shortLabel: 'Vibe Coding', desc: 'Xuất file hoàn chỉnh kèm nút duyệt Diff' },
  { id: 'bug-audit', label: 'Rà soát Bug & Bảo mật', shortLabel: 'Rà soát Bug', desc: 'Tìm lỗi logic ngầm, rò rỉ & lỗ hổng' },
  { id: 'refactor', label: 'Tối ưu & Tái cấu trúc', shortLabel: 'Tối ưu code', desc: 'Làm sạch code, tách module & hiệu năng' },
  { id: 'docs', label: 'Soạn thảo Tài liệu', shortLabel: 'Viết tài liệu', desc: 'Hướng dẫn sử dụng & đặc tả kỹ thuật' }
];

function modeIcon(mode: ModeOption) {
  switch (mode) {
    case 'vibe-code': return <Zap size={13} className="item-ico vibe" />;
    case 'bug-audit': return <ShieldAlert size={13} className="item-ico bug" />;
    case 'refactor': return <Wrench size={13} className="item-ico refactor" />;
    case 'docs': return <FileText size={13} className="item-ico docs" />;
    default: return <Layers3 size={13} className="item-ico general" />;
  }
}

function ContextFilesBar({ files, onOpenFile }: { files: string[]; onOpenFile: (path: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? files : files.slice(0, 4);
  const hiddenCount = files.length - shown.length;
  return (
    <div className="context-chips">
      <Layers3 size={13} />
      <span>Ngữ cảnh ({files.length} file):</span>
      <div className="context-chip-list">
        {shown.map(fp => (
          <button
            key={fp}
            type="button"
            className="context-file-pill"
            onClick={() => onOpenFile(fp)}
            title={`Bấm để mở ${fp} trong tab Mã nguồn`}
          >
            {fp.split('/').pop() || fp}
          </button>
        ))}
        {hiddenCount > 0 && (
          <button type="button" className="context-file-more" onClick={() => setExpanded(true)}>
            +{hiddenCount} file nữa
          </button>
        )}
        {expanded && files.length > 4 && (
          <button type="button" className="context-file-more" onClick={() => setExpanded(false)}>
            Thu gọn
          </button>
        )}
      </div>
    </div>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: Error) { return { error: error.message }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('App error', error, info.componentStack); }
  render() {
    if (this.state.error) {
      return (
        <div className="crash">
          <BrainCircuit size={40} />
          <h1>{t("Không thể hiển thị ứng dụng")}</h1>
          <p>{this.state.error}</p>
          <button onClick={() => window.location.reload()}>{t("Tải lại giao diện")}</button>
        </div>
      );
    }
    return this.props.children;
  }
}

function MainApp() {
  const confirm = useConfirm();
  const [uiLangTick, setLanguage] = useState(getUiLanguage);
  const [shortcuts, setShortcuts] = useState(loadShortcuts);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const shortcutHint = (id: ShortcutId) => combosFor(id, shortcuts).map(formatCombo).join(' / ');
  const changeLanguage = (value: UiLanguage) => { setUiLanguage(value); setLanguage(value); };
  const changeShortcuts = (overrides: ShortcutOverrides) => { saveShortcuts(overrides); setShortcuts(overrides); };
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [projectLibrary, setProjectLibrary] = useState<ProjectLibrary>({ projects: [], active: null });
  const [activity, setActivity] = useState<WorkspaceActivity>({ roots: [], profiles: [] });
  useEffect(() => window.studio.projects?.onActivity?.(setActivity), []);
  const [workHistory, setWorkHistory] = useState<ProjectHistoryRow[]>([]);
  const [historyPreview, setHistoryPreview] = useState<{ title: string; text: string } | null>(null);
  useEffect(() => {
    const api = window.studio.projects;
    if (!api?.history) return;
    let alive = true;
    const changes = new Map<string, ProjectHistoryRow>();
    const off = api.onHistory?.(row => {
      changes.set(row.id, row);
      setWorkHistory(prev => [row, ...prev.filter(item => item.id !== row.id)]);
    });
    api.history().then(rows => {
      if (alive) setWorkHistory([...changes.values(), ...rows.filter(row => !changes.has(row.id))]);
    }).catch(err => { if (alive) setError(normalizedError(err)); });
    return () => { alive = false; off?.(); };
  }, [projectLibrary.projects]);
  // Bật/tắt thư mục mở kèm: chỉ danh sách file đổi, các phiên đang chạy giữ nguyên.
  useEffect(() => window.studio.projects?.onWorkspace?.(next => {
    if (!next || !sameProjectFolder(next.root, workspaceRootRef.current)) return;
    setWorkspace(previous => {
      const known = new Set(previous?.folders?.map(folder => folder.alias));
      const added = (next.folders ?? []).filter(folder => !known.has(folder.alias)).map(folder => folder.alias + ':');
      if (added.length) setExpandedDirs(dirs => new Set([...dirs, ...added]));
      return next;
    });
  }), []);
  const [projectManager, setProjectManager] = useState<{ id?: string } | null>(null);
  const [projectDock, setProjectDock] = useState<{ tab: 'rules' | 'terminal' | 'changes'; revision: number } | null>(null);
  const projectTransition = useRef(false);
  const workspaceRootRef = useRef<string | undefined>(undefined);
  const [connection, setConnection] = useState<BridgeConnection>({ url: 'http://127.0.0.1:47821', connected: false });
  const [modelState, setModelState] = useState<GeminiModelState>(INITIAL_MODEL_STATE);
  const [selectedModel, setSelectedModelState] = useState<ModelOption>(readSavedModel);
  const [activeFile, setActiveFile] = useState('');
  const [fileContent, setFileContent] = useState('');
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const [question, setQuestion] = useState('');
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  // Menu "⋯" của một phiên ở thanh trái + ô đổi tên tại chỗ.
  // kind 'work' = phiên Agent/CLI trong lịch sử dự án (tab Dự án).
  const [sessionMenu, setSessionMenu] = useState<{ kind: 'chat' | 'agent' | 'cli' | 'work'; id: string; anchor: DOMRect; work?: { project: LocalProject; row: ProjectHistoryRow } } | null>(null);
  const pendingSelectRef = useRef<string | null>(null);
  const updateState = useUpdates();
  const inboxSnap = useInbox();
  const [renamingChat, setRenamingChat] = useState<{ id: string; draft: string } | null>(null);
  const [isEditingHeaderTitle, setIsEditingHeaderTitle] = useState(false);
  const [headerTitleDraft, setHeaderTitleDraft] = useState('');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([]);
  const [studioOpen, setStudioOpen] = useState(() => { try { return !!window.studio.asset && localStorage.getItem('gps.workspace') === 'studio'; } catch { return false; } });
  const showStudio = (on: boolean) => { setStudioOpen(on); try { localStorage.setItem('gps.workspace', on ? 'studio' : 'work'); } catch { /* chỉ nhớ trong lần mở này */ } };
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('preview');
  const [leftSidebarOpen, setLeftSidebarOpen] = useState<boolean>(() => readBoolPref('gps.leftSidebar', true));
  const [rightInspectorOpen, setRightInspectorOpen] = useState<boolean>(() => readBoolPref('gps.rightInspector', false));
  const [fileFilter, setFileFilter] = useState<FileFilter>('all');
  const [previewMode, setPreviewMode] = useState<'code' | 'preview' | 'edit'>('code');
  const [editorContent, setEditorContent] = useState('');
  const [isSavingFile, setIsSavingFile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualReply, setManualReply] = useState('');
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingTab, setOnboardingTab] = useState<TabType>('quickstart');
  const [analysisMode, setAnalysisMode] = useState<ModeOption>('general');
  const [agentSessions, setAgentSessions] = useState<SessionInfo[]>([]);
  const [agentMode, setAgentModeState] = useState<boolean>(() => readBoolPref('gps.agentMode', false));
  const [agentAuto, setAgentAuto] = useState(false);
  const [agentFullAuto, setAgentFullAuto] = useState(false);
  const [composerFiles, setComposerFiles] = useState<ComposerFile[]>([]);
  // Công cụ Gemini (menu "+") cho chế độ Chat: giữ đến khi bỏ chọn (giống Gemini). "Trí thông minh cá nhân": vắng = theo Gemini Web.
  const [geminiTool, setGeminiTool] = useState<GeminiTool | ''>('');
  const [personalIntel, setPersonalIntelState] = useState<boolean | undefined>(() => {
    try { const v = localStorage.getItem('gps.personalIntel'); return v === 'true' ? true : v === 'false' ? false : undefined; } catch { return undefined; }
  });
  const setPersonalIntel = useCallback((v: boolean) => { setPersonalIntelState(v); try { localStorage.setItem('gps.personalIntel', String(v)); } catch { /* bỏ qua */ } }, []);
  const [composerDrag, setComposerDrag] = useState(false);
  const composerFilesRef = useRef<ComposerFile[]>([]);
  composerFilesRef.current = composerFiles;
  const planAutoOpenedRef = useRef('');
  const [agentCtx, setAgentCtx] = useState<{ context: AgentState['context']; status: AgentState['status'] } | null>(null);
  // Cuộc trò chuyện Chat sẽ được mang sang lần giao việc kế tiếp cho Agent (chip trong khung nhập, bỏ được).
  const [chatCarryId, setChatCarryId] = useState<string | null>(null);
  // Phiên CLI (Codex / Antigravity / OpenCode) chạy thẳng trong thư mục project; danh sách id phiên nhớ trong localStorage.
  const [cliMode, setCliModeState] = useState<boolean>(() => readBoolPref('gps.cliMode', false));
  const [cliIds, setCliIds] = useState<string[]>(['cli1']);
  const cliPrefsKey = 'gps.cliPrefs:' + projectFolderKey(workspace?.root);
  const folderViews = useRef(new Map<string, { agent: boolean; cli: boolean; agentId: string; cliId: string }>());
  const [activeCliId, setActiveCliId] = useState<string>('cli1');
  const [cliStates, setCliStates] = useState<Record<string, CliSessionState>>({});
  const cliLive = useRef<Record<string, CliSessionState>>({});   // bản mới nhất đã nhận, để ghép cập nhật từng phần
  const [showModeMenu, setShowModeMenu] = useState(false);
  const [showManualMenu, setShowManualMenu] = useState(false);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  // Thanh bên trái kiểu app Claude: danh sách phiên (Chat + Agent) hoặc cây file
  const [sidebarView, setSidebarViewState] = useState<'sessions' | 'files' | 'projects'>(() => {
    try {
      const value = window.localStorage.getItem('gps.sidebarView');
      return value === 'files' || value === 'sessions' ? value : window.studio.projects ? 'projects' : 'sessions';
    } catch { return 'sessions'; }
  });
  const setSidebarView = useCallback((v: 'sessions' | 'files' | 'projects') => {
    setSidebarViewState(v);
    try { window.localStorage.setItem('gps.sidebarView', v); } catch { /* bỏ qua */ }
  }, []);
  // Phiên Agent đang hiển thị ở khung giữa (main, s2, s3)
  const [activeAgentId, setActiveAgentId] = useState('main');
  // @file: truy vấn đang gõ + mục đang chọn trong danh sách gợi ý
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  // Sửa & gửi lại: id tin nhắn người dùng đang được sửa (các tin từ đó trở đi sẽ được thay thế khi gửi)
  const [editingFromId, setEditingFromId] = useState<string | null>(null);

  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const previewCodeRef = useRef<HTMLDivElement>(null);
  const editorGutterRef = useRef<HTMLDivElement>(null);
  const headerTitleInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const inform = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 3400);
  }, []);

  const toggleLeftSidebar = useCallback(() => {
    setLeftSidebarOpen(prev => {
      const next = !prev;
      try { window.localStorage.setItem('gps.leftSidebar', next ? '1' : '0'); } catch {}
      return next;
    });
  }, []);

  const toggleRightInspector = useCallback(() => {
    setRightInspectorOpen(prev => {
      const next = !prev;
      try { window.localStorage.setItem('gps.rightInspector', next ? '1' : '0'); } catch {}
      return next;
    });
  }, []);

  const openInspectorTab = useCallback((tab: InspectorTab) => {
    setInspectorTab(tab);
    setRightInspectorOpen(true);
    try { window.localStorage.setItem('gps.rightInspector', '1'); } catch {}
  }, []);

  const setCliMode = useCallback((on: boolean) => {
    setCliModeState(on);
    try { window.localStorage.setItem('gps.cliMode', on ? '1' : '0'); } catch {}
  }, []);
  const [cliHandoff, setCliHandoff] = useState<{ id: string; text: string } | null>(null);
  const delegateToCli = useCallback((promptText: string) => {
    const clean = String(promptText || '').trim();
    if (!clean) return;
    setCliHandoff({ id: `ho_${Date.now()}`, text: clean });
    setCliMode(true);
  }, [setCliMode]);
  const setAgentMode = useCallback((on: boolean) => {
    setAgentModeState(on);
    setCliMode(false);
    try { window.localStorage.setItem('gps.agentMode', on ? '1' : '0'); } catch {}
  }, [setCliMode]);
  useEffect(() => {
    if (!workspace?.root) return;
    const key = projectFolderKey(workspace.root);
    folderViews.current.set(key, { agent: agentMode, cli: cliMode, agentId: activeAgentId, cliId: activeCliId });
    try { localStorage.setItem('gps.cliSessions:' + key, JSON.stringify(cliIds)); } catch { /* bỏ qua */ }
  }, [workspace?.root, cliIds, activeCliId, activeAgentId, agentMode, cliMode]);
  useEffect(() => {
    if (!cliIds.includes(activeCliId)) setActiveCliId(cliIds[0] || 'cli1');
  }, [cliIds, activeCliId]);
  useEffect(() => {
    if (!window.studio?.cli || !workspace?.root) return undefined;
    let alive = true;
    const put = (id: string, st: CliSessionState) => {
      if (!alive || !sameProjectFolder(workspace.root, workspaceRootRef.current)) return;
      cliLive.current[id] = st;
      setCliStates(prev => ({ ...prev, [id]: st }));
    };
    // Khi thêm một phiên, không tải lại toàn bộ lịch sử các phiên đã mở.
    for (const id of cliIds) {
      if (!cliLive.current[id]) window.studio.cli.state(id).then(st => { if (alive) put(id, st); }).catch(() => undefined);
    }
    const off = window.studio.cli.onState(st => {
      if (!alive || !sameProjectFolder(workspace.root, workspaceRootRef.current)) return;
      const merged = applyCliUpdate(cliLive.current[st.id], st);
      if (merged) put(st.id, merged);
      else window.studio.cli.state(st.id).then(full => { if (alive) put(st.id, full); }).catch(() => undefined);
      // Phiên được điều khiển từ điện thoại: hiện trong thanh trái nếu chưa có.
      if (st.status === 'running') setCliIds(prev => (prev.includes(st.id) || prev.length >= MAX_CLI_SESSIONS ? prev : [...prev, st.id]));
    });
    return () => { alive = false; off(); };
  }, [cliIds, workspace?.root]);
  const addCliSession = useCallback(() => {
    setCliIds(prev => {
      const id = nextCliId(prev);
      if (!id) return prev;
      setActiveCliId(id);
      return [...prev, id];
    });
    setCliMode(true);
  }, [setCliMode]);
  const closeCliSession = useCallback((id: string) => {
    void window.studio.cli.close(id).catch(() => undefined);
    // Bỏ lựa chọn profile riêng của phiên đã đóng (id có thể được dùng lại cho phiên mới).
    try { const raw = JSON.parse(window.localStorage.getItem(cliPrefsKey) || window.localStorage.getItem('gps.cliPrefs') || '{}'); window.localStorage.setItem(cliPrefsKey, JSON.stringify(forgetSession(raw, id))); } catch { /* bỏ qua */ }
    delete cliLive.current[id];
    setCliStates(prev => { const next = { ...prev }; delete next[id]; return next; });
    setCliIds(prev => { const next = prev.filter(x => x !== id); return next.length ? next : ['cli1']; });
  }, [cliPrefsKey]);

  // Đồng bộ Model 2 chiều với Bridge <-> Gemini Web
  const lastModelSyncErrorRef = useRef('');
  useEffect(() => {
    let alive = true;
    const savedPref = readSavedModel();

    if (window.studio?.model) {
      window.studio.model.get().then(st => {
        if (!alive || !st) return;
        setModelState(st);
        if (savedPref && savedPref !== 'auto' && !st.desired) {
          void window.studio.model.select(savedPref).then(updated => {
            if (alive && updated) setModelState(updated);
          }).catch(() => {});
        }
      }).catch(() => {});

      const offModel = window.studio.model.onChange(st => {
        if (!alive || !st) return;
        setModelState(st);
        if (st.desired) {
          setSelectedModelState(st.desired);
          try { window.localStorage.setItem('gps.selectedModel', st.desired); } catch {}
        }
        if (st.syncStatus === 'error' && st.syncError) {
          if (st.syncError !== lastModelSyncErrorRef.current) {
            lastModelSyncErrorRef.current = st.syncError;
            inform(st.syncError);
          }
        } else {
          lastModelSyncErrorRef.current = '';
        }
      });
      return () => { alive = false; offModel(); };
    }
    return () => { alive = false; };
  }, [inform]);

  const handleSelectModel = useCallback((target: ModelOption) => {
    const cleanTarget = target || 'auto';
    setSelectedModelState(cleanTarget);
    try { window.localStorage.setItem('gps.selectedModel', cleanTarget); } catch {}

    if (!window.studio?.model) return;
    void window.studio.model.select(cleanTarget).then(st => {
      if (!st) return;
      setModelState(st);
      if (cleanTarget === 'auto') {
        inform(st.current ? `Đang dùng theo Gemini Web (${st.current})` : 'Đã chuyển sang tự động theo Gemini Web');
      } else if (st.syncStatus === 'syncing') {
        inform(`Đang chuyển model trên Gemini Web sang ${friendlyModelLabel(cleanTarget)}…`);
      } else if (st.connected) {
        inform(`Đã đồng bộ model: ${st.current || friendlyModelLabel(cleanTarget)}`);
      } else {
        inform(`Đã chọn ${friendlyModelLabel(cleanTarget)} (sẽ đồng bộ ngay khi kết nối Gemini Web)`);
      }
    }).catch(err => setError(normalizedError(err)));
  }, [inform]);

  const handleSelectThinking = useCallback((level: string) => {
    if (!window.studio?.model?.thinking) return;
    void window.studio.model.thinking(level).then(st => {
      if (!st) return;
      setModelState(st);
      inform(st.syncStatus === 'syncing' ? `Đang đặt cấp độ tư duy "${level}" trên Gemini Web…` : `Cấp độ tư duy: ${st.thinkingCurrent || level}`);
    }).catch(err => setError(normalizedError(err)));
  }, [inform]);

  const handleScanModels = useCallback(() => {
    if (!window.studio?.model) return;
    void window.studio.model.scan().then(st => {
      if (st) setModelState(st);
      inform('Đang quét danh sách model thực tế trên tab Gemini Web…');
    }).catch(err => setError(normalizedError(err)));
  }, [inform]);

  useEffect(() => {
    let alive = true;
    window.studio.agent.state().then(s => { if (alive) { setAgentAuto(s.policy.autoEdits); setAgentFullAuto(s.policy.autoExec === true); } }).catch(() => undefined);
    const offState = window.studio.agent.onState(s => { if (alive) { setAgentAuto(s.policy.autoEdits); setAgentFullAuto(s.policy.autoExec === true); } });
    window.studio.sessions.list().then(l => { if (alive) setAgentSessions(l); }).catch(() => undefined);
    const offSessions = window.studio.sessions.onChange(l => { if (alive && !projectTransition.current) setAgentSessions(l); });
    const offAttention = window.studio.onAttention?.(info => {
      if (!alive) return;
      openInspectorTab('agent');
      inform(`⚡ Có đề xuất ghi file${info?.path ? ` (${info.path})` : ''} đang chờ bạn duyệt ở tab Agent!`);
    });
    return () => {
      alive = false;
      offState();
      offSessions();
      offAttention?.();
    };
  }, [inform, openInspectorTab, workspace?.root]);
  // Ngữ cảnh của phiên Agent đang chọn (vòng % trong khung nhập).
  useEffect(() => {
    if (!window.studio?.agentFor) return undefined;
    let alive = true;
    const api = window.studio.agentFor(activeAgentId);
    const take = (st: AgentState) => {
      if (!alive || !st) return;
      setAgentCtx({ context: st.context, status: st.status });
      // Kế hoạch luôn hiện ở tab Agent bên phải: lần đầu một lượt chạy có kế hoạch thì mở bảng phải (mỗi mục tiêu một lần).
      const planKey = st.plan && st.plan.items.length > 0 ? `${activeAgentId}|${st.goal}` : '';
      if (planKey && planAutoOpenedRef.current !== planKey) { planAutoOpenedRef.current = planKey; openInspectorTab('agent'); }
    };
    setAgentCtx(null);
    api.state().then(take).catch(() => undefined);
    const off = api.onState(take);
    return () => { alive = false; off(); };
  }, [activeAgentId, openInspectorTab, workspace?.root]);

  const agentPendingCount = useMemo(
    () => agentSessions.reduce((sum, s) => sum + (s.pending || 0), 0),
    [agentSessions]
  );
  const agentRunning = useMemo(
    () => agentSessions.some(s => s.status === 'running'),
    [agentSessions]
  );
  const activeAgent = useMemo(
    () => agentSessions.find(s => s.id === activeAgentId) || agentSessions[0] || null,
    [agentSessions, activeAgentId]
  );
  // Phiên đang chọn bị đóng → quay về phiên chính.
  useEffect(() => {
    if (agentSessions.length && !agentSessions.some(s => s.id === activeAgentId)) setActiveAgentId('main');
  }, [agentSessions, activeAgentId]);
  const activeAgentWorking = !!activeAgent && (activeAgent.status === 'running' || activeAgent.status === 'waiting_approval');

  const activeProject = projectLibrary.projects.find(project => project.id === projectLibrary.active?.projectId);
  const visibleSessions = useMemo(() => sessions.filter(session => !session.archived && (
    activeProject ? projectContains(activeProject, session.workspaceRoot) : sameProjectFolder(session.workspaceRoot, workspace?.root)
  )), [sessions, activeProject, workspace?.root]);
  const activeSession = useMemo(
    () => {
      const selected = sessions.find(item => item.id === activeSessionId && !item.archived && sameProjectFolder(item.workspaceRoot, workspace?.root));
      return selected ?? sessionForFolder(sessions, workspace?.root, preferredProjectChat(workspace?.root));
    },
    [sessions, activeSessionId, workspace?.root]
  );

  const messages = useMemo(() => activeSession?.messages || [], [activeSession]);
  // Chuyển Chat → Agent: giữ lịch sử Chat để Agent tiếp tục từ đó thay vì bắt đầu trắng.
  const switchToAgent = useCallback(() => {
    setChatCarryId(carryOnSwitch(agentMode, activeSession));
    setAgentMode(true);
  }, [agentMode, activeSession, setAgentMode]);
  useEffect(() => { if (!agentMode) setChatCarryId(null); }, [agentMode]);
  const carrySession = useMemo(() => (chatCarryId ? sessions.find(s => s.id === chatCarryId) || null : null), [chatCarryId, sessions]);
  const carryHistory = useMemo(() => chatHistoryForAgent(carrySession), [carrySession]);
  // "Chạy Agent bằng": Gemini Web (Agent của Amee) hoặc một CLI chạy trong thư mục dự án.
  // Chọn CLI ⇒ mở khung CLI với loại đó; lịch sử Chat đang kèm + chữ đang gõ được điền sẵn vào khung CLI (không tự gửi).
  const [cliKindRequest, setCliKindRequest] = useState<{ id: string; kind: CliKindId } | null>(null);
  // Việc mới bằng một CLI: dùng phiên CLI còn trống hoặc mở phiên mới — không bao giờ chen vào phiên đang chạy/đã có hội thoại.
  const openCliForTask = useCallback((kind: CliKindId, handoff?: string): boolean => {
    const target = targetSessionForNewTask(activeCliId, cliIds, cliStates);
    if (!target) { inform(t('Đã đạt giới hạn {n} phiên CLI đang mở. Hãy đóng một phiên để mở phiên mới.', { n: MAX_CLI_SESSIONS })); return false; }
    if (target.create) setCliIds(prev => (prev.includes(target.id) ? prev : [...prev, target.id]));
    setActiveCliId(target.id);
    if (handoff) setCliHandoff({ id: `ho_${Date.now()}`, text: handoff });
    setCliKindRequest({ id: `k_${Date.now()}`, kind });
    setCliMode(true);
    return true;
  }, [activeCliId, cliIds, cliStates, inform, setCliMode]);
  const chooseAgentBackend = useCallback((b: AgentBackend) => {
    if (!isCliBackend(b)) { setAgentMode(true); return; }
    const typed = question.trim();
    const parts = [carrySession && carryHistory ? chatHandoffText(carrySession) : '', typed ? (carryHistory ? `Yêu cầu của tôi:\n${typed}` : typed) : ''].filter(Boolean);
    if (!openCliForTask(b, parts.join('\n\n'))) return;
    if (parts.length) setQuestion('');
    setChatCarryId(null);
  }, [question, carrySession, carryHistory, setAgentMode, openCliForTask]);
  const transcriptKey = agentMode
    ? `agent-${workspace?.root}-${activeAgentId}`
    : `${activeSession?.id}/${messages.at(-1)?.id || ''}`;
  const chatScroll = useFollowOutput(cliMode ? undefined : transcriptKey);

  const inFlightChatMsg = useMemo(
    () => [...messages].reverse().find(m => m.role === 'assistant' && m.jobId && isInFlightStatus(m.status)) || null,
    [messages]
  );

  // ---- Cách gửi khi đang có việc chạy + hàng đợi của Chat (Agent/CLI có hàng đợi riêng ở backend) ----
  const sendMode = useSendMode();
  const [chatQueues, setChatQueues] = useState<ChatQueues>(loadChatQueues);
  useEffect(() => saveChatQueues(chatQueues), [chatQueues]);
  useEffect(() => {
    if (!sessions.length) return;   // lịch sử chưa nạp xong
    setChatQueues(prev => {
      const kept = Object.entries(prev).filter(([id, list]) => list.length && sessions.some(s => s.id === id));
      return kept.length === Object.keys(prev).length ? prev : Object.fromEntries(kept);
    });
  }, [sessions]);
  const chatQueue = (activeSession && chatQueues[activeSession.id]) || [];
  const editChatQueue = useCallback((sessionId: string, edit: (list: ChatQueueItem[]) => ChatQueueItem[]) => {
    setChatQueues(prev => ({ ...prev, [sessionId]: edit(prev[sessionId] || []) }));
  }, []);

  /** Khung nhập đang ở chế độ có việc chạy dở (Gemini trả lời Chat hoặc Agent làm việc). */
  const composerWorking = agentMode ? activeAgentWorking : connection.connected && !!inFlightChatMsg;
  const recentSessions = useMemo(
    () => visibleSessions.filter(s => s.messages.length > 0 && s.id !== activeSession?.id).slice(0, 4),
    [visibleSessions, activeSession]
  );

  // ---- Trợ lý gợi ý cục bộ: lời chào + gợi ý riêng cho thư mục (phân tích trên máy, không gửi đi đâu) ----
  const [assistantWelcome, setAssistantWelcome] = useState<AssistantWelcome | null>(null);
  const recentQuestionsKey = useMemo(() => {
    const qs: string[] = [];
    for (const sess of visibleSessions) {
      for (let i = sess.messages.length - 1; i >= 0 && qs.length < 20; i--) {
        const m = sess.messages[i];
        if (m.role === 'user' && typeof m.text === 'string' && m.text.trim()) qs.push(m.text.slice(0, 300));
      }
      if (qs.length >= 20) break;
    }
    return JSON.stringify(qs);
  }, [visibleSessions]);
  const welcomeVisible = !agentMode && messages.length === 0 && !!workspace;
  useEffect(() => {
    const api = window.studio.assistant;
    if (!welcomeVisible || !api) { if (!workspace) setAssistantWelcome(null); return; }
    let alive = true;
    const timer = window.setTimeout(() => {
      api.welcome({ recentQuestions: JSON.parse(recentQuestionsKey) as string[], lang: getUiLanguage() === 'en' ? 'en' : 'vi' })
        .then(res => { if (alive) setAssistantWelcome(res); })
        .catch(() => { if (alive) setAssistantWelcome(null); });
    }, 150);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [welcomeVisible, workspace?.root, workspace?.files.length, recentQuestionsKey, uiLangTick]);

  const updateActiveSessionMessages = useCallback((updater: (prev: Message[]) => Message[], targetSession?: ChatSession) => {
    setSessions(prevSessions => {
      let currentId = targetSession?.id ?? sessionForFolder(prevSessions, workspace?.root, activeSessionId)?.id;
      const next = [...prevSessions];
      let idx = next.findIndex(s => s.id === currentId);
      if (targetSession && idx < 0) return prevSessions;

      if (idx === -1) {
        const newSess = createNewSession(workspace?.root, workspace?.name, selectedModel, analysisMode);
        next.unshift(newSess);
        idx = 0;
        currentId = newSess.id;
        setActiveSessionId(newSess.id);
        saveActiveSessionId(newSess.id);
      }

      const target = next[idx];
      const updatedMessages = updater(target.messages);

      let title = target.title;
      if ((title === 'Cuộc trò chuyện mới' || !title) && updatedMessages.length > 0) {
        const firstUser = updatedMessages.find(m => m.role === 'user');
        if (firstUser) {
          title = generateSessionTitle(firstUser.text);
        }
      }

      next[idx] = {
        ...target,
        title,
        messages: updatedMessages,
        updatedAt: Date.now(),
        workspaceRoot: targetSession?.workspaceRoot || workspace?.root || target.workspaceRoot,
        workspaceName: targetSession?.workspaceName || workspace?.name || target.workspaceName
      };

      saveChatSessions(next);
      return next;
    });
  }, [activeSessionId, workspace, selectedModel, analysisMode]);

  useEffect(() => {
    if (!showManualMenu) return;
    const close = () => setShowManualMenu(false);
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('click', close); window.removeEventListener('keydown', onKey); };
  }, [showManualMenu]);

  useEffect(() => {
    if (!showModeMenu) return;
    const handleWindowClick = () => setShowModeMenu(false);
    window.addEventListener('click', handleWindowClick);
    return () => window.removeEventListener('click', handleWindowClick);
  }, [showModeMenu]);

  useEffect(() => {
    let loaded: ChatSession[];
    try { loaded = loadChatSessions(); } catch (error) { setError(normalizedError(error)); return; }
    const savedActiveId = loadActiveSessionId();
    if (loaded.length > 0) {
      setSessions(loaded);
      const found = savedActiveId && loaded.some(s => s.id === savedActiveId);
      if (found) {
        setActiveSessionId(savedActiveId);
      } else {
        setActiveSessionId(loaded[0].id);
        saveActiveSessionId(loaded[0].id);
      }
    } else {
      const initialSess = createNewSession();
      setSessions([initialSess]);
      setActiveSessionId(initialSess.id);
      saveActiveSessionId(initialSess.id);
      saveChatSessions([initialSess]);
    }
  }, []);

  useEffect(() => {
    if (!workspaceReady) return;
    if (activeSession) {
      if (activeSessionId !== activeSession.id) setActiveSessionId(activeSession.id);
      saveActiveSessionId(activeSession.id);
      rememberProjectChat(workspace?.root, activeSession.id);
    } else if (workspace) {
      const fresh = createNewSession(workspace.root, workspace.name, selectedModel, analysisMode);
      setSessions(previous => {
        if (sessionForFolder(previous, workspace.root)) return previous;
        const next = [fresh, ...previous];
        saveChatSessions(next);
        return next;
      });
    }
  }, [workspaceReady, workspace, activeSession, activeSessionId, selectedModel, analysisMode]);

  useEffect(() => {
    let active = true;
    window.studio.init().then(data => {
      if (active) {
        workspaceRootRef.current = data.workspace?.root;
        setWorkspace(data.workspace);
        setCliIds(folderCliIds(data.workspace?.root));
        if (data.activity) setActivity(data.activity);
        if (data.projects) setProjectLibrary(data.projects);
        setConnection(data.connection);
        setWorkspaceReady(true);
        if (data.restoreWarning) {
          setError(data.restoreWarning);
          setSidebarView('projects');
        }
        if (data.workspace) {
          const folders = new Set<string>();
          data.workspace.files.forEach(f => {
            const first = f.path.split('/');
            if (first.length > 1) folders.add(first[0]);
          });
          setExpandedDirs(folders);
        } else if (!data.restoreWarning) {
          const hasSeen = localStorage.getItem('gps_seen_onboarding');
          if (!hasSeen) {
            setOnboardingOpen(true);
            localStorage.setItem('gps_seen_onboarding', 'true');
          }
        }
      }
    }).catch(err => setError(normalizedError(err)));

    const offJob = window.studio.onJob((job: Job) => {
      setSessions(prevSessions => {
        let matched = false;
        const nextSessions = prevSessions.map(session => {
          // Mã job của bridge đếm lại từ 1 mỗi lần mở app: chỉ cập nhật tin nhắn ĐANG chờ, không bao giờ đè câu trả lời cũ trong lịch sử.
          const owns = (m: Message) => m.jobId === job.id && isInFlightStatus(m.status);
          const hasJob = session.messages.some(owns);
          if (!hasJob) return session;

          matched = true;
          const updatedMessages = session.messages.map(m => {
            if (owns(m)) {
              const now = Date.now();
              return {
                ...m,
                // Thời gian Gemini trả lời: chữ đầu tiên và lúc xong (tính từ lúc gửi).
                firstTokenMs: m.firstTokenMs ?? (job.status === 'streaming' && m.timestamp ? now - m.timestamp : undefined),
                durationMs: job.status === 'final' && m.timestamp && m.durationMs === undefined ? now - m.timestamp : m.durationMs,
                status: job.status,
                // Tệp Gemini tạo ra (ảnh/video/nhạc/tài liệu): chỉ metadata, giữ lại cả khi job chưa chốt.
                files: job.files && job.files.length ? job.files : m.files,
                fileErrors: job.fileErrors || m.fileErrors,
                thoughts: job.thoughts && job.thoughts.length ? job.thoughts : m.thoughts,
                thinkingMs: job.thinkingMs || m.thinkingMs,
                suggestions: job.suggestions || m.suggestions,
                delivery: job.delivery || m.delivery,
                fileChars: job.fileChars || m.fileChars,
                text: (job.status === 'final' || job.status === 'streaming' || job.status === 'error')
                  ? (job.answer || (job.files && job.files.length ? '' : statusText(job.status)))
                  : job.status === 'cancelled'
                  ? (m.text && !m.text.startsWith('Đang ') ? m.text : 'Đã huỷ yêu cầu.')
                  : m.text
              };
            }
            return m;
          });

          return {
            ...session,
            messages: updatedMessages,
            updatedAt: Date.now()
          };
        });

        if (matched) {
          // Bản stream đến dày (~400ms/lần): chỉ ghi localStorage khi trạng thái chốt để không chặn giao diện.
          if (job.status !== 'streaming') saveChatSessions(nextSessions);
          return nextSessions;
        }
        return prevSessions;
      });
    });

    const offConn = window.studio.onConnection(setConnection);
    // Kết quả mở bộ chọn Drive/Photos… trong tab Gemini.
    const offUi = window.studio.onUi?.(ev => {
      if (!active) return;
      inform(ev.ok ? 'Đã mở bộ chọn trong tab Gemini — chọn tệp ở đó, tệp sẽ đi kèm câu hỏi kế tiếp.' : (ev.error || 'Không mở được bộ chọn tệp trong tab Gemini.'));
    });
    const interval = window.setInterval(() => {
      window.studio.connection().then(setConnection).catch(() => {});
      window.studio.model?.get().then(st => { if (active && st) setModelState(st); }).catch(() => {});
    }, 3000);
    return () => { active = false; offJob(); offConn(); offUi?.(); window.clearInterval(interval); };
  }, []);

  useEffect(() => {
    if (!highlightedLine || previewMode !== 'code' || !previewCodeRef.current) return;
    const lineEl = previewCodeRef.current.querySelector(`[data-line="${highlightedLine}"]`);
    if (lineEl) {
      lineEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedLine, activeFile, previewMode]);

  useEffect(() => {
    if (!workspace || !search.trim()) { setSearchResults([]); return; }
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      window.studio.search(search).then(items => { if (!cancelled) setSearchResults(items); }).catch(err => setError(normalizedError(err)));
    }, 220);
    return () => { cancelled = true; window.clearTimeout(timeout); };
  }, [search, workspace]);

  const files = useMemo(() => workspace?.files ?? [], [workspace]);

  const filteredFiles = useMemo(() => {
    if (fileFilter === 'all') return files;
    if (fileFilter === 'docs') return files.filter(f => /\.(md|txt|markdown)$/i.test(f.name));
    if (fileFilter === 'config') return files.filter(f => /\.(json|yaml|yml|toml|config\.[a-z]+)$/i.test(f.name) || f.name.startsWith('.'));
    return files.filter(f => !/\.(md|txt|markdown|json|yaml|yml|toml)$/i.test(f.name));
  }, [files, fileFilter]);

  const allDirs = useMemo(() => {
    // The index also knows about empty directories, before a first file exists.
    if (fileFilter === 'all' && workspace?.directories) return [...workspace.directories].sort();
    const dirs = new Set<string>();
    filteredFiles.forEach(f => f.path.split('/').slice(0, -1).forEach((_, i) => dirs.add(f.path.split('/').slice(0, i + 1).join('/'))));
    return [...dirs].sort();
  }, [filteredFiles, fileFilter, workspace?.directories]);

  useFolderFeedback(workspaceReady, projectLibrary, workspace?.root, allDirs, fileFilter);

  const displayFiles = useMemo(() => {
    if (search.trim()) {
      const names = new Set(searchResults.map(x => x.path));
      const q = search.trim().toLowerCase();
      return filteredFiles.filter(f => names.has(f.path) || f.path.toLowerCase().includes(q)).slice(0, 100);
    }
    return filteredFiles.filter(f => {
      const parts = f.path.split('/');
      return parts.slice(0, -1).every((_, i) => expandedDirs.has(parts.slice(0, i + 1).join('/')));
    });
  }, [filteredFiles, search, searchResults, expandedDirs]);

  const searchSnippetsByFile = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    if (!search.trim()) return map;
    for (const m of searchResults) {
      if (m.line > 0) {
        const list = map.get(m.path) || [];
        if (list.length < 3) list.push(m);
        map.set(m.path, list);
      }
    }
    return map;
  }, [search, searchResults]);

  const listRows = useMemo(() => {
    if (search.trim()) return displayFiles.map(f => ({ type: 'file' as const, path: f.path, file: f }));
    const rows: Array<{ type: 'folder' | 'file'; path: string; file?: ProjectFile }> = [];
    allDirs.forEach(path => {
      const parent = path.split('/').slice(0, -1);
      if (parent.every((_, i) => expandedDirs.has(parent.slice(0, i + 1).join('/')))) rows.push({ type: 'folder', path });
    });
    displayFiles.forEach(f => rows.push({ type: 'file', path: f.path, file: f }));
    return rows.sort((a, b) => {
      const aParts = a.path.split('/'); const bParts = b.path.split('/');
      const min = Math.min(aParts.length, bParts.length);
      for (let i = 0; i < min; i++) {
        if (aParts[i] !== bParts[i]) {
          // Thư mục mở kèm (`tên:`) đứng sau cây của thư mục chính.
          if (i === 0 && aParts[0].endsWith(':') !== bParts[0].endsWith(':')) return aParts[0].endsWith(':') ? 1 : -1;
          return aParts[i].localeCompare(bParts[i]);
        }
      }
      return aParts.length - bParts.length;
    });
  }, [search, displayFiles, allDirs, expandedDirs]);

  const projectStats = `${files.length} file${files.length !== 1 ? 's' : ''}`;
  const extraFolders = workspace?.folders ?? NO_FOLDERS;

  const hasUnsavedChanges = useMemo(
    () => (activeFile ? editorContent !== fileContent : false),
    [activeFile, editorContent, fileContent]
  );

  const confirmDiscardUnsaved = useCallback(async () => {
    if (!hasUnsavedChanges) return true;
    return confirm('Bỏ thay đổi', t('Các thay đổi chưa lưu trong “{file}” sẽ bị mất.', { file: activeFile }), true);
  }, [confirm, hasUnsavedChanges, activeFile]);

  const adoptWorkspace = useCallback((next: WorkspaceInfo | null) => {
    const changed = !sameProjectFolder(workspaceRootRef.current, next?.root);
    workspaceRootRef.current = next?.root;
    setWorkspace(next);
    setWorkspaceReady(true);
    setError('');
    if (!changed) return;
    setActiveFile('');
    setFileContent('');
    setEditorContent('');
    setHighlightedLine(null);
    setSearch('');
    setSearchResults([]);
    setPrepared(null);
    setQuestion('');
    setMention(null);
    setEditingFromId(null);
    setHeaderTitleDraft('');
    setIsEditingHeaderTitle(false);
    setManualOpen(false);
    setManualReply('');
    revokeAll(composerFilesRef.current);
    setComposerFiles([]);
    setGeminiTool('');
    const view = folderViews.current.get(projectFolderKey(next?.root));
    setChatCarryId(null);
    setCliHandoff(null);
    setCliKindRequest(null);
    setSessionMenu(null);
    setAgentSessions([]);
    setActiveAgentId(view?.agentId ?? 'main');
    cliLive.current = {};
    setCliStates({});
    setCliIds(folderCliIds(next?.root));
    setActiveCliId(view?.cliId ?? 'cli1');
    setAgentMode(view?.agent ?? false);
    if (view?.cli) setCliMode(true);
    setProjectDock(null);
    planAutoOpenedRef.current = '';
    setExpandedDirs(new Set(next?.files.flatMap(file => file.path.includes('/') ? [file.path.split('/')[0]] : []) ?? []));
  }, [setAgentMode, setCliMode]);

  const runProjectTransition = useCallback(async (action: () => Promise<boolean>, changing: boolean) => {
    if (projectTransition.current || busy || isSavingFile) {
      inform(t('Hãy chờ thao tác hiện tại hoàn tất.'));
      return false;
    }
    projectTransition.current = true;
    try {
      if (changing && !await confirmDiscardUnsaved()) return false;
      return await action();
    } finally { projectTransition.current = false; }
  }, [busy, isSavingFile, confirmDiscardUnsaved, inform]);

  const addProjectFolder = useCallback(async () => {
    const api = window.studio.projects;
    const id = projectLibrary.active?.projectId;
    if (!api || !id) return;
    try { setProjectLibrary(await api.addFolders(id)); } catch (error) { setError(normalizedError(error)); }
  }, [projectLibrary.active]);

  const chooseWorkspace = useCallback(async () => {
    try {
      await runProjectTransition(async () => {
        const result = await window.studio.chooseFolder();
        if (!result) return false;
        adoptWorkspace(result);
        if (window.studio.projects) setProjectLibrary(await window.studio.projects.list());
        setProjectManager(null);
        inform(t('Đã mở thư mục {name}', { name: result.name }));
        return true;
      }, true);
    } catch (error) { setError(normalizedError(error)); }
  }, [adoptWorkspace, runProjectTransition, inform]);

  const openFileAtLine = useCallback(async (p: string, line?: number, approved = false) => {
    if (!p) return;
    if (!approved && (projectTransition.current || (p !== activeFile && !await confirmDiscardUnsaved()))) return;
    const root = workspaceRootRef.current;
    try {
      const f = await window.studio.readFile(p);
      if (!sameProjectFolder(root, workspaceRootRef.current)) return;
      setActiveFile(p);
      setFileContent(f.content);
      setEditorContent(f.content);
      setHighlightedLine(line && line > 0 ? line : null);
      openInspectorTab('preview');
      setPreviewMode(line && line > 0 ? 'code' : (/\.(md|markdown)$/i.test(p) ? 'preview' : 'code'));
    } catch (err) {
      setError(normalizedError(err));
    }
  }, [activeFile, confirmDiscardUnsaved, openInspectorTab]);

  const openRegisteredProject = useCallback(async (id: string, root?: string, fresh = false, file?: Pick<SearchMatch, 'path' | 'line'>, chatId?: string, work?: ProjectHistoryRow) => {
    const api = window.studio.projects;
    const project = projectLibrary.projects.find(item => item.id === id);
    if (!api || !project) throw new Error(t('Dự án không còn trong danh sách.'));
    // Kết quả tìm kiếm nằm trong thư mục đang mở kèm: mở ngay, không chuyển thư mục.
    const attached = file && projectLibrary.active?.projectId === id ? extraFolders.find(folder => sameProjectFolder(folder.root, root)) : undefined;
    if (file && attached) {
      await openFileAtLine(`${attached.alias}:/${file.path}`, file.line);
      setProjectManager(null);
      return true;
    }
    const changing = !sameProjectFolder(root ?? project.folders[0], workspaceRootRef.current);
    if (file && !changing && file.path !== activeFile && !await confirmDiscardUnsaved()) return false;
    return runProjectTransition(async () => {
      const result = await api.open(id, root);
      setProjectLibrary(result.projects);
      adoptWorkspace(result.workspace);
      if (work && api.openHistory) {
        const opened = await api.openHistory(id, result.workspace.root, work.id);
        if (opened.transcript !== undefined) setHistoryPreview({ title: work.title, text: opened.transcript });
        else if (opened.slot && work.kind === 'agent') {
          setAgentSessions(await window.studio.sessions.list());
          setActiveAgentId(opened.slot);
          setAgentMode(true);
        } else if (opened.slot) {
          const sid = opened.slot;
          setCliIds(prev => prev.includes(sid) ? prev : [...prev, sid]);
          setActiveCliId(sid);
          const state = await window.studio.cli.state(sid);
          setCliStates(prev => ({ ...prev, [sid]: state }));
          setCliMode(true);
        }
      } else if (fresh) {
        await window.studio.resetChat();
        const session = createNewSession(result.workspace.root, result.workspace.name, selectedModel, analysisMode);
        setSessions(prev => {
          const next = [session, ...prev];
          saveChatSessions(next);
          return next;
        });
        setActiveSessionId(session.id);
        setAgentMode(false);
        setPrepared(null);
      } else if (chatId) {
        setActiveSessionId(chatId);
        setAgentMode(false);
        setPrepared(null);
      }
      setProjectManager(null);
      if (file) await openFileAtLine(file.path, file.line, true);
      return true;
    }, changing);
  }, [projectLibrary.projects, projectLibrary.active, extraFolders, activeFile, confirmDiscardUnsaved, runProjectTransition, adoptWorkspace, selectedModel, analysisMode, setAgentMode, setCliMode, openFileAtLine]);

  const removeProject = useCallback(async (id: string) => {
    const project = projectLibrary.projects.find(item => item.id === id);
    const api = window.studio.projects;
    if (!api || !project) return false;
    if (!await confirm('Gỡ dự án', t('Gỡ {name} khỏi danh sách dự án? File và chat vẫn được lưu.', { name: project.name }))) return false;
    const active = projectLibrary.active?.projectId === id;
    return runProjectTransition(async () => {
      setProjectLibrary(await api.remove(id));
      if (active) adoptWorkspace(null);
      return true;
    }, active);
  }, [confirm, projectLibrary, adoptWorkspace, runProjectTransition]);

  const openProjectDock = useCallback((tab: 'rules' | 'terminal' | 'changes') => {
    setProjectManager(null);
    setProjectDock(current => ({ tab, revision: (current?.revision ?? 0) + 1 }));
    openInspectorTab('agent');
  }, [openInspectorTab]);

  const selectFile = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const p = event.currentTarget.dataset.path;
    if (p) void openFileAtLine(p);
  }, [openFileAtLine]);

  const toggleDir = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const dir = event.currentTarget.dataset.path;
    if (!dir) return;
    if (event.currentTarget.getAttribute('aria-expanded') === 'false') folderFeedback('open',event.currentTarget);
    setExpandedDirs(prev => {
      const next = new Set(prev);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
  }, []);

  const toggleAllDirs = useCallback(() => {
    setExpandedDirs(prev => (prev.size >= allDirs.length ? new Set() : new Set(allDirs)));
  }, [allDirs]);

  const getPromptWithMode = useCallback((rawQuestion: string, mode: ModeOption, model: ModelOption, isWebSynced: boolean) => {
    // Khi đã đồng bộ model thật trên Gemini Web thì không cần chèn ghi chú giả lập vào prompt
    const modelNote = isWebSynced
      ? ''
      : model === 'gemini-thinking'
      ? '\n[Yêu cầu suy luận: Phân tích kỹ từng bước, tự kiểm tra các trường hợp biên (edge cases) trước khi đưa ra kết luận cuối cùng.]'
      : model === 'gemini-flash'
      ? '\n[Yêu cầu trình bày: Đi thẳng vào trọng tâm, súc tích, ngắn gọn, ưu tiên ví dụ code thực tế.]'
      : '';

    switch (mode) {
      case 'vibe-code':
        return `[Chế độ: Vibe Coding - Đề xuất mã nguồn hoàn chỉnh cho file dự án]
Bạn là Kỹ sư Phần mềm cao cấp. Nhiệm vụ của bạn là viết hoặc cập nhật mã nguồn hoàn chỉnh theo yêu cầu:
1. Xuất code hoàn chỉnh, chạy được ngay, không viết tắt hay bỏ lửng bằng "...".
2. BẮT BUỘC ghi rõ đường dẫn file tương đối ở dòng đầu tiên của mỗi code block theo định dạng chuẩn:
   // FILE: duong_dan/file.ext
   (hoặc # FILE: duong_dan/file.ext đối với python/sh/yaml)
3. Giải thích ngắn gọn những thay đổi chính để người dùng dễ xem diff và duyệt trong Amee.${modelNote}\n\n${rawQuestion}`;
      case 'bug-audit':
        return `[Chế độ: Rà soát Bug & Bảo mật] Đóng vai Chuyên gia An ninh & Rà soát Lỗi cấp cao. Hãy kiểm tra kỹ lưỡng các lỗi logic tiềm ẩn, lỗ hổng bảo mật, rò rỉ tài nguyên và các điểm nghẽn hiệu năng kèm vị trí file/hàm cụ thể:${modelNote}\n\n${rawQuestion}`;
      case 'refactor':
        return `[Chế độ: Tối ưu & Tái cấu trúc] Đóng vai Kỹ sư Kiến trúc Mã nguồn cấp cao. Hãy phân tích và đề xuất phương án refactor, làm sạch code, tách module và tối ưu hiệu năng:${modelNote}\n\n${rawQuestion}`;
      case 'docs':
        return `[Chế độ: Soạn thảo Tài liệu] Đóng vai Technical Writer chuyên nghiệp. Hãy soạn thảo hướng dẫn sử dụng và giải thích kỹ thuật chi tiết, rõ ràng từng bước:${modelNote}\n\n${rawQuestion}`;
      default:
        return modelNote ? `${rawQuestion}\n${modelNote}` : rawQuestion;
    }
  }, []);

  const handleFileWritten = useCallback(async (filePath: string) => {
    const root = workspaceRootRef.current;
    inform(`Đã cập nhật ${filePath}`);
    if (activeFile === filePath) {
      try {
        const res = await window.studio.readFile(filePath);
        if (!sameProjectFolder(root, workspaceRootRef.current)) return;
        setFileContent(res.content);
        setEditorContent(res.content);
      } catch {}
    }
    try {
      const updated = await window.studio.init();
      if (updated.workspace && sameProjectFolder(root, updated.workspace.root) && sameProjectFolder(root, workspaceRootRef.current)) setWorkspace(updated.workspace);
    } catch {}
  }, [activeFile, inform]);

  const handleProposeWriteFromChat = useCallback(async (filePath: string, content: string) => {
    await window.studio.proposeWrite(filePath, content);
    openInspectorTab('agent');
    inform(`Đã tạo đề xuất ghi ${filePath} — kiểm tra Diff và bấm Duyệt ở tab Agent!`);
  }, [inform, openInspectorTab]);

  useEffect(() => {
    if (!window.studio?.onFileWritten) return;
    const unsub = window.studio.onFileWritten(({ path: writtenPath }) => {
      void handleFileWritten(writtenPath);
    });
    return unsub;
  }, [handleFileWritten]);

  const handleSaveActiveFile = useCallback(async () => {
    if (!activeFile || !window.studio?.writeFile || isSavingFile) return;
    try {
      setIsSavingFile(true);
      await window.studio.writeFile(activeFile, editorContent);
      setFileContent(editorContent);
      inform(`Đã lưu ${activeFile} (có lưu checkpoint hoàn tác ở tab Agent)`);
      try {
        const updated = await window.studio.init();
        if (updated.workspace) setWorkspace(updated.workspace);
      } catch {}
    } catch (err: unknown) {
      setError('Lỗi khi lưu file: ' + normalizedError(err));
    } finally {
      setIsSavingFile(false);
    }
  }, [activeFile, editorContent, isSavingFile, inform]);

  const handleEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (combosFor('save', shortcuts).some(combo => matchCombo(e.nativeEvent, combo))) {
      e.preventDefault();
      void handleSaveActiveFile();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const val = target.value;
      const newVal = val.substring(0, start) + '  ' + val.substring(end);
      setEditorContent(newVal);
      setTimeout(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      }, 0);
    }
  };

  const handleEditorScroll = useCallback((e: UIEvent<HTMLTextAreaElement>) => {
    if (editorGutterRef.current) {
      editorGutterRef.current.scrollTop = e.currentTarget.scrollTop;
    }
  }, []);

  const buildPriorChatContext = useCallback((source?: Message[]) => {
    return (source || messages)
      .filter(m => !isInFlightStatus(m.status) && m.status !== 'error' && m.status !== 'cancelled' && m.text.trim())
      .slice(-6)
      .map(m => ({ role: m.role, text: m.text }));
  }, [messages]);

  /* ---------- tệp đính kèm ở khung nhập ---------- */
  const addComposerFiles = useCallback(async (list: File[]) => {
    if (!list.length) return;
    const { added, errors } = await readFiles(list, composerFilesRef.current);
    if (added.length) setComposerFiles(prev => [...prev, ...added]);
    if (errors.length) setError(errors.join(' '));
  }, []);
  const removeComposerFile = useCallback((id: string) => {
    setComposerFiles(prev => { revokeAll(prev.filter(f => f.id === id)); return prev.filter(f => f.id !== id); });
  }, []);
  const clearComposerFiles = useCallback(() => {
    setComposerFiles(prev => { revokeAll(prev); return []; });
  }, []);
  useEffect(() => () => revokeAll(composerFilesRef.current), []);
  const onComposerPaste = useCallback((e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const list = filesFromClipboard(e);
    if (list.length) { e.preventDefault(); void addComposerFiles(list); }
  }, [addComposerFiles]);
  const composerDropProps = {
    onDragEnter: (e: React.DragEvent<HTMLDivElement>) => { if (dragHasFiles(e) && workspace && !busy) { e.preventDefault(); setComposerDrag(true); } },
    onDragOver: (e: React.DragEvent<HTMLDivElement>) => { if (dragHasFiles(e) && workspace && !busy) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } },
    onDragLeave: (e: React.DragEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setComposerDrag(false); },
    onDrop: (e: React.DragEvent<HTMLDivElement>) => {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      setComposerDrag(false);
      if (workspace && !busy) void addComposerFiles(Array.from(e.dataTransfer.files || []));
    }
  };

  // opts.queued: mục lấy ra từ hàng đợi Chat (không đụng tới chữ đang gõ). Trả về true khi đã gửi.
  const sendMessage = useCallback(async (customPrompt?: string, opts?: { replaceFromId?: string | null; mode?: SendMode; queued?: ChatQueueItem; background?: ChatSession }): Promise<boolean> => {
    const mode = opts?.mode ?? sendMode;
    const queued = opts?.queued;
    const background = opts?.background;
    const chatTarget = background ?? activeSession;
    if (!background && (projectTransition.current || !sameProjectFolder(workspace?.root, workspaceRootRef.current))) return false;
    // Tệp đính kèm chỉ đi cùng tin nhắn gõ tay (không áp dụng cho Tạo lại / câu hỏi mẫu).
    const files = customPrompt ? [] : composerFilesRef.current;
    const rawText = (customPrompt || question).trim() || (files.length ? 'Hãy xem các tệp đính kèm.' : '');
    if (!rawText || !workspace || busy) return false;
    // Sửa & gửi lại / Tạo lại: thay các tin nhắn kể từ replaceFromId bằng cặp hỏi-đáp mới.
    const replaceFromId = opts?.replaceFromId !== undefined ? opts.replaceFromId : (!customPrompt ? editingFromId : null);
    const cutIndex = replaceFromId ? messages.findIndex(m => m.id === replaceFromId) : -1;
    const baseMessages = background?.messages ?? (cutIndex >= 0 ? messages.slice(0, cutIndex) : messages);
    const keepBefore = (prev: Message[]) => {
      if (!replaceFromId) return prev;
      const i = prev.findIndex(m => m.id === replaceFromId);
      return i >= 0 ? prev.slice(0, i) : prev;
    };
    if (agentMode && !customPrompt) {
      setBusy(true);
      setError('');
      try {
        const ag = window.studio.agentFor(activeAgentId);
        const st = await ag.state();
        const busyAgent = !(!st.id || st.status === 'idle' || st.status === 'waiting_user' || st.status === 'done' || st.status === 'cancelled' || st.status === 'error');
        const steer = busyAgent && mode === 'now' && !!ag.sendNow;
        if (busyAgent && !steer) {
          if (files.length) throw new Error(t('Hàng đợi chỉ nhận chữ. Chọn Gửi ngay để gửi kèm tệp.'));
          if (!ag.queue) throw new Error(`Agent đang bận (${st.status}). Hãy duyệt thao tác đang chờ hoặc bấm Dừng trước.`);
          await ag.queue(rawText);
          setQuestion('');
          setMention(null);
          inform(t('Đã xếp vào hàng đợi, tự chạy khi việc hiện tại xong.'));
          return true;
        }
        // Đưa tệp vào hàng đính kèm của phiên Agent; lỗi giữa chừng thì gỡ những tệp đã thêm.
        const addedIds: string[] = [];
        try {
          for (const f of files) addedIds.push((await ag.attach(f.name, f.base64)).id);
        } catch (e) {
          for (const id of addedIds) await ag.detach(id).catch(() => undefined);
          throw e;
        }
        const agentOpts = carryHistory ? { chatHistory: carryHistory } : undefined;
        if (steer) {
          const next = await ag.sendNow!(rawText, agentOpts).catch(async e => {
            for (const id of addedIds) await ag.detach(id).catch(() => undefined);
            throw e;
          });
          if (next.status === 'waiting_approval') inform(t('Tin nhắn sẽ được gửi ngay sau khi bạn duyệt hoặc từ chối thao tác đang chờ.'));
        } else if (!st.id || st.status === 'idle') await ag.start(rawText, agentOpts);
        else if (st.status === 'waiting_user' || st.status === 'done' || st.status === 'cancelled' || st.status === 'error') await ag.reply(rawText, agentOpts);
        else throw new Error(`Agent đang bận (${st.status}). Hãy duyệt thao tác đang chờ hoặc bấm Dừng trước.`);
        if (agentOpts) setChatCarryId(null);
        setQuestion('');
        setMention(null);
        if (files.length) clearComposerFiles();
        return true;
      } catch (err) {
        setError(normalizedError(err));
        return false;
      } finally {
        setBusy(false);
      }
    }

    // Gemini đang trả lời: xếp hàng, hoặc ngắt câu đó rồi gửi ngay.
    const inFlight = !background && connection.connected ? inFlightChatMsg : null;
    if (inFlight?.jobId && activeSession && mode === 'queue' && !customPrompt && !replaceFromId) {
      if (files.length) { setError(t('Hàng đợi chỉ nhận chữ. Chọn Gửi ngay để gửi kèm tệp.')); return false; }
      if (chatQueue.length >= MAX_CHAT_QUEUE) { setError(t('Hàng đợi tối đa {n} tin nhắn.', { n: MAX_CHAT_QUEUE })); return false; }
      const item: ChatQueueItem = { id: `cq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, text: rawText, tool: geminiTool, analysisMode, afterJobId: inFlight.jobId };
      editChatQueue(activeSession.id, list => [...list, item]);
      setQuestion('');
      setMention(null);
      return true;
    }

    const isWebSynced = connection.connected;
    // Tạo ảnh/video/nhạc: gửi đúng câu mô tả của người dùng (không kèm chỉ dẫn phân tích/mã nguồn).
    const tool = connection.connected ? (queued ? queued.tool as GeminiTool | '' : geminiTool) : '';
    const mediaTool = !!tool && MEDIA_TOOLS.has(tool);
    const cutAt = inFlight ? baseMessages.findIndex(m => m.id === inFlight.id) : -1;
    const cutQuestion = cutAt > 0 ? baseMessages.slice(0, cutAt).reverse().find(m => m.role === 'user') : undefined;
    const interrupted = cutQuestion && !(cutQuestion.tool && MEDIA_TOOLS.has(cutQuestion.tool as GeminiTool)) ? cutQuestion.text : '';
    const text = mediaTool ? rawText : getPromptWithMode(withInterrupted(rawText, interrupted), queued ? (queued.analysisMode as ModeOption) || 'general' : analysisMode, selectedModel, isWebSynced);
    // Mục tự gửi từ hàng đợi không khoá khung nhập (người dùng có thể đang gõ).
    if (!queued) setBusy(true);
    setError('');
    const uid = `u-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      const priorMessages = buildPriorChatContext(baseMessages);
      const isFollowUp = priorMessages.length > 0;
      if (!connection.connected && files.some(f => f.kind === 'image')) throw new Error('Ảnh chỉ gửi được khi extension đã kết nối với Gemini Web. Bỏ ảnh để chép prompt thủ công (tệp văn bản vẫn được chép kèm).');
      const file = background ? '' : activeFile;
      const sendOpts = { workspaceRoot: chatTarget?.workspaceRoot ?? workspace.root, sessionId: chatTarget?.id, priorMessages, attachments: files.length ? toPayload(files) : undefined, tool, ...(personalIntel === undefined ? {} : { personal: personalIntel }) };
      const context = await window.studio.prepare(text, file, isFollowUp, sendOpts);
      if (!background && workspaceRootRef.current === workspace.root) setPrepared(context);
      const userMessage: Message = { id: uid, role: 'user', text: rawText, timestamp: Date.now(), ...(tool ? { tool } : {}), ...(files.length ? { attachments: files.map(f => ({ name: f.name, kind: f.kind, size: f.size })) } : {}) };

      if (connection.connected) {
        if (inFlight?.jobId) await window.studio.cancelJob(inFlight.jobId);
        const job = await window.studio.send(text, file, isFollowUp, sendOpts);
        // Không để cả giao diện sập (màn hình "Không thể hiển thị ứng dụng") nếu bridge trả về rỗng.
        if (!job || !job.id) throw new Error('Không tạo được yêu cầu gửi sang Gemini Web. Thử lại hoặc dùng chế độ copy/paste thủ công.');
        updateActiveSessionMessages(prev => [
          ...keepBefore(prev),
          userMessage,
          {
            id: `a-${job.id}`,
            role: 'assistant',
            jobId: job.id,
            status: 'queued',
            text: isFollowUp ? 'Đang gửi câu hỏi sang Gemini Web…' : 'Đang chuyển ngữ cảnh dự án sang Gemini Web…',
            included: job.included,
            preparedPrompt: context.prompt,
            timestamp: Date.now()
          }
        ], chatTarget);
        // Các mục còn lại trong hàng đợi chờ câu vừa gửi.
        if (chatTarget) editChatQueue(chatTarget.id, list => list.map(q => ({ ...q, afterJobId: job.id })));
      } else {
        await window.studio.copy(context.prompt);
        updateActiveSessionMessages(prev => [
          ...keepBefore(prev),
          userMessage,
          {
            id: `a-${uid}`,
            role: 'assistant',
            status: 'manual',
            text: `Extension chưa kết nối. Amee đã **tự động sao chép prompt kèm ngữ cảnh** của ${context.included.length} file vào bộ nhớ tạm!\n\n👉 Bạn chỉ cần:\n1. Mở tab **gemini.google.com**\n2. Bấm **Ctrl+V** để dán và hỏi\n3. Copy câu trả lời từ Gemini rồi bấm **"Dán câu trả lời thủ công"** ở bên dưới.`,
            included: context.included,
            preparedPrompt: context.prompt,
            timestamp: Date.now()
          }
        ]);
        inform('Đã copy prompt kèm code dự án vào clipboard!');
      }
      if (!customPrompt) setQuestion('');
      if (files.length) clearComposerFiles();
      if (!queued) { setEditingFromId(null); setMention(null); }
      return true;
    } catch (err) {
      setError(normalizedError(err));
      return false;
    } finally {
      if (!queued) setBusy(false);
    }
  }, [sendMode, inFlightChatMsg, chatQueue.length, editChatQueue, question, workspace, busy, activeFile, analysisMode, selectedModel, agentMode, getPromptWithMode, connection.connected, updateActiveSessionMessages, inform, buildPriorChatContext, geminiTool, personalIntel, activeSession?.id, openInspectorTab, messages, editingFromId, activeAgentId, clearComposerFiles, carryHistory]);

  // Gửi một mục trong hàng đợi Chat: lấy ra trước để không gửi hai lần; lỗi thì trả về đầu hàng, chờ người dùng bấm.
  const sendingQueuedRef = useRef(new Set<string>());
  const sendChatQueued = useCallback(async (item: ChatQueueItem, background?: ChatSession) => {
    const sessionId = (background ?? activeSession)?.id;
    if (!sessionId || sendingQueuedRef.current.has(sessionId)) return;
    sendingQueuedRef.current.add(sessionId);
    editChatQueue(sessionId, list => list.filter(q => q.id !== item.id));
    const sent = await sendMessage(item.text, { replaceFromId: null, mode: 'now', queued: item, background });
    sendingQueuedRef.current.delete(sessionId);
    if (!sent) editChatQueue(sessionId, list => [{ ...item, afterJobId: '' }, ...list]);
  }, [activeSession, editChatQueue, sendMessage]);
  useEffect(() => {
    if (busy || !workspace || !connection.connected || projectTransition.current) return;
    for (const session of sessions) {
      const queue = chatQueues[session.id];
      if (!queue?.length || session.archived || !session.workspaceRoot) continue;
      const background = !sameProjectFolder(workspace.root, session.workspaceRoot);
      if (!background && session.id !== activeSession?.id) continue;
      const running = session.messages.some(m => m.jobId && isInFlightStatus(m.status));
      const item = nextChatItem(queue, session.messages, running);
      if (item) void sendChatQueued(item, background ? session : undefined);
    }
  }, [busy, workspace, connection.connected, sessions, activeSession, chatQueues, sendChatQueued]);

  const handleCancelChatJob = useCallback(async (jobId?: string) => {
    const id = jobId || inFlightChatMsg?.jobId;
    if (!id) return;
    try {
      await window.studio.cancelJob(id);
      updateActiveSessionMessages(prev => prev.map(m => m.jobId === id ? { ...m, status: 'cancelled', text: 'Đã huỷ yêu cầu.' } : m));
      inform('Đã huỷ câu hỏi đang chờ.');
    } catch (err) {
      setError(normalizedError(err));
    }
  }, [inFlightChatMsg?.jobId, updateActiveSessionMessages, inform]);

  // ---- @file: gợi ý file khi gõ '@' trong khung nhập ----
  const filePaths = useMemo(() => mentionChoices(files.map(f => f.path)), [files]);
  const mentionResults = useMemo(
    () => (mention ? rankMentionFiles(filePaths, mention.query, 8) : []),
    [mention, filePaths]
  );
  const pinnedMentions = useMemo(() => extractMentions(question, filePaths), [question, filePaths]);

  const [folderPreview, setFolderPreview] = useState<FolderStats | null>(null);
  const hasFolderPin = pinnedMentions.some(p => p.endsWith('/'));
  const sendsSource = agentMode || !geminiTool || !MEDIA_TOOLS.has(geminiTool) || !connection.connected;
  useEffect(() => {
    setFolderPreview(null);
    if (!hasFolderPin || !sendsSource || !workspace || !window.studio.folderPreview) return;
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        const base = editingFromId ? messages.slice(0, messages.findIndex(m => m.id === editingFromId)) : messages;
        const text = agentMode ? question : getPromptWithMode(question, analysisMode, selectedModel, connection.connected);
        const stats = await window.studio.folderPreview!(text, activeFile, buildPriorChatContext(base).length > 0, activeSession?.id, agentMode ? activeAgentId : undefined);
        if (current) setFolderPreview(stats);
      } catch { /* A project or Agent slot may have just closed. */ }
    }, 350);
    return () => { current = false; window.clearTimeout(timer); };
  }, [question, hasFolderPin, sendsSource, workspace, agentMode, activeAgentId, activeSession?.id, activeFile, messages, editingFromId, analysisMode, selectedModel, connection.connected, buildPriorChatContext, getPromptWithMode]);

  const refreshMention = useCallback((text: string, caret: number) => {
    const m = findMentionAt(text, caret);
    setMention(prev => (m && (!prev || prev.start !== m.start || prev.query !== m.query) ? m : m ? prev : null));
    if (!m) setMentionIndex(0);
  }, []);

  const pickMention = useCallback((path: string) => {
    const el = textAreaRef.current;
    if (!mention || !el) return;
    const caret = el.selectionStart ?? question.length;
    const next = applyMention(question, mention, caret, path);
    setQuestion(next.text);
    setMention(null);
    setMentionIndex(0);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(next.caret, next.caret); });
  }, [mention, question]);

  const unpinMention = useCallback((path: string) => {
    setQuestion(prev => removeMention(prev, path));
  }, []);

  // File có thể liên quan tới câu đang gõ (BM25 cục bộ); bấm để ghim bằng @đường/dẫn.
  const [relatedFiles, setRelatedFiles] = useState<string[]>([]);
  useEffect(() => {
    const api = window.studio.assistant;
    const text = question.trim();
    if (!api || !workspace || mention || text.length < 12 || editingFromId) { setRelatedFiles([]); return; }
    let alive = true;
    const timer = window.setTimeout(() => {
      api.related(text, pinnedMentions).then(list => { if (alive) setRelatedFiles(Array.isArray(list) ? list.slice(0, 3) : []); }).catch(() => { if (alive) setRelatedFiles([]); });
    }, 650);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [question, workspace, mention, editingFromId, pinnedMentions]);
  const pinRelated = useCallback((path: string) => {
    setQuestion(prev => `${prev.replace(/\s+$/, '')} @${path} `);
    setRelatedFiles(list => list.filter(p => p !== path));
    requestAnimationFrame(() => { const el = textAreaRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  }, []);

  const handleComposerKey = useCallback((event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && mentionResults.length > 0) {
      if (event.key === 'ArrowDown') { event.preventDefault(); setMentionIndex(i => (i + 1) % mentionResults.length); return; }
      if (event.key === 'ArrowUp') { event.preventDefault(); setMentionIndex(i => (i - 1 + mentionResults.length) % mentionResults.length); return; }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        pickMention(mentionResults[Math.min(mentionIndex, mentionResults.length - 1)]);
        return;
      }
    }
    if (event.key === 'Escape') {
      if (mention) { event.preventDefault(); setMention(null); return; }
      if (editingFromId) { event.preventDefault(); setEditingFromId(null); setQuestion(''); return; }
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void sendMessage(undefined, { mode: modeForKey(sendMode, event) });
    }
  }, [sendMessage, sendMode, mention, mentionResults, mentionIndex, pickMention, editingFromId]);

  // ---- Tạo lại câu trả lời / Sửa & gửi lại câu hỏi ----
  const regenerateFrom = useCallback((assistantId: string) => {
    const idx = messages.findIndex(m => m.id === assistantId);
    if (idx <= 0) return;
    let u = idx - 1;
    while (u >= 0 && messages[u].role !== 'user') u--;
    if (u < 0) return;
    void sendMessage(messages[u].text, { replaceFromId: messages[u].id });
  }, [messages, sendMessage]);

  const startEditMessage = useCallback((msg: Message) => {
    setAgentMode(false);
    setEditingFromId(msg.id);
    setQuestion(msg.text);
    requestAnimationFrame(() => {
      const el = textAreaRef.current;
      if (el) { el.focus(); el.setSelectionRange(msg.text.length, msg.text.length); }
    });
  }, []);

  const copyPrepared = useCallback(async (promptText?: string) => {
    const p = promptText || prepared?.prompt;
    if (!p) {
      inform('Hãy nhập câu hỏi để tạo context trước');
      return;
    }
    await window.studio.copy(p);
    inform('Đã copy prompt kèm code dự án vào bộ nhớ tạm');
  }, [prepared, inform]);

  const prepareDraft = useCallback(async () => {
    const raw = question.trim();
    if (!raw || !workspace || busy) return;
    try {
      setBusy(true);
      const text = getPromptWithMode(raw, analysisMode, selectedModel, connection.connected);
      const priorMessages = buildPriorChatContext();
      const isFollowUp = priorMessages.length > 0;
      const result = await window.studio.prepare(text, activeFile, isFollowUp, { sessionId: activeSession?.id, priorMessages });
      setPrepared(result);
      await window.studio.copy(result.prompt);
      inform(isFollowUp
        ? 'Đã tạo và sao chép câu hỏi tiếp theo vào clipboard!'
        : `Đã tạo và sao chép context từ ${result.included.length} file vào clipboard!`);
    } catch (err) {
      setError(normalizedError(err));
    } finally {
      setBusy(false);
    }
  }, [question, workspace, busy, activeFile, analysisMode, selectedModel, connection.connected, getPromptWithMode, inform, buildPriorChatContext, activeSession?.id]);

  const copyPairInfo = useCallback(async () => {
    try {
      await window.studio.copy(await window.studio.pairInfo());
      inform('Đã copy mã kết nối (Pairing JSON)! Hãy dán vào extension.');
    } catch (err) {
      setError(normalizedError(err));
    }
  }, [inform]);

  const copyFile = useCallback(async () => {
    await window.studio.copy(fileContent);
    inform('Đã copy nội dung file');
  }, [fileContent, inform]);

  const showExtension = useCallback(async () => {
    try {
      const folder = await window.studio.showExtension();
      inform(`Thư mục extension: ${folder}`);
    } catch (err) {
      setError(normalizedError(err));
    }
  }, [inform]);

  const importManual = useCallback(async () => {
    if (!manualReply.trim()) return;
    const last = [...messages].reverse().find(m => m.role === 'assistant' && m.status !== 'final');
    if (!last) {
      inform('Không có lượt câu hỏi nào đang chờ phản hồi');
      return;
    }
    try {
      if (last.jobId) await window.studio.importReply(last.jobId, manualReply);
      updateActiveSessionMessages(prev => prev.map(m => m.id === last.id ? { ...m, status: 'final', text: manualReply.trim() } : m));
      setManualReply('');
      setManualOpen(false);
      inform('Đã lưu và hiển thị câu trả lời từ Gemini!');
    } catch (err) {
      setError(normalizedError(err));
    }
  }, [manualReply, messages, updateActiveSessionMessages, inform]);

  const handleNewChat = useCallback(() => {
    if (projectTransition.current) return;
    setAgentMode(false);
    if (activeSession && activeSession.messages.length === 0) {
      inform('Đang ở trong cuộc trò chuyện mới');
      textAreaRef.current?.focus();
      return;
    }

    void window.studio.resetChat?.();
    const newSession = createNewSession(
      workspace?.root,
      workspace?.name,
      selectedModel,
      analysisMode
    );

    setSessions(prev => {
      const next = [newSession, ...prev];
      saveChatSessions(next);
      return next;
    });
    setActiveSessionId(newSession.id);
    saveActiveSessionId(newSession.id);
    setPrepared(null);
    inform('Đã tạo cuộc trò chuyện mới');
    setTimeout(() => textAreaRef.current?.focus(), 100);
  }, [setAgentMode, activeSession, workspace, selectedModel, analysisMode, inform]);

  const handleSelectSession = useCallback(async (id: string) => {
    const selected = sessions.find(s => s.id === id);
    if (!selected || selected.archived || projectTransition.current) return false;
    try {
      if (!sameProjectFolder(selected.workspaceRoot, workspaceRootRef.current)) {
        const project = projectLibrary.projects.find(item => projectContains(item, selected.workspaceRoot));
        if (!project || !selected.workspaceRoot) throw new Error(t('Hãy mở thư mục gốc của cuộc trò chuyện hoặc chuyển chat sang một dự án đã lưu.'));
        return await openRegisteredProject(project.id, selected.workspaceRoot, false, undefined, selected.id);
      }
      setActiveSessionId(id);
      saveActiveSessionId(id);
      setPrepared(null);
      setAgentMode(false);
      setProjectManager(null);
      inform(t('Đã mở {name}', { name: selected.title }));
      return true;
    } catch (error) {
      setError(normalizedError(error));
      return false;
    }
  }, [sessions, projectLibrary.projects, openRegisteredProject, setAgentMode, inform]);

  const handleRenameSession = useCallback((id: string, newTitle: string) => {
    if (!newTitle.trim()) return;
    setSessions(prev => {
      const next = prev.map(s => s.id === id ? { ...s, title: newTitle, updatedAt: Date.now() } : s);
      saveChatSessions(next);
      return next;
    });
  }, []);

  const changeChatFlags = useCallback((ids: string[], patch: { pinned?: boolean; archived?: boolean }) => {
    const selected = new Set(ids);
    if (patch.archived && sessions.some(chat => selected.has(chat.id) && chat.messages.some(message => message.jobId && isInFlightStatus(message.status)))) {
      setError(t('Hãy đợi các cuộc trò chuyện hoàn tất trước khi lưu trữ.'));
      return;
    }
    setSessions(prev => {
      const next = prev.map(chat => selected.has(chat.id) ? { ...chat, ...patch } : chat);
      saveChatSessions(next);
      return next;
    });
  }, [sessions]);

  const moveProjectChat = useCallback(async (id: string, project: LocalProject) => {
    const selected = sessions.find(chat => chat.id === id);
    if (!selected || selected.messages.some(message => message.jobId && isInFlightStatus(message.status))) {
      setError(t('Hãy đợi cuộc trò chuyện hoàn tất trước khi chuyển.'));
      return;
    }
    if (!await confirm('Chuyển cuộc trò chuyện', t('Chuyển chat này sang {name} và dùng ngữ cảnh dự án đó cho các lượt sau?', { name: project.name }))) return;
    setSessions(prev => {
      const next = prev.map(chat => chat.id === id ? {
        ...chat, workspaceRoot: project.folders[0], workspaceName: project.name,
        messages: chat.messages.map(message => ({ ...message, preparedPrompt: undefined, included: undefined }))
      } : chat);
      saveChatSessions(next);
      return next;
    });
    if (activeSessionId === id) void window.studio.resetChat();
  }, [confirm, sessions, activeSessionId]);

  const handleDeleteSession = useCallback((id: string) => {
    setSessions(prev => {
      const next = prev.filter(s => s.id !== id);
      saveChatSessions(next);

      if (activeSessionId === id) {
        void window.studio.resetChat?.();
        const fallback = sessionForFolder(next, workspace?.root);
        if (fallback) {
          setActiveSessionId(fallback.id);
          saveActiveSessionId(fallback.id);
        } else {
          const fresh = createNewSession(workspace?.root, workspace?.name, selectedModel, analysisMode);
          saveChatSessions([fresh, ...next]);
          setActiveSessionId(fresh.id);
          saveActiveSessionId(fresh.id);
          return [fresh, ...next];
        }
      }
      return next;
    });
  }, [activeSessionId, workspace, selectedModel, analysisMode]);

  const chatBusy = useCallback((chat: ChatSession) => chat.messages.some(message => message.jobId && isInFlightStatus(message.status)), []);
  const chatMoveTargets = useCallback((chat: ChatSession) => projectLibrary.projects
    .filter(project => project.folders.length > 0 && !projectContains(project, chat.workspaceRoot))
    .map(project => ({ id: project.id, name: project.name })), [projectLibrary.projects]);

  // "Khởi động lại để cập nhật": chỉ chạy khi người dùng bấm; còn phiên đang chạy thì hỏi trước.
  const installUpdate = useCallback(async () => {
    const busy = activity.roots.length > 0 || agentSessions.some(a => a.status === 'running' || a.status === 'waiting_approval')
      || Object.values(cliStates).some(c => c?.status === 'running')
      || sessions.some(chat => chat.messages.some(m => m.jobId && isInFlightStatus(m.status)));
    if (busy && !await confirm('Khởi động lại để cập nhật', t('Đang có phiên Agent/CLI hoặc câu hỏi Gemini chưa xong. Khởi động lại sẽ dừng chúng. Vẫn cập nhật?'))) return;
    window.studio.updates?.install()
      .then(r => { if (!r.ok && r.message) setError(r.message); })
      .catch(err => setError(normalizedError(err)));
  }, [confirm, activity, agentSessions, cliStates, sessions]);

  const closeAgentSession = useCallback(async (id: string, busy: boolean) => {
    if (busy && !await confirm('Đóng phiên', t('Phiên này đang làm việc. Đóng phiên sẽ dừng agent. Tiếp tục?'), true)) return;
    window.studio.sessions.close(id).then(setAgentSessions).catch(err => setError(normalizedError(err)));
  }, [confirm]);

  const handleSessionMenuAction = useCallback(async (action: SessionMenuAction) => {
    const menu = sessionMenu;
    setSessionMenu(null);
    if (!menu) return;
    if (menu.kind === 'chat') {
      const chat = sessions.find(item => item.id === menu.id);
      if (!chat) return;
      if (action === 'pin') {
        changeChatFlags([chat.id], { pinned: !chat.pinned });
        inform(chat.pinned ? t('Đã bỏ ghim') : t('Đã ghim lên đầu danh sách'));
      } else if (action === 'rename') {
        setRenamingChat({ id: chat.id, draft: chat.title });
      } else if (action === 'fork') {
        if (chatBusy(chat)) return;
        const now = Date.now();
        const copy = forkChatSession(chat, `sess_${now}_${Math.random().toString(36).slice(2, 7)}`, now, t(' (bản sao)'));
        setSessions(prev => { const next = [copy, ...prev]; saveChatSessions(next); return next; });
        pendingSelectRef.current = copy.id;   // mở sau khi danh sách đã có bản sao (kể cả chat của dự án khác)
        inform(t('Đã nhân bản — lượt hỏi tiếp theo sẽ mở chat Gemini mới kèm lịch sử'));
      } else if (action === 'cli') {
        delegateToCli(chatHandoffText(chat));
        inform(t('Đã đưa cuộc trò chuyện sang khung CLI — kiểm tra rồi bấm Gửi để chạy.'));
      } else if (action === 'archive') {
        changeChatFlags([chat.id], { archived: true });
        inform(t('Đã lưu trữ — xem lại trong Toàn bộ lịch sử'));
      } else if (action === 'delete') {
        if (chatBusy(chat)) return;
        if (!await confirm('Xoá cuộc trò chuyện', t('“{title}” sẽ bị xoá vĩnh viễn. Bạn không thể hoàn tác thao tác này.', { title: chat.title }), true)) return;
        handleDeleteSession(chat.id);
        inform(t('Đã xoá cuộc trò chuyện'));
      }
      return;
    }
    if (menu.kind === 'agent') {
      const agent = agentSessions.find(item => item.id === menu.id);
      if (!agent) return;
      if (action === 'cli') {
        window.studio.agentFor(agent.id).state()
          .then(state => { delegateToCli(agentHandoffText(state)); inform(t('Đã chuyển mục tiêu + kế hoạch sang khung CLI — bấm Gửi để thực thi.')); })
          .catch(err => setError(normalizedError(err)));
      } else if (action === 'close') {
        closeAgentSession(agent.id, agent.status === 'running' || agent.status === 'waiting_approval');
      }
      return;
    }
    if (menu.kind === 'work' && menu.work) {
      const { project, row } = menu.work;
      if (action === 'open') void openRegisteredProject(project.id, row.root, false, undefined, undefined, row).catch(err => setError(normalizedError(err)));
      else if (action === 'reveal') void window.studio.projects?.reveal(project.id, row.root).catch(err => setError(normalizedError(err)));
      return;
    }
    if (menu.kind === 'cli' && action === 'close') {
      const busy = cliStates[menu.id]?.status === 'running';
      if (busy && !await confirm('Đóng phiên', t('Phiên CLI này đang chạy. Đóng sẽ dừng tiến trình. Tiếp tục?'), true)) return;
      closeCliSession(menu.id);
    }
  }, [confirm, sessionMenu, sessions, agentSessions, cliStates, changeChatFlags, chatBusy, openRegisteredProject, delegateToCli, handleDeleteSession, closeAgentSession, closeCliSession, inform]);

  useEffect(() => {
    const id = pendingSelectRef.current;
    if (!id || !sessions.some(chat => chat.id === id)) return;
    pendingSelectRef.current = null;
    void handleSelectSession(id);
  }, [sessions, handleSelectSession]);

  const commitRenameChat = useCallback(() => {
    if (!renamingChat) return;
    const title = renamingChat.draft.trim().slice(0, 120);
    if (title) handleRenameSession(renamingChat.id, title);
    setRenamingChat(null);
  }, [renamingChat, handleRenameSession]);

  const openSessionMenu = (e: MouseEvent<HTMLButtonElement>, kind: 'chat' | 'agent' | 'cli', id: string) => {
    e.stopPropagation();
    const anchor = e.currentTarget.getBoundingClientRect();
    setSessionMenu(prev => (prev && prev.kind === kind && prev.id === id ? null : { kind, id, anchor }));
  };
  const openProjectRowMenu = (e: MouseEvent<HTMLButtonElement>, target: ProjectRowTarget) => {
    e.stopPropagation();
    const anchor = e.currentTarget.getBoundingClientRect();
    setSessionMenu(prev => (prev && prev.kind === target.kind && prev.id === target.id ? null
      : target.kind === 'chat' ? { kind: 'chat', id: target.id, anchor } : { kind: 'work', id: target.id, anchor, work: { project: target.project, row: target.row } }));
  };

  // Ô đổi tên tại chỗ dùng chung cho tab Phiên và tab Dự án.
  const renderRenameField = (chatId: string) => renamingChat?.id !== chatId ? null : (
    <input
      className="session-item-rename"
      autoFocus
      value={renamingChat.draft}
      maxLength={120}
      aria-label={t('Tên cuộc trò chuyện')}
      onChange={e => setRenamingChat({ id: chatId, draft: e.target.value })}
      onFocus={e => e.currentTarget.select()}
      onBlur={commitRenameChat}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); commitRenameChat(); }
        else if (e.key === 'Escape') { e.preventDefault(); setRenamingChat(null); }
      }}
    />
  );

  const renderSessionMenu = () => {
    if (!sessionMenu) return null;
    const close = () => setSessionMenu(null);
    if (sessionMenu.kind === 'chat') {
      const chat = sessions.find(item => item.id === sessionMenu.id);
      if (!chat) return null;
      const targets = chatMoveTargets(chat);
      return (
        <SessionMenu
          anchor={sessionMenu.anchor}
          label={t('Tuỳ chọn cho "{title}"', { title: chat.title })}
          items={chatMenuItems({ pinned: !!chat.pinned, busy: chatBusy(chat), hasMessages: chat.messages.length > 0, hasWorkspace: !!workspace && sameProjectFolder(chat.workspaceRoot, workspace.root), moveTargets: targets.length })}
          moveTargets={targets}
          onAction={handleSessionMenuAction}
          onMove={projectId => {
            close();
            const project = projectLibrary.projects.find(item => item.id === projectId);
            if (project) moveProjectChat(chat.id, project);
          }}
          onClose={close}
        />
      );
    }
    if (sessionMenu.kind === 'work') {
      if (!sessionMenu.work) return null;
      return <SessionMenu anchor={sessionMenu.anchor} label={t('Tuỳ chọn cho "{title}"', { title: sessionMenu.work.row.title })} items={workMenuItems()} onAction={handleSessionMenuAction} onClose={close} />;
    }
    if (sessionMenu.kind === 'agent') {
      const agent = agentSessions.find(item => item.id === sessionMenu.id);
      if (!agent) return null;
      return (
        <SessionMenu
          anchor={sessionMenu.anchor}
          label={t('Tuỳ chọn phiên Agent')}
          items={agentMenuItems({ isMain: agent.id === 'main', hasGoal: !!agent.goal, busy: agent.status === 'running' || agent.status === 'waiting_approval' })}
          onAction={handleSessionMenuAction}
          onClose={close}
        />
      );
    }
    return <SessionMenu anchor={sessionMenu.anchor} label={t('Tuỳ chọn phiên CLI')} items={cliMenuItems({ closable: cliIds.length > 1 })} onAction={handleSessionMenuAction} onClose={close} />;
  };

  const handleClearAllSessions = useCallback(() => {
    void window.studio.resetChat?.();
    const fresh = createNewSession(workspace?.root, workspace?.name, selectedModel, analysisMode);
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
    saveActiveSessionId(fresh.id);
    saveChatSessions([fresh]);
  }, [workspace, selectedModel, analysisMode]);

  const handleImportSessions = useCallback((imported: ChatSession[]) => {
    setSessions(prev => {
      const existingIds = new Set(prev.map(s => s.id));
      const newItems = imported.filter(s => !existingIds.has(s.id));
      const merged = [...newItems, ...prev].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      saveChatSessions(merged);
      const importedHere = sessionForFolder(newItems, workspaceRootRef.current);
      if (importedHere) {
        setActiveSessionId(importedHere.id);
        saveActiveSessionId(importedHere.id);
      }
      return merged;
    });
  }, []);

  const handleHeaderTitleSubmit = useCallback((e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!activeSession) return;
    const trimmed = headerTitleDraft.trim();
    if (trimmed && trimmed !== activeSession.title) {
      handleRenameSession(activeSession.id, trimmed);
      inform('Đã đổi tên cuộc trò chuyện');
    }
    setIsEditingHeaderTitle(false);
  }, [activeSession, headerTitleDraft, handleRenameSession, inform]);

  // Phím lưu file chỉ có hiệu lực trong trình sửa mã. Các phím còn lại dùng toàn cửa sổ.
  useEffect(() => {
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || studioOpen || onboardingOpen || manualOpen || projectManager) return;
      const combo = comboFromEvent(e);
      const id = combo ? findShortcut(combo, shortcuts)?.id : undefined;
      if (!id || id === 'save' || (shortcutsOpen && id !== 'shortcuts')) return;
      e.preventDefault();
      if (e.repeat) return;
      switch (id) {
        case 'history': setHistoryDrawerOpen(prev => !prev); break;
        case 'newChat': handleNewChat(); break;
        case 'search':
          if (!leftSidebarOpen) setLeftSidebarOpen(true);
          setSidebarView('files');
          setTimeout(() => {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
          }, 30);
          break;
        case 'sidebar': toggleLeftSidebar(); break;
        case 'inspector': if (!studioOpen) toggleRightInspector(); break;
        case 'agentMode':
          if (agentMode) setAgentMode(false); else switchToAgent();
          inform(t(agentMode ? 'Đã chuyển sang chế độ Chat (chỉ đọc)' : 'Đã chuyển sang chế độ Agent'));
          break;
        case 'shortcuts': setShortcutsOpen(open => !open); break;
        case 'preview': case 'agent': case 'bridge': case 'settings': showStudio(false); openInspectorTab(id); break;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [studioOpen, shortcuts, shortcutsOpen, onboardingOpen, manualOpen, projectManager, handleNewChat, leftSidebarOpen, setSidebarView, toggleLeftSidebar, toggleRightInspector, agentMode, setAgentMode, switchToAgent, inform, openInspectorTab]);

  const pasteFromClipboard = useCallback(async () => {
    try {
      const text = await window.studio.readClipboard();
      if (text && text.trim()) {
        setManualReply(text.trim());
        inform('Đã dán nội dung từ bộ nhớ tạm');
      } else {
        inform('Bộ nhớ tạm đang trống');
      }
    } catch {
      inform('Không thể đọc bộ nhớ tạm tự động');
    }
  }, [inform]);

  const openManual = useCallback(() => setManualOpen(true), []);
  const closeManual = useCallback(() => setManualOpen(false), []);
  const clearError = useCallback(() => setError(''), []);
  const refreshWorkspace = useCallback((manual = false) => {
    if (projectTransition.current) return;
    const root = workspaceRootRef.current;
    void window.studio.init(manual).then(d => {
      if (d.workspace && sameProjectFolder(root, workspaceRootRef.current) && sameProjectFolder(root, d.workspace.root)) setWorkspace(d.workspace);
    }).catch(() => {});
    if (activeFile) {
      void window.studio.readFile(activeFile).then(res => {
        if (!sameProjectFolder(root, workspaceRootRef.current)) return;
        setFileContent(res.content);
        if (!hasUnsavedChanges) setEditorContent(res.content);
      }).catch(() => {});
    }
  }, [activeFile, hasUnsavedChanges]);

  const openGemini = useCallback((browser?: 'default' | 'edge' | 'chrome') => { void window.studio.openGemini(browser); }, []);
  const handleQuestionChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>) => {
    setQuestion(event.target.value);
    refreshMention(event.target.value, event.target.selectionStart ?? event.target.value.length);
  }, [refreshMention]);
  const handleSearchChange = useCallback((event: ChangeEvent<HTMLInputElement>) => setSearch(event.target.value), []);
  const handleManualReplyChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>) => setManualReply(event.target.value), []);

  const handleSelectPrompt = useCallback((promptText: string) => {
    setQuestion(promptText);
    textAreaRef.current?.focus();
  }, []);

  const handleSuggested = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const prompt = event.currentTarget.dataset.prompt || '';
    setQuestion(prompt);
    textAreaRef.current?.focus();
  }, []);
  /** Gợi ý của trợ lý cục bộ: chỉ điền vào khung nhập (người dùng vẫn phải bấm Gửi), ghi nhận lượt bấm để học. */
  const pickAssistantSuggestion = useCallback((s: AssistantSuggestion) => {
    void window.studio.assistant?.picked(s.id).catch(() => false);
    if (s.mode === 'agent' && !agentMode) setAgentMode(true);
    setQuestion(s.prompt);
    requestAnimationFrame(() => textAreaRef.current?.focus());
  }, [agentMode, setAgentMode]);

  const connected = connection.connected;
  const editorLines = useMemo(() => editorContent.split('\n').length, [editorContent]);
  const previewLines = useMemo(() => fileContent.split('\n'), [fileContent]);
  const currentAnalysisDef = useMemo(
    () => ANALYSIS_MODES.find(m => m.id === analysisMode) || ANALYSIS_MODES[0],
    [analysisMode]
  );

  const gridClass = [
    'app-grid',
    !leftSidebarOpen ? 'no-left' : '',
    !rightInspectorOpen ? 'no-right' : '',
    rightInspectorOpen && inspectorTab === 'agent' ? 'agent-wide' : ''
  ].filter(Boolean).join(' ');

  const effectiveModelDisplay = connected && modelState.current
    ? modelState.current
    : friendlyModelLabel(selectedModel);

  const replyPaths = useMemo(() => indexReplyPaths(workspace), [workspace]);
  const replyProject = useMemo(() => ({ paths: replyPaths, preview: studioOpen ? undefined : openFileAtLine }), [replyPaths, studioOpen, openFileAtLine]);

  return (
    <ReplyProject.Provider value={replyProject}>
    <div className={studioOpen ? 'app-shell studio-on' : 'app-shell'}>
      {/* Unified Command Topbar */}
      <header className={window.studio.integratedTitlebar ? 'topbar integrated-titlebar' : 'topbar'}>
        <div className="topbar-left">
          <button
            type="button"
            className={`pane-toggle-btn ${leftSidebarOpen ? 'on' : ''}`}
            onClick={toggleLeftSidebar}
            title={`${t('Ẩn/hiện thanh bên trái')} (${shortcutHint('sidebar')})`}
            aria-label={t("Ẩn/hiện cây thư mục")}
          >
            <PanelLeft size={16} />
          </button>

          <div className="brand" title={`Amee v${connection.appVersion || ''}`}>
            <AmeeLogo size={22} />
            <span className="brand-text">Amee</span>
          </div>

          <button
            type="button"
            className={`topbar-project-pill ${workspace ? 'has-ws' : 'empty'}`}
            onClick={() => window.studio.projects && projectLibrary.projects.length ? setProjectManager({ id: activeProject?.id }) : void chooseWorkspace()}
            title={workspace ? `${t('{path} · Bấm để đổi dự án', { path: workspace.root })} · ${t('{count} file', { count: files.length })}` : t('Chọn thư mục mã nguồn dự án')}
          >
            <span className="topbar-slash" aria-hidden="true">/</span>
            <span className="topbar-project-name">{activeProject?.name || workspace?.name || t("Mở thư mục dự án…")}</span>
            <ChevronDown size={12} className="topbar-project-caret" />
          </button>
        </div>

        {window.studio.asset && <div className="topbar-center workspace-switch" role="group" aria-label={t('Không gian')}>
          <button type="button" className={studioOpen ? '' : 'on'} aria-pressed={!studioOpen} onClick={() => showStudio(false)}>{t('Làm việc')}</button>
          <button type="button" className={studioOpen ? 'on' : ''} aria-pressed={studioOpen} onClick={() => showStudio(true)}>Studio{!studioOpen && <StudioQueueBadge />}</button>
          {studioOpen && <MusicCanvas kind="strip" />}
        </div>}

        {/* Right: Connection, Gemini Web, Guide & Inspector Toggle */}
        <div className="top-actions">
          <UpdateButton state={updateState} onInstall={installUpdate} />
          <MusicControl phase={activity.phase ?? (activity.roots.length ? 'running' : 'idle')} />
          <button
            type="button"
            className={`status-pill ${connected ? 'connected' : 'disconnected'}`}
            onClick={() => { showStudio(false); openInspectorTab('bridge'); }}
            title={`${t(connected ? t("Bridge đã kết nối Extension") : t("Đang ở chế độ thủ công · Bấm để kết nối Extension"))} (${shortcutHint('bridge')})`}
          >
            <span className="status-light" />
            <span>{connected ? 'Gemini' : t("Thủ công")}</span>
          </button>

          <button
            type="button"
            className="ghost-button compact icon-only"
            onClick={() => openGemini('default')}
            title={t("Mở tab gemini.google.com trong trình duyệt")}
            aria-label={t("Mở tab gemini.google.com trong trình duyệt")}
          >
            <Globe2 size={15} />
          </button>

          <NotificationBell snap={inboxSnap} update={updateState} onInstall={installUpdate} />

          <button
            type="button"
            className="help-button"
            onClick={() => {
              setOnboardingTab('quickstart');
              setOnboardingOpen(true);
            }}
            title={t("Hướng dẫn thiết lập và sử dụng")}
          >
            <HelpCircle size={14} />
            <span>{t("Hướng dẫn")}</span>
          </button>

          <button
            type="button"
            className={`pane-toggle-btn ${rightInspectorOpen ? 'on' : ''}`}
            onClick={toggleRightInspector}
            title={`${t('Ẩn/hiện bảng bên phải')} (${shortcutHint('inspector')})`}
            aria-label={t("Ẩn/hiện Inspector")}
          >
            <PanelRight size={16} />
            {!rightInspectorOpen && agentPendingCount > 0 && (
              <span className="pane-toggle-badge">{agentPendingCount}</span>
            )}
          </button>
        </div>
      </header>

      {/* Main 3-Zone Responsive Grid */}
      {studioOpen && <Suspense fallback={<div className="studio" aria-busy="true" />}>
        <Studio
          connection={connection}
          project={activeProject?.name || workspace?.name}
          library={projectLibrary}
          switchProject={openRegisteredProject}
          choose={() => window.studio.projects && projectLibrary.projects.length ? setProjectManager({ id: activeProject?.id }) : void chooseWorkspace()}
        />
      </Suspense>}
      <div className={gridClass} style={studioOpen ? { display: 'none' } : undefined}>
        {/* Left Sidebar: Project Explorer */}
        {leftSidebarOpen && (
          <aside className="sidebar" aria-label={t("Cây thư mục dự án")}>
            <div className="sidebar-project-head">
              <button className="project-selector" onClick={() => window.studio.projects ? setProjectManager({ id: activeProject?.id }) : void chooseWorkspace()} title={workspace?.root || t("Bấm để chọn thư mục dự án")}>
                <div className="project-logo">
                  <Folder size={16} />
                </div>
                <div className="project-meta">
                  <strong>{activeProject?.name || workspace?.name || t("Chưa mở dự án")}</strong>
                  <span>{workspace ? (extraFolders.length ? t('{count} thư mục', { count: extraFolders.length + 1 }) + ' · ' + projectStats : activeProject && activeProject.folders.length > 1 ? workspace.name + ' · ' + projectStats : t('{stats} · chỉ mục BM25', { stats: projectStats })) : t('Nhấp để chọn thư mục code')}</span>
                </div>
                <ChevronDown size={14} />
              </button>
              {workspace && (
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => refreshWorkspace(true)}
                  title={t("Làm mới danh sách file dự án")}
                  aria-label={t("Làm mới danh sách file")}
                >
                  <RefreshCw size={14} />
                </button>
              )}
            </div>

            <div className="sidebar-view-tabs" role="tablist" aria-label={t("Nội dung thanh bên")}>
              {window.studio.projects && (
                <button role="tab" aria-selected={sidebarView === 'projects'} className={sidebarView === 'projects' ? 'on' : ''} onClick={() => setSidebarView('projects')}>
                  <Layers3 size={13} /> {t('Dự án')}
                </button>
              )}
              <button role="tab" aria-selected={sidebarView === 'sessions'} className={sidebarView === 'sessions' ? 'on' : ''} onClick={() => setSidebarView('sessions')}>
                <MessageSquare size={13} /> {t("Phiên")}
                {agentPendingCount > 0 && <span className="sv-badge">{agentPendingCount}</span>}
              </button>
              <button role="tab" aria-selected={sidebarView === 'files'} className={sidebarView === 'files' ? 'on' : ''} onClick={() => setSidebarView('files')}>
                <Folder size={13} /> File
              </button>
            </div>

            {sidebarView === 'projects' && window.studio.projects ? (<>
              <ProjectSidebar
                library={projectLibrary}
                chats={sessions}
                history={workHistory}
                runningRoots={activity.roots}
                activeId={cliMode ? cliStates[activeCliId]?.historyId : agentMode ? activeAgent?.runId : activeSession?.id}
                onChat={id => void handleSelectSession(id)}
                onHistory={(project, row) => void openRegisteredProject(project.id, row.root, false, undefined, undefined, row).catch(err => setError(normalizedError(err)))}
                onNew={project => void openRegisteredProject(project.id, project.id === projectLibrary.active?.projectId ? workspace?.root : undefined, true).catch(err => setError(normalizedError(err)))}
                onAdd={chooseWorkspace}
                onDetails={id => setProjectManager({ id })}
                onOpen={id => void openRegisteredProject(id).catch(error => setError(normalizedError(error)))}
                onRowMenu={openProjectRowMenu}
                menuKey={sessionMenu && (sessionMenu.kind === 'chat' || sessionMenu.kind === 'work') ? `${sessionMenu.kind}:${sessionMenu.id}` : null}
                renameField={renderRenameField}
              />
              {renderSessionMenu()}
            </>) : sidebarView !== 'files' ? (
              <div className="session-nav">
                <button type="button" className="session-new" onClick={() => { setAgentMode(false); handleNewChat(); }} title={`${t('Cuộc trò chuyện mới')} (${shortcutHint('newChat')})`}>
                  <Plus size={15} /> <span>{t("Cuộc trò chuyện mới")}</span>
                </button>
                <button
                  type="button"
                  className="session-new agent"
                  disabled={!workspace}
                  onClick={() => { switchToAgent(); textAreaRef.current?.focus(); }}
                  title={t("Giao việc cho Agent: tự đọc code, tạo/sửa file, chạy kiểm tra")}
                >
                  <Bot size={15} /> <span>{t("Giao việc cho Agent")}</span>
                </button>
                <button
                  type="button"
                  className="session-new"
                  disabled={!workspace}
                  onClick={() => setCliMode(true)}
                  title={t("Vibe coding bằng Codex CLI / Antigravity CLI / OpenCode CLI chạy thẳng trong thư mục dự án")}
                >
                  <TerminalSquare size={15} /> <span>{t("Vibe bằng CLI")}</span>
                </button>

                <div className="session-group-label">
                  <span>Agent</span>
                  {workspace && agentSessions.length > 0 && agentSessions.length < 3 && (
                    <span style={{ display: 'inline-flex', gap: 4 }}>
                      <button
                        type="button"
                        className="session-group-add"
                        title={t("Mở thêm một phiên Agent song song trong Git Worktree cô lập (không đụng thư mục chính)")}
                        onClick={() => {
                          window.studio.sessions.create({ worktree: true })
                            .then(id => { setActiveAgentId(id); setAgentMode(true); return window.studio.sessions.list(); })
                            .then(setAgentSessions)
                            .catch(err => setError(normalizedError(err)));
                        }}
                      >
                        <GitBranch size={11} />
                      </button>
                      <button
                        type="button"
                        className="session-group-add"
                        title={t("Mở thêm một phiên Agent song song (cuộc trò chuyện Gemini riêng)")}
                        onClick={() => {
                          window.studio.sessions.create()
                            .then(id => { setActiveAgentId(id); setAgentMode(true); return window.studio.sessions.list(); })
                            .then(setAgentSessions)
                            .catch(err => setError(normalizedError(err)));
                        }}
                      >
                        <Plus size={12} />
                      </button>
                    </span>
                  )}
                </div>
                {!workspace && <div className="session-empty">{t("Mở một dự án để dùng Agent.")}</div>}
                {workspace && agentSessions.map((a, i) => {
                  const on = !cliMode && agentMode && a.id === activeAgentId;
                  const busyA = a.status === 'running' || a.status === 'waiting_approval';
                  return (
                    <div key={a.id} className={`session-item agent ${on ? 'on' : ''} ${a.status}`}>
                      <button type="button" className="session-item-main" onClick={() => { setActiveAgentId(a.id); setAgentMode(true); }} title={a.goal || t("Phiên Agent chưa có mục tiêu")}>
                        <span className={`session-dot ${a.status}`}>{busyA ? <LoaderCircle size={11} className="spin" /> : a.worktree ? <GitBranch size={12} /> : <Bot size={12} />}</span>
                        <span className="session-item-title">{a.goal || t('Phiên Agent {number}', { number: i + 1 })}</span>
                        {a.worktree && <span className="session-item-time" title={a.worktree.path}>wt</span>}
                        {(a.queued || 0) > 0 && <span className="session-item-time" title={t('{count} nhiệm vụ chờ trong hàng đợi', { count: a.queued || 0 })}>+{a.queued}</span>}
                        {a.pending > 0 && <span className="session-item-badge" title={t('{count} thao tác chờ duyệt', { count: a.pending })}>{a.pending}</span>}
                      </button>
                      <button
                        type="button"
                        className={`session-item-more ${sessionMenu?.kind === 'agent' && sessionMenu.id === a.id ? 'open' : ''}`}
                        aria-label={t('Tuỳ chọn phiên Agent {number}', { number: i + 1 })}
                        aria-haspopup="menu"
                        aria-expanded={sessionMenu?.kind === 'agent' && sessionMenu.id === a.id}
                        onClick={e => openSessionMenu(e, 'agent', a.id)}
                      >
                        <MoreHorizontal size={14} />
                      </button>
                    </div>
                  );
                })}

                <div className="session-group-label">
                  <span>CLI</span>
                  {cliIds.length < MAX_CLI_SESSIONS && (
                    <button type="button" className="session-group-add" title={t("Mở thêm một phiên CLI song song")} onClick={addCliSession}>
                      <Plus size={12} />
                    </button>
                  )}
                </div>
                {cliIds.map((id, i) => {
                  const st = cliStates[id];
                  const on = cliMode && id === activeCliId;
                  const firstUser = st?.items.find(it => it.role === 'user')?.text || '';
                  const busyC = st?.status === 'running';
                  return (
                    <div key={id} className={`session-item cli ${on ? 'on' : ''} ${st?.status || 'idle'}`}>
                      <button type="button" className="session-item-main" onClick={() => { setActiveCliId(id); setCliMode(true); }} title={firstUser || t("Phiên CLI")}>
                        <span className={`session-dot ${st?.status || 'idle'}`}>{busyC ? <LoaderCircle size={11} className="spin" /> : <TerminalSquare size={12} />}</span>
                        <span className="session-item-title">{firstUser ? firstUser.slice(0, 80) : t('Phiên CLI {number}', { number: i + 1 })}</span>
                        <QuotaChip profileId={st?.profileId} />
                        {st?.kind && <span className="session-item-time">{st.kind}</span>}
                      </button>
                      {cliIds.length > 1 && (
                        <button
                          type="button"
                          className={`session-item-more ${sessionMenu?.kind === 'cli' && sessionMenu.id === id ? 'open' : ''}`}
                          aria-label={t('Tuỳ chọn phiên CLI {number}', { number: i + 1 })}
                          aria-haspopup="menu"
                          aria-expanded={sessionMenu?.kind === 'cli' && sessionMenu.id === id}
                          onClick={e => openSessionMenu(e, 'cli', id)}
                        >
                          <MoreHorizontal size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}

                <div className="session-group-label"><span>{t("Trò chuyện")}</span></div>
                {visibleSessions.filter(se => se.messages.length > 0 || se.id === activeSession?.id).length === 0 && (
                  <div className="session-empty">{t("Chưa có cuộc trò chuyện nào.")}</div>
                )}
                {visibleSessions
                  .filter(se => se.messages.length > 0 || se.id === activeSession?.id)
                  .slice()
                  .sort((x, y) => Number(!!y.pinned) - Number(!!x.pinned) || y.updatedAt - x.updatedAt)
                  .slice(0, 40)
                  .map(se => {
                    const on = !cliMode && !agentMode && se.id === activeSession?.id;
                    return (
                      <div key={se.id} className={`session-item ${on ? 'on' : ''}`}>
                        {renderRenameField(se.id) || (
                          <button type="button" className="session-item-main" onClick={() => void handleSelectSession(se.id)} title={se.title}>
                            {se.pinned && <Pin size={12} />}
                            <span className="session-item-title">{se.title}</span>
                            <span className="session-item-time">{formatRelativeTime(se.updatedAt)}</span>
                          </button>
                        )}
                        {renamingChat?.id !== se.id && (
                          <button
                            type="button"
                            className={`session-item-more ${sessionMenu?.kind === 'chat' && sessionMenu.id === se.id ? 'open' : ''}`}
                            aria-label={t('Tuỳ chọn cho "{title}"', { title: se.title })}
                            aria-haspopup="menu"
                            aria-expanded={sessionMenu?.kind === 'chat' && sessionMenu.id === se.id}
                            onClick={e => openSessionMenu(e, 'chat', se.id)}
                          >
                            <MoreHorizontal size={14} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                {sessions.length > 0 && (
                  <button type="button" className="session-more" onClick={() => setHistoryDrawerOpen(true)}>
                    <History size={12} /> {t("Toàn bộ lịch sử…")}
                  </button>
                )}
                {renderSessionMenu()}
              </div>
            ) : (<>
            <div className="sidebar-search">
              <Search size={14} />
              <input
                ref={searchInputRef}
                value={search}
                onChange={handleSearchChange}
                placeholder={t('Tìm tên file hoặc mã ({keys})…', { keys: shortcutHint('search') })}
                aria-label={t("Tìm kiếm file")}
                disabled={!workspace}
              />
              {search && (
                <button className="search-clear-btn" onClick={() => setSearch('')} aria-label={t("Xoá tìm kiếm")}>
                  <X size={13} />
                </button>
              )}
            </div>

            {workspace && !search.trim() && (
              <div className="file-filter-tabs" role="tablist" aria-label={t("Lọc loại file")}>
                <button className={fileFilter === 'all' ? 'active' : ''} onClick={() => setFileFilter('all')}>{t("Tất cả")}</button>
                <button className={fileFilter === 'code' ? 'active' : ''} onClick={() => setFileFilter('code')}>Code</button>
                <button className={fileFilter === 'docs' ? 'active' : ''} onClick={() => setFileFilter('docs')}>{t("Tài liệu")}</button>
                <button className={fileFilter === 'config' ? 'active' : ''} onClick={() => setFileFilter('config')}>Config</button>
              </div>
            )}

            <div className="explorer-header">
              <span>{search.trim() ? t("KẾT QUẢ TÌM KIẾM") : t("CÂY THƯ MỤC")}</span>
              <span className="explorer-header-right">
                {search.trim() ? t('{count} khớp', { count: displayFiles.length }) : projectStats}
                {workspace && activeProject && !search.trim() && (
                  <button type="button" className="explorer-collapse-btn" onClick={() => void addProjectFolder()}
                    title={t('Thêm thư mục để làm việc cùng lúc')} aria-label={t('Thêm thư mục để làm việc cùng lúc')}>
                    <FolderPlus size={12} />
                  </button>
                )}
                {workspace && !search.trim() && allDirs.length > 0 && (
                  <button
                    type="button"
                    className="explorer-collapse-btn"
                    onClick={toggleAllDirs}
                    title={expandedDirs.size >= allDirs.length ? t("Thu gọn tất cả thư mục") : t("Mở rộng tất cả thư mục")}
                  >
                    {expandedDirs.size >= allDirs.length ? <ChevronsDownUp size={12} /> : <ChevronsUpDown size={12} />}
                  </button>
                )}
              </span>
            </div>

            <div className="file-list" aria-label={t("Danh sách file")}>
              {!workspace && (
                <div className="empty-files">
                  <FolderOpen size={28} />
                  <span>{t("Mở thư mục mã nguồn để tìm kiếm thông minh, hỏi đáp và chạy Agent.")}</span>
                  <button className="primary-button compact" onClick={chooseWorkspace}>
                    <FolderOpen size={14} /> {t("Chọn thư mục")}
                  </button>
                </div>
              )}
              {workspace && listRows.length === 0 && (
                <div className="empty-files">{t("Không tìm thấy file phù hợp.")}</div>
              )}
              {listRows.map(row => {
                const depth = row.path.split('/').length - 1;
                const mounted = row.type === 'folder' && depth === 0 ? extraFolders.find(folder => folder.alias + ':' === row.path) : undefined;
                return row.type === 'folder' ? (
                  <button
                    key={'dir:' + row.path}
                    className={'file-row folder-row' + (mounted ? ' mounted-folder' : '')}
                    title={mounted?.root}
                    style={{ paddingLeft: `${10 + depth * 14}px` }}
                    data-path={row.path}
                    aria-expanded={expandedDirs.has(row.path)}
                    onClick={toggleDir}
                  >
                    {expandedDirs.has(row.path) ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    {mounted ? <Folders size={14} className="folder-ico" /> : expandedDirs.has(row.path) ? <FolderOpen size={14} className="folder-ico" /> : <Folder size={14} className="folder-ico" />}
                    <span className="file-label">{mounted ? mounted.alias : row.path.split('/').at(-1)}</span>
                    {mounted && <span className="file-size-hint">{t('mở kèm')}</span>}
                  </button>
                ) : (
                  <div key={'file:' + row.path} className="file-item-group">
                    <button
                      data-path={row.path}
                      onClick={selectFile}
                      className={'file-row ' + (activeFile === row.path ? 'active' : '')}
                      style={{ paddingLeft: search.trim() ? '10px' : `${22 + depth * 14}px` }}
                      title={`${row.path} (${shortBytes(row.file!.size)})`}
                    >
                      {fileIcon(row.file!)}
                      <span className="file-label">{search.trim() ? row.path : row.file!.name}</span>
                      {!search.trim() && <span className="file-size-hint">{shortBytes(row.file!.size)}</span>}
                    </button>
                    {search.trim() && (searchSnippetsByFile.get(row.path) || []).map(match => (
                      <button
                        key={`${row.path}:${match.line}`}
                        type="button"
                        className="search-snippet-row"
                        onClick={() => void openFileAtLine(row.path, match.line)}
                        title={t('Mở {path} tại dòng {line}', { path: row.path, line: match.line })}
                      >
                        <span className="search-snippet-ln">:{match.line}</span>
                        <span className="search-snippet-code">{match.snippet}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
            </>)}

          </aside>
        )}

        {/* Center Panel: Conversation & Unified Composer */}
        <main className="chat-panel">
          <MusicCanvas kind="strip" />
          {cliMode ? (
            <CliWorkspace
              key={[cliPrefsKey, activeCliId].join("/")}
              prefsKey={cliPrefsKey}
              sessionId={activeCliId}
              state={cliStates[activeCliId]}
              workspaceOpen={!!workspace}
              handoffPrompt={cliHandoff}
              onConsumeHandoff={() => setCliHandoff(null)}
              onToast={inform}
              onFilesChanged={refreshWorkspace}
              preferKind={cliKindRequest}
              onConsumePreferKind={() => setCliKindRequest(null)}
              onUseGemini={() => setAgentMode(true)}
              onNewSession={kind => { openCliForTask(kind); }}
              runningProfileIds={activity.profiles}
            />
          ) : (<>
          <div className="chat-header">
            <div className="chat-header-left">
              {agentMode ? (
                <div className="active-session-chip agent">
                  <Bot size={14} className="session-chip-ico" />
                  <span className="session-title-text">{activeAgent?.goal || t("Phiên Agent mới")}</span>
                  {activeAgent && activeAgent.status !== 'idle' && (
                    <span className={`session-msg-count agent-st ${activeAgent.status}`}>
                      {({ running: t("đang chạy"), waiting_approval: t("chờ duyệt"), waiting_user: t("chờ bạn"), done: t("xong"), error: t("lỗi"), cancelled: t("đã dừng"), idle: '' } as Record<string, string>)[activeAgent.status]}
                    </span>
                  )}
                </div>
              ) : activeSession && messages.length > 0 && (
                <div className="active-session-chip">
                  <MessageSquare size={14} className="session-chip-ico" />
                  {isEditingHeaderTitle ? (
                    <form onSubmit={handleHeaderTitleSubmit} className="header-title-edit-form">
                      <input
                        ref={headerTitleInputRef}
                        type="text"
                        value={headerTitleDraft}
                        onChange={e => setHeaderTitleDraft(e.target.value)}
                        onBlur={handleHeaderTitleSubmit}
                        onKeyDown={e => {
                          if (e.key === 'Escape') setIsEditingHeaderTitle(false);
                        }}
                        autoFocus
                      />
                      <button type="submit" className="save-btn" title={t("Lưu tiêu đề")}>
                        <Check size={12} />
                      </button>
                    </form>
                  ) : (
                    <div
                      className="session-title-wrapper"
                      onClick={() => {
                        setHeaderTitleDraft(activeSession.title);
                        setIsEditingHeaderTitle(true);
                      }}
                      title={t("Bấm để đổi tên cuộc trò chuyện")}
                    >
                      <span className="session-title-text">{activeSession.title}</span>
                      <Edit3 size={12} className="rename-ico" />
                    </div>
                  )}
                  {messages.length > 0 && (
                    <span className="session-msg-count">{messages.length} tin</span>
                  )}
                </div>
              )}
            </div>

            <div className="chat-session-nav">
              <button
                type="button"
                className="new-chat-btn icon-only"
                onClick={handleNewChat}
                title={`${t('Cuộc trò chuyện mới')} (${shortcutHint('newChat')})`}
                aria-label={t('Cuộc trò chuyện mới')}
              >
                <Plus size={16} />
              </button>

              <button
                type="button"
                className="history-toggle-btn icon-only"
                onClick={() => setHistoryDrawerOpen(true)}
                title={`${t('Lịch sử trò chuyện')} (${shortcutHint('history')})${sessions.length ? ` · ${sessions.length}` : ''}`}
                aria-label={t('Lịch sử trò chuyện')}
              >
                <History size={16} />
              </button>
            </div>
          </div>

          <div className={`chat-scroll ${agentMode ? 'is-agent' : ''}`} ref={chatScroll.viewport}>
            {agentMode ? (
              <div className="transcript-col" ref={chatScroll.content}>
                <AgentPanel
                  key={`transcript-${workspace?.root}-${activeAgentId}`}
                  layout="transcript"
                  hidePlan={rightInspectorOpen && inspectorTab === 'agent'}
                  sessionId={activeAgentId}
                  connected={connected}
                  workspaceOpen={!!workspace}
                  onToast={inform}
                  onFilesChanged={refreshWorkspace}
                  onReviewCheckpoints={() => openProjectDock('changes')}
                  onOpenFileInStudio={(rel: string, line?: number) => void openFileAtLine(rel, line)}
                  onDelegateToCli={p => { delegateToCli(p); inform(t("Đã chuyển kế hoạch sang khung CLI — bấm Gửi để thực thi.")); }}
                />
              </div>
            ) : messages.length === 0 ? (
              <div className="welcome welcome-plain">
                <div className="wp-hero">
                  <MusicArt />
                  <h1 className="wp-greeting">{assistantWelcome?.greeting.title || greeting()}</h1>
                  <p className="wp-sub">
                    {workspace ? <>{t('Đang mở')} <b>{activeProject?.name || workspace.name}</b></> : t('Chọn một thư mục mã nguồn để bắt đầu.')}
                    {workspace && assistantWelcome?.stack.length ? <span className="wp-stack">{assistantWelcome.stack.join(' · ')}</span> : null}
                  </p>
                  {workspace && assistantWelcome?.greeting.subtitle && (
                    <p className="wp-insight" title={t('Phân tích ngay trên máy bạn — không gửi gì cho Gemini cho tới khi bạn bấm Gửi')}>{assistantWelcome.greeting.subtitle}</p>
                  )}
                </div>
                <div className="wp-status">
                  <button type="button" className="wp-chip" onClick={chooseWorkspace} title={workspace ? `${workspace.root} · ${t('Đổi')}` : t('Chọn thư mục')}>
                    <FolderOpen size={13} />
                    <span>{workspace ? t('{count} file', { count: files.length }) : t('Chọn thư mục')}</span>
                  </button>
                  <button
                    type="button"
                    className={`wp-chip ${connected ? 'ok' : 'warn'}`}
                    onClick={() => (connected ? handleScanModels() : openInspectorTab('bridge'))}
                    title={connected ? t('Bấm để quét lại model') : t('Bấm để kết nối extension')}
                  >
                    <span className="wp-dot" />
                    <span>{connected ? `${effectiveModelDisplay}${modelState.thinkingCurrent ? ` · ${modelState.thinkingCurrent}` : ''}` : t('Gemini chưa kết nối')}</span>
                  </button>
                  <button type="button" className="wp-chip" disabled={!workspace} onClick={() => setCliMode(true)} title={t("Codex / Antigravity / OpenCode chạy thẳng trong thư mục dự án")}>
                    <TerminalSquare size={13} />
                    <span>{t("Mở phiên CLI")}</span>
                  </button>
                </div>
                {assistantWelcome && assistantWelcome.suggestions.length > 0 ? (
                  <div className="wp-prompts" aria-label={t('Gợi ý cho thư mục này')}>
                    {assistantWelcome.suggestions.map(sg => (
                      <button type="button" key={sg.id} onClick={() => pickAssistantSuggestion(sg)} title={sg.prompt}>
                        {sg.mode === 'agent' ? <Bot size={16} /> : sg.why === 'git' ? <GitBranch size={16} />
                          : sg.id === 'overview' ? <Layers3 size={16} /> : sg.id === 'bugs' ? <ShieldCheck size={16} />
                          : sg.id === 'setup' ? <TerminalSquare size={16} /> : <Code2 size={16} />}
                        <span className="wp-prompt-label">{sg.label}</span>
                        {sg.mode === 'agent' && <span className="wp-prompt-mode">Agent</span>}
                      </button>
                    ))}
                  </div>
                ) : (
                <div className="wp-prompts">
                  <button type="button" data-prompt={t("Hãy giải thích tổng quan dự án này làm gì, kiến trúc chính gồm các thành phần nào và luồng hoạt động ra sao.")} onClick={handleSuggested}><Layers3 size={16} />{t("Dự án này làm gì và được tổ chức ra sao?")}</button>
                  <button type="button" data-prompt={t("Hãy hướng dẫn tôi cách cài đặt môi trường và các lệnh chạy thử, kiểm thử dự án này từng bước.")} onClick={handleSuggested}><TerminalSquare size={16} />{t("Cài đặt, chạy và test dự án thế nào?")}</button>
                  <button type="button" data-prompt={t("Phân tích các lỗi tiềm ẩn, rủi ro bảo mật và các điểm chưa tối ưu trong project này kèm giải pháp khắc phục cụ thể.")} onClick={handleSuggested}><ShieldCheck size={16} />{t("Có lỗi tiềm ẩn hay chỗ nào cần sửa?")}</button>
                </div>
                )}

                {recentSessions.length > 0 && (
                  <section className="wp-recent" aria-label={t('Gần đây')}>
                    <div className="wp-recent-head">
                      <span>{t('Gần đây')}</span>
                      <button type="button" className="wp-link" onClick={() => setHistoryDrawerOpen(true)}>{t('Xem tất cả ({count})', { count: sessions.length })}</button>
                    </div>
                    {recentSessions.map(sess => (
                      <button type="button" key={sess.id} className="wp-recent-row" onClick={() => handleSelectSession(sess.id)} title={t("Bấm để mở lại cuộc trò chuyện này")}>
                        <MessageSquare size={13} />
                        <span className="wp-recent-title">{sess.title}</span>
                        <span className="wp-recent-time">{formatRelativeTime(sess.updatedAt || sess.createdAt)}</span>
                      </button>
                    ))}
                  </section>
                )}
              </div>
            ) : (
              <div className="message-list" key={activeSession?.id} ref={chatScroll.content}>
                {messages.map(msg => (
                  <article className={'message ' + msg.role} key={msg.id}>
                    <div className="message-avatar">
                      {msg.role === 'user' ? <span>{t("BẠN")}</span> : <Sparkles size={16} />}
                    </div>
                    <div className="message-body">
                      <div className="message-label">
                        <span className="message-author">{msg.role === 'user' ? t("Bạn") : 'Gemini'}</span>
                        {msg.timestamp && (
                          <span className="message-time">{formatRelativeTime(msg.timestamp)}</span>
                        )}
                        {msg.status && (
                          <span className={'message-status ' + msg.status}>
                            {msg.status === 'final' ? <Check size={12} />
                              : isInFlightStatus(msg.status) ? <LoaderCircle size={12} className="spin" />
                              : null}
                            {statusText(msg.status)}
                          </span>
                        )}
                        {msg.role === 'assistant' && msg.durationMs !== undefined && (
                          <span
                            className="message-timing"
                            title={`Gemini trả lời trong ${formatDuration(msg.durationMs)}${msg.firstTokenMs !== undefined ? ` · chữ đầu tiên sau ${formatDuration(msg.firstTokenMs)}` : ''} (tính từ lúc gửi)`}
                          >
                            <Timer size={11} /> {formatDuration(msg.durationMs)}
                          </span>
                        )}
                        {msg.role === 'assistant' && (msg.delivery === 'file' || msg.delivery === 'inline_fallback') && (
                          <span
                            className="message-timing"
                            title={msg.delivery === 'file'
                              ? t('Prompt dài: phần dữ liệu ({count} ký tự) được gửi thành tệp đính kèm amee-context.txt, câu hỏi nằm trong ô chat.', { count: (msg.fileChars || 0).toLocaleString(getUiLanguage()) })
                              : t('Không đính kèm được tệp ngữ cảnh vào Gemini nên Amee đã gửi thẳng toàn bộ prompt.')}
                          >
                            <FileText size={11} /> {msg.delivery === 'file' ? '.txt' : t('gửi thẳng')}
                          </span>
                        )}
                        {!isInFlightStatus(msg.status) && msg.role === 'user' && !inFlightChatMsg && (
                          <button
                            type="button"
                            className="msg-action-btn"
                            onClick={() => startEditMessage(msg)}
                            disabled={busy}
                            title={t("Sửa câu hỏi này rồi gửi lại (các tin nhắn sau nó sẽ được thay thế)")}
                          >
                            <Pencil size={11} /> {t("Sửa")}
                          </button>
                        )}
                        {msg.role === 'assistant' && !isInFlightStatus(msg.status) && msg.text && workspace && (
                          <button
                            type="button"
                            className="msg-action-btn"
                            onClick={() => {
                              const idx = messages.findIndex(m => m.id === msg.id);
                              const prevUser = idx > 0 ? messages.slice(0, idx).reverse().find(m => m.role === 'user') : undefined;
                              const spec = [
                                prevUser ? `Yêu cầu gốc của người dùng:\n${prevUser.text}` : '',
                                `Thiết kế / hướng dẫn từ Gemini Web (tham khảo và triển khai vào mã nguồn dự án, sau đó chạy kiểm tra/test cho tới khi qua hết):\n${msg.text}`
                              ].filter(Boolean).join('\n\n');
                              delegateToCli(spec);
                              inform(t("Đã chuyển bản thiết kế sang khung CLI — bấm Gửi để thực thi."));
                            }}
                            title={t("Đẩy thiết kế/kế hoạch này sang Codex, Antigravity hoặc OpenCode CLI để code tự động")}
                          >
                            <TerminalSquare size={11} /> {t("Thực thi bằng CLI")}
                          </button>
                        )}
                        {msg.role === 'assistant' && msg.jobId && !isInFlightStatus(msg.status) && msg.status !== 'manual' && !inFlightChatMsg && (
                          <button
                            type="button"
                            className="msg-action-btn"
                            onClick={() => regenerateFrom(msg.id)}
                            disabled={busy || !connected}
                            title={connected ? t("Hỏi lại Gemini câu này để có câu trả lời mới") : t("Cần kết nối extension để tạo lại")}
                          >
                            <RotateCcw size={11} /> {t("Tạo lại")}
                          </button>
                        )}
                        {msg.jobId && isInFlightStatus(msg.status) && (
                          <button
                            type="button"
                            className="msg-cancel-btn"
                            onClick={() => void handleCancelChatJob(msg.jobId)}
                            title={t("Huỷ yêu cầu đang gửi")}
                          >
                            <Square size={10} /> {t("Dừng")}
                          </button>
                        )}
                      </div>

                      <div className="message-text">
                        {msg.role === 'user' ? (
                          <>
                            {msg.tool && GEMINI_TOOLS[msg.tool] && (
                              <span className="msg-tool" title={t("Công cụ Gemini đã bật khi gửi")}>{GEMINI_TOOLS[msg.tool].icon}<span>{GEMINI_TOOLS[msg.tool].chip}</span></span>
                            )}
                            {msg.text}
                            {msg.attachments && msg.attachments.length > 0 && (
                              <span className="msg-atts">
                                {msg.attachments.map((a, i) => (
                                  <span key={i} className="msg-att" title={`${a.name} · ${a.kind === 'image' ? t("ảnh") : t("văn bản")}`}>
                                    {a.kind === 'image' ? <ImageIcon size={11} /> : <FileText size={11} />}<span>{a.name}</span>
                                  </span>
                                ))}
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            {msg.thoughts && msg.thoughts.length > 0 && (
                              <ThinkingSteps steps={msg.thoughts} thinkingMs={msg.thinkingMs} live={msg.status === 'sent' || msg.status === 'dispatched'} />
                            )}
                            <ProgressiveMarkdown
                              content={msg.thoughts?.length && (msg.status === 'sent' || msg.status === 'dispatched') ? '' : msg.text}
                              animate={!!msg.jobId && (msg.status === 'streaming' || msg.status === 'final')}
                              activeFile={activeFile}
                              availableFiles={files}
                              allowApply={!isInFlightStatus(msg.status)}
                              onProposeWrite={handleProposeWriteFromChat}
                              onOpenFile={openFileAtLine}
                            />
                            <ReceivedFiles files={msg.files} fileErrors={msg.fileErrors} onNotice={inform} />
                            {msg.status === 'final' && msg.suggestions && msg.suggestions.items.length > 0 && msg.id === messages[messages.length - 1]?.id && (
                              <SuggestionChips
                                title={msg.suggestions.title}
                                items={msg.suggestions.items}
                                disabled={busy || !!inFlightChatMsg}
                                onPick={text => { setAgentMode(false); void sendMessage(text); }}
                              />
                            )}
                          </>
                        )}
                      </div>

                      {(msg.status === 'manual' || msg.status === 'error') && (
                        <div className="manual-action-card">
                          <div className="manual-card-header">
                            <Lightbulb size={15} />
                            <strong>{msg.status === 'error' ? t("Không gửi tự động được? 3 bước dự phòng:") : t("3 bước lấy kết quả thủ công:")}</strong>
                          </div>
                          <div className="manual-card-actions">
                            <button className="primary-button compact" onClick={() => copyPrepared(msg.preparedPrompt)}>
                              <Copy size={13} /> {t("1. Copy lại prompt")}
                            </button>
                            <button className="outline-button compact" onClick={() => openGemini('default')}>
                              <ExternalLink size={13} /> {t("2. Mở Gemini Web ↗")}
                            </button>
                            <button className="primary-button compact highlight" onClick={openManual}>
                              <ClipboardCopy size={13} /> {t("3. Dán câu trả lời vào đây")}
                            </button>
                          </div>
                        </div>
                      )}

                      {msg.included && msg.included.length > 0 && (
                        <ContextFilesBar files={msg.included} onOpenFile={p => void openFileAtLine(p)} />
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>

          {/* Unified Scientific Composer */}
          <div className="composer-area">
            <div className={`composer ${agentMode ? 'is-agent-mode' : ''} ${composerDrag ? 'is-dragging' : ''}`} {...composerDropProps}>
              <MusicRim />
              <TypingEdge />
              {!agentMode && activeSession && (
                <QueueList
                  items={chatQueue}
                  disabled={busy || !connection.connected}
                  note={!connection.connected ? t('Chờ extension kết nối.') : !inFlightChatMsg && !nextChatItem(chatQueue, messages, false) ? t('Đang tạm dừng.') : undefined}
                  onRunNext={inFlightChatMsg ? undefined : () => void sendChatQueued(chatQueue[0])}
                  onSendNow={inFlightChatMsg ? id => { const item = chatQueue.find(q => q.id === id); if (item) void sendChatQueued(item); } : undefined}
                  onRemove={id => editChatQueue(activeSession.id, list => list.filter(q => q.id !== id))}
                  onClear={() => editChatQueue(activeSession.id, () => [])}
                />
              )}
              <DropOverlay show={composerDrag} />
              {/* Top Strip inside Composer: Pinned File & Prepared Context */}
              {editingFromId && (
                <div className="composer-context-strip editing">
                  <div className="composer-pin-chip editing-chip">
                    <Pencil size={12} />
                    <span>{t("Đang sửa câu hỏi · gửi sẽ thay các tin nhắn từ câu đó trở đi")}</span>
                    <button
                      type="button"
                      className="pin-remove-btn"
                      onClick={() => { setEditingFromId(null); setQuestion(''); }}
                      title={t("Huỷ sửa (Esc)")}
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              )}
              {relatedFiles.length > 0 && (
                <div className="composer-context-strip related" aria-label={t('File có thể liên quan')}>
                  <span className="related-label">{t('Có thể liên quan:')}</span>
                  {relatedFiles.map(p => (
                    <button type="button" className="related-chip" key={p} onClick={() => pinRelated(p)} title={t('Ghim {path} vào câu hỏi', { path: p })}>
                      <Plus size={11} /><span>{p}</span>
                    </button>
                  ))}
                </div>
              )}
              {pinnedMentions.length > 0 && (
                <div className="composer-context-strip mentions">
                  {pinnedMentions.map(p => (
                    <div className="composer-pin-chip mention-chip" key={p} title={t('Luôn gửi kèm {path} trong ngữ cảnh', { path: p })}>
                      <AtSign size={12} />
                      {p.endsWith('/') ? <span><Folder size={12} /> {p}</span> :
                        <button type="button" className="pin-file-link" onClick={() => void openFileAtLine(p)}>{p}</button>}
                      <button type="button" className="pin-remove-btn" onClick={() => unpinMention(p)} title={t("Bỏ ghim")}>
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {hasFolderPin && folderPreview && sendsSource && <small role="status">{t('Thư mục ghim · {included} file chọn · {omitted} file lược · {characters} ký tự', { ...folderPreview })}</small>}
              {(!agentMode && (activeFile || prepared)) && (
                <div className="composer-context-strip">
                  {activeFile && (
                    <div className="composer-pin-chip">
                      <Pin size={12} />
                      <span>{t("Ưu tiên file:")}</span>
                      <button type="button" className="pin-file-link" onClick={() => openInspectorTab('preview')}>
                        {activeFile}
                      </button>
                      <button
                        type="button"
                        className="pin-remove-btn"
                        onClick={async () => { if (await confirmDiscardUnsaved()) { setActiveFile(''); setFileContent(''); setEditorContent(''); } }}
                        title={t("Bỏ ghim ưu tiên file này")}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )}
                  {prepared && (
                    <div className="composer-prepared-chip">
                      <CheckCircle2 size={12} />
                      <span>Đã gom <b>{prepared.included.length} file</b> ({(prepared.characters / 1000).toFixed(1)}k ký tự)</span>
                      <button type="button" onClick={() => copyPrepared()}>
                        <Copy size={11} /> Copy
                      </button>
                    </div>
                  )}
                </div>
              )}

              {mention && mentionResults.length > 0 && (
                <div className="mention-popup" role="listbox" aria-label={t("Chọn file hoặc thư mục để ghim")}>
                  <div className="mention-popup-header">
                    <AtSign size={12} /> {t("Ghim file hoặc thư mục")} <small>{t("↑↓ chọn · Enter/Tab ghim · Esc đóng")}</small>
                  </div>
                  {mentionResults.map((p, i) => {
                    const displayPath = p.replace(/\/$/, '');
                    const slash = displayPath.lastIndexOf('/');
                    return (
                      <button
                        type="button"
                        key={p}
                        role="option"
                        aria-selected={i === mentionIndex}
                        className={`mention-item ${i === mentionIndex ? 'active' : ''}`}
                        onMouseDown={e => { e.preventDefault(); pickMention(p); }}
                        onMouseEnter={() => setMentionIndex(i)}
                      >
                        {p.endsWith('/') ? <Folder size={13} /> : <FileCode2 size={13} />}
                        <span className="mention-name">{p.slice(slash + 1)}</span>
                        {slash > 0 && <span className="mention-dir">{p.slice(0, slash)}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
              {agentMode && carryHistory && (
                <div className="composer-tool-row">
                  <button
                    type="button"
                    className="gt-chip chat-carry-chip"
                    onClick={() => setChatCarryId(null)}
                    aria-label={t('Bỏ kèm lịch sử Chat')}
                    title={t('Lần giao việc kế tiếp sẽ gửi kèm {n} tin nhắn của cuộc trò chuyện này để Agent tiếp tục từ đó. Bấm để bỏ.', { n: carryHistory.messages.length })}
                  >
                    <span className="gt-chip-ico"><MessageSquare size={13} /></span>
                    <span className="chat-carry-label">{t('Kèm lịch sử Chat: {title}', { title: carryHistory.title || t('Cuộc trò chuyện chưa đặt tên') })}</span>
                    <span className="chat-carry-count">{t('{n} tin nhắn', { n: carryHistory.messages.length })}</span>
                    <X size={12} className="gt-chip-x" />
                  </button>
                </div>
              )}
              {!agentMode && geminiTool && (
                <div className="composer-tool-row">
                  <GeminiToolChip tool={geminiTool} onClear={() => setGeminiTool('')} />
                  {!connection.connected && <span className="composer-note">{t("Extension chưa kết nối: công cụ chỉ dùng được khi gửi qua Gemini Web.")}</span>}
                </div>
              )}
              <AttachmentStrip
                files={composerFiles}
                onRemove={removeComposerFile}
                note={!agentMode && !connection.connected && composerFiles.some(f => f.kind === 'image') ? t("Extension chưa kết nối: ảnh chưa gửi được.") : undefined}
              />
              {mention && mentionResults.length === 0 && (
                <div className="mention-popup empty">{t('Không có đường dẫn khớp “{query}”', { query: mention.query })}</div>
              )}
              <textarea
                ref={textAreaRef}
                placeholder={
                  !workspace
                    ? t("Hãy mở một thư mục dự án ở góc trên bên trái để bắt đầu…")
                    : agentMode
                    ? t('Giao việc cho Agent… (@ để ghim file hoặc thư mục)')
                    : t('Hỏi bất cứ điều gì về dự án… (@ để ghim file hoặc thư mục)')
                }
                disabled={!workspace || busy}
                value={question}
                onChange={handleQuestionChange}
                onKeyDown={handleComposerKey}
                onPaste={onComposerPaste}
                onClick={e => refreshMention(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)}
                onBlur={() => setMention(null)}
                rows={3}
                aria-label={t("Câu hỏi cho Gemini")}
              />

              <div className="composer-actions">
                <div className="composer-hints">
                  {/* Primary Mode Switch: Chat vs Agent */}
                  <div className="mode-seg" role="group" aria-label={t("Chế độ làm việc")}>
                    <button
                      type="button"
                      className={!agentMode ? 'on' : ''}
                      onClick={() => setAgentMode(false)}
                      title={`${t('Chat: Hỏi đáp chỉ đọc với ngữ cảnh BM25 tự động')} (${shortcutHint('agentMode')})`}
                    >
                      <LockKeyhole size={12} />
                      <span>Chat</span>
                    </button>
                    <button
                      type="button"
                      className={agentMode ? 'on agent' : ''}
                      onClick={switchToAgent}
                      title={`${t('Agent: Đọc file, lập kế hoạch, sửa file và chạy lệnh')} (${shortcutHint('agentMode')})`}
                    >
                      <Bot size={13} />
                      <span>Agent</span>
                    </button>
                  </div>

                  {/* Secondary Contextual Controls */}
                  {!agentMode ? (
                    <div className="chip-dropdown-wrapper">
                      <button
                        type="button"
                        className="lens-chip-btn"
                        onClick={e => {
                          e.stopPropagation();
                          setShowModeMenu(prev => !prev);
                        }}
                        title={t("Chọn góc nhìn phân tích chuyên biệt cho chế độ Chat")}
                      >
                        {modeIcon(analysisMode)}
                        <span>{t(currentAnalysisDef.shortLabel)}</span>
                        <ChevronDown size={11} />
                      </button>

                      {showModeMenu && (
                        <div className="chip-dropdown-menu composer-menu-up" onClick={e => e.stopPropagation()}>
                          <div className="dropdown-menu-header">{t("Góc nhìn phân tích (Chế độ Chat)")}</div>
                          {ANALYSIS_MODES.map(m => (
                            <button
                              key={m.id}
                              type="button"
                              className={`dropdown-menu-item ${analysisMode === m.id ? 'active' : ''}`}
                              onClick={() => { setAnalysisMode(m.id); setShowModeMenu(false); }}
                            >
                              {modeIcon(m.id)}
                              <div className="item-text">
                                <strong>{t(m.label)}</strong>
                                <small>{t(m.desc)}</small>
                              </div>
                              {analysisMode === m.id && <Check size={14} className="item-check" />}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <AgentBackendPicker value="gemini" onChange={chooseAgentBackend} disabled={!workspace} />
                      <label
                        className="auto-edit"
                        title={t("Khi bật, các thao tác tạo/sửa/xoá file của Agent được tự áp dụng (có lưu checkpoint hoàn tác).")}
                      >
                        <input
                          type="checkbox"
                          checked={agentAuto}
                          onChange={e => { setAgentAuto(e.target.checked); void window.studio.agentFor(activeAgentId).setPolicy({ autoEdits: e.target.checked }); }}
                        />
                        <span>{t("Tự ghi file")}</span>
                      </label>
                      <label
                        className={`auto-edit ${agentFullAuto ? 'is-danger' : ''}`}
                        title={t("Toàn quyền: Agent tự chạy lệnh terminal (run_command, tiến trình nền) mà không hỏi. Lệnh phá huỷ (xoá ngoài dự án, format, ép push…) vẫn luôn hỏi. Commit git và xem trước web vẫn cần duyệt.")}
                      >
                        <input
                          type="checkbox"
                          checked={agentFullAuto}
                          onChange={e => { setAgentFullAuto(e.target.checked); void window.studio.agentFor(activeAgentId).setPolicy({ autoExec: e.target.checked }); }}
                        />
                        <span>{t("Tự chạy lệnh")}</span>
                      </label>
                    </>
                  )}
                </div>

                <div className="composer-buttons">
                  {agentMode ? (
                    <AttachButton
                      disabled={!workspace || busy}
                      count={composerFiles.length}
                      onPick={list => void addComposerFiles(list)}
                      title={t("Đính kèm ảnh chụp lỗi hoặc tệp văn bản cho Agent (dán Ctrl+V / kéo thả cũng được)")}
                    />
                  ) : (
                    <GeminiToolsMenu
                      tool={geminiTool}
                      onTool={setGeminiTool}
                      personal={personalIntel}
                      onPersonal={setPersonalIntel}
                      onPickFiles={list => void addComposerFiles(list)}
                      onUploadSource={(src: UploadSource) => {
                        const api = window.studio.uploadSource;
                        if (!api) { inform('Bản Amee này chưa hỗ trợ mở bộ chọn trong tab Gemini.'); return; }
                        void api(src).then(r => { if (!r.ok) inform(r.error || 'Không mở được bộ chọn tệp.'); else inform('Đang mở bộ chọn trong tab Gemini…'); }).catch(err => inform(normalizedError(err)));
                      }}
                      connected={connection.connected}
                      disabled={!workspace || busy}
                    />
                  )}
                  {/* Luôn hiện ở chế độ Agent (0% khi chưa mở chat Gemini nào, ví dụ ngay sau khi app khởi động lại) để vòng % không biến mất. */}
                  {agentMode && agentCtx && (
                    <ContextIndicator
                      context={agentCtx.context}
                      canRotate={agentCtx.status !== 'running' && agentCtx.status !== 'waiting_approval'}
                      onRotate={() => { void window.studio.agentFor(activeAgentId).rotateNext().then(st => setAgentCtx({ context: st.context, status: st.status })).catch(() => undefined); }}
                    />
                  )}
                  <ComposerModelPicker
                    connected={connected}
                    modelState={modelState}
                    onSelectModel={id => handleSelectModel(id as ModelOption)}
                    onSelectThinking={handleSelectThinking}
                    onScan={handleScanModels}
                  />
                  {!agentMode && (
                    <div className="chip-dropdown-wrapper">
                      <button
                        type="button"
                        className="toolbar-action subtle icon-only"
                        onClick={e => { e.stopPropagation(); setShowManualMenu(v => !v); }}
                        title={t("Dùng Gemini Web thủ công (copy/paste)")}
                        aria-label={t("Dùng Gemini Web thủ công (copy/paste)")}
                        aria-expanded={showManualMenu}
                      >
                        <ClipboardCopy size={14} />
                      </button>
                      {showManualMenu && (
                        <div className="chip-dropdown-menu composer-menu-up manual-menu" onClick={e => e.stopPropagation()}>
                          <div className="dropdown-menu-header">{t("Thủ công (không cần extension)")}</div>
                          <button
                            type="button"
                            className="dropdown-menu-item"
                            disabled={!workspace || !question.trim() || busy}
                            onClick={() => { setShowManualMenu(false); void prepareDraft(); }}
                          >
                            <WandSparkles size={14} />
                            <div className="item-text">
                              <strong>{t("Soạn context")}</strong>
                              <small>{t("Soạn prompt kèm ngữ cảnh các file liên quan và copy vào clipboard")}</small>
                            </div>
                          </button>
                          <button
                            type="button"
                            className="dropdown-menu-item"
                            onClick={() => { setShowManualMenu(false); openManual(); }}
                          >
                            <ClipboardCopy size={14} />
                            <div className="item-text">
                              <strong>{t("Dán câu trả lời thủ công")}</strong>
                              <small>{t("Dán câu trả lời thủ công từ Gemini Web")}</small>
                            </div>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {inFlightChatMsg && !agentMode && (
                    <button
                      type="button"
                      className="toolbar-action danger"
                      onClick={() => void handleCancelChatJob(inFlightChatMsg.jobId)}
                      title={t("Huỷ câu hỏi đang chờ phản hồi")}
                    >
                      <Square size={12} />
                      <span>{t("Dừng")}</span>
                    </button>
                  )}

                   {agentMode && activeAgentWorking && (
                    <button
                      type="button"
                      className="toolbar-action danger"
                      onClick={() => { void window.studio.agentFor(activeAgentId).cancel().catch(err => setError(normalizedError(err))); }}
                      title={t("Dừng Agent đang chạy")}
                    >
                      <Square size={12} />
                      <span>{t("Dừng")}</span>
                    </button>
                  )}
                  {agentMode && !activeAgentWorking && window.studio.agentFor(activeAgentId).queue && (
                    <button
                      type="button"
                      className="toolbar-action subtle"
                      disabled={!workspace || !question.trim() || busy}
                      onClick={() => {
                        const q = question.trim();
                        if (!q) return;
                        void window.studio.agentFor(activeAgentId).queue!(q)
                          .then(() => { setQuestion(''); setMention(null); inform(t("Đã thêm nhiệm vụ vào hàng đợi nối tiếp.")); })
                          .catch(err => setError(normalizedError(err)));
                      }}
                      title={t("Thêm vào hàng đợi để xếp sẵn nhiều chặng nối tiếp")}
                    >
                      <ListPlus size={13} />
                      <span>{t("Hàng đợi")}</span>
                    </button>
                  )}
                  {composerWorking && (
                    <SendModeToggle
                      mode={sendMode}
                      nowHint={agentMode
                        ? t('Ngắt câu trả lời đang chờ và gửi ngay. Thao tác đang chạy vẫn chạy nốt.')
                        : t('Dừng câu trả lời hiện tại và gửi ngay.')}
                    />
                  )}
                  <button
                    type="button"
                    className={`send-button-pill ${agentMode ? 'agent' : ''}`}
                    onClick={() => void sendMessage()}
                    disabled={!workspace || !question.trim() || busy}
                    aria-label={composerWorking ? (sendMode === 'now' ? t('Gửi ngay') : t('Xếp hàng')) : agentMode ? t("Giao việc cho Agent") : t("Gửi câu hỏi")}
                    title={composerWorking ? (sendMode === 'now' ? t('Gửi ngay (Enter)') : t('Xếp hàng (Enter)')) : agentMode ? t("Giao việc cho Agent (Enter)") : t("Gửi câu hỏi (Enter)")}
                  >
                    {busy ? <LoaderCircle size={15} className="spin" /> : composerWorking && sendMode === 'queue' ? <ListPlus size={15} /> : <ArrowUp size={15} />}
                    <span>{composerWorking && sendMode === 'queue' ? t("Xếp hàng") : agentMode && !composerWorking ? t("Giao Agent") : t("Gửi")}</span>
                  </button>
                </div>
              </div>
            </div>

          </div>
          </>)}
        </main>

        {/* Right Sidebar: 4-Tab Scientific Inspector */}
        {rightInspectorOpen && (
          <aside className="inspector" aria-label={t("Bảng công cụ chi tiết")}>
            <div className="inspector-top">
              <div className="inspector-tabs" role="tablist" aria-label="Tab Inspector">
                <button
                  role="tab"
                  aria-selected={inspectorTab === 'preview'}
                  className={inspectorTab === 'preview' ? 'selected' : ''}
                  onClick={() => setInspectorTab('preview')}
                  title={`${t('Mở bảng Xem trước')} (${shortcutHint('preview')})`}
                >
                  <FileCode2 size={13} />
                  <span>{t("Mã nguồn")}</span>
                  {hasUnsavedChanges && <span className="tiny-dot-amber" />}
                </button>
                <button
                  role="tab"
                  aria-selected={inspectorTab === 'agent'}
                  className={inspectorTab === 'agent' ? 'selected' : ''}
                  onClick={() => setInspectorTab('agent')}
                  title={`${t('Mở bảng Agent')} (${shortcutHint('agent')})`}
                >
                  <Bot size={13} />
                  <span>Agent</span>
                  {agentPendingCount > 0 ? (
                    <span className="tab-badge-amber" title={`${agentPendingCount} thao tác đang chờ bạn duyệt`}>{agentPendingCount}</span>
                  ) : agentRunning ? (
                    <span className="tiny-dot-cyan" title={t("Agent đang làm việc")} />
                  ) : null}
                </button>
                <button
                  role="tab"
                  aria-selected={inspectorTab === 'bridge'}
                  className={inspectorTab === 'bridge' ? 'selected' : ''}
                  onClick={() => setInspectorTab('bridge')}
                  title={`${t('Mở bảng Kết nối')} (${shortcutHint('bridge')})`}
                >
                  <PlugZap size={13} />
                  <span>{t("Kết nối")}</span>
                  {connected && <span className="tiny-dot-green" />}
                </button>
                <button
                  role="tab"
                  aria-selected={inspectorTab === 'settings'}
                  className={inspectorTab === 'settings' ? 'selected' : ''}
                  onClick={() => setInspectorTab('settings')}
                  title={`${t('Mở Cài đặt')} (${shortcutHint('settings')})`}
                >
                  <SlidersHorizontal size={13} />
                  <span>{t("Cài đặt")}</span>
                </button>
              </div>
            </div>

            {inspectorTab === 'preview' ? (
              <div className="preview-pane">
                {activeFile ? (
                  <>
                    <div className="preview-path">
                      <FileCode2 size={14} />
                      <span title={activeFile}>{activeFile}</span>
                      {hasUnsavedChanges && (
                        <span className="unsaved-badge" title={t("Có thay đổi chưa lưu")}>{t("● Chưa lưu")}</span>
                      )}
                      <div className="preview-toggle-group">
                        {/\.(md|markdown|txt)$/i.test(activeFile) && (
                          <button
                            className={previewMode === 'preview' ? 'active' : ''}
                            onClick={() => setPreviewMode('preview')}
                            title={t("Xem định dạng văn bản")}
                          >
                            {t("Đọc")}
                          </button>
                        )}
                        <button
                          className={previewMode === 'code' ? 'active' : ''}
                          onClick={() => setPreviewMode('code')}
                          title={t("Xem mã nguồn có số dòng")}
                        >
                          {t("Mã")}
                        </button>
                        <button
                          className={`edit-toggle-btn ${previewMode === 'edit' ? 'active' : ''}`}
                          onClick={() => setPreviewMode('edit')}
                          title={t("Chỉnh sửa trực tiếp file này (có tạo checkpoint hoàn tác)")}
                        >
                          <Edit3 size={11} />
                          {t("Sửa")}
                        </button>
                      </div>

                      {previewMode === 'edit' ? (
                        <div className="preview-edit-actions">
                          <button
                            className="save-file-btn"
                            disabled={!hasUnsavedChanges || isSavingFile}
                            onClick={() => void handleSaveActiveFile()}
                            title={`${t('Lưu file đang sửa')} (${shortcutHint('save')})`}
                          >
                            {isSavingFile ? <LoaderCircle size={12} className="spin" /> : <Save size={12} />}
                            <span>{t("Lưu")}</span>
                          </button>
                          {hasUnsavedChanges && (
                            <button
                              className="revert-file-btn"
                              onClick={() => setEditorContent(fileContent)}
                              title={t("Khôi phục về nội dung đang lưu trên đĩa")}
                            >
                              <Undo size={12} />
                            </button>
                          )}
                        </div>
                      ) : (
                        <button className="icon-button" aria-label={t("Copy nội dung file")} title={t("Sao chép toàn bộ file này")} onClick={copyFile}>
                          <Copy size={14} />
                        </button>
                      )}
                    </div>

                    {previewMode === 'edit' ? (
                      <div className="preview-editor-container">
                        <div className="preview-editor-gutter" ref={editorGutterRef} aria-hidden="true">
                          {Array.from({ length: editorLines }, (_, idx) => (
                            <div key={idx}>{idx + 1}</div>
                          ))}
                        </div>
                        <textarea
                          className="preview-editor-textarea"
                          value={editorContent}
                          onChange={e => setEditorContent(e.target.value)}
                          onKeyDown={handleEditorKeyDown}
                          onScroll={handleEditorScroll}
                          spellCheck={false}
                          autoCapitalize="off"
                          autoComplete="off"
                          autoCorrect="off"
                          placeholder={t("Nhập hoặc chỉnh sửa mã nguồn trực tiếp tại đây...")}
                        />
                      </div>
                    ) : previewMode === 'preview' && /\.(md|markdown|txt)$/i.test(activeFile) ? (
                      <div className="preview-markdown-container">
                        <MarkdownRenderer
                          content={fileContent}
                          activeFile={activeFile}
                          availableFiles={files}
                          allowApply={false}
                          onOpenFile={p => void openFileAtLine(p)}
                        />
                      </div>
                    ) : (
                      <div className="preview-code" ref={previewCodeRef} aria-label="File preview">
                        <pre>
                          {previewLines.map((line, index) => {
                            const ln = index + 1;
                            const isHit = highlightedLine === ln;
                            return (
                              <span
                                key={`${activeFile}:${index}`}
                                data-line={ln}
                                className={`code-line${isHit ? ' highlighted' : ''}`}
                                onClick={() => setHighlightedLine(cur => (cur === ln ? null : ln))}
                              >
                                <i>{ln}</i>
                                <span>{line || ' '}</span>
                              </span>
                            );
                          })}
                        </pre>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="preview-empty">
                    <div className="preview-empty-graphic"><Code2 size={30} /></div>
                    <strong>{t("Chưa chọn file mã nguồn")}</strong>
                    <span>{t("Chọn bất kỳ file nào ở cây thư mục bên trái hoặc bấm vào tên file trong tin nhắn để xem và sửa trực tiếp.")}</span>
                  </div>
                )}

                <div className="inspector-info">
                  <div className="inspector-info-row"><span>{t("Dự án")}</span><b>{workspace?.name || '—'}</b></div>
                  <div className="inspector-info-row"><span>{t("Đã lập chỉ mục")}</span><b>{files.length} files{workspace?.truncated ? ' (cắt)' : ''}</b></div>
                  {activeFile && (
                    <div className="inspector-info-row">
                      <span>{previewMode === 'edit' ? t("Đang soạn") : t("Chi tiết file")}</span>
                      <b>
                        {previewMode === 'edit'
                          ? `${editorLines} dòng · ${editorContent.length.toLocaleString('vi-VN')} ký tự`
                          : `${previewLines.length} dòng · ${shortBytes(files.find(f => f.path === activeFile)?.size || 0)}`}
                      </b>
                    </div>
                  )}
                </div>
              </div>
            ) : inspectorTab === 'agent' ? (
              <AgentPanel
                key={`tools-${workspace?.root}-${activeAgentId}`}
                layout="tools"
                folders={extraFolders}
                dockRequest={projectDock}
                sessionId={activeAgentId}
                connected={connected}
                workspaceOpen={!!workspace}
                onToast={inform}
                onFilesChanged={refreshWorkspace}
                onOpenFileInStudio={(rel: string, line?: number) => void openFileAtLine(rel, line)}
                onDelegateToCli={p => { delegateToCli(p); inform(t("Đã chuyển kế hoạch sang khung CLI — bấm Gửi để thực thi.")); }}
              />
            ) : inspectorTab === 'bridge' ? (
              <div className="bridge-pane">
                <div className="connection-card">
                  <div>
                    <span className={'connection-dot ' + (connected ? 'online' : '')} />
                    <strong>{connected ? 'Extension đã kết nối sẵn sàng' : 'Chưa kết nối Extension trình duyệt'}</strong>
                  </div>
                  <small>{connection.url}{connection.appVersion ? ` · Amee v${connection.appVersion}` : ''}</small>
                  {connection.extension && connection.extension.status !== 'unknown' && (
                    <small className={'bridge-compat ' + connection.extension.status} role="status">
                      {connection.extension.status === 'ok' && `Extension khớp phiên bản (v${connection.extension.version}, giao thức ${connection.extension.protocol}) ✓`}
                      {connection.extension.status === 'outdated' && `Extension CŨ${connection.extension.version ? ` (v${connection.extension.version})` : ''}: chạy scripts\\windows\\cap-nhat-extension.bat rồi bấm Reload ở trang extensions của trình duyệt.`}
                      {connection.extension.status === 'newer' && `Extension mới hơn Amee (v${connection.extension.version}): hãy cập nhật ứng dụng Amee.`}
                    </small>
                  )}
                  {(connection.competingClients || 0) > 1 && (
                    <small className="bridge-compat outdated" role="status">
                      {t("Đang có {count} tab/trình duyệt Gemini cùng mở extension. Amee đã ghim phiên vào tab đang chạy, nhưng nên đóng bớt tab thừa.", { count: connection.competingClients || 2 })}
                    </small>
                  )}
                </div>

                {/* Live Model Sync Control Card */}
                <SelectorRepair connected={connected && connection.extension?.status === 'ok'} />
                <GeminiUsageCard connected={connected} />
                <ModelSyncCard
                  connected={connected}
                  modelState={modelState}
                  selectedModel={selectedModel}
                  onSelectModel={handleSelectModel}
                  onScanModels={handleScanModels}
                />

                <div className="bridge-setup-box">
                  <h4>Thiết lập nhanh Extension (1 lần duy nhất)</h4>
                  <div className="bridge-steps">
                    <div><span>1</span><p>Mở thư mục Extension đi kèm ứng dụng trên máy</p></div>
                    <div><span>2</span><p>Mở <code>edge://extensions</code> hoặc <code>chrome://extensions</code> → Bật Developer mode → Load unpacked</p></div>
                    <div><span>3</span><p>Copy mã kết nối (Pairing JSON) bên dưới và dán vào popup Extension</p></div>
                    <div><span>4</span><p>Mở tab <code>gemini.google.com</code> và giữ mở khi làm việc</p></div>
                  </div>

                  <div className="bridge-actions-stack">
                    <button className="primary-button full" onClick={copyPairInfo}>
                      <KeyRound size={14} /> Copy mã kết nối (Pairing JSON)
                    </button>
                    <button className="outline-button full" onClick={showExtension}>
                      <FolderOpen size={14} /> Mở thư mục Extension trên máy
                    </button>
                    <div className="bridge-browser-row">
                      <button className="ghost-button compact" onClick={() => openGemini('edge')}>
                        <Globe2 size={13} /> Mở bằng Edge ↗
                      </button>
                      <button className="ghost-button compact" onClick={() => openGemini('chrome')}>
                        <Globe2 size={13} /> Mở bằng Chrome ↗
                      </button>
                    </div>
                  </div>
                </div>

                <div className="bridge-warning">
                  <ShieldCheck size={16} />
                  <span>Cầu nối cục bộ 127.0.0.1 bảo vệ bằng token 256-bit. Không thu thập cookie Google, không gọi API nội bộ trái phép.</span>
                </div>
              </div>
            ) : (
              <div className="settings-pane-wrap">
                <SettingsPanel onUiLanguage={changeLanguage} shortcuts={shortcuts} onShortcutsChange={changeShortcuts} onOpenShortcuts={() => setShortcutsOpen(true)} />
              </div>
            )}

            <div className="inspector-footer">
              <TerminalSquare size={14} />
              {agentMode
                ? (agentFullAuto
                  ? <span>Lệnh hệ thống: <strong>tự chạy</strong> · lệnh nguy hiểm vẫn hỏi duyệt</span>
                  : <span>Lệnh hệ thống: <strong>luôn cần bạn duyệt</strong> trước khi chạy</span>)
                : <span>Chế độ Chat: <strong>chỉ đọc</strong> · Mọi đề xuất ghi đều qua Diff</span>}
            </div>
            <MusicCanvas kind="strip" />
          </aside>
        )}
      </div>

      <div className="toast-stack">
        {error && <div className="toast error" role="alert">
          <CircleAlert size={18} /><span>{error}</span>
          <button onClick={clearError} aria-label={t('Đóng lỗi')}><X size={14} /></button>
        </div>}
        {toast && <div className="toast success" role="status">
          <CheckCircle2 size={18} /><span>{toast}</span>
          <button onClick={() => setToast('')} aria-label={t('Đóng thông báo')}><X size={14} /></button>
        </div>}
      </div>

      {/* Manual Reply Importer Modal */}
      {manualOpen && (
        <div className="modal-backdrop" onClick={closeManual} role="presentation">
          <div className="modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Dán câu trả lời Gemini">
            <div className="modal-head">
              <div>
                <h3>Nhập phản hồi từ Gemini Web</h3>
                <p>Dùng khi gửi prompt thủ công và muốn lưu câu trả lời về Amee để xem định dạng Markdown hoặc áp dụng code vào file.</p>
              </div>
              <button className="icon-button" onClick={closeManual} aria-label={t("Đóng")}><X size={18} /></button>
            </div>

            <div className="modal-quick-actions">
              <button className="ghost-button compact" onClick={pasteFromClipboard}>
                <ClipboardCopy size={13} /> ⚡ Dán nhanh từ Clipboard
              </button>
              <span className="modal-hint-key">Phím tắt: Ctrl + Enter để lưu</span>
            </div>

            <textarea
              value={manualReply}
              onChange={handleManualReplyChange}
              onKeyDown={e => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void importManual();
                }
              }}
              placeholder="Dán câu trả lời mà Gemini Web đã phản hồi vào đây..."
              rows={11}
            />

            <div className="modal-actions">
              <button className="outline-button" onClick={closeManual}>{t("Hủy")}</button>
              <button className="primary-button" disabled={!manualReply.trim()} onClick={importManual}>
                <Send size={15} /> Lưu &amp; Hiển thị câu trả lời
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chat History Drawer */}
      <ChatHistoryDrawer
        isOpen={historyDrawerOpen}
        onClose={() => setHistoryDrawerOpen(false)}
        sessions={sessions}
        activeSessionId={activeSessionId}
        currentWorkspaceRoot={workspace?.root}
        currentWorkspaceName={activeProject?.name || workspace?.name}
        currentProjectFolders={activeProject?.folders}
        onSelectSession={handleSelectSession}
        onNewChat={handleNewChat}
        onRenameSession={handleRenameSession}
        onDeleteSession={handleDeleteSession}
        onClearAllSessions={handleClearAllSessions}
        onImportSessions={handleImportSessions}
        onArchive={(id, archived) => changeChatFlags([id], { archived })}
        onToast={inform}
      />

      {historyPreview && <div className="modal-backdrop" onClick={() => setHistoryPreview(null)}>
        <section className="modal" role="dialog" aria-label={historyPreview.title} aria-modal="true" onClick={e => e.stopPropagation()}>
          <h3>{historyPreview.title}</h3><p>{t('Bản ghi của phiên worktree đã đóng.')}</p>
          <pre style={{overflow: 'auto', whiteSpace: 'pre-wrap', maxHeight: '60vh'}}>{historyPreview.text}</pre>
          <button autoFocus onClick={() => setHistoryPreview(null)}>{t('Đóng')}</button>
        </section>
      </div>}
      {window.studio.projects && <ProjectManager
        history={workHistory}
        onOpenWork={(project, row) => openRegisteredProject(project.id, row.root, false, undefined, undefined, row)}
        open={projectManager !== null}
        selectedId={projectManager?.id}
        library={projectLibrary}
        sessions={sessions}
        activeSessionId={activeSessionId}
        api={window.studio.projects}
        onClose={() => setProjectManager(null)}
        onLibrary={setProjectLibrary}
        onAdd={chooseWorkspace}
        onOpen={openRegisteredProject}
        onOpenChat={handleSelectSession}
        onRenameChat={handleRenameSession}
        onChatFlags={changeChatFlags}
        onMoveChat={moveProjectChat}
        onRemove={removeProject}
        onRun={async (id, index) => {
          await window.studio.projects?.runAction(id, index);
          openProjectDock('terminal');
        }}
        onRules={async id => {
          const opened = await openRegisteredProject(id);
          if (opened) openProjectDock('rules');
          return opened;
        }}
      />}

      {/* Onboarding / Guided Walkthrough Modal */}
      <OnboardingModal
        shortcuts={shortcuts}
        isOpen={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
        onOpenFolder={chooseWorkspace}
        onCopyPairInfo={copyPairInfo}
        onShowExtension={showExtension}
        onOpenGemini={openGemini}
        onSelectPrompt={handleSelectPrompt}
        isConnected={connected}
        bridgeUrl={connection.url}
        hasWorkspace={!!workspace}
        workspaceName={workspace?.name}
        initialTab={onboardingTab}
        selectedModel={selectedModel}
        onSelectModel={handleSelectModel}
        selectedMode={analysisMode}
        onSelectMode={setAnalysisMode}
      />
      <ShortcutDialog open={shortcutsOpen} shortcuts={shortcuts} onClose={() => setShortcutsOpen(false)} />
    </div>
    </ReplyProject.Provider>
  );
}

/** Lời chào theo giờ trong ngày cho màn hình chào. */
function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 5) return t("Khuya rồi, cùng làm nốt nhé");
  if (h < 11) return t("Chào buổi sáng");
  if (h < 14) return t("Chào buổi trưa");
  if (h < 18) return t("Chào buổi chiều");
  return t("Chào buổi tối");
}

export default function App() {
  return (
    <ErrorBoundary>
      <ConfirmProvider><MainApp /></ConfirmProvider>
    </ErrorBoundary>
  );
}
