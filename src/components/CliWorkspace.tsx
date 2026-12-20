import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, KeyboardEvent } from 'react';
import { ArrowUp, ChevronRight, ChevronsDownUp, FileText, Image as ImageIcon, ListPlus, LoaderCircle, RefreshCw, Square, Users, Zap } from 'lucide-react';
import type { CliItem, CliKind, CliModels, CliProfile, CliSessionState } from '../types';
import { QuotaBars } from './CliQuota';
import { MusicArt, MusicRim } from '../music/MusicArt';
import { TypingEdge } from '../effects/WorkEffects';
import { CliContext } from './CliContext';
import { quotaLeft, useCliQuotas, useNow } from '../utils/cliQuota';
import { ProgressiveMarkdown } from './ProgressiveText';
import { SuggestionChips } from './ResponseExtras';
import { useFollowOutput } from './useFollowOutput';
import { t, getUiLanguage } from '../i18n';
import { groupLabel, groupTranscript, pinnedPlan, shortCommand, summarizeGroup, toolKind } from '../utils/cliTranscript';
import { ChangeRow, ChangeSummary, ToolIcon } from './CliChanges';
import { PlanChecklist } from './PlanChecklist';
import { AttachButton, AttachmentStrip, DropOverlay } from './ComposerAttachments';
import { dragHasFiles, filesFromClipboard, readFiles, revokeAll, toPayload, type ComposerFile } from '../utils/attachments';
import { QueueList, SendModeToggle } from './SendQueue';
import { modeForKey, useSendMode, type SendMode } from '../utils/sendMode';
import { AgentBackendPicker } from './AgentBackendPicker';
import { pickProfileForKind } from '../utils/agentBackend';
import { followSwitch, isBlankSession, rememberSessionProfile, sessionProfileId } from '../utils/cliSessions';
import { CliSetupGuideModal } from './CliSetupGuide';
import { CliProfilesDashboard } from './CliProfilesDashboard';
import { takeFirstGuide, type GuideKind } from '../utils/cliGuide';
import './CliWorkspace.css';

// profileId = mặc định cho phiên mới; bySession = profile riêng của từng phiên (phiên này đổi CLI không kéo phiên khác theo).
interface Prefs { profileId: string; bySession: Record<string, string>; switchSeen?: Record<string, number>; model: Record<string, string>; effort: Record<string, string>; speed: Record<string, boolean>; }
const PREFS_KEY = 'gps.cliPrefs';
function readPrefs(key: string): Prefs {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) || window.localStorage.getItem(PREFS_KEY) || '{}');
    const bySession: Record<string, string> = {};
    if (v.bySession && typeof v.bySession === 'object') for (const [k, id] of Object.entries(v.bySession)) if (typeof id === 'string') bySession[k] = id;
    return { profileId: typeof v.profileId === 'string' ? v.profileId : '', bySession, switchSeen: v.switchSeen && typeof v.switchSeen === 'object' ? v.switchSeen : {}, model: v.model && typeof v.model === 'object' ? v.model : {}, effort: v.effort && typeof v.effort === 'object' ? v.effort : {}, speed: v.speed && typeof v.speed === 'object' ? v.speed : {} };
  } catch { return { profileId: '', bySession: {}, model: {}, effort: {}, speed: {} }; }
}
function writePrefs(key: string, p: Prefs) { try { window.localStorage.setItem(key, JSON.stringify(p)); } catch { /* bỏ qua */ } }

