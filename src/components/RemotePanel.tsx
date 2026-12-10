import { useConfirm } from './ConfirmDialog';
import { useCallback, useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Copy, RefreshCw } from 'lucide-react';
import type { RemoteInfo } from '../types';
import { t } from '../i18n';

function errText(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

/** Mã QR vẽ bằng SVG (React tạo phần tử, không chèn HTML). */
function QrCode({ text, size = 176 }: { text: string; size?: number }) {
  const cells = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const dark: string[] = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) dark.push(`M${c},${r}h1v1h-1z`);
    return { n, d: dark.join('') };
  }, [text]);
  const q = 2;
  return (
    <svg className="remote-qr" width={size} height={size} viewBox={`${-q} ${-q} ${cells.n + q * 2} ${cells.n + q * 2}`} role="img" aria-label={t('Mã QR ghép nối điện thoại')} shapeRendering="crispEdges">
      <rect x={-q} y={-q} width={cells.n + q * 2} height={cells.n + q * 2} fill="#ffffff" />
      <path d={cells.d} fill="#111111" />
    </svg>
  );
}

/**
 * Điều khiển từ điện thoại qua mạng LAN: bật/tắt (áp dụng ngay), cổng, link + mã QR ghép nối, đổi mã.
 * Mã ghép nối nằm sau dấu # trong link nên không gửi lên server; đổi mã thì mọi điện thoại cũ mất quyền.
 */
export function RemotePanel() {
  const confirm = useConfirm();
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  const [port, setPort] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState(0);
  const [shown, setShown] = useState(false);

  const load = useCallback(() => {
    window.studio.remote.info().then(i => { setInfo(i); setPort(String(i.port)); }).catch(e => setErr(errText(e)));
  }, []);
  useEffect(() => {
    load();
    const off = window.studio.remote.onChange(i => { setInfo(i); setPort(String(i.port)); });
    const timer = setInterval(load, 5000);   // số thiết bị đang kết nối
    return () => { off(); clearInterval(timer); };
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await fn(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); load(); }
  };
  const toggle = (on: boolean) => act(() => window.studio.settings.set({ remoteEnabled: on }));
  const savePort = () => act(() => window.studio.settings.set({ remotePort: Number(port) }));
  const rotate = async () => {
    if (!await confirm('Đổi mã ghép nối', t('Đổi mã ghép nối? Mọi điện thoại đã ghép nối sẽ mất quyền và phải quét mã mới.'), true)) return;
    void act(() => window.studio.remote.rotate());
  };

  if (!info) return err ? <div className="agent-step error">{err}</div> : null;
  const urls = info.urls || [];
  const cur = urls[Math.min(pick, Math.max(0, urls.length - 1))];
  return (
    <div className="remote-panel">
      <label className="settings-row settings-toggle" title={t('Mở một web app điều khiển trong mạng LAN: từ điện thoại có thể xem tiến độ, giao việc, duyệt/từ chối và dừng phiên Agent/CLI.')}>
        <span>{t('Điều khiển từ điện thoại (mạng LAN)')}</span>
        <input type="checkbox" checked={info.enabled} disabled={busy} onChange={e => void toggle(e.target.checked)} />
        <small>
          {info.running ? t('Đang chạy · {count} thiết bị đang kết nối', { count: info.connections }) : info.enabled ? (info.error || t('Đang khởi động…')) : t('Tắt')}
        </small>
      </label>
      {info.enabled && (
        <>
          <label className="settings-row" title={t('Cổng trên máy tính mà điện thoại kết nối tới. Áp dụng ngay.')}>
            <span>{t('Cổng')}</span>
            <div className="agent-row">
              <input type="number" inputMode="numeric" min={1025} max={65535} value={port} onChange={e => setPort(e.target.value)} />
              <button type="button" className="agent-btn small" disabled={busy || port === String(info.port)} onClick={() => void savePort()}>{t('Đổi cổng')}</button>
            </div>
          </label>
          {info.running && !urls.length && <div className="agent-rules-status review">{t('Không tìm thấy địa chỉ mạng LAN. Hãy kết nối máy tính vào Wi-Fi/mạng nội bộ.')}</div>}
          {cur && (
            <div className="remote-pair">
              {shown ? <QrCode text={cur.url} /> : (
                <button type="button" className="remote-qr-hidden" onClick={() => setShown(true)}>{t('Hiện mã QR ghép nối')}</button>
              )}
              <div className="remote-pair-side">
                <p>{t('Điện thoại và máy tính cùng mạng Wi-Fi. Quét mã bằng camera, mở link, rồi “Thêm vào màn hình chính” để dùng như app.')}</p>
                {urls.length > 1 && (
                  <select value={pick} onChange={e => setPick(Number(e.target.value))} aria-label={t('Địa chỉ mạng')}>
                    {urls.map((u, i) => <option key={u.address} value={i}>{u.address} ({u.name})</option>)}
                  </select>
                )}
                <code className="remote-addr">http://{cur.address}:{info.port}</code>
                <div className="agent-row">
                  <button type="button" className="agent-btn small" onClick={() => void window.studio.copy(cur.url)}><Copy size={12} /> {t('Chép link ghép nối')}</button>
                  <button type="button" className="agent-btn small ghost" disabled={busy} onClick={rotate}><RefreshCw size={12} /> {t('Đổi mã')}</button>
                </div>
              </div>
            </div>
          )}
          <small className="agent-rules-note">
            {t('Ai có link/mã này trong cùng mạng đều điều khiển được Amee, kể cả duyệt lệnh. Kết nối là HTTP trong mạng LAN (không mã hoá): chỉ dùng ở mạng tin cậy, đừng bật ở Wi-Fi công cộng; nghi lộ mã thì bấm Đổi mã. Lần đầu bật, Windows có thể hỏi cho phép ứng dụng qua tường lửa (chọn mạng Riêng tư).')}
          </small>
        </>
      )}
      {err && <div className="agent-step error">{err}</div>}
    </div>
  );
}
