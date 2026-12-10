import { useCallback, useEffect, useState } from 'react';
import { Camera, ChevronDown, ChevronRight, Globe, Trash2 } from 'lucide-react';
import type { PreviewLogsInfo, PreviewStatus } from '../types';
import { ImageComparison } from './ImageComparison';
import './AgentPanel.css';

function errText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');
}

/**
 * Xem trước web (Giai đoạn 3, mục 2). Tuỳ chọn và luôn hỏi quyền: bạn tự mở trang (chỉ localhost) và tự bấm chụp;
 * ảnh chỉ rời máy khi bạn gửi tin nhắn kèm ảnh. Agent muốn mở/chụp phải qua thẻ duyệt ở timeline; lỗi console đọc qua preview_logs.
 */
export function PreviewPanel({ sessionId, onToast, defaultOpen = false }: { sessionId: string; onToast: (message: string) => void; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [st, setSt] = useState<PreviewStatus>({ open: false, url: '' });
  const [logInfo, setLogInfo] = useState<PreviewLogsInfo>({ open: false, url: '', total: 0, errorCount: 0, entries: [] });
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [url, setUrl] = useState('http://localhost:5173');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const refreshLogs = useCallback((onlyErr = errorsOnly) => {
    if (!window.studio.preview.logs) return;
    window.studio.preview.logs({ errorsOnly: onlyErr, limit: 40 }).then(setLogInfo).catch(() => undefined);
  }, [errorsOnly]);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    window.studio.preview.status().then(s => { if (alive) { setSt(s); refreshLogs(); } }).catch(() => undefined);
    const off = window.studio.preview.onChange(s => { if (alive) { setSt(s); refreshLogs(); } });
    return () => { alive = false; off(); };
  }, [open, refreshLogs]);

  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };

  return (
    <div className="agent-checkpoints agent-preview">
      <button className="agent-cp-toggle" onClick={() => setOpen(v => !v)}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <Globe size={13} /> Xem trước web
        {st.open && <span className="agent-rules-badge trusted">đang mở</span>}
        {st.open && logInfo.errorCount > 0 && <span className="agent-rules-badge review">{logInfo.errorCount} lỗi console</span>}
      </button>
      {open && (
        <div className="agent-rules-body">
          <p className="agent-rules-note">
            Mở dev server của project (chỉ <code>localhost</code>/<code>127.0.0.1</code>) trong cửa sổ riêng, tách biệt khỏi Amee (không dùng chung cookie, mọi quyền camera/vị trí bị từ chối).
            Agent có thể tự đọc lỗi đỏ bằng <code>preview_logs</code>; chụp màn hình luôn cần bạn duyệt.
          </p>
          <div className="agent-row">
            <input className="agent-term-input" value={url} onChange={e => setUrl(e.target.value)} maxLength={2000} placeholder="http://localhost:5173"
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && url.trim()) { e.preventDefault(); void act(() => window.studio.preview.open(url)); } }} />
            <button className="agent-btn primary" disabled={busy || !url.trim()} onClick={() => act(() => window.studio.preview.open(url))}>Mở</button>
          </div>
          {st.open && (
            <>
              <div className="agent-rules-status trusted">Đang mở: <code>{st.url}</code></div>
              <div className="agent-row">
                <button className="agent-btn" disabled={busy} onClick={() => act(async () => { const a = await window.studio.preview.captureAttach(sessionId); onToast(`Đã chụp ${a.width}×${a.height} và đính kèm vào tin nhắn kế tiếp.`); })}>
                  <Camera size={14} /> Chụp & đính kèm
                </button>
                <button className="agent-btn ghost" disabled={busy} onClick={() => act(() => window.studio.preview.close())}>Đóng xem trước</button>
              </div>
              {window.studio.preview.comparisonShot && <ImageComparison key={sessionId + st.url} sessionId={sessionId} />}
              <div className="agent-preview-logs">
                <div className="agent-row">
                  <strong style={{ fontSize: 12 }}>Console trình duyệt ({logInfo.total}{logInfo.errorCount ? ` · ${logInfo.errorCount} lỗi` : ''})</strong>
                  <label className="agent-toggle" style={{ marginLeft: 'auto' }}>
                    <input type="checkbox" checked={errorsOnly} onChange={e => { setErrorsOnly(e.target.checked); refreshLogs(e.target.checked); }} />
                    <span>Chỉ lỗi</span>
                  </label>
                  {logInfo.total > 0 && window.studio.preview.clearLogs && (
                    <button type="button" className="agent-btn small ghost" disabled={busy} onClick={() => act(async () => { const cleared = await window.studio.preview.clearLogs!(); setLogInfo(cleared); })}>
                      <Trash2 size={11} /> Xoá log
                    </button>
                  )}
                </div>
                {logInfo.entries.length === 0 ? (
                  <div className="agent-cp-empty">Chưa có {errorsOnly ? 'lỗi console' : 'log console'} nào trên trang này.</div>
                ) : (
                  <pre className="agent-term-log" style={{ maxHeight: 160, overflow: 'auto', marginTop: 6 }}>
                    {logInfo.entries.map(e => `[${e.level.toUpperCase()}] ${e.message}${e.source ? ` (${e.source}${e.line ? ':' + e.line : ''})` : ''}`).join('\n')}
                  </pre>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {err && <div className="agent-step error">{err}</div>}
    </div>
  );
}