const EFFORT_LABEL: Record<string, string> = { low: 'Thấp', medium: 'Vừa', high: 'Cao', xhigh: 'Rất cao', max: 'Tối đa', ultra: 'Ultra', minimal: 'Tối thiểu', none: 'Không' };
const KIND_NAME: Record<CliKind, string> = { codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' };
const KINDS: CliKind[] = ['codex', 'agy', 'opencode'];

function errText(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
const ItemView = memo(function ItemView({ item, fresh }: { item: CliItem; fresh: boolean }) {
  const [open, setOpen] = useState(false);
  switch (item.role) {
    case 'user':
      return (
        <div className="cli-item user">
          <div className="cli-user-text">{item.text}</div>
          {item.attachments && item.attachments.length > 0 && (
            <div className="msg-atts">
              {item.attachments.map((a, i) => (
                <span key={i} className="msg-att" title={`${a.name} · ${a.kind === 'image' ? 'ảnh' : 'văn bản'}`}>
                  {a.kind === 'image' ? <ImageIcon size={11} /> : <FileText size={11} />}<span>{a.name}</span>
                </span>
              ))}
            </div>
          )}
          {item.meta && <div className="cli-item-meta">{item.meta}</div>}
        </div>
      );
    case 'assistant':
      if (!(item.text || '').trim()) return null;
      return <div className="cli-item assistant"><ProgressiveMarkdown animate={item.status !== 'stopped' && item.status !== 'failed'} revealFrom={fresh ? '' : undefined} content={item.text || ''} /></div>;
    case 'thinking':
      return (
        <div className="cli-item thinking">
          <button type="button" className="cli-fold" onClick={() => setOpen(v => !v)}><ChevronRight size={12} className={open ? 'rot' : ''} /> <ToolIcon kind="think" /> {t('Suy nghĩ')}</button>
          {open && <div className="cli-thinking-text">{item.text}</div>}
        </div>
      );
    case 'tool':
      return (
        <div className={`cli-item tool st-${item.status || ''}`}>
          <button type="button" className="cli-fold" onClick={() => setOpen(v => !v)} disabled={!item.detail}>
            <ChevronRight size={12} className={open ? 'rot' : ''} />
            <ToolIcon kind={toolKind(item)} />
            <code className="cli-cmd" title={item.title}>{shortCommand(item.title || '')}</code>
            <span className="cli-st">{item.status === 'running' ? <LoaderCircle size={11} className="spin" /> : item.status === 'failed' ? `lỗi${typeof item.exitCode === 'number' ? ` (${item.exitCode})` : ''}` : item.status === 'stopped' ? 'đã dừng' : ''}</span>
          </button>
          {open && item.detail && <pre className="cli-out">{item.detail}</pre>}
        </div>
      );
    case 'file':
      return (
        <div className={`cli-item file st-${item.status || ''}`}>
          {(item.changes && item.changes.length ? item.changes : [{ path: item.title || '', kind: '' }]).map((c, i) => <ChangeRow key={i} change={c} status={item.status} />)}
        </div>
      );
    case 'changes':
      return <ChangeSummary changes={item.changes || []} total={item.total} />;
    case 'plan':
      return (
        <div className="cli-item plan">
          {(item.items || []).map((x, i) => <div key={i} className={x.done ? 'done' : ''}><span className="cli-check">{x.done ? '✓' : '○'}</span>{x.text}</div>)}
        </div>
      );
    case 'error':
      return <div className="cli-item error">{item.text}</div>;
    default:
      return <div className="cli-item info">{item.text}</div>;
  }
});

/** Nhóm các bước chạy lệnh / tìm web / suy nghĩ liên tiếp: mặc định thu gọn, bấm để xổ ra hoặc đóng lại. */
const ActivityGroup = memo(function ActivityGroup({ items, openedAt }: { items: CliItem[]; openedAt: number }) {
  const [open, setOpen] = useState(false);
  const s = summarizeGroup(items);
  const current = s.running ? [...items].reverse().find(it => it.status === 'running' && it.role === 'tool') : undefined;
  return (
    <div className={`cli-group ${open ? 'open' : ''} ${s.running ? 'running' : ''}`}>
      <button type="button" className="cli-group-head" onClick={() => setOpen(v => !v)} aria-expanded={open}>
        <ChevronRight size={12} className={open ? 'rot' : ''} />
        <span className="cli-group-label">{groupLabel(s, getUiLanguage())}</span>
        {!open && (current || s.last) && <code className="cli-group-last" title={(current || { title: s.last }).title}>{shortCommand((current ? current.title : s.last) || '')}</code>}
        <span className="cli-group-st">
          {s.failed > 0 && <span className="cli-group-fail">{t('{n} lỗi', { n: s.failed })}</span>}
          {s.running && <LoaderCircle size={11} className="spin" />}
        </span>
      </button>
      {open && (
        <div className="cli-group-body">
          {items.map(it => <ItemView key={it.id} item={it} fresh={it.at > openedAt} />)}
          <button type="button" className="cli-group-close" onClick={() => setOpen(false)}><ChevronsDownUp size={12} /> {t('Thu gọn')}</button>
        </div>
      )}
    </div>
  );
}, (a, b) => a.openedAt === b.openedAt && a.items.length === b.items.length && a.items.every((it, i) => it === b.items[i]));

function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h ? `${h}g ${String(m % 60).padStart(2, '0')}p` : m ? `${m}p ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}
const QUIET_MS = 60_000;
/** Dòng trạng thái khi đang chạy: thời gian đã chạy, và CLI im lặng bao lâu (phân biệt "đang làm lâu" với "đã treo"). */
function WorkingLine({ kind, startedAt, activeAt, pending }: { kind: string; startedAt: number; activeAt: number; pending: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const quiet = now - activeAt;
  return (
    <div className="cli-working" role="status">
      <LoaderCircle size={13} className="spin" />
      <span>{pending ? t('Đang dừng lượt hiện tại để gửi tin nhắn mới…') : t('{kind} đang làm việc…', { kind })}</span>
      {startedAt > 0 && <span className="cli-working-time">{duration(now - startedAt)}</span>}
      {!pending && activeAt > 0 && quiet > QUIET_MS && <span className="cli-working-time">· {t('chưa có tiến độ mới {time}', { time: duration(quiet) })}</span>}
    </div>
  );
}

export function CliWorkspace({ prefsKey = PREFS_KEY, sessionId, state, workspaceOpen, handoffPrompt, onConsumeHandoff, onToast, onFilesChanged, preferKind, onConsumePreferKind, onUseGemini, onNewSession, runningProfileIds = [] }: {
  prefsKey?: string;
  sessionId: string;
  state: CliSessionState | undefined;
  workspaceOpen: boolean;
  handoffPrompt?: { id: string; text: string } | null;
  onConsumeHandoff?: () => void;
  onToast: (msg: string) => void;
  onFilesChanged: () => void;
  /** Đổi sang CLI loại này (chọn từ "Chạy Agent bằng" ở khung nhập Agent). */
  preferKind?: { id: string; kind: CliKind } | null;
  onConsumePreferKind?: () => void;
  /** Có ⇒ hiện bộ chọn "Chạy Agent bằng"; chọn Gemini Web thì quay về Agent của Amee. */
  onUseGemini?: () => void;
  /** Mở một phiên CLI MỚI (chạy song song) với loại CLI này; phiên hiện tại giữ nguyên. */
  onNewSession?: (kind: CliKind) => void;
  /** Profile đang chạy ở mọi phiên CLI (hiện trong dashboard Profile). */
  runningProfileIds?: string[];
}) {
  const [profiles, setProfiles] = useState<CliProfile[]>([]);
  const [prefs, setPrefs] = useState<Prefs>(() => readPrefs(prefsKey));
  const [models, setModels] = useState<Record<string, CliModels | { error: string }>>({});
  const quotas = useCliQuotas();
  const now = useNow();
  const [panelOpen, setPanelOpen] = useState(false);
  const [guideKind, setGuideKind] = useState<GuideKind | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const scroll = useFollowOutput(state?.historyId);
  const [openedAt] = useState(Date.now);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const loadProfiles = useCallback((refresh = false) => {
    return window.studio.cli.profiles(refresh).then(setProfiles).catch(err => onToast(errText(err)));
  }, [onToast]);
  useEffect(() => { loadProfiles(); }, [loadProfiles]);
  useEffect(() => window.studio.cli.onProfiles?.(setProfiles), []);

  const profileId = sessionProfileId(prefs, sessionId, state?.profileId, profiles);
  const profile = profiles.find(p => p.id === profileId) || null;
  const updatePrefs = useCallback((patch: (p: Prefs) => Prefs) => setPrefs(prev => { const next = patch(prev); writePrefs(prefsKey, next); return next; }), [prefsKey]);

  // Amee vừa tự chuyển profile vì hết hạn mức: ô Profile đi theo, để tin nhắn sau nối tiếp đúng hội thoại ở tài khoản mới.
  const switched = state?.switched, usedModel = state?.model || '', usedEffort = state?.effort || '', usedSpeed = !!state?.speed;
  useEffect(() => {
    if (!switched) return;
    setPrefs(prev => { const next = followSwitch(prev, sessionId, switched, { model: usedModel, effort: usedEffort, speed: usedSpeed }); if (next !== prev) writePrefs(prefsKey, next); return next; });
  }, [switched, sessionId, prefsKey, usedModel, usedEffort, usedSpeed]);

  const loadModels = useCallback((id: string, refresh = false) => {
    window.studio.cli.models(id, refresh)
      .then(m => setModels(prev => ({ ...prev, [id]: m })))
      .catch(err => setModels(prev => ({ ...prev, [id]: { error: errText(err) } })));
  }, []);
  useEffect(() => {
    if (!profileId) return;
    if (!models[profileId]) loadModels(profileId);
  }, [profileId, models, loadModels]);

  // Hết lượt chạy: làm mới cây file (CLI đã có thể sửa file); hạn mức do main tự đọc lại.
  const prevStatus = useRef(state?.status);
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = state?.status;
    if (was === 'running' && state && state.status !== 'running') onFilesChanged();
  }, [state, onFilesChanged]);

  // Chọn loại CLI: giữ profile đang chọn nếu đúng loại, không thì profile đã đăng nhập đầu tiên của loại đó.
  const chooseKind = useCallback((kind: CliKind) => {
    const id = pickProfileForKind(profiles, kind, profileId);
    if (id) { if (id !== profileId) updatePrefs(p => rememberSessionProfile(p, sessionId, id)); return; }
    // Lần đầu: hướng dẫn cài đặt hiện trước, đóng lại là tới bảng Profile.
    onToast(t('Chưa có profile {kind} nào — thêm và đăng nhập trong bảng Profile.', { kind: KIND_NAME[kind] }));
    setPanelOpen(true);
    const first = takeFirstGuide(kind);
    if (first) setGuideKind(first);
  }, [profiles, profileId, sessionId, updatePrefs, onToast]);
  // Lần đầu một loại CLI hiện trong khung (chọn từ "Chạy Agent bằng", thanh trái, bảng Profile…) ⇒ tự mở hướng dẫn cài đặt + kết nối.
  const shownKind = profile?.kind;
  useEffect(() => {
    if (!shownKind) return;
    const first = takeFirstGuide(shownKind);
    if (first) setGuideKind(first);
  }, [shownKind]);
  useEffect(() => {
    if (!preferKind || !profiles.length) return;
    chooseKind(preferKind.kind);
    onConsumePreferKind?.();
  }, [preferKind, profiles, chooseKind, onConsumePreferKind]);

  useEffect(() => {
    if (!handoffPrompt) return;
    setText(handoffPrompt.text);
    onConsumeHandoff?.();
    setTimeout(() => taRef.current?.focus(), 30);
  }, [handoffPrompt, onConsumeHandoff]);

  const ml = profileId ? models[profileId] : undefined;
  const modelList = ml && 'models' in ml ? ml.models : [];
  const modelId = profileId ? (prefs.model[profileId] ?? profile?.defaults.model ?? '') : '';
  const model = modelList.find(m => m.id === modelId) || null;
  // OpenCode: nhóm theo nhà cung cấp; nhãn giữ đúng id "provider/model" để chọn chính xác.
  const modelGroups = useMemo(() => {
    if (!modelList.some(m => m.group)) return null;
    const map = new Map<string, typeof modelList>();
    for (const m of modelList) { const g = m.group || ''; map.set(g, [...(map.get(g) || []), m]); }
    return [...map.entries()];
  }, [modelList]);
  // Codex/OpenCode: mức suy nghĩ (OpenCode gọi là variant) theo từng model; agy: một danh sách chung.
  const effortList = profile && profile.kind !== 'agy' ? (model?.efforts || []) : (ml && 'efforts' in ml ? ml.efforts : []);
  const effortRaw = profileId ? (prefs.effort[profileId] ?? (profile?.kind === 'codex' ? profile.defaults.effort : '')) : '';
  const effort = effortList.includes(effortRaw) ? effortRaw : '';
  const speed = profile?.kind === 'codex' ? (prefs.speed[profileId] ?? profile.defaults.speed) : false;
  // Hệ số nhanh hơn khác nhau theo model (1.5x, 2x…): lấy từ mô tả của Codex.
  const fastLabel = ['Fast', /\b\d+(?:\.\d+)?x\b/.exec(model?.speed || '')?.[0]].filter(Boolean).join(' ');
  const running = state?.status === 'running';
  const choices = state?.status === 'done' && profileId === state.profileId ? state.choices : null;

  const [files, setFiles] = useState<ComposerFile[]>([]);
  const [drag, setDrag] = useState(false);
  const filesRef = useRef<ComposerFile[]>([]);
  filesRef.current = files;
  useEffect(() => () => revokeAll(filesRef.current), []);
  const addFiles = useCallback(async (list: File[]) => {
    if (!list.length) return;
    const { added, errors } = await readFiles(list, filesRef.current);
    if (added.length) setFiles(prev => [...prev, ...added]);
    if (errors.length) onToast(errors.join(' '));
  }, [onToast]);
  const removeFile = (id: string) => setFiles(prev => { revokeAll(prev.filter(f => f.id === id)); return prev.filter(f => f.id !== id); });
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const list = filesFromClipboard(e);
    if (list.length) { e.preventDefault(); void addFiles(list); }
  };
  const sendMode = useSendMode();
  const canDrop = workspaceOpen;
  const dropProps = {
    onDragEnter: (e: DragEvent<HTMLDivElement>) => { if (dragHasFiles(e) && canDrop) { e.preventDefault(); setDrag(true); } },
    onDragOver: (e: DragEvent<HTMLDivElement>) => { if (dragHasFiles(e) && canDrop) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } },
    onDragLeave: (e: DragEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); },
    onDrop: (e: DragEvent<HTMLDivElement>) => { if (!dragHasFiles(e)) return; e.preventDefault(); setDrag(false); if (canDrop) void addFiles(Array.from(e.dataTransfer.files || [])); }
  };

  // Chỉ xoá đúng chữ vừa gửi; chữ người dùng gõ thêm trong lúc chờ được giữ lại.
  const clearSent = (sent: string) => setText(cur => (cur.trim() === sent ? '' : cur));
  const send = useCallback(async (mode: SendMode, choice?: { text: string; replyTo: string }) => {
    const prompt = choice?.text ?? text.trim();
    const att = choice ? [] : filesRef.current;
    if ((!prompt && !att.length) || !profileId) return;
    const direct = running && mode === 'now' && !!window.studio.cli.sendNow;
    if (running && !direct) {
      if (!prompt || att.length || !window.studio.cli.queue) {
        if (att.length) onToast(t('Hàng đợi chỉ nhận chữ. Chọn Gửi ngay để gửi kèm tệp.'));
        return;
      }
      setSending(true);
      try {
        await window.studio.cli.queue(sessionId, prompt, { profileId, model: modelId, effort, speed });
        clearSent(prompt);
        onToast(t('Đã xếp vào hàng đợi, tự chạy khi việc hiện tại xong.'));
      } catch (err) { onToast(errText(err)); }
      finally { setSending(false); }
      return;
    }
    setSending(true);
    try {
      const { cli } = window.studio;
      await (direct ? cli.sendNow! : cli.send)(sessionId, prompt, { profileId, model: modelId, effort, speed, replyTo: choice?.replyTo, attachments: att.length ? toPayload(att) : undefined });
      if (!choice) clearSent(prompt);
      if (att.length) setFiles(prev => { revokeAll(prev); return []; });
    } catch (err) { onToast(errText(err)); }
    finally { setSending(false); }
  }, [text, profileId, running, sessionId, modelId, effort, speed, onToast]);

  const queueStage = useCallback(async () => {
    const prompt = text.trim();
    if (!prompt || !profileId || !window.studio.cli.queue) return;
    setSending(true);
    try {
      await window.studio.cli.queue(sessionId, prompt, { profileId, model: modelId, effort, speed, queueOnly: true });
      clearSent(prompt);
      onToast('Đã xếp nhiệm vụ vào hàng đợi CLI.');
    } catch (err) { onToast(errText(err)); }
    finally { setSending(false); }
  }, [text, profileId, sessionId, modelId, effort, speed, onToast]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(modeForKey(sendMode, e)); }
  };

  const closePanel = useCallback(() => setPanelOpen(false), []);
  const items = state?.items || [];
  const plan = useMemo(() => pinnedPlan(items), [items]);
  const planId = plan?.id;
  const grouped = useMemo(() => groupTranscript(planId ? items.filter(i => i.id !== planId) : items), [items, planId]);
  const optionLabel = (p: CliProfile) => {
    if (!p.loggedIn) return `${p.name} (${t('chưa đăng nhập')})`;
    const left = quotaLeft(quotas[p.id]?.quota, now);
    return left === null ? p.name : `${p.name} · ${t('còn {n}%', { n: left })}`;
  };
  const usage = state?.usage;
  const usageText = useMemo(() => {
    if (!usage) return '';
    const inp = Number(usage.input_tokens) || 0, out = Number(usage.output_tokens) || 0;
    return inp || out ? `${inp.toLocaleString('vi-VN')} vào · ${out.toLocaleString('vi-VN')} ra` : '';
  }, [usage]);

  return (
    <div className="cli-ws">
      <div className="cli-head">
        <div className="cli-head-title">
          <span className="cli-kind-tag">{profile ? KIND_NAME[profile.kind] : 'CLI'}</span>
          <span className="cli-head-name">{profile ? profile.name : 'Chưa chọn profile'}</span>
          {state && state.status !== 'idle' && <span className={`cli-head-st ${state.status}`}>{({ running: 'đang chạy', done: 'xong', error: 'lỗi', cancelled: 'đã dừng' } as Record<string, string>)[state.status]}</span>}
          {state?.thread && <span className="cli-head-thread" title={`Hội thoại ${state.thread}`}>tiếp nối hội thoại</span>}
          {usageText && <span className="cli-head-usage">{usageText}</span>}
        </div>
        <div className="cli-head-actions">
          {profile?.loggedIn && <QuotaBars entry={quotas[profileId]} compact />}
          <button type="button" className="cli-text-btn" aria-haspopup="dialog" onClick={() => setPanelOpen(true)} title={t('Quản lý profile, đăng nhập và hạn mức')}><Users size={13} /> Profile ({profiles.length})</button>
        </div>
      </div>

      {plan && <div className="cli-plan-dock"><PlanChecklist key={plan.id} plan={plan} active={running} foldWhenDone /></div>}

      <div className="cli-body">
        <div className="cli-transcript" ref={scroll.viewport}>
          <div className="cli-transcript-content" ref={scroll.content}>
            {!items.length && (
              <div className="cli-empty">
                <MusicArt />
                <h3>Vibe coding bằng CLI</h3>
                <p>Codex CLI, Antigravity CLI hoặc OpenCode CLI làm việc thẳng trong thư mục dự án: tự đọc, tạo, sửa, xoá file và chạy lệnh, không cần duyệt từng bước. Mỗi profile đăng nhập một tài khoản riêng; đổi profile khi hết hạn mức.</p>
                {!workspaceOpen && <p className="cli-warn">Hãy mở một thư mục dự án trước.</p>}
                {profile && !profile.loggedIn && <p className="cli-warn">Profile “{profile.name}” có vẻ chưa đăng nhập. Mở Profile → Đăng nhập.</p>}
              </div>
            )}
            {grouped.map(e => e.type === 'group'
              ? <ActivityGroup key={e.id} items={e.items} openedAt={openedAt} />
              : <ItemView key={e.item.id} item={e.item} fresh={e.item.at > openedAt} />)}
            {choices && (
              <SuggestionChips
                title={t('Chọn để trả lời ngay')}
                items={choices.items}
                disabled={sending || !workspaceOpen || !profileId}
                onPick={text => void send('now', { text, replyTo: choices.replyTo })}
              />
            )}
            {state?.pending && (
              <div className="cli-item user pending">
                <div className="cli-user-text">{state.pending.text}</div>
                <div className="cli-item-meta">{t('Sẽ gửi ngay khi lượt hiện tại dừng')}{state.pending.files ? ` · ${t('{n} tệp', { n: state.pending.files })}` : ''}</div>
              </div>
            )}
            {running && <WorkingLine kind={profile ? KIND_NAME[profile.kind] : 'CLI'} startedAt={state?.startedAt || 0} activeAt={state?.activeAt || 0} pending={!!state?.pending} />}
          </div>
        </div>
      </div>

      <div className={`cli-composer ${drag ? 'is-dragging' : ''} ${running ? 'is-running' : ''}`} {...dropProps}>
        <MusicRim />
        <TypingEdge />
        <DropOverlay show={drag} />
        <QueueList
          items={(state?.queue || []).map(q => (q.files ? { ...q, text: `${q.text} · ${t('{n} tệp', { n: q.files })}` } : q))}
          onRunNext={!running && window.studio.cli.runNext ? () => void window.studio.cli.runNext!(sessionId).catch(err => onToast(errText(err))) : undefined}
          onSendNow={running && window.studio.cli.sendQueuedNow ? id => void window.studio.cli.sendQueuedNow!(sessionId, id).catch(err => onToast(errText(err))) : undefined}
          onRemove={window.studio.cli.unqueue && (id => void window.studio.cli.unqueue!(sessionId, id))}
          onClear={window.studio.cli.clearQueue && (() => void window.studio.cli.clearQueue!(sessionId))}
        />
        <AttachmentStrip files={files} onRemove={removeFile} />
        <textarea
          ref={taRef}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={onKey}
          onPaste={onPaste}
          rows={3}
          placeholder={running ? (sendMode === 'now' ? t('CLI đang chạy. Enter để dừng lượt này và gửi ngay…') : t('CLI đang chạy. Enter để xếp vào hàng đợi…')) : profile ? `Giao việc cho ${KIND_NAME[profile.kind]} (${profile.name})…` : 'Chọn profile CLI…'}
          aria-label="Yêu cầu cho CLI"
          disabled={!workspaceOpen}
        />
        <div className="cli-controls">
          {onUseGemini && (
            <AgentBackendPicker
              value={profile?.kind || preferKind?.kind || 'codex'}
              disabled={running && !onNewSession}
              onChange={b => {
                if (b === 'gemini') onUseGemini();
                // Phiên đã có hội thoại/đang chạy: CLI khác chạy trong phiên MỚI, phiên này không bị đụng tới.
                else if (onNewSession && b !== profile?.kind && !isBlankSession(state)) onNewSession(b);
                else chooseKind(b);
              }}
            />
          )}
          <select value={profileId} disabled={running} onChange={e => updatePrefs(p => rememberSessionProfile(p, sessionId, e.target.value))} aria-label="Profile" title={running ? t('Phiên đang chạy: bấm dấu + ở nhóm CLI bên trái để mở phiên khác song song') : 'Profile (tài khoản)'}>
            {KINDS.map(k => (
              <optgroup key={k} label={`${KIND_NAME[k]} CLI`}>
                {profiles.filter(p => p.kind === k).map(p => <option key={p.id} value={p.id}>{optionLabel(p)}</option>)}
              </optgroup>
            ))}
          </select>
          <select value={modelId} onChange={e => updatePrefs(p => ({ ...p, model: { ...p.model, [profileId]: e.target.value } }))} aria-label="Model" title={ml && 'error' in ml ? ml.error : (ml && 'note' in ml && ml.note) || 'Model'}>
            <option value="">{ml && 'defaultModel' in ml && ml.defaultModel ? t('Mặc định: {model}', { model: ml.defaultModel }) : 'Model mặc định của profile'}</option>
            {modelGroups
              ? modelGroups.map(([g, ms]) => (
                <optgroup key={g} label={g}>
                  {ms.map(m => <option key={m.id} value={m.id} title={m.label}>{m.label.startsWith(g + '/') ? m.label.slice(g.length + 1) : m.label}</option>)}
                </optgroup>
              ))
              : modelList.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
            {modelId && !model && <option value={modelId}>{modelId}</option>}
          </select>
          {effortList.length > 0 && (
            <select value={effort} onChange={e => updatePrefs(p => ({ ...p, effort: { ...p.effort, [profileId]: e.target.value } }))} aria-label="Mức suy nghĩ" title="Mức suy nghĩ (reasoning effort)">
              <option value="">Suy nghĩ: mặc định</option>
              {effortList.map(x => <option key={x} value={x}>Suy nghĩ: {EFFORT_LABEL[x] || x}</option>)}
            </select>
          )}
          {profile?.kind === 'codex' && (
            <label className={`cli-speed ${speed ? 'on' : ''}`} title={model?.speed || 'Fast: chạy nhanh hơn, tiêu hạn mức nhanh hơn'}>
              <input type="checkbox" checked={speed} onChange={e => updatePrefs(p => ({ ...p, speed: { ...p.speed, [profileId]: e.target.checked } }))} />
              <Zap size={13} aria-hidden="true" /> {fastLabel}
            </label>
          )}
          <button type="button" className="cli-icon" onClick={() => profileId && loadModels(profileId, true)} title="Tải lại danh sách model"><RefreshCw size={12} /></button>
          <AttachButton
            disabled={!workspaceOpen}
            count={files.length}
            onPick={list => void addFiles(list)}
            title={profile?.kind === 'agy' ? 'Đính kèm ảnh hoặc tệp văn bản (Antigravity đọc từ thư mục tạm ngoài dự án)' : profile?.kind === 'opencode' ? t('Đính kèm ảnh (gửi bằng -f) hoặc tệp văn bản (nhúng vào yêu cầu)') : 'Đính kèm ảnh (gửi bằng -i) hoặc tệp văn bản (nhúng vào yêu cầu)'}
          />
          <span className="cli-grow" />
          {/* Chọn profile khác thì tin kế tiếp không còn nối hội thoại này nên ẩn số liệu cũ. */}
          {state?.context && state.kind && state.profileId === profileId && (
            <CliContext
              context={state.context}
              kind={state.kind}
              freshNext={!!state.freshNext}
              onFreshNext={state.thread && window.studio.cli.freshNext ? on => void window.studio.cli.freshNext!(sessionId, on).catch(err => onToast(errText(err))) : undefined}
            />
          )}
          {window.studio.cli.queue && !running && (
            <button type="button" className="cli-text-btn" disabled={!text.trim() || !profileId || !workspaceOpen || sending} onClick={() => void queueStage()} title="Thêm vào hàng đợi để chạy nối tiếp nhiều chặng">
              <ListPlus size={13} /> Hàng đợi
            </button>
          )}
          <div className="cli-send-group">
            {running && (
              <button type="button" className="cli-stop" onClick={() => { void window.studio.cli.cancel(sessionId); }}><Square size={11} /> Dừng</button>
            )}
            {running && <SendModeToggle mode={sendMode} nowHint={t('Dừng lượt đang chạy rồi gửi ngay trong cùng hội thoại.')} />}
            <button type="button" className="cli-send" aria-label={running && sendMode === 'queue' ? t('Xếp hàng') : t('Gửi')} disabled={(!text.trim() && !files.length) || !profileId || !workspaceOpen || sending} onClick={() => void send(sendMode)} title={running ? (sendMode === 'now' ? t('Gửi ngay (Enter)') : t('Xếp hàng (Enter)')) : t('Gửi (Enter)')}>
              {sending ? <LoaderCircle size={14} className="spin" /> : running && sendMode === 'queue' ? <ListPlus size={14} /> : <ArrowUp size={14} />}
            </button>
          </div>
        </div>
      </div>
      {panelOpen && !guideKind && (
        <CliProfilesDashboard
          profiles={profiles}
          selectedId={profileId}
          locked={running}
          runningIds={runningProfileIds}
          onSelect={id => updatePrefs(p => rememberSessionProfile(p, sessionId, id))}
          onReload={() => { setModels({}); return Promise.all([loadProfiles(true), window.studio.cli.quotas?.(true).catch(() => undefined)]); }}
          onAdded={p => { setProfiles(prev => [...prev.filter(x => x.id !== p.id), p]); if (!running) updatePrefs(x => rememberSessionProfile(x, sessionId, p.id)); }}
          onClose={closePanel}
          onOpenGuide={setGuideKind}
        />
      )}
      {guideKind && (
        <CliSetupGuideModal kind={guideKind} onKindChange={setGuideKind} onClose={() => { setGuideKind(null); void loadProfiles(true); }}
          preferredProfileId={profileId} onOpenProfiles={() => setPanelOpen(true)} />
      )}
    </div>
  );
}
