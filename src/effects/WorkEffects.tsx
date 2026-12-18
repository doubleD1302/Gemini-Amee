import { memo, useEffect, useRef, useState } from 'react';
import { Feather, Keyboard, MousePointerClick, Orbit, Pause, Play, Power, Sparkles, X } from 'lucide-react';
import { t } from '../i18n';
import type { WorkspaceActivity } from '../types';
import { listenForFeedback } from './feedback';
import './effects.css';

type Phase = NonNullable<WorkspaceActivity['phase']>;
const levels = [
  { id: 'off', label: 'Tắt', icon: Power },
  { id: 'soft', label: 'Nhẹ', icon: Feather },
  { id: 'vivid', label: 'Rực rỡ', icon: Sparkles },
] as const;

const options = [
  { key: 'typing', label: 'Khi gõ phím', hint: 'Sóng sáng dọc mép ô nhập', icon: Keyboard },
  { key: 'tasks', label: 'Khi có tác vụ', hint: 'Dải sáng chạy khi xử lý, vàng khi chờ duyệt', icon: Orbit },
  { key: 'clicks', label: 'Khi bấm nút', hint: 'Nút nhún nhẹ khi bạn bấm', icon: MousePointerClick },
] as const;

const storageKey = 'gps.workEffects';
type Preferences = { level: typeof levels[number]['id']; typing: boolean; tasks: boolean; clicks: boolean };
function read(): Preferences {
  const defaults: Preferences = { level: 'soft', typing: true, tasks: true, clicks: true };
  try {
    const p = JSON.parse(localStorage.getItem(storageKey) || '{}');
    if (p?.level === 'off' || p?.level === 'vivid') defaults.level = p.level;
    for (const { key } of options) if (p?.[key] === false) defaults[key] = false;
  } catch { /* Use defaults in a fresh or unavailable profile. */ }
  return defaults;
}

export const TypingEdge = memo(function TypingEdge() {
  return <span className="typing-edge" aria-hidden="true"><i /><i /><i /></span>;
});

function Trail({ phase }: { phase: Phase }) {
  return <span className="work-trail" data-phase={phase} aria-hidden="true"><i /><i /></span>;
}

function Preview({ enabled, tasks }: { enabled: boolean; tasks: boolean }) {
  const [playing, setPlaying] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = preview.current!.closest('[popover]')!;
    const close = () => {
      if (panel.matches(':popover-open')) return;
      setPlaying(false);
      preview.current!.querySelector('input')!.value = '';
    };
    panel.addEventListener('toggle', close);
    return () => panel.removeEventListener('toggle', close);
  }, []);
  useEffect(() => {
    if (!playing) return;
    if (!tasks) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setPlaying(false), 4000);
    return () => clearTimeout(timer);
  }, [playing, tasks]);

  return <div className="work-preview" ref={preview}>
    <div className="work-sky" aria-hidden="true">
      <svg className="work-ribbons" viewBox="0 0 320 64" fill="none">
        <defs>
          <linearGradient id="work-ink">
            <stop stopColor="#c8f169" stopOpacity="0" /><stop offset=".25" stopColor="#c8f169" />
            <stop offset=".7" stopColor="#72efda" /><stop offset="1" stopColor="#b699ff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g stroke="url(#work-ink)">
          <circle cx="160" cy="32" r="21" strokeOpacity=".6" />
          {[0, 1, 2, 3, 4, 5, 6].map(i => <path key={i} opacity={i ? .16 + i * .05 : .9}
            d={`M0 34 Q34 ${12+i*7} 66 33 T134 32 M186 32 Q218 ${6+i*7} 254 31 T320 30`} />)}
        </g>
        <g fill="#ecffbe"><circle cx="55" cy="28" r="1.7" /><circle cx="116" cy="42" r="1.3" />
          <circle cx="207" cy="21" r="1.5" /><circle cx="277" cy="38" r="1.5" /></g>
      </svg>
      <Sparkles size={22} strokeWidth={1.6} />
      <Trail phase={tasks && playing ? 'running' : 'idle'} />
    </div>
    <div className="work-sample">
      <div>
        <TypingEdge />
        <input aria-label={t('Gõ thử hiệu ứng')} placeholder={t('Gõ thử ở đây…')} autoComplete="off"
          spellCheck={false} maxLength={120} disabled={!enabled} />
      </div>
      <button type="button" onClick={() => setPlaying(v => !v)} disabled={!tasks}>
        {playing ? <Pause size={13} /> : <Play size={13} />}{t(playing ? 'Dừng thử' : 'Chạy thử')}
      </button>
    </div>
  </div>;
}

