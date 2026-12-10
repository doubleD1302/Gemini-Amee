import { useState } from 'react';
import { t } from '../i18n';
import type { SelectorMode, SelectorReport } from '../types';

const fields = { composer: 'Ô nhập', sendButton: 'Nút Gửi', response: 'Khối trả lời', responseContent: 'Nội dung trả lời' };

export function SelectorRepair({ connected }: { connected: boolean }) {
  const [draft, setDraft] = useState('');
  const [tested, setTested] = useState<string | null>(null);
  const [report, setReport] = useState<SelectorReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  function edit(value: string) {
    setDraft(value);
    setTested(null);
    setFeedback('');
  }
  async function run(mode: SelectorMode) {
    setBusy(true);
    setFeedback('');
    setTested(null);
    try {
      let rules;
      if (mode === 'test' || mode === 'apply') {
        try { rules = JSON.parse(draft); } catch { throw Error(t('JSON không hợp lệ.')); }
      }
      const result = await window.studio.selectorRepair!(mode, rules);
      setReport(result);
      if ((mode === 'inspect' && !draft) || mode === 'undo' || mode === 'apply') setDraft(JSON.stringify(result.current, null, 2));
      if (mode === 'test' && result.valid) setTested(draft);
      const messages = { inspect: 'Đã kiểm tra tab Gemini.', test: result.valid ? 'Quy tắc thử đã khớp.' : 'Có bộ chọn chưa khớp.', apply: 'Đã lưu bộ chọn vào extension.', undo: 'Đã hoàn tác bộ chọn.' };
      setFeedback(t(messages[mode]));
    } catch (error) { setFeedback(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }
  const disabled = busy || !connected || !window.studio.selectorRepair;
  return <section className="connection-card selector-repair">
    <strong>{t('Sửa kết nối Gemini Web')}</strong>
    <small>{t('Kiểm tra trên tab Gemini đang ghép nối. Nút Gửi có thể chỉ hiện khi đang soạn. Khối trả lời cần một cuộc chat đã có câu trả lời.')}</small>
    <button className="outline-button compact" disabled={disabled} onClick={() => run('inspect')}>{t('Kiểm tra tab')}</button>
    {report && <ul>{Object.entries(fields).map(([key, label]) => <li key={key}>{t(label)} · {t(report.matched[key] ? 'Đã tìm thấy' : 'Chưa tìm thấy')}</li>)}</ul>}
    <label>{t('Bộ chọn CSS (JSON)')}
      <textarea value={draft} disabled={busy} onChange={e => edit(e.target.value)} placeholder={'{"composer":"textarea.new-prompt"}'} rows={4} />
    </label>
    <small>composer · sendButton · response · responseContent</small>
    <label>{t('Nạp tệp JSON')}
      <input type="file" accept=".json,application/json" disabled={busy} onChange={async e => {
        const input = e.currentTarget, file = input.files?.[0];
        input.value = '';
        if (!file) return;
        if (file.size > 8192) { setFeedback(t('Tệp JSON quá lớn.')); return; }
        setBusy(true);
        try { edit(await file.text()); } catch { setFeedback(t('Không đọc được tệp.')); }
        finally { setBusy(false); }
      }} />
    </label>
    <div className="bridge-actions-stack">
      <button className="outline-button compact" disabled={disabled || !draft.trim()} onClick={() => run('test')}>{t('Thử bộ chọn')}</button>
      <button className="primary-button compact" disabled={disabled || tested !== draft} onClick={() => run('apply')}>{t('Áp dụng bộ chọn')}</button>
      <button className="outline-button compact" disabled={disabled || !report?.canUndo} onClick={() => run('undo')}>{t('Hoàn tác bộ chọn')}</button>
    </div>
    <small role="status">{busy ? t('Đang kiểm tra…') : feedback}</small>
  </section>;
}
