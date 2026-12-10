import { useConfirm } from './ConfirmDialog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, KeyboardEvent } from 'react';
import { ArrowUp, ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleHelp, FileText, Image as ImageIcon, ListPlus, LoaderCircle, LogIn, Plus, RefreshCw, Square, Trash2, Users, X } from 'lucide-react';
import type { CliItem, CliKind, CliModels, CliProfile, CliQuota, CliSessionState } from '../types';
import { ProgressiveMarkdown } from './ProgressiveText';
import { useFollowOutput } from './useFollowOutput';
import { t, getUiLanguage } from '../i18n';
import { groupLabel, groupTranscript, shortCommand, summarizeGroup } from '../utils/cliTranscript';
import { AttachButton, AttachmentStrip, DropOverlay } from './ComposerAttachments';
import { dragHasFiles, filesFromClipboard, readFiles, revokeAll, toPayload, type ComposerFile } from '../utils/attachments';
import { AgentBackendPicker } from './AgentBackendPicker';
import { pickProfileForKind } from '../utils/agentBackend';
import { isBlankSession, rememberSessionProfile, sessionProfileId } from '../utils/cliSessions';
import { CliSetupGuideModal } from './CliSetupGuide';
import { takeFirstGuide, type GuideKind } from '../utils/cliGuide';
import './CliWorkspace.css';

// profileId = mặc định cho phiên mới; bySession = profile riêng của từng phiên (phiên này đổi CLI không kéo phiên khác theo).
interface Prefs { profileId: string; bySession: Record<string, string>; model: Record<string, string>; effort: Record<string, string>; speed: Record<string, boolean>; }
const PREFS_KEY = 'gps.cliPrefs';
function readPrefs(): Prefs {
  try {
    const v = JSON.parse(window.localStorage.getItem(PREFS_KEY) || '{}');
    const bySession: Record<string, string> = {};
    if (v.bySession && typeof v.bySession === 'object') for (const [k, id] of Object.entries(v.bySession)) if (typeof id === 'string') bySession[k] = id;
    return { profileId: typeof v.profileId === 'string' ? v.profileId : '', bySession, model: v.model && typeof v.model === 'object' ? v.model : {}, effort: v.effort && typeof v.effort === 'object' ? v.effort : {}, speed: v.speed && typeof v.speed === 'object' ? v.speed : {} };
  } catch { return { profileId: '', bySession: {}, model: {}, effort: {}, speed: {} }; }
}
function writePrefs(p: Prefs) { try { window.localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* bỏ qua */ } }

