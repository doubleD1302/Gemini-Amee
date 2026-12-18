import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, AudioLines, Power, X, Waves, Orbit, Sparkles, Check, Wind, Maximize2, Minimize2, ChevronLeft, ChevronRight } from 'lucide-react';
import { createPortal } from 'react-dom';
import { t } from '../i18n';
import { useWorkEffects, type Phase } from '../effects/WorkEffects';
import { ambient, listen, type MusicStatus } from './audio';
import { MusicArt, MusicCanvas, ThemeTile, configureMusic, paintMusic } from './MusicArt';
import { themeIds, themes, type MusicLevel, type Theme } from './art';

type Mode = 'audio' | 'ambient';

const levels = [
  { id: 'low', title: 'Thấp', icon: Waves },
  { id: 'high', title: 'Cao', icon: Sparkles },
  { id: 'max', title: 'Max', icon: Orbit },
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

export function MusicControl({ phase }: { phase: Phase }) {
  const [work, setWork] = useState(false);
  const [state, setState] = useState<MusicStatus>('off');
  const [expanded, setExpanded] = useState(false);
  const [strength, setStrength] = useState(() => Math.min(160, Math.max(20, Number(preference('strength')) || 100)));
  const [level, setLevel] = useState<MusicLevel>(() => {
    const stored = preference('level');
    return stored === 'low' || stored === 'max' ? stored : 'high';
  });
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = preference('theme');
    return themeIds.find(id => id === stored) ?? 'aurora';
  });
  const [mode, setMode] = useState<Mode>(() => preference('mode') === 'ambient' ? 'ambient' : 'audio');
  const effects = useWorkEffects(phase, theme);
  const intensity = useRef(strength / 100);
  const session = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const expand = useRef<HTMLButtonElement>(null);
  const system = window.studio.systemAudio;
  const audioAvailable = system !== false && !!navigator.mediaDevices?.getDisplayMedia;
  const active = state === 'playing' || state === 'waiting' || state === 'starting';
  const problem = state === 'no-audio' || state === 'error';
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.musicTheme = theme;
    if (state === 'playing') {
      root.dataset.music = level;
      root.dataset.musicMode = mode;
    }
    themes[theme].colors.forEach((color, i) => root.style.setProperty('--music-' + i, color));
    return () => {
      delete root.dataset.music;
      delete root.dataset.musicMode;
      delete root.dataset.musicTheme;
      themes[theme].colors.forEach((_, i) => root.style.removeProperty('--music-' + i));
    };
  }, [level, theme, state, mode]);
  useLayoutEffect(() => configureMusic(theme, level, strength / 100, expanded), [theme, level, strength, expanded]);

  function selectTheme(id: Theme) {
    setTheme(id);
    save('theme', id);
  }

  function stepTheme(direction: number) {
    selectTheme(themeIds[(themeIds.indexOf(theme) + direction + themeIds.length) % themeIds.length]);
  }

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

  async function start(source: Mode) {
    const controller = new AbortController();
    session.current = controller;
    if (source === 'ambient') {
      controller.signal.addEventListener('abort', () => paintMusic(), { once: true });
      ambient(controller.signal, () => intensity.current, paintMusic);
      setState('playing');
      return;
    }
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

  function switchMode(next: Mode) {
    if (mode === next) return;
    setMode(next);
    save('mode', next);
    stop();
    if (active && (next === 'ambient' || audioAvailable)) void start(next);
  }

  const available = mode === 'ambient' || audioAvailable;
  const status = mode === 'ambient' && active ? t('Đang tự chạy') : !available ? t('Tính năng này cần Amee trên Windows hoặc trình duyệt hỗ trợ chia sẻ âm thanh.')
    : system && state === 'no-audio' ? t(messages.error) : t(messages[state]);
  return <>
    {effects.trail}
    {state === 'playing' && createPortal(<MusicCanvas kind="field" level={level} theme={theme} />, document.body)}
    <button ref={trigger} type="button" className="music-button" data-phase={effects.state} data-state={state} popoverTarget="music-options"
      title={[t('Nhịp nhạc'), t(themes[theme].name), status, effects.status].filter(Boolean).join(' · ')} aria-label={t('Nhịp nhạc')} aria-haspopup="dialog">
      <MusicCanvas kind="meter" />
      <span>{t('Nhịp nhạc')}</span>
    </button>
    <div popover="auto" id="music-options" className="music-panel" role="dialog" aria-labelledby="music-title"
      data-expanded={expanded}
      onToggle={e => { if (e.newState === 'closed') { setExpanded(false); setWork(false); e.currentTarget.scrollTop = 0; } }}
      onKeyDown={e => {
        if (!expanded) return;
        if (e.key === 'Tab') {
          // A popover is non-modal. Keep Tab out of the hidden workspace
          // only while the scene covers the whole window.
          const last = e.currentTarget.querySelector<HTMLButtonElement>('.music-navigation button:last-child');
          if (e.target === (e.shiftKey ? expand.current : last)) {
            e.preventDefault();
            (e.shiftKey ? last : expand.current)?.focus();
          }
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          stepTheme(e.key === 'ArrowLeft' ? -1 : 1);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          expand.current?.focus();
          setExpanded(false);
        }
      }}>
      <div className="music-head">
        <AudioLines size={17} />
        <strong id="music-title">{t('Nhịp nhạc')}</strong>
        {!problem && available && (!work || active) && <span role="status" className={'music-status' + (active ? ' on' : '')}>{status}</span>}
        <button type="button" aria-label={t('Đóng')} popoverTarget="music-options" popoverTargetAction="hide"><X size={16} /></button>
      </div>
      <div className="music-pages" role="group" aria-label={t('Nhịp nhạc')}>
        <button type="button" aria-pressed={!work} onClick={() => setWork(false)}><Waves size={15} />{t('Cảnh và nhạc')}</button>
        <button type="button" aria-pressed={work} onClick={() => setWork(true)}><Sparkles size={15} />{t('Hiệu ứng làm việc')}</button>
      </div>
      {!work && <div className="music-preview" onPointerDown={e => {
        if (expanded && e.target === e.currentTarget) {
          e.preventDefault();
          expand.current?.focus();
        }
      }}>
        <MusicArt preview={!active} />
        {state === 'playing' && mode === 'audio' && <MusicCanvas kind="strip" />}
        {!expanded && state !== 'playing' && <small>{active ? status : t('Xem thử')}</small>}
        <button type="button" ref={expand} className="music-expand" onClick={() => setExpanded(!expanded)}
          title={t(expanded ? 'Thu nhỏ cảnh' : 'Phóng to cảnh')} aria-expanded={expanded}>
          {expanded ? <Minimize2 size={18} /> : <Maximize2 size={15} />}
        </button>
        {expanded && <div className="music-navigation">
          <button type="button" title={t('Chủ đề trước')} onClick={() => stepTheme(-1)}><ChevronLeft size={20} /></button>
          <span aria-live="polite">{t(themes[theme].name)}</span>
          <button type="button" title={t('Chủ đề sau')} onClick={() => stepTheme(1)}><ChevronRight size={20} /></button>
        </div>}
      </div>}
      <div className="music-themes" role="group" aria-label={t('Chủ đề')}>
        {themeIds.map(id => <button key={id} type="button" aria-pressed={id === theme}
          onClick={() => selectTheme(id)}>
          <ThemeTile theme={id} />
          <span>{t(themes[id].name)}</span>
          {id === theme && <Check size={14} strokeWidth={3} aria-hidden="true" />}
        </button>)}
      </div>
      {work ? effects.settings : <div className="music-settings">
        <div className="music-modes" role="group" aria-label={t('Chế độ chuyển động')}>
          <button type="button" aria-pressed={mode === 'audio'} onClick={() => switchMode('audio')}><AudioLines size={15} />{t('Theo nhạc')}</button>
          <button type="button" aria-pressed={mode === 'ambient'} onClick={() => switchMode('ambient')}><Wind size={15} />{t('Tự chạy')}</button>
        </div>
        {(problem || !available) && <div role="status" className="music-status problem">{status}</div>}
        {available && <>
          <div className="music-levels" role="group" aria-label={t('Mức hiệu ứng')}>
            {levels.map(({ id, title, icon: Icon }) =>
              <button key={id} type="button" aria-pressed={level === id} onClick={() => {
                setLevel(id); save('level', id);
              }}><Icon size={15} />{t(title)}</button>)}
          </div>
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
          <p>{mode === 'ambient' ? t('Chuyển động liên tục, không cần phát nhạc hay chia sẻ âm thanh.')
            : system ? t('Theo âm thanh Windows. Không dùng mic hay lưu bản ghi.')
            : t('Chọn thẻ YouTube và bật chia sẻ âm thanh của thẻ.')}</p>
          <div className="music-actions">
            <button type="button" className={active ? 'active' : ''} onClick={() => session.current ? stop() : void start(mode)}>
              <Power size={14} />{t(active ? 'Tắt hiệu ứng' : 'Bật hiệu ứng')}
            </button>
            {mode === 'audio' && <a href="https://www.youtube.com/" target="_blank" rel="noreferrer">{t('Mở YouTube')}<ArrowUpRight size={15} /></a>}
          </div>
        </>}
      </div>}
    </div>
  </>;
}
