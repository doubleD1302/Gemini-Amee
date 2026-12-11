// Hướng dẫn cài đặt + kết nối từng CLI (Codex / Antigravity / OpenCode), có trạng thái thật (đã cài? đã đăng nhập?).
// Dùng ở hai nơi: hộp thoại tự mở lần đầu chọn mỗi CLI (CliWorkspace) và mục "Cài & kết nối CLI" trong Hướng dẫn.
import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, LogIn, RefreshCw, TerminalSquare, Users, X } from 'lucide-react';
import type { CliKind, CliProfile } from '../types';
import { t, getUiLanguage } from '../i18n';
import { GUIDE_KINDS, cliGuide, guideProgress, type GuideKind } from '../utils/cliGuide';
import './OnboardingModal.css';
import './CliSetupGuide.css';

const errText = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export function CliSetupGuide({ kind, onKindChange, preferredProfileId, onOpenProfiles, onDone }: {
  kind: GuideKind;
  onKindChange: (kind: GuideKind) => void;
  /** Profile đang chọn trong phiên CLI (dùng làm mặc định khi bấm Đăng nhập nếu đúng loại). */
  preferredProfileId?: string;
  /** Có ⇒ hiện nút mở bảng Profile (trong khung CLI). */
  onOpenProfiles?: () => void;
  /** Có ⇒ bước cuối có nút "Bắt đầu dùng" (hộp thoại). */
  onDone?: () => void;
}) {
  const g = cliGuide(kind, getUiLanguage());
  const [installed, setInstalled] = useState<Partial<Record<CliKind, boolean>> | null>(null);
  const [profiles, setProfiles] = useState<CliProfile[]>([]);
  const [checking, setChecking] = useState(false);
  const [loginId, setLoginId] = useState('');
  const [hint, setHint] = useState('');
  const [copied, setCopied] = useState('');
  const api = typeof window !== 'undefined' ? window.studio?.cli : undefined;

  const recheck = useCallback(async (refresh: boolean) => {
    if (!api) return;
    setChecking(true);
    try {
      const [inst, list] = await Promise.all([
        api.installed ? api.installed().catch(() => null) : Promise.resolve(null),
        api.profiles(refresh).catch(() => [] as CliProfile[]),
      ]);
      setInstalled(inst);
      setProfiles(list);
    } finally { setChecking(false); }
  }, [api]);
  useEffect(() => { void recheck(false); }, [recheck]);
  // Đăng nhập xong trong cửa sổ dòng lệnh ⇒ trạng thái tự đổi, không cần bấm Kiểm tra lại.
  useEffect(() => api?.onProfiles?.(setProfiles), [api]);

  const own = profiles.filter(p => p.kind === kind);
  // Profile để đăng nhập: profile đang chọn trong phiên (nếu đúng loại) → profile chưa đăng nhập đầu tiên → profile đầu tiên.
  useEffect(() => {
    if (own.some(p => p.id === loginId)) return;
    const pick = own.find(p => p.id === preferredProfileId) || own.find(p => !p.loggedIn) || own[0];
    setLoginId(pick ? pick.id : '');
  }, [kind, profiles, preferredProfileId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setHint(''); }, [kind]);

  const st = guideProgress(kind, installed, profiles);
  const copy = async (key: string, text: string) => {
    try {
      if (window.studio?.copy) await window.studio.copy(text); else await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(c => (c === key ? '' : c)), 1800);
    } catch { /* bỏ qua */ }
  };
  const login = async () => {
    if (!api || !loginId) return;
    try { const r = await api.login(loginId); setHint(r.hint); } catch (err) { setHint(errText(err)); }
  };
  const Cmd = ({ id, command }: { id: string; command: string }) => (
    <button type="button" className="g-code cliguide-cmd" onClick={() => void copy(id, command)} title={t('Bấm để chép lệnh')}>
      <code>{command}</code>{copied === id ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );

  return (
    <div className="cliguide-body">
      <div className="guide-seg cliguide-kinds" role="tablist" aria-label={t('Chọn CLI')}>
        {GUIDE_KINDS.map(k => (
          <button key={k} type="button" role="tab" aria-selected={k === kind} className={k === kind ? 'on' : ''} onClick={() => onKindChange(k)}>
            {cliGuide(k).name}
          </button>
        ))}
      </div>

      <p className="guide-p">{g.tagline}</p>
      <p className="guide-p cliguide-account">{g.account}</p>

      <div className="cliguide-status" aria-live="polite">
        <span className={`cliguide-pill ${installed === null ? '' : st.installed ? 'ok' : 'warn'}`}>
          <i />{installed === null ? t('Đang kiểm tra…') : st.installed ? t('Đã cài trên máy') : t('Chưa cài')}
        </span>
        <span className={`cliguide-pill ${st.loggedIn ? 'ok' : g.loginOptional ? '' : 'warn'}`}>
          <i />{st.loggedIn ? t('{n}/{total} profile đã đăng nhập', { n: st.loggedIn, total: st.profiles }) : g.loginOptional ? t('Chưa đăng nhập (không bắt buộc)') : t('Chưa đăng nhập')}
        </span>
        <button type="button" className="g-btn ghost cliguide-recheck" disabled={checking} onClick={() => void recheck(true)}>
          <RefreshCw size={13} className={checking ? 'spin' : ''} />{t('Kiểm tra lại')}
        </button>
      </div>

      <ol className="guide-steps">
        <li className={`guide-step ${st.installed ? 'done' : ''}`}>
          <span className="guide-step-n" aria-hidden="true">{st.installed ? <Check size={13} strokeWidth={3} /> : 1}</span>
          <div className="guide-step-body">
            <strong>{t('Cài {name}', { name: g.name })}</strong>
            {st.installed
              ? <p>{t('Amee đã tìm thấy {name} trên máy. Bạn có thể sang bước 2.', { name: g.name })}</p>
              : <p>{t('Làm một lần trên máy này. Nếu đã cài rồi mà Amee chưa thấy, xem phần "Gặp sự cố" bên dưới.')}</p>}
            <ol className="cliguide-sub">
              {g.needsNode && (
                <li>{t('Cần Node.js. Kiểm tra bằng lệnh')} <Cmd id="node" command="node -v" /> {t('— nếu báo lỗi, tải bản LTS ở')} <a href="https://nodejs.org/" target="_blank" rel="noreferrer">nodejs.org</a> {t('và cài như phần mềm bình thường.')}</li>
              )}
              <li>{t('Mở PowerShell: bấm phím Windows, gõ PowerShell rồi Enter.')}</li>
              {g.install.map((m, i) => (
                <li key={m.command}>{t('Chép lệnh này, dán vào PowerShell (chuột phải hoặc Ctrl+V) rồi Enter:')} <Cmd id={`install${i}`} command={m.command} /></li>
              ))}
              <li>{g.installNote}</li>
              <li>{t('Kiểm tra: gõ')} <Cmd id="verify" command={g.verify} /> {t('— thấy số phiên bản là cài xong. Quay lại đây bấm Kiểm tra lại.')}</li>
            </ol>
            <div className="guide-step-action">
              <a className="g-btn ghost" href={g.docsUrl} target="_blank" rel="noreferrer"><ExternalLink size={13} />{t('Trang hướng dẫn chính thức')}</a>
            </div>
          </div>
        </li>

        <li className={`guide-step ${st.loggedIn ? 'done' : ''}`}>
          <span className="guide-step-n" aria-hidden="true">{st.loggedIn ? <Check size={13} strokeWidth={3} /> : 2}</span>
          <div className="guide-step-body">
            <strong>{g.loginOptional ? t('Đăng nhập (không bắt buộc)') : t('Đăng nhập tài khoản')}</strong>
            <p>{t('Mỗi profile là một tài khoản, lưu trong thư mục riêng trên máy bạn. Amee không đọc mật khẩu hay mã đăng nhập.')}</p>
            <ol className="cliguide-sub">
              {g.loginSteps.map(s => <li key={s}>{s}</li>)}
            </ol>
            <div className="guide-step-action">
              {own.length > 0 ? (
                <>
                  <select className="cliguide-select" value={loginId} onChange={e => setLoginId(e.target.value)} aria-label={t('Profile để đăng nhập')}>
                    {own.map(p => <option key={p.id} value={p.id}>{p.name}{p.loggedIn ? ` · ${t('đã đăng nhập')}` : ''}</option>)}
                  </select>
                  <button type="button" className="g-btn" disabled={!st.installed || !loginId} onClick={() => void login()} title={st.installed ? '' : t('Cài {name} trước (bước 1)', { name: g.name })}>
                    <LogIn size={14} />{t('Đăng nhập')}
                  </button>
                </>
              ) : <p className="guide-note">{t('Chưa có profile {name}. Mở bảng Profile trong khung CLI, chọn {name}, đặt tên rồi bấm Thêm.', { name: g.name })}</p>}
              {onOpenProfiles && <button type="button" className="g-btn ghost" onClick={onOpenProfiles}><Users size={14} />{t('Bảng Profile')}</button>}
            </div>
            {hint && <p className="guide-note cliguide-hint">{hint}</p>}
          </div>
        </li>

        <li className={`guide-step ${st.ready ? 'done' : ''}`}>
          <span className="guide-step-n" aria-hidden="true">{st.ready ? <Check size={13} strokeWidth={3} /> : 3}</span>
          <div className="guide-step-body">
            <strong>{t('Giao việc')}</strong>
            <p>{t('Mở dự án, vào "Vibe bằng CLI" ở thanh trái (hoặc chọn {name} ở "Chạy Agent bằng"), chọn profile và model trong khung nhập, gõ yêu cầu rồi Enter. Muốn làm việc khác song song thì bấm "Phiên mới".', { name: g.name })}</p>
            <p className="cliguide-warn">{t('Lưu ý: CLI tự đọc, sửa file và chạy lệnh trong thư mục dự án mà không hỏi lại, và không có điểm khôi phục của Amee. Nên commit git trước khi giao việc lớn.')}</p>
            {onDone && (
              <div className="guide-step-action">
                <button type="button" className="g-btn" onClick={onDone}><TerminalSquare size={14} />{t('Bắt đầu dùng {name}', { name: g.name })}</button>
              </div>
            )}
          </div>
        </li>
      </ol>

      <h3 className="guide-h3">{t('Gặp sự cố')}</h3>
      <dl className="guide-faq">
        {g.faq.map(f => <div key={f.q}><dt>{f.q}</dt><dd>{f.a}</dd></div>)}
      </dl>
      <p className="guide-note">{t('Xem lại bất cứ lúc nào: nút ? trên thanh trên cùng → "Cài & kết nối CLI", hoặc nút Hướng dẫn ở đầu khung CLI.')}</p>
    </div>
  );
}

/** Hộp thoại hướng dẫn (tự mở lần đầu chọn mỗi CLI, hoặc bấm nút Hướng dẫn ở đầu khung CLI). */
export function CliSetupGuideModal({ kind, onKindChange, onClose, preferredProfileId, onOpenProfiles }: {
  kind: GuideKind;
  onKindChange: (kind: GuideKind) => void;
  onClose: () => void;
  preferredProfileId?: string;
  onOpenProfiles?: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const name = cliGuide(kind).name;
  return (
    <div className="guide-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cliguide-dialog" role="dialog" aria-modal="true" aria-label={t('Cài đặt và kết nối {name}', { name })}>
        <button type="button" className="guide-close" onClick={onClose} aria-label={t('Đóng')}><X size={16} /></button>
        <section className="guide-page cliguide-page">
          <h2>{t('Cài đặt và kết nối {name}', { name })}</h2>
          <CliSetupGuide kind={kind} onKindChange={onKindChange} preferredProfileId={preferredProfileId}
            onOpenProfiles={onOpenProfiles ? () => { onOpenProfiles(); onClose(); } : undefined} onDone={onClose} />
        </section>
      </div>
    </div>
  );
}
