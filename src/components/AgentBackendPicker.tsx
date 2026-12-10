import { Bot, TerminalSquare } from 'lucide-react';
import { t } from '../i18n';
import { AGENT_BACKENDS, type AgentBackend } from '../utils/agentBackend';

/** Chọn nơi chạy Agent: Gemini Web hoặc một CLI (Codex / Antigravity / OpenCode) chạy trong thư mục dự án. */
export function AgentBackendPicker({ value, onChange, disabled }: { value: AgentBackend; onChange: (b: AgentBackend) => void; disabled?: boolean }) {
  const current = AGENT_BACKENDS.find(b => b.id === value) || AGENT_BACKENDS[0];
  return (
    <label className={`agent-backend ${value === 'gemini' ? 'gemini' : 'cli'}`} title={t(current.hint)}>
      {value === 'gemini' ? <Bot size={12} aria-hidden="true" /> : <TerminalSquare size={12} aria-hidden="true" />}
      <select value={value} disabled={disabled} onChange={e => onChange(e.target.value as AgentBackend)} aria-label={t('Chạy Agent bằng')}>
        {AGENT_BACKENDS.map(b => <option key={b.id} value={b.id}>{t(b.label)}</option>)}
      </select>
    </label>
  );
}