const EFFORT_LABEL: Record<string, string> = { low: 'Thấp', medium: 'Vừa', high: 'Cao', xhigh: 'Rất cao', max: 'Tối đa', ultra: 'Ultra', minimal: 'Tối thiểu', none: 'Không' };
const KIND_NAME: Record<CliKind, string> = { codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' };
const KINDS: CliKind[] = ['codex', 'agy', 'opencode'];
const PROFILE_DIR: Record<CliKind, string> = { codex: '~/.codex-<tên>', agy: '~/.agy-<tên>', opencode: '~/.opencode-<tên>' };

function errText(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
function resetIn(ts: number | null): string {
  if (!ts) return '';
  const ms = ts - Date.now();
  if (ms <= 0) return 'đã đặt lại';
  const h = Math.floor(ms / 3_600_000), m = Math.round((ms % 3_600_000) / 60_000);
  if (h >= 48) return `còn ${Math.round(h / 24)} ngày`;
  return h ? `còn ${h}g${m ? ` ${m}p` : ''}` : `còn ${m}p`;
}

function QuotaBars({ quota, compact = false }: { quota: CliQuota | null | undefined; compact?: boolean }) {
  if (!quota) return null;
  if (!quota.windows.length) {
    // OpenCode thường không có hạn mức (chỉ gói Go/Zen): ở đầu trang chỉ hiện dòng ngắn, chi tiết trong bảng Profile.
    if (compact && quota.today !== undefined) return <span className="cli-quota-note" title={quota.note}>{t('Không có hạn mức')}</span>;
    return <div className="cli-quota-note">{quota.note || 'Chưa có dữ liệu hạn mức.'}</div>;
  }
  // Gom theo nhóm (agy: "Gemini Models" / "Claude and GPT models").
  const groups = new Map<string, typeof quota.windows>();
  for (const w of quota.windows) { const g = w.group || ''; groups.set(g, [...(groups.get(g) || []), w]); }
  return (
    <div className={`cli-quota ${compact ? 'compact' : ''}`}>
      {[...groups.entries()].map(([g, ws]) => (
        <div key={g || '_'} className="cli-quota-group">
          {g && !compact && <div className="cli-quota-group-name">{g}</div>}
          {ws.map((w, i) => {
            // Số liệu Codex lấy từ lượt chạy gần nhất: đã qua giờ đặt lại thì hạn mức đã hồi đầy.
            const stale = !!w.resetsAt && w.resetsAt <= Date.now();
            const left = stale ? 100 : Math.max(0, 100 - w.usedPercent);
            return (
              <div key={i} className="cli-quota-row" title={`${g ? g + ' · ' : ''}${w.label}: đã dùng ${Math.round(w.usedPercent)}%${w.resetsAt ? ` · đặt lại ${new Date(w.resetsAt).toLocaleString('vi-VN')}` : ''}`}>
                <span className="cli-quota-label">{compact && g ? `${g.split(' ')[0]} · ` : ''}{w.label}</span>
                <span className="cli-quota-track"><span className={`cli-quota-fill ${left < 10 ? 'low' : left < 30 ? 'mid' : ''}`} style={{ width: `${left}%` }} /></span>
                <span className="cli-quota-num">còn {Math.round(left)}%</span>
                {!compact && <span className="cli-quota-reset">{resetIn(w.resetsAt)}</span>}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function ItemView({ item, fresh }: { item: CliItem; fresh: boolean }) {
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
          <button type="button" className="cli-fold" onClick={() => setOpen(v => !v)}><ChevronRight size={12} className={open ? 'rot' : ''} /> Suy nghĩ</button>
          {open && <div className="cli-thinking-text">{item.text}</div>}
        </div>
      );
    case 'tool':
      return (
        <div className={`cli-item tool st-${item.status || ''}`}>
          <button type="button" className="cli-fold" onClick={() => setOpen(v => !v)} disabled={!item.detail}>
            <ChevronRight size={12} className={open ? 'rot' : ''} />
            <code className="cli-cmd" title={item.title}>{shortCommand(item.title || '')}</code>
            <span className="cli-st">{item.status === 'running' ? <LoaderCircle size={11} className="spin" /> : item.status === 'failed' ? `lỗi${typeof item.exitCode === 'number' ? ` (${item.exitCode})` : ''}` : item.status === 'stopped' ? 'đã dừng' : ''}</span>
          </button>
          {open && item.detail && <pre className="cli-out">{item.detail}</pre>}
        </div>
      );
    case 'file':
      return (
        <div className={`cli-item file st-${item.status || ''}`}>
          {(item.changes && item.changes.length ? item.changes : [{ path: item.title || '', kind: '' }]).map((c, i) => (
            <div key={i} className="cli-file-row">
              <span className="cli-file-kind">{/add|create/i.test(c.kind) ? 'Tạo' : /delete|remove/i.test(c.kind) ? 'Xoá' : 'Sửa'}</span>
              <code>{c.path}</code>
            </div>
          ))}
        </div>
      );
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
}

/** Lệnh "thu gọn hết / mở hết" từ đầu khung (n tăng mỗi lần bấm). */
type FoldCmd = { open: boolean; n: number };

/** Nhóm các bước chạy lệnh / tìm web / suy nghĩ liên tiếp: mặc định thu gọn, bấm để xổ ra hoặc đóng lại. */
function ActivityGroup({ items, isFresh, fold }: { items: CliItem[]; isFresh: (it: CliItem) => boolean; fold: FoldCmd }) {
  const [open, setOpen] = useState(fold.n > 0 && fold.open);
  const lastN = useRef(fold.n);
  useEffect(() => { if (fold.n !== lastN.current) { lastN.current = fold.n; setOpen(fold.open); } }, [fold]);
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
          {items.map(it => <ItemView key={it.id} item={it} fresh={isFresh(it)} />)}
          <button type="button" className="cli-group-close" onClick={() => setOpen(false)}><ChevronsDownUp size={12} /> {t('Thu gọn')}</button>
        </div>
      )}
    </div>
  );
}

function ProfilesPanel({ profiles, quotas, selectedId, onSelect, onReload, onQuota, onClose, onToast }: {
  profiles: CliProfile[];
  quotas: Record<string, CliQuota | { error: string } | 'loading'>;
  selectedId: string;
  onSelect: (id: string) => void;
  onReload: () => void;
  onQuota: (id: string, refresh: boolean) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const confirm = useConfirm();
  const [kind, setKind] = useState<CliKind>('codex');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const add = async () => {
    try { setBusy('add'); const p = await window.studio.cli.addProfile(kind, name); setName(''); onReload(); onToast(`Đã thêm profile ${KIND_NAME[p.kind]} "${p.name}". Bấm Đăng nhập để gắn tài khoản.`); }
    catch (err) { onToast(errText(err)); } finally { setBusy(''); }
  };
  const loginTitle = (p: CliProfile) => p.kind === 'opencode' && p.accounts?.length ? t('Đã kết nối: {list}', { list: p.accounts.join(', ') }) : '';
  const login = async (p: CliProfile) => {
    try { const r = await window.studio.cli.login(p.id); onToast(r.hint); } catch (err) { onToast(errText(err)); }
  };
  const remove = async (p: CliProfile) => {
    if (!await confirm('Gỡ profile', t('Gỡ “{name}” khỏi danh sách? Thư mục đăng nhập {home} vẫn được giữ lại.', { name: p.name, home: p.home }))) return;
    try { await window.studio.cli.removeProfile(p.id); onReload(); } catch (err) { onToast(errText(err)); }
  };
  return (
    <aside className="cli-profiles" aria-label="Quản lý profile CLI">
      <div className="cli-profiles-head">
        <strong>Profile</strong>
        <button type="button" className="cli-icon" onClick={onReload} title="Làm mới trạng thái đăng nhập"><RefreshCw size={13} /></button>
        <button type="button" className="cli-icon" onClick={onClose} aria-label="Đóng"><X size={14} /></button>
      </div>
      <div className="cli-profiles-list">
        {KINDS.map(k => (
          <section key={k}>
            <h4>{KIND_NAME[k]} CLI</h4>
            {profiles.filter(p => p.kind === k).map(p => {
              const q = quotas[p.id];
              return (
                <div key={p.id} className={`cli-prof ${p.id === selectedId ? 'on' : ''}`}>
                  <div className="cli-prof-top">
                    <button type="button" className="cli-prof-name" onClick={() => onSelect(p.id)} title={p.system ? t('Cấu hình OpenCode sẵn có của máy ({home})', { home: p.home }) : p.home}>
                      <span className={`cli-dot ${p.loggedIn ? 'ok' : ''}`} />
                      {p.name}
                    </button>
                    <span className="cli-prof-state" title={loginTitle(p)}>{p.loggedIn ? 'đã đăng nhập' : 'chưa đăng nhập'}</span>
                    <button type="button" className="cli-text-btn" onClick={() => void login(p)} title="Mở cửa sổ đăng nhập tài khoản cho profile này"><LogIn size={12} /> Đăng nhập</button>
                    <button type="button" className="cli-icon" onClick={() => void remove(p)} title="Gỡ khỏi danh sách"><Trash2 size={12} /></button>
                  </div>
                  {q === 'loading' ? <div className="cli-quota-note">Đang đọc hạn mức…</div>
                    : q && 'error' in q ? <div className="cli-quota-note err">{q.error}</div>
                    : q ? <QuotaBars quota={q} />
                    : <button type="button" className="cli-text-btn subtle" onClick={() => onQuota(p.id, false)}>Xem hạn mức</button>}
                  {q && q !== 'loading' && <button type="button" className="cli-text-btn subtle" disabled={busy === p.id} onClick={() => onQuota(p.id, true)}>Cập nhật hạn mức</button>}
                </div>
              );
            })}
          </section>
        ))}
      </div>
      <div className="cli-add">
        <select value={kind} onChange={e => setKind(e.target.value as CliKind)} aria-label="Loại CLI">
          {KINDS.map(k => <option key={k} value={k}>{KIND_NAME[k]}</option>)}
        </select>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="tên-profile" maxLength={32} onKeyDown={e => { if (e.key === 'Enter' && name.trim()) void add(); }} aria-label="Tên profile mới" />
        <button type="button" className="cli-text-btn" disabled={!name.trim() || busy === 'add'} onClick={() => void add()}><Plus size={12} /> Thêm</button>
      </div>
      <p className="cli-profiles-foot">Mỗi profile là một thư mục riêng ({PROFILE_DIR[kind]}) đăng nhập một tài khoản riêng. Amee không đọc thông tin đăng nhập.{kind === 'opencode' ? ' ' + t('Profile “default” dùng cấu hình OpenCode sẵn có của máy.') : ''}</p>
    </aside>
  );
}

export function CliWorkspace({ sessionId, state, workspaceOpen, handoffPrompt, onConsumeHandoff, onToast, onFilesChanged, preferKind, onConsumePreferKind, onUseGemini, onNewSession }: {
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
}) {
  const [profiles, setProfiles] = useState<CliProfile[]>([]);
  const [prefs, setPrefs] = useState<Prefs>(readPrefs);
  const [models, setModels] = useState<Record<string, CliModels | { error: string }>>({});
  const [quotas, setQuotas] = useState<Record<string, CliQuota | { error: string } | 'loading'>>({});
  const [panelOpen, setPanelOpen] = useState(false);
  const [guideKind, setGuideKind] = useState<GuideKind | null>(null);
  // Nhóm bước chạy lệnh mặc định thu gọn; nút ở đầu khung mở/thu gọn tất cả cùng lúc.
  const [fold, setFold] = useState<FoldCmd>({ open: false, n: 0 });
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const scroll = useFollowOutput(state?.historyId);
  const [openedAt] = useState(Date.now);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const loadProfiles = useCallback((refresh = false) => {
    window.studio.cli.profiles(refresh).then(setProfiles).catch(err => onToast(errText(err)));
  }, [onToast]);
  useEffect(() => { loadProfiles(); }, [loadProfiles]);

  const profileId = sessionProfileId(prefs, sessionId, state?.profileId, profiles);
  const profile = profiles.find(p => p.id === profileId) || null;
  const updatePrefs = useCallback((patch: (p: Prefs) => Prefs) => setPrefs(prev => { const next = patch(prev); writePrefs(next); return next; }), []);

  const loadQuota = useCallback((id: string, refresh: boolean) => {
    setQuotas(prev => ({ ...prev, [id]: 'loading' }));
    window.studio.cli.quota(id, refresh)
      .then(q => setQuotas(prev => ({ ...prev, [id]: q })))
      .catch(err => setQuotas(prev => ({ ...prev, [id]: { error: errText(err) } })));
  }, []);
  const loadModels = useCallback((id: string, refresh = false) => {
    window.studio.cli.models(id, refresh)
      .then(m => setModels(prev => ({ ...prev, [id]: m })))
      .catch(err => setModels(prev => ({ ...prev, [id]: { error: errText(err) } })));
  }, []);
  useEffect(() => {
    if (!profileId) return;
    if (!models[profileId]) loadModels(profileId);
    if (!quotas[profileId]) loadQuota(profileId, false);
  }, [profileId, models, quotas, loadModels, loadQuota]);

  // Hết lượt chạy: làm mới hạn mức và cây file (CLI đã có thể sửa file).
  const prevStatus = useRef(state?.status);
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = state?.status;
    if (was === 'running' && state && state.status !== 'running') {
      onFilesChanged();
      if (state.profileId) loadQuota(state.profileId, true);
    }
  }, [state, onFilesChanged, loadQuota]);

  // Chọn loại CLI: giữ profile đang chọn nếu đúng loại, không thì profile đã đăng nhập đầu tiên của loại đó.
  const chooseKind = useCallback((kind: CliKind) => {
    const id = pickProfileForKind(profiles, kind, profileId);
    if (id) { if (id !== profileId) updatePrefs(p => rememberSessionProfile(p, sessionId, id)); return; }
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
  const running = state?.status === 'running';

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
  const canDrop = workspaceOpen && !running;
  const dropProps = {
    onDragEnter: (e: DragEvent<HTMLDivElement>) => { if (dragHasFiles(e) && canDrop) { e.preventDefault(); setDrag(true); } },
    onDragOver: (e: DragEvent<HTMLDivElement>) => { if (dragHasFiles(e) && canDrop) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } },
    onDragLeave: (e: DragEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); },
    onDrop: (e: DragEvent<HTMLDivElement>) => { if (!dragHasFiles(e)) return; e.preventDefault(); setDrag(false); if (canDrop) void addFiles(Array.from(e.dataTransfer.files || [])); }
  };

  const send = useCallback(async (newThread = false) => {
    const prompt = text.trim();
    const att = filesRef.current;
    if ((!prompt && !att.length) || !profileId) return;
    if (running) {
      if (!prompt || att.length || !window.studio.cli.queue) {
        if (att.length) onToast('Tệp đính kèm chỉ gửi được khi phiên CLI đang rảnh.');
        return;
      }
      setSending(true);
      try {
        await window.studio.cli.queue(sessionId, prompt, { profileId, model: modelId, effort, speed });
        setText('');
        onToast('Đã thêm vào hàng đợi CLI — sẽ tự chạy khi chặng hiện tại hoàn tất.');
      } catch (err) { onToast(errText(err)); }
      finally { setSending(false); }
      return;
    }
    setSending(true);
    try {
      await window.studio.cli.send(sessionId, prompt, { profileId, model: modelId, effort, speed, newThread, attachments: att.length ? toPayload(att) : undefined });
      setText('');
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
      setText('');
      onToast('Đã xếp nhiệm vụ vào hàng đợi CLI.');
    } catch (err) { onToast(errText(err)); }
    finally { setSending(false); }
  }, [text, profileId, sessionId, modelId, effort, speed, onToast]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
  };

  const items = state?.items || [];
  const grouped = useMemo(() => groupTranscript(items), [items]);
  const hasGroups = grouped.some(e => e.type === 'group');
  const q = profileId ? quotas[profileId] : undefined;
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
          {q && q !== 'loading' && !('error' in q) && <QuotaBars quota={q} compact />}
          {q && q !== 'loading' && 'error' in q && <span className="cli-quota-note err" title={q.error}>Không đọc được hạn mức</span>}
          {hasGroups && (
            <button type="button" className="cli-text-btn" onClick={() => setFold(f => ({ open: !f.open, n: f.n + 1 }))}
              title={fold.open ? t('Thu gọn mọi nhóm lệnh') : t('Xổ mọi nhóm lệnh')}>
              {fold.open ? <ChevronsDownUp size={13} /> : <ChevronsUpDown size={13} />} {fold.open ? t('Thu gọn lệnh') : t('Xổ lệnh')}
            </button>
          )}
          {onNewSession && (
            <button type="button" className="cli-text-btn" disabled={isBlankSession(state)} onClick={() => onNewSession(profile?.kind || 'codex')} title={isBlankSession(state) ? t('Phiên này còn trống: chọn CLI ở khung nhập rồi giao việc') : t('Mở một phiên CLI mới chạy song song (chọn Codex / Antigravity / OpenCode ở khung nhập); phiên này vẫn chạy tiếp')}>
              <Plus size={12} /> {t('Phiên mới')}
            </button>
          )}
          <button type="button" className="cli-text-btn" disabled={running || !items.length} onClick={() => { void window.studio.cli.reset(sessionId); }} title="Xoá transcript và bắt đầu hội thoại CLI mới">Hội thoại mới</button>
          <button type="button" className={`cli-text-btn ${panelOpen ? 'on' : ''}`} onClick={() => setPanelOpen(v => !v)}><Users size={13} /> Profile ({profiles.length})</button>
          <button type="button" className="cli-text-btn" onClick={() => setGuideKind(profile?.kind || 'codex')} title={t('Hướng dẫn cài đặt và kết nối CLI')}><CircleHelp size={13} /> {t('Hướng dẫn')}</button>
        </div>
      </div>

      <div className="cli-body">
        <div className="cli-transcript" ref={scroll.viewport}>
          <div className="cli-transcript-content" ref={scroll.content}>
            {!items.length && (
              <div className="cli-empty">
                <h3>Vibe coding bằng CLI</h3>
                <p>Codex CLI, Antigravity CLI hoặc OpenCode CLI làm việc thẳng trong thư mục dự án: tự đọc, tạo, sửa, xoá file và chạy lệnh, không cần duyệt từng bước. Mỗi profile đăng nhập một tài khoản riêng; đổi profile khi hết hạn mức.</p>
                {!workspaceOpen && <p className="cli-warn">Hãy mở một thư mục dự án trước.</p>}
                {profile && !profile.loggedIn && <p className="cli-warn">Profile “{profile.name}” có vẻ chưa đăng nhập. Mở Profile → Đăng nhập.</p>}
              </div>
            )}
            {grouped.map(e => e.type === 'group'
              ? <ActivityGroup key={e.id} items={e.items} isFresh={it => it.at > openedAt} fold={fold} />
              : <ItemView key={e.item.id} item={e.item} fresh={e.item.at > openedAt} />)}
            {running && <div className="cli-working"><LoaderCircle size={13} className="spin" /> {profile ? KIND_NAME[profile.kind] : 'CLI'} đang làm việc…</div>}
          </div>
        </div>
        {panelOpen && (
          <ProfilesPanel
            profiles={profiles}
            quotas={quotas}
            selectedId={profileId}
            onSelect={id => updatePrefs(p => rememberSessionProfile(p, sessionId, id))}
            onReload={() => { loadProfiles(true); setModels({}); }}
            onQuota={loadQuota}
            onClose={() => setPanelOpen(false)}
            onToast={onToast}
          />
        )}
      </div>

      <div className={`cli-composer ${drag ? 'is-dragging' : ''}`} {...dropProps}>
        <DropOverlay show={drag} />
        {(state?.queue?.length || 0) > 0 && (
          <div className="cli-queue-strip" style={{ padding: '6px 10px', borderBottom: '1px solid rgba(255,255,255,0.08)', fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <strong>Hàng đợi nối tiếp ({state!.queue!.length})</strong>
              {!running && window.studio.cli.runNext && <button type="button" className="cli-text-btn" onClick={() => void window.studio.cli.runNext!(sessionId).catch(err => onToast(errText(err)))}>{t("Chạy chặng kế tiếp")}</button>}
              {window.studio.cli.clearQueue && (
                <button type="button" className="cli-text-btn subtle" onClick={() => { void window.studio.cli.clearQueue!(sessionId); }}>Xoá hết</button>
              )}
            </div>
            {state!.queue!.map((qi, idx) => (
              <div key={qi.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0' }}>
                <span style={{ opacity: 0.65 }}>#{idx + 1}</span>
                <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={qi.text}>{qi.text}</span>
                {window.studio.cli.unqueue && (
                  <button type="button" className="cli-icon" onClick={() => { void window.studio.cli.unqueue!(sessionId, qi.id); }} aria-label="Bỏ khỏi hàng đợi"><X size={11} /></button>
                )}
              </div>
            ))}
          </div>
        )}
        <AttachmentStrip files={files} onRemove={removeFile} />
        <textarea
          ref={taRef}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={onKey}
          onPaste={onPaste}
          rows={3}
          placeholder={running ? 'CLI đang chạy — gõ yêu cầu kế tiếp để xếp vào hàng đợi (Enter)…' : profile ? `Giao việc cho ${KIND_NAME[profile.kind]} (${profile.name})…` : 'Chọn profile CLI…'}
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
          <select value={profileId} disabled={running} onChange={e => updatePrefs(p => rememberSessionProfile(p, sessionId, e.target.value))} aria-label="Profile" title={running ? t('Phiên đang chạy: mở “Phiên mới” để dùng CLI/profile khác song song') : 'Profile (tài khoản)'}>
            {KINDS.map(k => (
              <optgroup key={k} label={`${KIND_NAME[k]} CLI`}>
                {profiles.filter(p => p.kind === k).map(p => <option key={p.id} value={p.id}>{p.name}{p.loggedIn ? '' : ' (chưa đăng nhập)'}</option>)}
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
            <label className={`cli-speed ${speed ? 'on' : ''}`} title={model?.speed || 'Fast: chạy nhanh hơn ~1.5x, tiêu hạn mức nhanh hơn'}>
              <input type="checkbox" checked={speed} onChange={e => updatePrefs(p => ({ ...p, speed: { ...p.speed, [profileId]: e.target.checked } }))} />
              Fast 1.5x
            </label>
          )}
          <button type="button" className="cli-icon" onClick={() => profileId && loadModels(profileId, true)} title="Tải lại danh sách model"><RefreshCw size={12} /></button>
          <AttachButton
            disabled={!workspaceOpen || running}
            count={files.length}
            onPick={list => void addFiles(list)}
            title={profile?.kind === 'agy' ? 'Đính kèm ảnh hoặc tệp văn bản (Antigravity đọc từ thư mục tạm ngoài dự án)' : profile?.kind === 'opencode' ? t('Đính kèm ảnh (gửi bằng -f) hoặc tệp văn bản (nhúng vào yêu cầu)') : 'Đính kèm ảnh (gửi bằng -i) hoặc tệp văn bản (nhúng vào yêu cầu)'}
          />
          <span className="cli-grow" />
          {window.studio.cli.queue && !running && (
            <button type="button" className="cli-text-btn" disabled={!text.trim() || !profileId || !workspaceOpen || sending} onClick={() => void queueStage()} title="Thêm vào hàng đợi để chạy nối tiếp nhiều chặng">
              <ListPlus size={13} /> Hàng đợi
            </button>
          )}
          {running && (
            <button type="button" className="cli-stop" onClick={() => { void window.studio.cli.cancel(sessionId); }}><Square size={11} /> Dừng</button>
          )}
          <button type="button" className="cli-send" disabled={(!text.trim() && (running || !files.length)) || !profileId || !workspaceOpen || sending} onClick={() => void send()} title={running ? 'Xếp vào hàng đợi (Enter)' : 'Gửi (Enter)'}>
            {sending ? <LoaderCircle size={14} className="spin" /> : running ? <ListPlus size={14} /> : <ArrowUp size={14} />}
          </button>
        </div>
      </div>
      {guideKind && (
        <CliSetupGuideModal kind={guideKind} onKindChange={setGuideKind} onClose={() => { setGuideKind(null); void loadProfiles(true); }}
          preferredProfileId={profileId} onOpenProfiles={() => setPanelOpen(true)} />
      )}
    </div>
  );
}
