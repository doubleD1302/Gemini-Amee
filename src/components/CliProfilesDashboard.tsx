// Dashboard quản lý profile CLI (mở từ nút Profile ở đầu khung CLI): cột năng lượng mọi tài khoản, gợi ý nên dùng, lịch hồi,
// bảng so sánh có dự báo, và khung chi tiết với biểu đồ. Số liệu: utils/cliQuota.ts (trực tiếp) + cli:history (lịch sử).
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CircleHelp, Folder, FolderOpen, LoaderCircle, LogIn, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import type { CliHistory, CliKind, CliProfile } from '../types';
import { useConfirm } from './ConfirmDialog';
import { groupProfiles, quotaLeft, quotaLevel, useCliQuotas, useNow, windowLeft } from '../utils/cliQuota';
import { compactNumber, findSeries, forecast, pickWindow, pool, recommend, resetTimeline, WINDOW_MODES, type Forecast, type WindowMode } from '../utils/cliDashboard';
import { DayBars, EnergyCells, QuotaChart, ResetTimeline, span, Sparkline, when, type Cell } from './CliDashCharts';
import { getUiLanguage, t } from '../i18n';
import './CliProfilesDashboard.css';

const KINDS: CliKind[] = ['codex', 'agy', 'opencode'];
const KIND_NAME: Record<CliKind, string> = { codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' };
const MODE_NAME: Record<WindowMode, string> = { now: 'Dùng được ngay', '5 giờ': '5 giờ', Tuần: 'Tuần' };
const PROFILE_DIR: Record<CliKind, string> = { codex: '~/.codex-', agy: '~/.agy-', opencode: '~/.opencode-' };

function errText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function forecastText(f: Forecast, now: number): { text: string; level: '' | 'mid' | 'low' } {
  if (!f) return { text: t('chưa đủ số liệu'), level: '' };
  if (f.state === 'empty') return { text: t('đã cạn'), level: 'low' };
  if (f.state === 'idle') return { text: t('không tiêu gần đây'), level: '' };
  if (f.state === 'safe') return { text: t('đủ tới lúc hồi'), level: '' };
  return { text: t('cạn sau {time}', { time: span(f.at - now) }), level: f.at - now < 3_600_000 ? 'low' : 'mid' };
}
/** Dự báo xấu nhất trong các cửa sổ của nhóm model đang đại diện cho profile. */
function outlookOf(quota: Parameters<typeof pickWindow>[0], history: CliHistory | undefined, now: number): Forecast {
  const main = pickWindow(quota, 'now', now);
  if (!main || !quota) return null;
  const all = quota.windows.filter(w => (w.group || '') === main.group).map(w => forecast(findSeries(history, w.label, main.group), windowLeft(w, now), w.resetsAt, now));
  const rank = (f: Forecast) => (!f ? 4 : f.state === 'empty' ? 0 : f.state === 'runout' ? 1 : f.state === 'safe' ? 2 : 3);
  return all.sort((a, b) => rank(a) - rank(b) || (a?.state === 'runout' && b?.state === 'runout' ? a.at - b.at : 0))[0] ?? null;
}

export function CliProfilesDashboard({ profiles, selectedId, locked, runningIds, onSelect, onReload, onAdded, onClose, onOpenGuide }: {
  profiles: CliProfile[];
  selectedId: string;
  /** Phiên hiện tại đang chạy ⇒ chưa đổi profile được. */
  locked: boolean;
  /** Profile đang có phiên chạy (mọi phiên CLI). */
  runningIds: string[];
  onSelect: (id: string) => void;
  onReload: () => Promise<unknown>;
  onAdded: (p: CliProfile) => void;
  onClose: () => void;
  onOpenGuide: (kind: CliKind) => void;
}) {
  const confirm = useConfirm();
  const quotas = useCliQuotas();
  const now = useNow();
  const [filter, setFilter] = useState<CliKind | ''>('');
  const [mode, setMode] = useState<WindowMode>('now');
  const [focusId, setFocusId] = useState(selectedId);
  const [history, setHistory] = useState<Record<string, CliHistory>>({});
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<CliKind>(() => profiles.find(p => p.id === selectedId)?.kind || 'codex');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [found, setFound] = useState<{ kind: CliKind; name: string }[]>([]);
  const [installed, setInstalled] = useState<Record<CliKind, boolean> | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const [autoSwitch, setAutoSwitch] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    window.studio.settings.get().then(p => { if (alive) setAutoSwitch(p.settings.cliAutoSwitch !== false); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const toggleSwitch = async (on: boolean) => {
    setAutoSwitch(on);
    try { await window.studio.settings.set({ cliAutoSwitch: on }); } catch (err) { setAutoSwitch(!on); setNotice({ text: errText(err), error: true }); }
  };

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !dialog.current) return;
      // Giữ tiêu điểm trong hộp thoại.
      const list = [...dialog.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')];
      const first = list[0], last = list[list.length - 1], at = document.activeElement;
      if (e.shiftKey && (at === first || at === dialog.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => {
    let alive = true;
    window.studio.cli.availableProfiles?.().then(list => { if (alive) setFound(list); }).catch(() => undefined);
    return () => { alive = false; };
  }, [profiles]);
  useEffect(() => {
    let alive = true;
    window.studio.cli.installed?.().then(v => { if (alive) setInstalled(v); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  // Có số hạn mức mới ⇒ lấy lại lịch sử (gom các lần đọc sát nhau thành một).
  useEffect(() => {
    let alive = true;
    const id = window.setTimeout(() => { window.studio.cli.history?.().then(h => { if (alive) setHistory(h); }).catch(() => undefined); }, Object.keys(history).length ? 1500 : 0);
    return () => { alive = false; window.clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotas, profiles.length]);

  const login = useCallback(async (p: CliProfile) => {
    try { const r = await window.studio.cli.login(p.id); setNotice({ text: r.hint }); } catch (err) { setNotice({ text: errText(err), error: true }); }
  }, []);
  // Thêm xong mở luôn cửa sổ đăng nhập, trừ thư mục có sẵn đã đăng nhập từ trước.
  const add = async (k: CliKind, n: string) => {
    setBusy(true); setNotice(null);
    try {
      const p = await window.studio.cli.addProfile(k, n);
      setName(''); setAdding(false); setFilter('');
      onAdded(p); setFocusId(p.id);
      if (p.loggedIn) setNotice({ text: t('Đã thêm profile {name}.', { name: p.name }) });
      else await login(p);
    } catch (err) { setNotice({ text: errText(err), error: true }); } finally { setBusy(false); }
  };
  const remove = async (p: CliProfile) => {
    if (!await confirm('Gỡ profile', t('Gỡ “{name}” khỏi danh sách? Thư mục đăng nhập {home} vẫn được giữ lại.', { name: p.name, home: p.home }))) return;
    try { await window.studio.cli.removeProfile(p.id); await onReload(); } catch (err) { setNotice({ text: errText(err), error: true }); }
  };
  const reload = async () => {
    setReloading(true);
    try { await onReload(); } finally { setReloading(false); }
  };
  const openAdd = (k: CliKind) => { setKind(k); setNotice(null); setAdding(true); };

  const openFolder = async (p: CliProfile) => {
    try { await window.studio.cli.openFolder?.(p.id); } catch (err) { setNotice({ text: errText(err), error: true }); }
  };
  const use = (id: string) => { onSelect(id); onClose(); };

  const groups = KINDS.map(k => ({ kind: k, ...groupProfiles(profiles.filter(p => p.kind === k)) }));
  const shown = groups.filter(g => !filter || g.kind === filter);
  const list = shown.flatMap(g => g.list);
  const signedIn = list.filter(p => p.loggedIn).length;
  const focus = list.find(p => p.id === focusId) || list.find(p => p.id === selectedId) || list[0];
  const cells: Cell[] = list.flatMap(p => { const w = p.loggedIn ? pickWindow(quotas[p.id]?.quota, mode, now) : null; return w ? [{ id: p.id, name: p.name, kind: KIND_NAME[p.kind], left: w.left, resetsAt: w.resetsAt }] : []; });
  const sum = pool(list, quotas, mode, now);
  const advice = recommend(list, quotas, now, runningIds);
  // Hai loại CLI có thể có profile trùng tên ("account1").
  const label = (p: { id: string; name: string }) => (list.some(x => x.name === p.name && x.id !== p.id) ? `${p.name} (${KIND_NAME[p.id.split(':')[0] as CliKind]})` : p.name);
  const resets = resetTimeline(list.map(p => ({ ...p, name: label(p) })), quotas, mode, now, list.some(p => label(p) !== p.name) ? 0.25 : 0.16);
  const waiting = list.some(p => p.loggedIn && !quotas[p.id]);
  const missing = installed ? shown.filter(g => !installed[g.kind] && (filter || g.signedIn < g.list.length || !g.list.length)).map(g => g.kind) : [];
  const foundHere = found.filter(f => f.kind === kind).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  return (
    <div className="pd-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`pd ${adding ? 'adding' : ''}`} role="dialog" aria-modal="true" aria-labelledby="pd-title" tabIndex={-1} ref={dialog}>
        <header className="pd-head">
          {adding && <button type="button" className="pd-icon" onClick={() => setAdding(false)} aria-label={t('Quay lại')}><ArrowLeft size={16} /></button>}
          <div className="pd-title">
            <h2 id="pd-title">{adding ? t('Thêm profile') : t('Profile CLI')}</h2>
            <p>{adding ? t('Mỗi profile đăng nhập một tài khoản riêng.') : t('{n}/{total} đã đăng nhập · hạn mức tự cập nhật', { n: signedIn, total: list.length })}</p>
          </div>
          {!adding && <>
            <div className="pd-seg" role="group" aria-label={t('Lọc theo loại CLI')}>
              <button type="button" aria-pressed={!filter} onClick={() => setFilter('')}>{t('Tất cả')} <small>{profiles.length}</small></button>
              {groups.map(g => <button key={g.kind} type="button" aria-pressed={filter === g.kind} onClick={() => setFilter(g.kind)}>{KIND_NAME[g.kind]} <small>{g.list.length}</small></button>)}
            </div>
            <button type="button" className="pd-icon" onClick={() => void reload()} disabled={reloading} title={t('Đọc lại trạng thái đăng nhập và hạn mức')} aria-label={t('Đọc lại trạng thái đăng nhập và hạn mức')}><RefreshCw size={15} className={reloading ? 'spin' : ''} /></button>
            <button type="button" className="pd-btn primary" onClick={() => openAdd(filter || kind)}><Plus size={14} /> {t('Thêm profile')}</button>
          </>}
          <button type="button" className="pd-icon" onClick={onClose} aria-label={t('Đóng')}><X size={17} /></button>
        </header>

        {notice && (
          <div className={`pd-notice ${notice.error ? 'error' : ''}`} role={notice.error ? 'alert' : 'status'}>
            <span>{notice.text}</span>
            <button type="button" className="pd-icon small" onClick={() => setNotice(null)} aria-label={t('Đóng')}><X size={13} /></button>
          </div>
        )}

        {adding ? (
          <div className="pd-body pd-add">
            <div className="pd-field">
              <span className="pd-label">{t('Loại CLI')}</span>
              <div className="pd-kinds" role="radiogroup" aria-label={t('Loại CLI')}>
                {KINDS.map(k => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
                    <strong>{KIND_NAME[k]}</strong>
                    <span>{installed && !installed[k] ? t('chưa cài trên máy') : t('{n} profile', { n: groups.find(g => g.kind === k)!.list.length })}</span>
                  </button>
                ))}
              </div>
            </div>
            {installed && !installed[kind] && (
              <div className="pd-hint warn">
                <span>{t('Chưa tìm thấy {name} CLI trên máy. Cài xong rồi mới đăng nhập được.', { name: KIND_NAME[kind] })}</span>
                <button type="button" className="pd-btn" onClick={() => onOpenGuide(kind)}><CircleHelp size={13} /> {t('Cách cài')}</button>
              </div>
            )}
            <form className="pd-field" onSubmit={e => { e.preventDefault(); if (name.trim() && !busy) void add(kind, name); }}>
              <label className="pd-label" htmlFor="pd-name">{t('Tên profile')}</label>
              <div className="pd-name">
                <input id="pd-name" value={name} autoFocus maxLength={64} placeholder={t('ví dụ: công việc')} onChange={e => setName(e.target.value)} />
                <button type="submit" className="pd-btn primary" disabled={!name.trim() || busy}>{busy ? <LoaderCircle size={14} className="spin" /> : <Plus size={14} />} {t('Thêm và đăng nhập')}</button>
              </div>
              <p className="pd-note">{t('Dữ liệu nằm trong thư mục {dir}. Dấu và khoảng trắng trong tên được tự đổi.', { dir: `${PROFILE_DIR[kind]}*` })}{kind === 'codex' ? ' ' + t('Profile Codex mới được đặt sẵn toàn quyền (yolo): không hỏi duyệt, không sandbox.') : ''}</p>
            </form>
            {foundHere.length > 0 && (
              <div className="pd-field">
                <span className="pd-label">{t('Có sẵn trên máy')}</span>
                <div className="pd-found">
                  {foundHere.map(f => (
                    <button key={f.name} type="button" disabled={busy} onClick={() => void add(f.kind, f.name)} title={t('Thêm profile này vào danh sách')}><FolderOpen size={13} /> {f.name}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="pd-body pd-grid">
            <div className="pd-main">
              <section className="pd-panel pd-energy">
                <div className="pd-panel-head">
                  <h3>{t('Hạn mức còn lại')}</h3>
                  <div className="pd-seg small" role="group" aria-label={t('Loại hạn mức')}>
                    {WINDOW_MODES.map(m => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{t(MODE_NAME[m])}</button>)}
                  </div>
                </div>
                {sum ? (
                  <div className="pd-energy-body">
                    <div className="pd-hero">
                      <span className={`pd-hero-num ${quotaLevel(sum.avg)}`}>{sum.avg}<small>%</small></span>
                      <p>{t('trung bình {n} tài khoản, tương đương {full} tài khoản đầy', { n: sum.count, full: sum.full.toLocaleString(getUiLanguage() === 'en' ? 'en-US' : 'vi-VN') })}</p>
                      {advice && (
                        <div className="pd-advice">
                          <span>{t('Nên dùng tiếp')}</span>
                          <button type="button" className="pd-advice-name" onClick={() => setFocusId(advice.id)}>{label(advice)} <em>{advice.left}%</em></button>
                          <p>{advice.reason === 'expiring' && advice.resetsAt ? t('Hạn mức tuần hồi sau {time}, phần chưa dùng sẽ mất.', { time: span(advice.resetsAt - now) }) : t('Còn nhiều hạn mức dùng ngay nhất.')}</p>
                          {advice.id === selectedId
                            ? <span className="pd-current"><Check size={13} strokeWidth={2.5} /> {t('Đang chọn')}</span>
                            : <button type="button" className="pd-btn" disabled={locked} onClick={() => use(advice.id)} title={locked ? t('Phiên đang chạy, chờ xong rồi đổi profile') : undefined}>{t('Chuyển sang')} <ArrowRight size={13} /></button>}
                        </div>
                      )}
                    </div>
                    <EnergyCells cells={cells} focusId={focus?.id || ''} selectedId={selectedId} runningIds={runningIds} now={now} onFocus={setFocusId} />
                  </div>
                ) : <p className="pd-blank">{waiting ? t('Đang đọc hạn mức…') : signedIn ? t('Các profile này không có số hạn mức.') : t('Đăng nhập một profile để xem hạn mức ở đây.')}</p>}
              </section>

              {resets.items.length > 0 && (
                <section className="pd-panel">
                  <div className="pd-panel-head"><h3>{t('Lịch hồi hạn mức')}</h3></div>
                  <ResetTimeline items={resets.items} lanes={resets.lanes} total={resets.span} now={now} focusId={focus?.id || ''} onFocus={setFocusId} />
                </section>
              )}

              {missing.map(k => (
                <div key={k} className="pd-hint warn">
                  <span>{t('Chưa tìm thấy {name} CLI trên máy. Cài xong rồi mới đăng nhập được.', { name: KIND_NAME[k] })}</span>
                  <button type="button" className="pd-btn" onClick={() => onOpenGuide(k)}><CircleHelp size={13} /> {t('Cách cài')}</button>
                </div>
              ))}

              <table className="pd-table">
                <thead><tr><th>{t('Profile')}</th><th>{t('5 giờ')}</th><th>{t('Tuần')}</th><th className="pd-c-trend">{t('24 giờ qua')}</th><th className="pd-c-cast">{t('Dự báo')}</th><th><span className="pd-sr">{t('Thao tác')}</span></th></tr></thead>
                <tbody>
                  {shown.filter(g => g.list.length).map(g => [
                    !filter && <tr key={g.kind} className="pd-kind"><th colSpan={6} scope="colgroup">{KIND_NAME[g.kind]}</th></tr>,
                    ...g.list.filter(p => p.loggedIn).map(p => {
                      const quota = quotas[p.id]?.quota, main = pickWindow(quota, 'now', now), cast = forecastText(outlookOf(quota, history[p.id], now), now);
                      return (
                        <tr key={p.id} className={`${p.id === focus?.id ? 'on' : ''}`} onClick={() => setFocusId(p.id)}>
                          <td>
                            <button type="button" className="pd-row-name" aria-pressed={p.id === focus?.id}><i className="ok" aria-hidden="true" /><span>{p.name}</span>{runningIds.includes(p.id) && <LoaderCircle size={12} className="spin" aria-label={t('đang chạy')} />}</button>
                            <span className="pd-row-sub">{p.accounts?.join(', ') || quota?.plan || t('đã đăng nhập')}</span>
                          </td>
                          {main
                            ? <>
                              {(['5 giờ', 'Tuần'] as const).map(m => { const w = pickWindow(quota, m, now); return <td key={m}>{w ? <span className={`pd-mini ${quotaLevel(w.left)}`}><b>{w.left}%</b><span><i style={{ width: `${w.left}%` }} /></span></span> : <span className="pd-dim">—</span>}</td>; })}
                              <td className="pd-c-trend"><Sparkline series={findSeries(history[p.id], main.label, main.group)} now={now} /></td>
                              <td className={`pd-c-cast ${cast.level}`}>{cast.text}</td>
                            </>
                            : <td colSpan={4} className="pd-dim">{!quotas[p.id] ? t('Đang đọc hạn mức…') : quota ? t('Không có hạn mức') : t('Chưa đọc được hạn mức')}</td>}
                          <td className="pd-c-act">
                            {p.id === selectedId ? <span className="pd-current"><Check size={13} strokeWidth={2.5} /> {t('Đang chọn')}</span>
                              : <button type="button" className="pd-btn" disabled={locked} onClick={e => { e.stopPropagation(); use(p.id); }} title={locked ? t('Phiên đang chạy, chờ xong rồi đổi profile') : t('Dùng profile này cho phiên CLI đang mở')}>{t('Dùng')}</button>}
                          </td>
                        </tr>
                      );
                    }),
                    g.signedIn < g.list.length && (
                      <tr key={`${g.kind}-out`} className="pd-outs"><td colSpan={6}>
                        <div><span>{t('Chưa đăng nhập')}</span>{g.list.filter(p => !p.loggedIn).map(p => <button key={p.id} type="button" aria-pressed={p.id === focus?.id} onClick={() => setFocusId(p.id)}>{p.name}</button>)}</div>
                      </td></tr>
                    )
                  ])}
                </tbody>
              </table>
              {!list.length && <button type="button" className="pd-empty" onClick={() => openAdd(filter || 'codex')}><Plus size={15} /> {t('Thêm profile {name} đầu tiên', { name: KIND_NAME[filter || 'codex'] })}</button>}
              <label className="pd-switch">
                <input type="checkbox" role="switch" checked={autoSwitch !== false} disabled={autoSwitch === null} onChange={e => void toggleSwitch(e.target.checked)} />
                <span><strong>{t('Tự chuyển profile khi hết hạn mức')}</strong> {t('Việc đang làm được giao tiếp cho profile cùng loại còn nhiều hạn mức nhất, kèm kế hoạch và phần đã làm.')}</span>
              </label>
              <p className="pd-foot">{t('Codex chỉ chuyển sang Codex, Antigravity sang Antigravity, OpenCode sang OpenCode. Amee không đọc thông tin đăng nhập.')}</p>
            </div>

            {focus && <ProfileDetail key={focus.id} profile={focus} entry={quotas[focus.id]} history={history[focus.id]} now={now} current={focus.id === selectedId} running={runningIds.includes(focus.id)} locked={locked}
              onUse={() => use(focus.id)} onLogin={() => void login(focus)} onFolder={() => void openFolder(focus)} onRemove={() => void remove(focus)} />}
          </div>
        )}
      </div>
    </div>
  );
}


function ProfileDetail({ profile: p, entry, history, now, current, running, locked, onUse, onLogin, onFolder, onRemove }: {
  profile: CliProfile;
  entry: ReturnType<typeof useCliQuotas>[string] | undefined;
  history: CliHistory | undefined;
  now: number;
  current: boolean;
  running: boolean;
  locked: boolean;
  onUse: () => void;
  onLogin: () => void;
  onFolder: () => void;
  onRemove: () => void;
}) {
  const [range, setRange] = useState<'day' | 'week'>('day');
  const quota = entry?.quota;
  const windows = quota?.windows || [];
  const main = pickWindow(quota, 'now', now);
  const [picked, setPicked] = useState('');
  const keyOf = (w: { label: string; group?: string }) => `${w.group || ''}|${w.label}`;
  const win = windows.find(w => keyOf(w) === picked) || (main && windows.find(w => keyOf(w) === keyOf(main))) || windows[0];
  const left = win ? Math.round(windowLeft(win, now)) : 0;
  const series = win && findSeries(history, win.label, win.group || '');
  const resetsAt = win?.resetsAt && win.resetsAt > now ? win.resetsAt : null;
  const cast = win ? forecast(series, left, resetsAt, now) : null;
  const total = quotaLeft(quota, now);
  const days = history?.days || [], tokens = days.reduce((a, d) => a + d.tokens, 0);
  const lang = getUiLanguage() === 'en' ? 'en-US' : 'vi-VN';
  return (
    <aside className="pd-detail" aria-label={t('Chi tiết profile {name}', { name: p.name })}>
      <div className="pd-detail-head">
        <div>
          <h3>{p.name}</h3>
          <p>{KIND_NAME[p.kind]}{quota?.plan ? ` · ${t('gói {plan}', { plan: quota.plan })}` : ''} · {running ? t('đang chạy') : p.loggedIn ? p.accounts?.join(', ') || t('đã đăng nhập') : t('chưa đăng nhập')}</p>
        </div>
        {total !== null && <span className={`pd-detail-num ${quotaLevel(total)}`}>{total}<small>%</small></span>}
      </div>
      <div className="pd-detail-main">
        {p.loggedIn
          ? current
            ? <span className="pd-btn primary still"><Check size={14} strokeWidth={2.5} /> {t('Đang chọn cho phiên này')}</span>
            : <button type="button" className="pd-btn primary" disabled={locked} onClick={onUse} title={locked ? t('Phiên đang chạy, chờ xong rồi đổi profile') : undefined}>{t('Dùng cho phiên này')}</button>
          : <button type="button" className="pd-btn primary" onClick={onLogin}><LogIn size={14} /> {t('Đăng nhập')}</button>}
      </div>

      {win && (
        <section>
          <div className="pd-wins" role="group" aria-label={t('Loại hạn mức')}>
            {windows.map(w => {
              const n = Math.round(windowLeft(w, now));
              return (
                <button key={keyOf(w)} type="button" aria-pressed={w === win} onClick={() => setPicked(keyOf(w))} title={w.group}>
                  <span>{w.group ? `${w.group.split(' ')[0]} · ` : ''}{t(w.label)}</span><b className={quotaLevel(n)}>{n}%</b>
                  <small>{n >= 99 ? t('đầy') : w.resetsAt && w.resetsAt > now ? t('hồi sau {time}', { time: span(w.resetsAt - now) }) : ' '}</small>
                </button>
              );
            })}
          </div>
          <div className="pd-panel-head tight">
            <p className={`pd-cast ${forecastText(cast, now).level}`}>
              {cast?.state === 'runout' ? t('Nhịp này cạn lúc {time}', { time: when(cast.at, now) })
                : cast?.state === 'safe' ? t('Nhịp này vẫn còn khoảng {n}% khi hồi', { n: cast.atReset })
                : cast?.state === 'empty' ? (resetsAt ? t('Đã cạn, hồi lúc {time}', { time: when(resetsAt, now) }) : t('đã cạn'))
                : cast?.state === 'idle' ? t('Không tiêu hạn mức gần đây') : t('Chưa đủ số liệu để dự báo')}
            </p>
            <div className="pd-seg small" role="group" aria-label={t('Khoảng thời gian')}>
              <button type="button" aria-pressed={range === 'day'} onClick={() => setRange('day')}>{t('24 giờ')}</button>
              <button type="button" aria-pressed={range === 'week'} onClick={() => setRange('week')}>{t('7 ngày')}</button>
            </div>
          </div>
          <QuotaChart series={series} range={range} left={left} resetsAt={resetsAt} outlook={cast} now={now} />
        </section>
      )}
      {p.loggedIn && !win && <p className="pd-note">{entry ? quota?.note || entry.error || t('Chưa có hạn mức') : t('Đang đọc hạn mức…')}</p>}
      {!p.loggedIn && <p className="pd-note">{t('Đăng nhập để dùng profile này và xem hạn mức.')}</p>}

      {p.loggedIn && (
        <section>
          <div className="pd-panel-head tight"><h4>{t('Token 7 ngày')}</h4><span className="pd-dim" title={p.kind === 'codex' ? t('Từ nhật ký phiên Codex, không tính phần đọc lại từ bộ nhớ đệm.') : t('Các lượt chạy trong Amee, không tính phần đọc lại từ bộ nhớ đệm.')}>{tokens ? compactNumber(tokens, lang) : ''}</span></div>
          {tokens ? <DayBars days={days} /> : <p className="pd-note">{t('Chưa có lượt chạy nào trong 7 ngày qua.')}</p>}
        </section>
      )}

      <dl className="pd-facts">
        <dt>{t('Model mặc định')}</dt><dd>{p.defaults.model || t('theo CLI')}{p.defaults.effort ? ` · ${p.defaults.effort}` : ''}</dd>
        <dt>{t('Thư mục')}</dt><dd className="path" title={p.home}>{p.home}</dd>
        {entry && <><dt>{t('Đọc hạn mức')}</dt><dd>{entry.error && quota ? t('lỗi ở lần mới nhất, đang hiện số cũ') : when(entry.checkedAt, now)}</dd></>}
      </dl>
      <div className="pd-detail-foot">
        {p.loggedIn && <button type="button" className="pd-btn quiet" onClick={onLogin}><LogIn size={13} /> {t('Đổi tài khoản')}</button>}
        {window.studio.cli.openFolder && <button type="button" className="pd-btn quiet" onClick={onFolder}><Folder size={13} /> {t('Mở thư mục')}</button>}
        <button type="button" className="pd-btn quiet danger" onClick={onRemove}><Trash2 size={13} /> {t('Gỡ')}</button>
      </div>
    </aside>
  );
}
