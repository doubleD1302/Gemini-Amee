import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, AudioLines, Power, X } from 'lucide-react';
import { t } from '../i18n';
import { listen, type MusicStatus } from './audio';
import { MusicArt, MusicCanvas, paintMusic } from './MusicArt';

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
  const [strength, setStrength] = useState(100);
  const intensity = useRef(1);
  const session = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const system = window.studio.systemAudio;
  const available = system !== false && !!navigator.mediaDevices?.getDisplayMedia;
  const active = state === 'playing' || state === 'waiting' || state === 'starting';
  const problem = state === 'no-audio' || state === 'error';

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
        <p>{system
          ? t('Phát nhạc trên YouTube hoặc ứng dụng khác. Amee phân tích âm thanh hệ thống ngay trên máy, không dùng mic hay lưu âm thanh.')
          : t('Chọn thẻ YouTube và bật chia sẻ âm thanh của thẻ. Amee chỉ phân tích âm thanh ngay trên máy.')}</p>
        <label className="music-strength">
          {t('Cường độ')}
          <input type="range" min="20" max="160" step="5" value={strength} onChange={e => {
            const value = e.currentTarget.valueAsNumber;
            intensity.current = value / 100;
            setStrength(value);
          }} />
          <span>{strength}%</span>
        </label>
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