export const WorkEffects = memo(function WorkEffects({ phase }: { phase: Phase }) {
  const [prefs, setPrefs] = useState(read);
  const [reduce, setReduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hidden, setHidden] = useState(document.hidden);
  const { level, typing, tasks, clicks } = prefs;
  const enabled = level !== 'off';
  const live = enabled && !hidden;
  const state = live && tasks ? phase : 'idle';

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const motion = () => setReduce(media.matches);
    let minimized = false;
    const visibility = () => setHidden(document.hidden || minimized);
    const unsub = window.studio.onWindowHidden?.(value => { minimized = value; visibility(); });
    media.addEventListener('change', motion);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      media.removeEventListener('change', motion);
      unsub?.();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.workEffects = live ? level : 'off';
    if (live && tasks) root.dataset.workTasks = 'on';
    return () => { delete root.dataset.workEffects; delete root.dataset.workTasks; };
  }, [live, level, tasks]);
  useEffect(() => {
    if (live && !reduce && (typing || clicks)) return listenForFeedback(typing, clicks, level === 'vivid');
  }, [live, reduce, typing, clicks, level]);

  function change(patch: Partial<Preferences>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Session only. */ }
  }
  const title = t('Hiệu ứng làm việc');
  const status = state === 'running' ? t('Đang xử lý') : state === 'approval' ? t('Đang chờ duyệt') : '';
  return <>
    <Trail phase={state} />
    <button type="button" className="work-trigger" data-phase={state} popoverTarget="work-options"
      aria-label={title} title={status ? title + ' · ' + status : title} aria-haspopup="dialog">
      <Sparkles size={16} /><span>{t('Hiệu ứng')}</span>
    </button>
    <div popover="auto" id="work-options" className="work-panel" role="dialog" aria-labelledby="work-title">
      <div className="work-heading">
        <Sparkles size={17} /><strong id="work-title">{title}</strong>
        <button type="button" aria-label={t('Đóng')} popoverTarget="work-options" popoverTargetAction="hide"><X size={16} /></button>
      </div>
      <Preview enabled={live && typing && !reduce} tasks={live && tasks} />
      <div className="work-levels" role="group" aria-label={t('Mức hiệu ứng làm việc')}>
        {levels.map(({ id, label, icon: Icon }) =>
          <button type="button" key={id} aria-pressed={level === id} onClick={() => change({ level: id })}>
            <Icon size={14} />{t(label)}
          </button>)}
      </div>
      {options.map(({ key, label, hint, icon: Icon }) =>
        <label key={key} className="work-option">
          <Icon size={17} />
          <span>{t(label)}<small>{t(hint)}</small></span>
          <input type="checkbox" role="switch" aria-label={t(label)} checked={enabled && prefs[key]}
            disabled={!enabled} onChange={e => change({ [key]: e.currentTarget.checked })} />
        </label>)}
      <p>{reduce ? t('Hệ thống đang giảm chuyển động. Chỉ hiển thị dải màu tĩnh khi có tác vụ.')
        : t('Thử ngay tại đây mà không gửi yêu cầu cho AI. Hiệu ứng hoạt động độc lập với nhạc.')}</p>
    </div>
  </>;
});
