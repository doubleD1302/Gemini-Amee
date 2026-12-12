// Biểu đồ của dashboard Profile CLI (SVG/HTML thuần, không thư viện): cột năng lượng, đường hạn mức + dự báo, token theo ngày, lịch hồi.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { CliHistory, CliHistorySeries } from '../types';
import { chartSegments, compactNumber, valueAt, type Forecast, type ResetItem } from '../utils/cliDashboard';
import { quotaLevel } from '../utils/cliQuota';
import { t, getUiLanguage } from '../i18n';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const locale = () => (getUiLanguage() === 'en' ? 'en-US' : 'vi-VN');
export const clock = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false });
/** "T7" / "Sat": kiểu ngắn của trình duyệt cho tiếng Việt ("Thứ 7") quá dài so với trục. */
const weekday = (at: number) => (getUiLanguage() === 'en' ? new Date(at).toLocaleDateString('en-US', { weekday: 'short' }) : ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(at).getDay()]);
export const dayName = (at: number) => { const d = new Date(at); return `${weekday(at)} ${getUiLanguage() === 'en' ? `${d.getMonth() + 1}/${d.getDate()}` : `${d.getDate()}/${d.getMonth() + 1}`}`; };
/** "14:30" trong ngày, "14:30 T6 18/12" khi khác ngày. */
export function when(at: number, now: number): string {
  return new Date(at).toDateString() === new Date(now).toDateString() ? clock(at) : `${clock(at)} ${dayName(at)}`;
}
/** Khoảng thời gian ngắn gọn: 42p, 3g 05p, 2 ngày. */
export function span(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return t('{m}p', { m });
  if (m < 48 * 60) return t('{h}g {m}p', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') });
  return t('{n} ngày', { n: Math.round(m / 1440) });
}

function useWidth(initial: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(160, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export interface Cell { id: string; name: string; kind: string; left: number; resetsAt: number | null }
/** Mỗi tài khoản một cột, mực dâng theo phần còn lại. Bấm để xem chi tiết. */
export function EnergyCells({ cells, focusId, selectedId, runningIds, now, onFocus }: { cells: Cell[]; focusId: string; selectedId: string; runningIds: string[]; now: number; onFocus: (id: string) => void }) {
  const kinds = [...new Set(cells.map(c => c.kind))];
  return (
    <div className="pd-cells" role="group" aria-label={t('Hạn mức còn lại theo tài khoản')}>
      {kinds.map(kind => { const own = cells.filter(c => c.kind === kind); return (
        <div key={kind} className="pd-cell-group" style={{ flexGrow: own.length, maxWidth: own.length * 110 }}>
          <div>{own.map(c => (
        <button key={c.id} type="button" className={`pd-cell ${c.id === focusId ? 'on' : ''} ${quotaLevel(c.left)}`} aria-pressed={c.id === focusId} onClick={() => onFocus(c.id)}
          title={`${c.kind} · ${c.name}: ${t('còn {n}%', { n: c.left })}${c.resetsAt ? ` · ${t('hồi lúc {time}', { time: when(c.resetsAt, now) })}` : ''}`}>
          <span className="pd-cell-num">{c.left}<small>%</small></span>
          <span className="pd-cell-tube"><span className={`pd-cell-fill ${runningIds.includes(c.id) ? 'live' : ''}`} style={{ height: `${Math.max(c.left, 1.5)}%` }} /></span>
          <span className="pd-cell-name">{c.id === selectedId && <i aria-label={t('Đang chọn')} />}<span>{c.name}</span></span>
          <span className="pd-cell-reset">{c.resetsAt && c.left < 99 ? span(c.resetsAt - now) : c.left >= 99 ? t('đầy') : ''}</span>
        </button>
          ))}</div>
          {kinds.length > 1 && <p>{kind}</p>}
        </div>
      ); })}
    </div>
  );
}

/** Đường nhỏ 24 giờ trong bảng. */
export function Sparkline({ series, now }: { series: CliHistorySeries | undefined; now: number }) {
  const W = 96, H = 26, from = now - DAY;
  const d = useMemo(() => {
    const segments = series ? clip(chartSegments(series.points, now), from, now) : [];
    if (!enough(segments)) return '';
    return segments.map(s => path(s, x => ((x - from) / DAY) * (W - 4) + 2, y => H - 2 - (y / 100) * (H - 4))).join('');
  }, [series, now, from]);
  if (!d) return <span className="pd-dim">—</span>;
  return <svg className="pd-spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true"><path d={d} /></svg>;
}

/** Dưới 10 phút số liệu thì đường chỉ là một chấm, chưa nói lên gì. */
const enough = (segments: [number, number][][]) => segments.reduce((a, s) => a + s[s.length - 1][0] - s[0][0], 0) >= 600_000;
function clip(segments: [number, number][][], from: number, to: number): [number, number][][] {
  return segments.flatMap(s => {
    const a = Math.max(from, s[0][0]), b = Math.min(to, s[s.length - 1][0]);
    if (a > b) return [];
    const inner = s.filter(p => p[0] > a && p[0] < b), va = valueAt([s], a), vb = valueAt([s], b);
    return [[[a, va ?? s[0][1]] as [number, number], ...inner, [b, vb ?? s[s.length - 1][1]] as [number, number]]];
  });
}
const path = (s: [number, number][], x: (t: number) => number, y: (v: number) => number) => s.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join('');

/** Hạn mức còn lại theo thời gian + đoạn dự báo tới giờ hồi. */
export function QuotaChart({ series, range, left, resetsAt, outlook, now }: { series: CliHistorySeries | undefined; range: 'day' | 'week'; left: number; resetsAt: number | null; outlook: Forecast; now: number }) {
  const [box, W] = useWidth(380);
  const [hover, setHover] = useState<number | null>(null);
  const H = 176, L = 30, R = 8, T = 10, B = 22;
  const back = range === 'day' ? DAY : 7 * DAY, ahead = range === 'day' ? 6 * HOUR : 2 * DAY;
  const from = now - back, to = now + ahead;
  const x = (at: number) => L + ((at - from) / (to - from)) * (W - L - R);
  const y = (v: number) => T + (1 - v / 100) * (H - T - B);
  const segments = useMemo(() => (series ? clip(chartSegments(series.points, now), from, now) : []), [series, now, from]);

  const future: [number, number][] = [];
  if (outlook && (outlook.state === 'runout' || outlook.state === 'safe' || outlook.state === 'idle')) {
    const perHour = outlook.state === 'idle' ? 0 : outlook.perHour;
    const end = outlook.state === 'runout' ? outlook.at : resetsAt || to;
    const stop = Math.min(end, to), at = Math.max(0, left - perHour * ((stop - now) / HOUR));
    future.push([now, left], [stop, at]);
    if (outlook.state !== 'runout' && resetsAt && resetsAt <= to) future.push([resetsAt, 100], [to, 100]);
    if (outlook.state === 'runout' && resetsAt && resetsAt <= to) future.push([resetsAt, 0], [resetsAt, 100], [to, 100]);
  }

  const ticks: { at: number; label: string }[] = [];
  const d = new Date(from); d.setMinutes(0, 0, 0);
  if (range === 'day') { d.setHours(Math.ceil((d.getHours() + 1) / 6) * 6); for (; d.getTime() < to; d.setHours(d.getHours() + 6)) ticks.push({ at: d.getTime(), label: clock(d.getTime()) }); }
  else { d.setHours(24); for (; d.getTime() < to; d.setDate(d.getDate() + 1)) ticks.push({ at: d.getTime(), label: weekday(d.getTime()) }); }

  const at = hover === null ? null : Math.min(to, Math.max(from, hover));
  const value = at === null ? null : at <= now ? valueAt(segments, at) : valueAt(future.length ? [future] : [], at);
  const move = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setHover(from + ((e.clientX - r.left - L) / (W - L - R)) * (to - from)); };
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setHover(h => Math.min(to, Math.max(from, (h ?? now) + (e.key === 'ArrowRight' ? 1 : -1) * (to - from) / 60)));
  };
  return (
    <div className="pd-chart" ref={box}>
      <svg width={W} height={H} role="img" tabIndex={0} aria-label={t('Hạn mức còn lại theo thời gian, hiện còn {n}%', { n: left })}
        onPointerMove={move} onPointerLeave={() => setHover(null)} onBlur={() => setHover(null)} onKeyDown={key}>
        {[0, 50, 100].map(v => <g key={v}><line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text className="tick" x={L - 7} y={y(v) + 3.5} textAnchor="end">{v}</text></g>)}
        {ticks.filter(k => x(k.at) > L + 10 && x(k.at) < W - 16).map(k => <text key={k.at} className="tick" x={x(k.at)} y={H - 5} textAnchor="middle">{k.label}</text>)}
        <rect className="future" x={x(now)} y={T} width={Math.max(0, W - R - x(now))} height={H - T - B} />
        {segments.map((s, i) => <path key={i} className="area" d={`${path(s, x, y)}L${x(s[s.length - 1][0]).toFixed(1)} ${y(0)}L${x(s[0][0]).toFixed(1)} ${y(0)}Z`} />)}
        {segments.map((s, i) => <path key={i} className="line" d={path(s, x, y)} />)}
        {future.length > 0 && <path className="guess" d={path(future, x, y)} />}
        <circle className="dot" cx={x(now)} cy={y(left)} r={4.5} />
        {at !== null && value !== null && <><line className="cross" x1={x(at)} x2={x(at)} y1={T} y2={H - B} /><circle className="dot" cx={x(at)} cy={y(value)} r={4} /></>}
      </svg>
      {at !== null && value !== null && (
        <div className="pd-tip" style={{ left: Math.min(W - 64, Math.max(64, x(at))), top: Math.max(0, y(value) - 50) }}>
          <strong>{Math.round(value)}%</strong><span>{when(at, now)}{at > now ? ` · ${t('dự báo')}` : ''}</span>
        </div>
      )}
      {!enough(segments) && <p className="pd-chart-empty">{t('Đang gom số liệu, đường sẽ hiện dần.')}</p>}
    </div>
  );
}

/** Token 7 ngày. */
export function DayBars({ days }: { days: CliHistory['days'] }) {
  const max = Math.max(...days.map(d => d.tokens), 1), total = days.reduce((a, d) => a + d.tokens, 0);
  return (
    <div className="pd-days" role="group" aria-label={t('Token theo ngày, 7 ngày qua')}>
      {days.map((d, i) => {
        const at = new Date(`${d.day}T12:00:00`).getTime(), today = i === days.length - 1;
        const label = `${dayName(at)}: ${d.tokens.toLocaleString(locale())} token`;
        return (
          <div key={d.day} className={`pd-day ${today ? 'today' : ''}`} tabIndex={0} role="img" aria-label={label}>
            <span className="pd-day-slot">
              {d.tokens > 0 && <span className="pd-day-bar" style={{ height: `${Math.max(4, (d.tokens / max) * 100)}%` }}>{d.tokens === max && total > 0 && <em>{compactNumber(d.tokens, locale())}</em>}</span>}
            </span>
            <span className="pd-day-name">{today ? t('nay') : weekday(at)}</span>
            <span className="pd-tip" aria-hidden="true"><strong>{compactNumber(d.tokens, locale())}</strong><span>{dayName(at)}</span></span>
          </div>
        );
      })}
    </div>
  );
}

/** Lịch hồi: tài khoản nào được nạp lại lúc nào, và nạp bao nhiêu. */
export function ResetTimeline({ items, lanes, total, now, focusId, onFocus }: { items: ResetItem[]; lanes: number; total: number; now: number; focusId: string; onFocus: (id: string) => void }) {
  const step = total <= 5 * HOUR ? HOUR : total <= 12 * HOUR ? 3 * HOUR : total <= DAY ? 6 * HOUR : total <= 7 * DAY ? DAY : 7 * DAY;
  const ticks: { x: number; label: string }[] = [];
  const d = new Date(now); d.setMinutes(0, 0, 0);
  if (step >= DAY) d.setHours(24); else d.setHours(d.getHours() + 1);
  while (step < DAY && d.getHours() % (step / HOUR)) d.setHours(d.getHours() + 1);
  for (; d.getTime() < now + total; step >= DAY ? d.setDate(d.getDate() + step / DAY) : d.setHours(d.getHours() + step / HOUR)) ticks.push({ x: (d.getTime() - now) / total, label: step >= DAY ? dayName(d.getTime()) : clock(d.getTime()) });
  return (
    <div className="pd-line" style={{ height: 12 + Math.max(1, lanes) * 30 }}>
      {ticks.filter(k => k.x > 0.1 && k.x < 0.97).map(k => <span key={k.x} className="pd-line-tick" style={{ left: `${k.x * 100}%` }}>{k.label}</span>)}
      <span className="pd-line-tick now" style={{ left: 0 }}>{t('bây giờ')}</span>
      {items.map(r => {
        const flip = r.x > 0.84;
        return (
          <button key={r.id} type="button" className={`pd-reset ${flip ? 'flip' : ''} ${r.id === focusId ? 'on' : ''}`} style={{ top: 4 + r.lane * 30, ...(flip ? { right: `${(1 - r.x) * 100}%` } : { left: `${r.x * 100}%` }) }} onClick={() => onFocus(r.id)}
            title={`${r.name}: ${t('hồi lúc {time}', { time: when(r.at, now) })}, ${t('thêm {n}%', { n: Math.round(r.gain) })}`}>
            <i aria-hidden="true" /><span>{r.name}</span><b>+{Math.round(r.gain)}%</b>
          </button>
        );
      })}
    </div>
  );
}
