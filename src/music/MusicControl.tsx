import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, AudioLines, Power, X, Waves, Orbit, Sparkles } from 'lucide-react';
import { createPortal } from 'react-dom';
import { t } from '../i18n';
import { listen, type MusicStatus } from './audio';
import { MusicArt, MusicCanvas, MusicField, paintMusic } from './MusicArt';
import type { MusicLevel } from './field';

const levels = [
  { id: 'low', title: 'Thấp', icon: Waves, hint: 'Viền sáng nhẹ và sóng âm quanh logo.' },
  { id: 'high', title: 'Cao', icon: Sparkles, hint: 'Dải sáng chuyển động, phổ âm hai bên và bụi sáng.' },
  { id: 'max', title: 'Max', icon: Orbit, hint: 'Cực quang, quỹ đạo và hạt sáng chuyển động theo nhạc.' },
] as const;

function preference(key: string) {
  try { return localStorage.getItem('gps.music.' + key); } catch { return null; }
}
function save(key: string, value: string) {
  try { localStorage.setItem('gps.music.' + key, value); } catch { /* current session */ }
}

const messages = {
  off: 'Đang tắt',
  starting: 'Đang kết nối…',
  waiting: 'Đang chờ âm thanh',
  playing: 'Đang theo nhạc',
  'no-audio': 'Không có âm thanh. Chọn lại thẻ YouTube và bật chia sẻ âm thanh.',
  error: 'Không thể kết nối âm thanh. Hãy kiểm tra thiết bị phát rồi thử lại.',
};

export function MusicControl() {
  const [state, setState] = useState<MusicStatus>('off');
  const [strength, setStrength] = useState(() => Math.min(160, Math.max(20, Number(preference('strength')) || 100)));
  const [level, setLevel] = useState<MusicLevel>(() => {
    const stored = preference('level');
    return stored === 'low' || stored === 'max' ? stored : 'high';
  });
  const intensity = useRef(strength / 100);
  const session = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const system = window.studio.systemAudio;
  const available = system !== false && !!navigator.mediaDevices?.getDisplayMedia;
  const active = state === 'playing' || state === 'waiting' || state === 'starting';
  const problem = state === 'no-audio' || state === 'error';
  useEffect(() => {
    const root = document.documentElement;
    if (state === 'playing') root.dataset.music = level;
    return () => { delete root.dataset.music; };
  }, [level, state]);

  function stop(next: MusicStatus = 'off') {
    session.current?.abort();
    session.current = null;
    setState(next);
  }
  useEffect(() => {
    const leave = () => stop();
    // Studio's guest view hides the entire title bar, including the stop control.
    const visibility = new ResizeObserver(([entry]) => {
      if (session.current && !entry.contentRect.width) stop();
    });
    visibility.observe(trigger.current!);
    window.addEventListener('pagehide', leave);
    return () => { visibility.disconnect(); window.removeEventListener('pagehide', leave); session.current?.abort(); };
  }, []);

  async function toggle() {
    if (session.current) return stop();
    const controller = new AbortController();
    session.current = controller;
    setState('starting');
    try {
      await listen(controller.signal, () => intensity.current, paintMusic, next => {
        if (controller.signal.aborted) return;
        if (next === 'off' || next === 'no-audio') stop(next);
        else setState(next);
      });
    } catch (e) {
      if (controller.signal.aborted) return;
      const cancelled = !system && e instanceof DOMException && e.name === 'NotAllowedError';
      stop(cancelled ? 'off' : 'error');
    }
  }

  const status = !available ? t('Tính năng này cần Amee trên Windows hoặc trình duyệt hỗ trợ chia sẻ âm thanh.')
    : system && state === 'no-audio' ? t(messages.error) : t(messages[state]);
  return <>
    {state === 'playing' && createPortal(<MusicField level={level} />, document.body)}
    <button ref={trigger} type="button" className="music-button" data-state={state} popoverTarget="music-options"
      title={t('Hiệu ứng theo nhạc') + ' · ' + status} aria-label={t('Nhịp nhạc')} aria-haspopup="dialog">
      <MusicCanvas kind="meter" />
      <span>{t('Nhịp nhạc')}</span>
    </button>
    <div popover="auto" id="music-options" className="music-panel" role="dialog" aria-labelledby="music-title">
      <div className="music-head">
        <AudioLines size={17} />
        <strong id="music-title">{t('Hiệu ứng theo nhạc')}</strong>
        <button type="button" aria-label={t('Đóng')} popoverTarget="music-options" popoverTargetAction="hide"><X size={16} /></button>
      </div>
      <MusicArt />
      <div role="status" className={'music-status' + (problem ? ' problem' : active ? ' on' : '')}>{status}</div>
      {available && <>
        <div className="music-levels" role="group" aria-label={t('Mức hiệu ứng')}>
          {levels.map(({ id, title, icon: Icon }) =>
            <button key={id} type="button" aria-pressed={level === id} onClick={() => {
              setLevel(id); save('level', id);
            }}><Icon size={15} />{t(title)}</button>)}
        </div>
        <div className="music-hint">{t(levels.find(x => x.id === level)!.hint)}</div>
        <label className="music-strength">
          {t('Cường độ')}
          <input type="range" min="20" max="160" step="5" value={strength} onChange={e => {
            const value = e.currentTarget.valueAsNumber;
            intensity.current = value / 100;
            save('strength', String(value));
            setStrength(value);
          }} />
          <span>{strength}%</span>
        </label>
        <p>{system
          ? t('Phát nhạc trên YouTube hoặc ứng dụng khác. Amee phân tích âm thanh hệ thống ngay trên máy, không dùng mic hay lưu âm thanh.')
          : t('Chọn thẻ YouTube và bật chia sẻ âm thanh của thẻ. Amee chỉ phân tích âm thanh ngay trên máy.')}</p>
        <div className="music-actions">
          <button type="button" className={active ? 'active' : ''} onClick={toggle}>
            <Power size={14} />{t(active ? 'Tắt hiệu ứng' : 'Bật hiệu ứng')}
          </button>
          <a href="https://www.youtube.com/" target="_blank" rel="noreferrer">{t('Mở YouTube')}<ArrowUpRight size={15} /></a>
        </div>
      </>}
    </div>
  </>;
}
