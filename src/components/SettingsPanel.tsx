import { RemotePanel } from './RemotePanel';
import { useCallback, useEffect, useState } from 'react';
import { FolderOpen, RefreshCw, RotateCcw } from 'lucide-react';
import type { AppSettings, SettingsPayload, UpdateResult } from '../types';
import { useUpdates } from './UpdateInbox';
import { getUiLanguage, t, type UiLanguage } from '../i18n';
import { ShortcutSettings } from './ShortcutSettings';
import type { ShortcutOverrides } from '../utils/shortcuts';
import './AgentPanel.css';

function errText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');
}

type NumKey = 'maxTurns' | 'contextBudgetTokens' | 'contextFiles' | 'contextChars' | 'fileDeliveryThreshold' | 'bridgePort';
const NUM_KEYS: { key: NumKey; hint: string; restart?: boolean }[] = [
  { key: 'maxTurns', hint: 'Agent dừng và hỏi lại sau số lượt này.' },
  { key: 'contextBudgetTokens', hint: 'Tính bằng token (ước lượng ~3,5 ký tự/token). Khi cuộc trò chuyện Gemini gần ngân sách này, agent tự mở chat mới kèm bản tóm tắt. Chưa kiểm chứng với giới hạn thật của Gemini.' },
  { key: 'contextFiles', hint: 'Số file tối đa gửi kèm ở chế độ Chat.' },
  { key: 'contextChars', hint: 'Số ký tự tối đa gửi kèm ở chế độ Chat.' },
  { key: 'fileDeliveryThreshold', hint: 'Ở chế độ Tự động, prompt dài hơn số ký tự này được gửi phần dữ liệu thành tệp .txt đính kèm.' },
  { key: 'bridgePort', hint: 'Cổng cầu nối 127.0.0.1. Đổi cổng cần mở lại ứng dụng và ghép nối lại extension.', restart: true }
];

/**
 * Cài đặt ứng dụng + kiểm tra cập nhật + điều khiển từ điện thoại. Toàn quyền chạy lệnh do người dùng bật; lệnh nguy hiểm vẫn cần duyệt.
 * Kiểm tra cập nhật chỉ chạy khi bạn bấm; ứng dụng không tự tải hay cài bản mới, chỉ mở trang phát hành trên GitHub.
 */
interface SettingsPanelProps {
  onUiLanguage: (value: UiLanguage) => void;
  shortcuts: ShortcutOverrides;
  onShortcutsChange: (shortcuts: ShortcutOverrides) => void;
  onOpenShortcuts: () => void;
}

