// Dashboard quản lý profile CLI (mở từ nút Profile ở đầu khung CLI): tổng quan theo loại CLI, thẻ từng profile, thêm profile.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, CircleHelp, FolderOpen, LoaderCircle, LogIn, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import type { CliKind, CliProfile } from '../types';
import { useConfirm } from './ConfirmDialog';
import { QuotaBars } from './CliQuota';
import { groupProfiles, quotaLeft, quotaLevel, useCliQuotas, useNow } from '../utils/cliQuota';
import { t } from '../i18n';
import './CliProfilesDashboard.css';

const KINDS: CliKind[] = ['codex', 'agy', 'opencode'];
const KIND_NAME: Record<CliKind, string> = { codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' };
const PROFILE_DIR: Record<CliKind, string> = { codex: '~/.codex-', agy: '~/.agy-', opencode: '~/.opencode-' };

function errText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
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
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<CliKind>(() => profiles.find(p => p.id === selectedId)?.kind || 'codex');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [found, setFound] = useState<{ kind: CliKind; name: string }[]>([]);
  const [installed, setInstalled] = useState<Record<CliKind, boolean> | null>(null);
  const dialog = useRef<HTMLDivElement>(null);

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

  const login = useCallback(async (p: CliProfile) => {
    try { const r = await window.studio.cli.login(p.id); setNotice({ text: r.hint }); } catch (err) { setNotice({ text: errText(err), error: true }); }
  }, []);
  // Thêm xong mở luôn cửa sổ đăng nhập, trừ thư mục có sẵn đã đăng nhập từ trước.
  const add = async (k: CliKind, n: string) => {
    setBusy(true); setNotice(null);
    try {
      const p = await window.studio.cli.addProfile(k, n);
      setName(''); setAdding(false); setFilter('');
      onAdded(p);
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

  const groups = KINDS.map(k => ({ kind: k, ...groupProfiles(profiles.filter(p => p.kind === k), quotas, now) }));
  const signedIn = profiles.filter(p => p.loggedIn).length;
  const foundHere = found.filter(f => f.kind === kind).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  return (
    <div className="pd-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pd" role="dialog" aria-modal="true" aria-labelledby="pd-title" tabIndex={-1} ref={dialog}>
        <header className="pd-head">
          {adding && <button type="button" className="pd-icon" onClick={() => setAdding(false)} aria-label={t('Quay lại')}><ArrowLeft size={16} /></button>}
          <div className="pd-title">
            <h2 id="pd-title">{adding ? t('Thêm profile') : t('Profile CLI')}</h2>
            <p>{adding ? t('Mỗi profile đăng nhập một tài khoản riêng.') : t('{n}/{total} đã đăng nhập · hạn mức tự cập nhật', { n: signedIn, total: profiles.length })}</p>
          </div>
          {!adding && <>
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
          <div className="pd-body">
            <div className="pd-tiles" role="group" aria-label={t('Lọc theo loại CLI')}>
              {groups.map(g => {
                const on = filter === g.kind;
                return (
                  <button key={g.kind} type="button" className={`pd-tile ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setFilter(on ? '' : g.kind)} title={on ? t('Bỏ lọc') : t('Chỉ xem {name}', { name: KIND_NAME[g.kind] })}>
                    <span className="pd-tile-top"><strong>{KIND_NAME[g.kind]}</strong><span>{g.signedIn}/{g.list.length}</span></span>
                    {g.best
                      ? <><span className={`pd-tile-num ${quotaLevel(g.best.left)}`}>{g.best.left}%</span><span className="pd-tile-sub">{t('còn nhiều nhất: {name}', { name: g.best.name })}</span></>
                      : <><span className="pd-tile-num none">—</span><span className="pd-tile-sub">{g.signedIn ? t('chưa có số hạn mức') : t('chưa đăng nhập')}</span></>}
                  </button>
                );
              })}
            </div>

            {groups.filter(g => !filter || g.kind === filter).map(g => (
              <section key={g.kind} className="pd-section">
                <h3>{KIND_NAME[g.kind]} CLI</h3>
                {installed && !installed[g.kind] && (
                  <div className="pd-hint warn">
                    <span>{t('Chưa tìm thấy {name} CLI trên máy. Cài xong rồi mới đăng nhập được.', { name: KIND_NAME[g.kind] })}</span>
                    <button type="button" className="pd-btn" onClick={() => onOpenGuide(g.kind)}><CircleHelp size={13} /> {t('Cách cài')}</button>
                  </div>
                )}
                <div className="pd-grid">
                  {g.list.map(p => {
                    const current = p.id === selectedId;
                    const left = p.loggedIn ? quotaLeft(quotas[p.id]?.quota, now) : null;
                    const account = p.accounts?.join(', ');
                    return (
                      <article key={p.id} className={`pd-card ${current ? 'current' : ''} ${p.loggedIn ? '' : 'out'}`}>
                        <div className="pd-card-top">
                          <div className="pd-card-id">
                            <span className="pd-card-name" title={p.home}><i className={p.loggedIn ? 'ok' : ''} aria-hidden="true" />{p.name}</span>
                            <span className="pd-card-account" title={account || p.home}>{p.loggedIn ? account || t('đã đăng nhập') : t('chưa đăng nhập')}</span>
                          </div>
                          {left !== null && <span className={`pd-card-left ${quotaLevel(left)}`}>{left}<small>%</small></span>}
                        </div>
                        <div className="pd-card-quota">
                          {p.loggedIn ? <QuotaBars entry={quotas[p.id]} /> : <p className="pd-note">{t('Đăng nhập để dùng profile này và xem hạn mức.')}</p>}
                        </div>
                        <div className="pd-card-foot">
                          {p.loggedIn
                            ? current
                              ? <span className="pd-current"><Check size={13} strokeWidth={2.5} /> {t('Đang chọn')}</span>
                              : <button type="button" className="pd-btn" disabled={locked} onClick={() => { onSelect(p.id); onClose(); }} title={locked ? t('Phiên đang chạy, chờ xong rồi đổi profile') : t('Dùng profile này cho phiên CLI đang mở')}>{t('Dùng profile này')}</button>
                            : <button type="button" className="pd-btn strong" onClick={() => void login(p)}><LogIn size={13} /> {t('Đăng nhập')}</button>}
                          {runningIds.includes(p.id) && <span className="pd-running"><LoaderCircle size={12} className="spin" /> {t('đang chạy')}</span>}
                          <span className="pd-grow" />
                          {p.loggedIn && <button type="button" className="pd-icon small" onClick={() => void login(p)} title={t('Đăng nhập lại hoặc đổi tài khoản')} aria-label={t('Đăng nhập lại hoặc đổi tài khoản')}><LogIn size={14} /></button>}
                          <button type="button" className="pd-icon small danger" onClick={() => void remove(p)} title={t('Gỡ khỏi danh sách')} aria-label={t('Gỡ khỏi danh sách')}><Trash2 size={14} /></button>
                        </div>
                      </article>
                    );
                  })}
                  {!g.list.length && <button type="button" className="pd-empty" onClick={() => openAdd(g.kind)}><Plus size={15} /> {t('Thêm profile {name} đầu tiên', { name: KIND_NAME[g.kind] })}</button>}
                </div>
              </section>
            ))}
            <p className="pd-foot">{t('Khi một profile hết hạn mức, Amee tự chuyển sang profile cùng loại đã đăng nhập. Amee không đọc thông tin đăng nhập.')}</p>
          </div>
        )}
      </div>
    </div>
  );
}
