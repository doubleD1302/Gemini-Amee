import { useCallback, useEffect, useRef, useState } from 'react';
import './creative.css';
import { Settings2 } from 'lucide-react';
import { BrainPicker, type Brain } from '../Brain';
import { api, errText, type CliControlCommand, type StudioUsage } from '../types';
import { tr } from '../lab/UI';

export function useUsage(id: string, busy: boolean) {
  const [info, setInfo] = useState<StudioUsage>(),
    [error, setError] = useState('');
  const version = useRef(0);
  const update = useCallback(
    async (cmd?: CliControlCommand) => {
      const ticket = ++version.current;
      try {
        const data = await api().cliControl(id, cmd);
        if (ticket === version.current) {
          setInfo(data);
          if (cmd) setError('');
        }
      } catch (e) {
        if (ticket === version.current) setError(errText(e));
      }
    },
    [id],
  );
  useEffect(() => {
    void update();
    const off = api().onEvent((e) => {
      if (e.type === 'cli-budget') void update();
    });
    const timer = setInterval(() => void update(), 3500);
    return () => {
      off();
      clearInterval(timer);
      version.current++;
    };
  }, [update, busy]);
  return { info, error, update, full: !!info?.limit && info.used >= info.limit };
}

export function CliPanel({
  brain,
  usage,
  guest = false,
}: {
  brain: Brain;
  usage: ReturnType<typeof useUsage>;
  guest?: boolean;
}) {
  const { info, full, error, update } = usage;
  const [confirm, setConfirm] = useState(false);
  const choice = brain.choice,
    profile = brain.profiles.find((p) => p.id === choice?.profileId);
  const model = choice?.model || profile?.defaults?.model || tr('Mặc định CLI', 'CLI default');
  const context =
    info?.profileId === choice?.profileId && (!choice?.model || info?.model === choice.model) ? info?.context : null;
  const turns = info?.limit
    ? Math.max(0, info.limit - info.used) + ' / ' + info.limit + ' ' + tr('lượt còn lại', 'turns left')
    : (info?.used ?? 0) + ' ' + tr('lượt đã dùng', 'turns used');
  if (guest)
    return (
      <div className={'co-note' + (full ? ' warn' : '')}>
        {!choice
          ? tr('Chỉ vẽ tay · chưa chọn AI', 'Drawing only · no AI selected')
          : full
            ? tr('Đã hết lượt AI. Bạn vẫn có thể vẽ tay.', 'Out of AI turns. You can still draw.')
            : turns}
      </div>
    );
  return (
    <div className="co-cli">
      <div className="co-brain">
        <BrainPicker brain={brain} align="right" />
      </div>
      {brain.problem && <p className="co-note warn">{brain.problem}</p>}
      <details onToggle={() => setConfirm(false)}>
        <summary className={'co-between' + (full ? ' warn' : '')}>
          <Settings2 size={14} />
          <span title={model}>
            {model}
            {choice?.effort ? ' · ' + choice.effort : ''}
          </span>
          <b>{turns}</b>
        </summary>
        <section className="co-design">
          <strong>{tr('Lượt AI trong dự án', 'Project AI turns')}</strong>
          <form
            key={info?.limit}
            className="co-options"
            onSubmit={(e) => {
              e.preventDefault();
              void update({ action: 'limit', limit: Number(new FormData(e.currentTarget).get('limit')) });
            }}
          >
            <input
              type="number"
              min={0}
              max={9999}
              name="limit"
              required
              aria-label={tr('Giới hạn lượt AI', 'AI turn limit')}
              defaultValue={info?.limit ?? 0}
            />
            <button className="st-btn" disabled={!info}>
              {tr('Đặt giới hạn', 'Set limit')}
            </button>
          </form>
          <p className="co-note">
            {tr(
              '0 là không giới hạn. Mỗi lần gọi CLI tính một lượt, kể cả góp ý và kiểm tra. Bộ đếm dùng chung đến khi đóng dự án hoặc bắt đầu buổi mới.',
              '0 means unlimited. Each CLI call counts, including tips and reviews. The counter is shared until the project closes or a new session starts.',
            )}
          </p>
          <button
            type="button"
            className="st-tool"
            disabled={!info?.used || info.busy}
            onClick={() => {
              if (confirm) void update({ action: 'restart' });
              setConfirm(!confirm);
            }}
          >
            {confirm
              ? tr('Xác nhận đặt lại về 0 lượt đã dùng', 'Confirm resetting used turns to zero')
              : tr('Bắt đầu buổi mới', 'Start new session')}
          </button>
          <strong>{tr('Ngữ cảnh của tranh', 'Drawing context')}</strong>
          <select
            disabled={!info || info.busy}
            value={info?.mode || 'auto'}
            aria-label={tr('Ngữ cảnh', 'Context')}
            onChange={(e) => void update({ action: 'mode', mode: e.target.value === 'drawing' ? 'drawing' : 'auto' })}
          >
            <option value="auto">{tr('Tiếp nối cuộc trò chuyện', 'Continue conversation')}</option>
            <option value="drawing">{tr('Mỗi yêu cầu độc lập', 'Independent requests')}</option>
          </select>
          {info?.mode === 'drawing' ? (
            <p className="co-note">
              {tr(
                'Dùng tranh và yêu cầu hiện tại, bỏ qua lịch sử trò chuyện.',
                'Use the current drawing and request without chat history.',
              )}
            </p>
          ) : (
            <>
              {context?.window ? (
                <>
                  <progress value={context.used} max={context.window} />
                  <p className="co-note">
                    {context.used.toLocaleString()} / {context.window.toLocaleString()} tokens ·{' '}
                    {Math.round((context.used * 100) / context.window)}%
                  </p>
                </>
              ) : (
                <p className="co-note">{tr('CLI chưa báo số token.', 'Token usage unavailable.')}</p>
              )}
              <p className="co-note">
                {info?.renewed ? tr('Đã làm mới ngữ cảnh. ', 'Context refreshed. ') : ''}
                {tr(
                  'Khi đạt 85%, lượt tiếp theo mở phiên mới với tối đa 10 tin gần đây.',
                  'At 85%, the next request starts a new thread with up to 10 recent messages.',
                )}
              </p>
              <button
                type="button"
                className="st-tool"
                disabled={!info || info.busy}
                onClick={() => void update({ action: 'reset' })}
              >
                {tr('Quên hội thoại, giữ tranh', 'Forget conversation, keep artwork')} ({info?.messages || 0})
              </button>
            </>
          )}
        </section>
      </details>
      {full && (
        <p role="status" className="co-note warn">
          {tr('Đã hết lượt. Mở phần Lượt AI để điều chỉnh.', 'Limit reached. Expand AI turns to adjust it.')}
        </p>
      )}
      {error && (
        <p role="alert" className="co-note warn">
          {error}
        </p>
      )}
    </div>
  );
}