export function SettingsPanel({ onUiLanguage, shortcuts, onShortcutsChange, onOpenShortcuts }: SettingsPanelProps) {
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [cpDir, setCpDir] = useState('');
  const [autoEdits, setAutoEdits] = useState(true);
  const [autoRun, setAutoRun] = useState(true);
  const [languageError, setLanguageError] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [update, setUpdate] = useState<UpdateResult | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((p: SettingsPayload, note = '') => {
    setData(p);
    setDraft(Object.fromEntries(NUM_KEYS.map(k => [k.key, String(p.settings[k.key])])));
    setCpDir(p.settings.checkpointDir);
    setAutoEdits(p.settings.autoApplyEdits !== false);
    setAutoRun(p.settings.autoRunCommands !== false);
    setLanguageError('');
    setMsg(note);
  }, []);
  useEffect(() => { window.studio.settings.get().then(p => apply(p)).catch(e => setErr(errText(e))); }, [apply]);

  const act = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const changeDelivery = (promptDelivery: 'auto' | 'inline' | 'file') => act(async () => { setData(await window.studio.settings.set({ promptDelivery })); });
  const changeReplyLanguage = async (replyLanguage: string) => {
    setBusy(true);
    setLanguageError('');
    try {
      setData(await window.studio.settings.set({ replyLanguage }));
    } catch (error) {
      setLanguageError(errText(error));
    } finally {
      setBusy(false);
    }
  };
  const save = () => act(async () => {
    if (!data) return;
    const patch: Partial<AppSettings> = {};
    for (const { key } of NUM_KEYS) {
      const n = Number(draft[key]);
      if (draft[key] !== String(data.settings[key])) patch[key] = n;
    }
    if (cpDir.trim() !== data.settings.checkpointDir) patch.checkpointDir = cpDir.trim();
    if (autoEdits !== (data.settings.autoApplyEdits !== false)) patch.autoApplyEdits = autoEdits;
    if (autoRun !== (data.settings.autoRunCommands !== false)) patch.autoRunCommands = autoRun;
    if (!Object.keys(patch).length) { setMsg('Không có thay đổi.'); return; }
    const p = await window.studio.settings.set(patch);
    apply(p, p.restartRequired?.length
      ? t('Đã lưu. Cần mở lại ứng dụng để áp dụng: {fields}.', { fields: p.restartRequired.map(k => t(p.labels[k] || k)).join(', ') })
      : 'Đã lưu và áp dụng ngay.');
  });
  const reset = () => act(async () => { apply(await window.studio.settings.reset(), 'Đã khôi phục mặc định. Cổng/thư mục checkpoint áp dụng khi mở lại ứng dụng.'); });
  const pick = () => act(async () => { const d = await window.studio.settings.pickDir(); if (d) setCpDir(d); });
  const check = () => act(async () => { setUpdate(await window.studio.settings.checkUpdate()); });

  if (!data) return err ? <div className="agent-step error">{err}</div> : null;
  const number = new Intl.NumberFormat(getUiLanguage());
  return (
    <div className="settings-panel">
      <h4>{t("Cài đặt")}</h4>
      <p className="agent-rules-note">{t('Phiên bản Amee {version}. Cài đặt lưu ngoài dự án.', { version: data.version })}</p>
      <section className="settings-section" aria-labelledby="settings-language">
        <h5 id="settings-language">{t('Ngôn ngữ')}</h5>
        <label className="settings-row">
          <span>{t('Ngôn ngữ giao diện')}</span>
          <select value={getUiLanguage()} onChange={e => onUiLanguage(e.target.value === 'en' ? 'en' : 'vi')}>
            <option value="vi">Tiếng Việt</option>
            <option value="en">English</option>
          </select>
        </label>
        <label className="settings-row">
          <span>{t('Ngôn ngữ AI trả lời')}</span>
          <select value={data.settings.replyLanguage ?? 'auto'} disabled={busy || !data.languages?.length} onChange={e => void changeReplyLanguage(e.target.value)}>
            {data.languages?.length
              ? data.languages.map(({ id, label }) => <option key={id} value={id}>{id === 'auto' ? t(label) : label}</option>)
              : <option value="auto">{t('Tự động (theo câu hỏi)')}</option>}
          </select>
          <small>{t('Áp dụng từ lượt tiếp theo trong Gemini Chat và Agent.')}</small>
        </label>
        {languageError && <div className="agent-step error" role="alert">{languageError}</div>}
      </section>
      <ShortcutSettings shortcuts={shortcuts} onChange={onShortcutsChange} onOpen={onOpenShortcuts} />
      <label className="settings-row settings-toggle" title={t("Khi bật, Agent tự tạo/sửa/xoá file theo câu trả lời của Gemini (mỗi thay đổi đều có checkpoint để Hoàn tác).")}>
        <span>{t(data.labels.autoApplyEdits || 'Agent tự ghi/tạo/xoá file')}</span>
        <input type="checkbox" checked={autoEdits} onChange={e => setAutoEdits(e.target.checked)} />
        <small>{t("Mỗi thay đổi có checkpoint để hoàn tác")}</small>
      </label>
      <label className="settings-row settings-toggle" title={t("Khi bật, Agent tự chạy lệnh terminal và tiến trình nền theo câu trả lời của Gemini, không hỏi. Lệnh phá huỷ (xoá ngoài dự án, format, ép push, tải-và-chạy script…) vẫn luôn hỏi. Commit git và xem trước web vẫn cần duyệt.")}>
        <span>{t(data.labels.autoRunCommands || 'Toàn quyền: tự chạy lệnh terminal')}</span>
        <input type="checkbox" checked={autoRun} onChange={e => setAutoRun(e.target.checked)} />
        <small>{t("Lệnh chạy trong thư mục dự án với quyền của bạn · lệnh nguy hiểm vẫn hỏi")}</small>
      </label>
      <RemotePanel />
      <label className="settings-row" title={t('Gemini Web hay treo hoặc từ chối khi dán prompt rất dài. Gửi phần mã nguồn, log và lịch sử thành tệp .txt chậm hơn nhưng ổn định hơn; câu hỏi và chỉ dẫn vẫn nằm trong ô chat.')}>
        <span>{t(data.labels.promptDelivery || 'Cách gửi prompt dài')}</span>
        <select value={data.settings.promptDelivery ?? 'auto'} disabled={busy} onChange={e => changeDelivery(e.target.value === 'inline' ? 'inline' : e.target.value === 'file' ? 'file' : 'auto')}>
          <option value="auto">{t('Tự động (tệp .txt khi dài hoặc khi Gemini bị treo)')}</option>
          <option value="inline">{t('Luôn gửi thẳng vào ô chat')}</option>
          <option value="file">{t('Luôn gửi dữ liệu bằng tệp .txt')}</option>
        </select>
        <small>{t('Áp dụng ngay cho Chat và Agent. Nếu không đính kèm được tệp, Amee gửi thẳng.')}</small>
      </label>
      {NUM_KEYS.map(({ key, hint, restart }) => (
        <label key={key} className="settings-row" title={t(hint)}>
          <span>{t(data.labels[key])}{restart ? ' *' : ''}</span>
          <input type="number" inputMode="numeric" min={data.ranges[key][0]} max={data.ranges[key][1]} value={draft[key] ?? ''} onChange={e => setDraft(d => ({ ...d, [key]: e.target.value }))} />
          <small>{t('{min}–{max} · mặc định {value}', { min: number.format(data.ranges[key][0]), max: number.format(data.ranges[key][1]), value: number.format(data.defaults[key]) })}</small>
        </label>
      ))}
      <label className="settings-row" title={t("Checkpoint (hoàn tác) luôn nằm NGOÀI dự án. Để trống = thư mục mặc định của ứng dụng.")}>
        <span>{t("Thư mục checkpoint *")}</span>
        <div className="agent-row">
          <input className="agent-term-input" value={cpDir} onChange={e => setCpDir(e.target.value)} placeholder={t("(mặc định)")} maxLength={500} />
          <button type="button" className="agent-btn small" onClick={pick} disabled={busy}><FolderOpen size={12} /> {t("Chọn…")}</button>
        </div>
        <small>{t("Đang dùng:")} <code>{data.checkpointDirInUse}</code></small>
      </label>
      <small className="agent-rules-note">{t("* áp dụng khi mở lại ứng dụng.")}</small>
      <div className="agent-row">
        <button className="agent-btn primary" disabled={busy} onClick={save}>{t("Lưu cài đặt")}</button>
        <button className="agent-btn ghost" disabled={busy} onClick={reset}><RotateCcw size={12} /> {t("Mặc định")}</button>
      </div>
      {msg && <div className="agent-rules-status trusted" role="status">{t(msg)}</div>}
      {err && <div className="agent-step error">{err}</div>}
      <UpdateSettings
        autoUpdate={data.settings.autoUpdate !== false}
        label={data.labels.autoUpdate || 'Tự kiểm tra và tải bản mới từ GitHub'}
        disabled={busy}
        onAutoUpdate={value => act(async () => { setData(await window.studio.settings.set({ autoUpdate: value })); })}
        legacyCheck={check}
        legacy={update}
      />
    </div>
  );
}

