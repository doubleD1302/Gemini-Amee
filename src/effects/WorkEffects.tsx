import { memo, useEffect, useState } from 'react';
import { Feather, FolderOpen, Keyboard, MousePointerClick, Orbit, Pause, Play, Power, Sparkles } from 'lucide-react';
import { t } from '../i18n';
import type { WorkspaceActivity } from '../types';
import type { Theme } from '../music/art';
import { listenForClicks, listenForTyping } from './feedback';
import { listenForGestures } from './gestures';
import './effects.css';

export type Phase = NonNullable<WorkspaceActivity['phase']>;
const levels = [
  { id: 'off', label: 'Tắt', icon: Power },
  { id: 'soft', label: 'Nhẹ', icon: Feather },
  { id: 'vivid', label: 'Rực rỡ', icon: Sparkles },
] as const;

const options = [
  { key: 'typing', label: 'Khi gõ phím', hint: '', icon: Keyboard },
  { key: 'folders', label: 'Khi mở hoặc thêm thư mục', hint: 'Đánh dấu thư mục vừa mở hoặc tạo', icon: FolderOpen },
  { key: 'tasks', label: 'Khi có tác vụ', hint: 'Dải sáng chạy khi xử lý, vàng khi chờ duyệt', icon: Orbit },
  { key: 'clicks', label: 'Khi bấm nút', hint: 'Ánh sáng theo chủ đề tại điểm bấm', icon: MousePointerClick },
] as const;

const motions: Record<Theme, string> = {
  aurora: 'Hai dải sáng uốn lượn',
  galaxy: 'Sao chổi bay về hai phía',
  tide: 'Bọt nước nảy trên mép ô nhập',
  sunset: 'Mặt trời tỏa tia nắng',
  blossom: 'Cánh hoa bung theo phím gõ',
  neon: 'Cột đèn bật lên theo phím gõ',
  forest: 'Đốm sáng bay lên từ mép ô nhập',
  snow: 'Bông tuyết xoay theo phím gõ',
  reef: 'Xúc tu sứa trôi theo dòng nước',
  desert: 'Đường cát uốn thành đồi',
  dawn: 'Khinh khí cầu bay lên',
  circuit: 'Xung sáng chạy dọc đường mạch',
  lantern: 'Đèn giấy bay lên theo phím gõ',
  bamboo: 'Lá tre xoay trong gió',
  meteor: 'Vệt sao rơi chéo qua ô nhập',
  crystal: 'Tinh thể mọc lên theo phím gõ',
  mill: 'Cánh quạt xoay theo phím gõ',
  racer: 'Đèn hậu để lại vệt tốc độ',
  mushroom: 'Nấm nhỏ nhô lên từ mép ô nhập',
  fireworks: 'Pháo hoa nở theo phím gõ',
};

const storageKey = 'gps.workEffects';
type Preferences = { level: typeof levels[number]['id']; typing: boolean; tasks: boolean; clicks: boolean; folders: boolean };
function read(): Preferences {
  const defaults: Preferences = { level: 'soft', typing: true, tasks: true, clicks: true, folders: true };
  try {
    const p = JSON.parse(localStorage.getItem(storageKey) || '{}');
    if (p?.level === 'off' || p?.level === 'vivid') defaults.level = p.level;
    for (const { key } of options) if (p?.[key] === false) defaults[key] = false;
  } catch { /* Use defaults in a fresh or unavailable profile. */ }
  return defaults;
}

export const TypingEdge = memo(function TypingEdge() {
  return <span className="typing-edge" aria-hidden="true"><i /><canvas /></span>;
});

function Trail({ phase }: { phase: Phase }) {
  return <span className="work-trail" data-phase={phase} aria-hidden="true"><i /><i /></span>;
}

function Preview({ enabled, tasks }: { enabled: boolean; tasks: boolean }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!tasks) setPlaying(false);
  }, [tasks]);

  return <div className="work-preview">
    <Trail phase={tasks && playing ? 'running' : 'idle'} />
    <div className="work-sample">
      <div>
        <TypingEdge />
        <input aria-label={t('Gõ thử hiệu ứng')} placeholder={t('Gõ thử rồi nhấn Enter…')} autoComplete="off"
          spellCheck={false} maxLength={120} disabled={!enabled} />
      </div>
      <button type="button" onClick={() => setPlaying(v => !v)} disabled={!tasks}>
        {playing ? <Pause size={13} /> : <Play size={13} />}{t(playing ? 'Dừng thử' : 'Chạy thử')}
      </button>
    </div>
  </div>;
}

export function useWorkEffects(phase: Phase, theme: Theme) {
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
    if (live && typing) root.dataset.workTyping = 'on';
    if (live && tasks) root.dataset.workTasks = 'on';
    return () => {
      delete root.dataset.workEffects;
      delete root.dataset.workTyping;
      delete root.dataset.workTasks;
    };
  }, [live, level, typing, tasks]);
  useEffect(() => {
    if (live && !reduce && clicks) return listenForClicks(level === 'vivid', theme);
  }, [live, reduce, clicks, level, theme]);

  useEffect(() => {
    if (live && !reduce && typing) return listenForTyping(level === 'vivid', theme);
  }, [live, reduce, typing, level, theme]);

  useEffect(() => {
    if (live && !reduce) return listenForGestures(level === 'vivid', theme, prefs);
  }, [live, reduce, theme, level, prefs]);

  function change(patch: Partial<Preferences>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Session only. */ }
  }
  const status = state === 'running' ? t('Đang xử lý') : state === 'approval' ? t('Đang chờ duyệt') : '';
  const settings = (
    <section className="work-panel" aria-label={t('Hiệu ứng làm việc')}>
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
          <span>{t(label)}<small>{t(key === 'typing' ? motions[theme] : hint)}</small></span>
          <input type="checkbox" role="switch" aria-label={t(label)} checked={enabled && prefs[key]}
            disabled={!enabled} onChange={e => change({ [key]: e.currentTarget.checked })} />
        </label>)}
      <p>{reduce ? t('Hệ thống đang giảm chuyển động. Chỉ hiển thị dải màu tĩnh khi có tác vụ.')
        : t('Thử ngay tại đây mà không gửi yêu cầu cho AI. Hiệu ứng hoạt động độc lập với nhạc.')}</p>
    </section>
  );
  return { state, status, settings, trail: <Trail phase={state} /> };
}