/** Cập nhật: công tắc tự kiểm tra/tải (áp dụng ngay) + nút kiểm tra ngay. Chỉ CÀI khi người dùng bấm "Khởi động lại để cập nhật". */
function UpdateSettings({ autoUpdate, label, disabled, onAutoUpdate, legacyCheck, legacy }: {
  autoUpdate: boolean; label: string; disabled: boolean; onAutoUpdate: (value: boolean) => void; legacyCheck: () => void; legacy: UpdateResult | null;
}) {
  const state = useUpdates();
  const api = window.studio.updates;
  const checking = state?.status === 'checking';
  return (
    <section className="settings-section settings-update" aria-labelledby="settings-update">
      <h5 id="settings-update">{t('Cập nhật')}</h5>
      <label className="settings-row settings-toggle" title={t('Khi bật, Amee tự hỏi GitHub Releases khi mở và mỗi 6 giờ, tải ngầm bản mới và kiểm tra mã băm. Bản mới chỉ được cài khi bạn bấm "Khởi động lại để cập nhật".')}>
        <span>{t(label)}</span>
        <input type="checkbox" checked={autoUpdate} disabled={disabled} onChange={e => onAutoUpdate(e.target.checked)} />
      </label>
      <div className="agent-row">
        <button className="agent-btn" disabled={disabled || checking || state?.status === 'downloading'} onClick={() => { if (api) void api.check(); else legacyCheck(); }}>
          <RefreshCw size={13} /> {checking ? t('Đang kiểm tra…') : t('Kiểm tra bản cập nhật')}
        </button>
        {state && (state.status === 'available' || state.status === 'ready' || state.status === 'downloading') && (
          <button className="agent-link" onClick={() => void window.studio.settings.openRelease(state.url)}>{t('Xem ghi chú phát hành')}</button>
        )}
      </div>
      {state && state.message && (
        <div className={`agent-rules-status ${state.status === 'error' ? 'review' : 'trusted'}`} role="status">{t(state.message)}</div>
      )}
      {!api && legacy && (
        <div className={`agent-rules-status ${legacy.status === 'update' ? 'review' : 'trusted'}`}>
          {legacy.message}
          {legacy.status === 'update' && <> <button className="agent-link" onClick={() => void window.studio.settings.openRelease(legacy.url)}>{t("Mở trang tải về")}</button></>}
        </div>
      )}
      <small className="agent-rules-note">{t('Chỉ hỏi GitHub Releases của Amee, không gửi dữ liệu của bạn. Bộ cài được kiểm tra mã băm SHA-256 do GitHub công bố trước khi cài.')}</small>
    </section>
  );
}
