import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Play, RotateCcw, Undo2, Redo2, Pause, Volume2, Plus, Square } from 'lucide-react';
import { api, type GameScan } from '../types';
import { make, ctx2 } from '../canvas';
import { tr } from './UI';
import {
  kinds,
  recipes,
  cols,
  rows,
  tiles,
  preset,
  level,
  route,
  checkLevel,
  startLevel,
  play,
  tone,
  type Run,
  type Kit,
  type Kind,
  type Team,
  type KitAsset,
} from './gameplay';
import { art } from './kitArt';
import './game-kit.css';

function picture(k: Kit, i = 0) {
  const img = art(k, i),
    c = make(img.w, img.h),
    ctx = ctx2(c);
  const pixels = ctx.createImageData(img.w, img.h);
  pixels.data.set(img.data);
  ctx.putImageData(pixels, 0, 0);
  return c;
}
const thumbnails = new Map<Kind, string>();
export function preview(kind: Kind) {
  if (!thumbnails.has(kind)) thumbnails.set(kind, picture(preset(kind), kind === 'skill' ? 4 : 0).toDataURL());
  return thumbnails.get(kind)!;
}
const icons: Partial<Record<number, Kind>> = { 3: 'hero', 5: 'item', 6: 'enemy', 7: 'npc', 8: 'shop', 9: 'relic' };
const controls: Record<string, number | 'wait' | 'cast'> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -cols,
  ArrowDown: cols,
  a: -1,
  d: 1,
  w: -cols,
  s: cols,
  ' ': 'cast',
  e: 'wait',
};
const biome = ['#67ba91', '#e3b45f', '#9080d9'];
const title = (kind: Kind) => tr(...recipes[kind].title);
const frames = (k: Kit) => Array.from({ length: recipes[k.kind].frames }, (_, i) => picture(k, i));
function message(code: string, team: Team) {
  const notes: Record<string, [string, string]> = {
    points: ['Đặt một điểm xuất phát và một đích.', 'Place one start and one exit.'],
    blocked: ['Đường đến đích bị chặn.', 'No path to the exit.'],
    goal: ['Không đủ mục tiêu có thể tiếp cận.', 'Not enough reachable objectives.'],
    spell: ['Nhiệm vụ này cần Sóng sao.', 'This quest needs Star pulse.'],
    mana: ['Thiếu năng lượng cho kỹ năng.', 'Not enough mana for this skill.'],
    cooldown: ['Kỹ năng đang hồi.', 'Skill on cooldown.'],
    contact: ['Chạm quái', 'Monster contact'],
    cast: ['Đã thi triển kỹ năng', 'Skill cast'],
    item: ['Đã nhận vật phẩm', 'Item collected'],
    relic: ['Đã trang bị bảo vật.', 'Relic equipped.'],
    bought: ['Đã mua hàng.', 'Purchase complete.'],
    shop: ['Hết hàng hoặc thiếu vàng.', 'Out of stock or not enough gold.'],
    quest: ['Cần hoàn thành nhiệm vụ để qua cổng.', 'Finish the quest before leaving.'],
    link: ['Liên kết đã mất. Chọn lại asset.', 'Broken link. Select an asset again.'],
  };
  if (code === 'talk') return (team.npc || preset('npc')).text;
  return notes[code] ? tr(...notes[code]) : '';
}
function teamOf(kit: Kit, assets: KitAsset[]) {
  const team: Team = {};
  for (const slot of kinds) {
    const id = kit.links?.[slot];
    if (id) team[slot] = assets.find((a) => a.id === id && a.kit.kind === slot)?.kit;
  }
  return team;
}
function Stage({
  kit,
  team,
  run,
  paint,
  guide,
  brush,
  playing,
  index,
  scrub,
  onMove,
}: {
  kit: Kit;
  team: Team;
  run: Run | null;
  paint: (i: number, start: boolean) => void;
  guide: boolean;
  brush: number;
  playing: boolean;
  index: number;
  scrub: React.RefObject<HTMLInputElement | null>;
  onMove: (action: number | 'cast' | 'wait') => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null),
    map = kit.kind === 'map';
  const graphics = useMemo(() => frames(kit), [kit]);
  const sprites = useMemo(
    () =>
      map ? Object.fromEntries(kinds.filter((k) => k !== 'map').map((k) => [k, frames(team[k] || preset(k))])) : {},
    [map, team],
  );
  const path = useMemo(() => (map && guide ? route(kit.cells!).path : []), [kit, guide, map]);
  useEffect(() => {
    if (run) ref.current?.focus({ preventScroll: true });
  }, [!!run]);
  useEffect(() => {
    const c = ref.current!,
      ctx = ctx2(c);
    ctx.imageSmoothingEnabled = false;
    const ms = map ? 85 : recipes[kit.kind].ms;
    const animate = map ? !!run || !reducedMotion() : playing && graphics.length > 1;
    let timer = 0,
      step = map ? 0 : index;
    let next = performance.now() + ms;
    function draw() {
      ctx.clearRect(0, 0, c.width, c.height);
      if (!map) ctx.drawImage(graphics[step % graphics.length], 0, 0, c.width, c.height);
      else {
        ctx.drawImage(graphics[0], 0, 0);
        const drawAt = (kind: Kind, i: number, size = 16) => {
          const list = sprites[kind],
            frame = list[step % list.length];
          ctx.drawImage(frame, (i % cols) * 16 + 8 - size / 2, Math.floor(i / cols) * 16 + 8 - size / 2, size, size);
        };
        if (!run) {
          ctx.fillStyle = '#11162728';
          for (let i = 0; i < cols; i++) ctx.fillRect(16 * i, 0, 1, c.height);
          for (let i = 0; i < rows; i++) ctx.fillRect(0, 16 * i, c.width, 1);
          ctx.fillStyle = '#fff9bd';
          for (const p of path) ctx.fillRect((p % cols) * 16 + 7, Math.floor(p / cols) * 16 + 7, 3, 3);
        }
        (run?.cells || kit.cells!).forEach((tile, i) => {
          const kind = icons[tile];
          if (kind && (!run || tile !== 3)) drawAt(kind, i);
          if (tile === 6 && run) {
            ctx.fillStyle = '#501733';
            ctx.fillRect((i % cols) * 16 + 1, Math.floor(i / cols) * 16, 14, 2);
            ctx.fillStyle = '#ff9978';
            ctx.fillRect(
              (i % cols) * 16 + 1,
              Math.floor(i / cols) * 16,
              Math.ceil((14 * run.monsters[i]) / (team.enemy || preset('enemy')).stats.hp),
              1,
            );
          }
        });
        if (run) {
          const radius = (team.skill || preset('skill')).stats.radius;
          ctx.strokeStyle = '#d4ffdf88';
          ctx.beginPath();
          ctx.arc((run.at % cols) * 16 + 8, Math.floor(run.at / cols) * 16 + 8, radius * 16, 0, Math.PI * 2);
          ctx.stroke();
          drawAt('hero', run.at, 18);
          if (run.message === 'cast' && step < 12) drawAt('skill', run.at, 2 * radius * 16);
          if (run.won || run.message === 'item') drawAt('effect', run.at, 32);
        }
      }
      if (!map && scrub.current) scrub.current.value = String(step % graphics.length);
    }
    // Keep the animation clock out of React so typing and scrubbing never re-render the full dialog per frame.
    function tick(now: number) {
      if (now >= next) {
        const advance = 1 + Math.floor((now - next) / ms);
        next += advance * ms;
        step += advance;
        draw();
      }
      timer = requestAnimationFrame(tick);
    }
    draw();
    if (animate) timer = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(timer);
  }, [map, graphics, sprites, path, kit, run, playing, index, scrub]);
  const lastCell = useRef(-1);
  function point(e: React.PointerEvent<HTMLCanvasElement>, start: boolean) {
    if (!map || run) return;
    const b = e.currentTarget.getBoundingClientRect(),
      x = Math.floor(((e.clientX - b.left) * cols) / b.width),
      y = Math.floor(((e.clientY - b.top) * rows) / b.height);
    if (x < 0 || x >= cols || y < 0 || y >= rows) {
      lastCell.current = -1;
      return;
    }
    const from = lastCell.current;
    lastCell.current = y * cols + x;
    if (start || from < 0 || brush === 3 || brush === 4) return paint(lastCell.current, start);
    const x0 = from % cols,
      y0 = Math.floor(from / cols);
    const steps = Math.max(Math.abs(x - x0), Math.abs(y - y0));
    for (let n = 1; n <= steps; n++) {
      paint(Math.round(y0 + ((y - y0) * n) / steps) * cols + Math.round(x0 + ((x - x0) * n) / steps), false);
    }
  }
  return (
    <canvas
      className={map ? 'gk-map' : 'gk-icon'}
      ref={ref}
      tabIndex={0}
      aria-label={map ? tr('Sân chơi', 'Playfield') : title(kit.kind)}
      width={graphics[0].width}
      height={graphics[0].height}
      style={{ cursor: map && !run ? (brush === 0 ? 'cell' : 'crosshair') : 'default' }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        point(e, true);
      }}
      onPointerMove={(e) => {
        if (e.buttons && e.currentTarget.hasPointerCapture(e.pointerId)) point(e, false);
      }}
      onKeyDown={(e) => {
        if (run && Object.hasOwn(controls, e.key)) {
          e.preventDefault();
          onMove(controls[e.key]);
        }
      }}
    />
  );
}
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
interface Props {
  template?: Kind;
  scan: GameScan;
  current: string | null;
  back: () => void;
  go: (id: string) => void;
  work: (job: () => Promise<void>) => Promise<void>;
}
export function GameKit({ scan, current, back, go, work, template }: Props) {
  const first = template ? undefined : scan.kits.find((a) => a.id === current);
  const initial = template || 'map';
  const [edit, setEdit] = useState(first),
    [kit, set] = useState<Kit>(() => first?.kit || preset(initial));
  const [name, rename] = useState(first?.name || recipes[initial].name),
    [brush, select] = useState(1);
  const [run, simulate] = useState<Run | null>(null),
    [guide, trace] = useState(true),
    [playing, toggle] = useState(() => !reducedMotion()),
    [index, jump] = useState(0);
  const [history, remember] = useState<Kit[]>([]);
  const [future, redo] = useState<Kit[]>([]);
  const scrub = useRef<HTMLInputElement>(null);
  const checkpoint = () => {
    redo([]);
    remember((prev) => [...prev.slice(-39), kit]);
  };
  const [linking, showLinks] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  useEffect(
    () => () => {
      void audio.current?.close();
    },
    [],
  );
  const map = kit.kind === 'map',
    r = recipes[kit.kind];
  const team = useMemo(() => teamOf(kit, scan.kits), [kit.links, scan.kits]);
  const problems = map ? checkLevel(kit, team) : [];
  if (kit.links && Object.keys(kit.links).some((k) => !team[k as Kind])) problems.push('link');
  const path = map ? route(kit.cells!) : null;
  const load = (kind: Kind, asset?: KitAsset) => {
    const next = asset?.kit || preset(kind);
    setEdit(asset);
    set(next);
    rename(asset?.name || recipes[kind].name);
    simulate(null);
    remember([]);
    redo([]);
    jump(0);
    toggle(!reducedMotion());
    showLinks(false);
  };
  const patch = (p: Partial<Kit>) => {
    set({ ...kit, ...p });
    simulate(null);
  };
  function sound(k: Kit) {
    const ctx = (audio.current ??= new AudioContext());
    void ctx.resume();
    const { samples, rate } = tone(k),
      buffer = ctx.createBuffer(1, samples.length, rate);
    buffer.getChannelData(0).set(samples);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start();
  }
  const move = (action: number | 'cast' | 'wait') => {
    if (!run) return;
    document.querySelector<HTMLCanvasElement>('.gk-map')?.focus({ preventScroll: true });
    const next = play(run, team, action);
    if (team.sound && next.turns !== run.turns && ['item', 'cast', 'bought', 'relic'].includes(next.message))
      sound(team.sound);
    simulate(next);
  };
  const paint = (i: number, start: boolean) => {
    if (start) checkpoint();
    set((prev) => {
      if (prev.cells![i] === brush) return prev;
      const cells = prev.cells!.map((t) => ((brush === 3 || brush === 4) && t === brush ? 0 : t));
      cells[i] = brush;
      return { ...prev, cells };
    });
  };
  const travel = (forward: boolean) => {
    const stack = forward ? future : history;
    const target = stack.at(-1);
    if (!target) return;
    patch({ cells: target.cells, stats: target.stats });
    (forward ? redo : remember)(stack.slice(0, -1));
    (forward ? remember : redo)((prev) => [...prev, kit]);
  };
  const save = (update = false, starter = false) =>
    void work(async () => {
      const id = await api().gameKit(scan.ticket, {
        kit,
        name,
        starter,
        ...(update && edit ? { id: edit.id, revision: edit.revision } : {}),
      });
      go(id);
    });
  const invalid =
    !!problems.length ||
    !name.trim() ||
    !!(r.line && !kit.text?.trim()) ||
    r.fields.some(
      ([key, min, max]) => !Number.isInteger(kit.stats[key]) || kit.stats[key] < min || kit.stats[key] > max,
    );
  const fresh = map && !edit && !Object.keys(kit.links || {}).length;
  return (
    <div
      className="gk"
      onKeyDown={(e) => {
        if (!map || run || !(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).matches('input,textarea,select'))
          return;
        const key = e.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        e.preventDefault();
        travel(key === 'y' || e.shiftKey);
      }}
    >
      <nav>
        <button className="st-tool" onClick={back}>
          <ArrowLeft size={14} />
          {tr('Dự án game', 'Game project')}
        </button>
        <strong>Game Kit</strong>
        <small>{tr('Chọn mẫu mới', 'New from template')}</small>
        {kinds.map((k) => (
          <button key={k} className="gk-kind" aria-pressed={kit.kind === k} disabled={!!run} onClick={() => load(k)}>
            <img alt="" src={preview(k)} />
            {title(k)}
          </button>
        ))}
      </nav>
      <section>
        <div className="gk-row">
          <b>{title(kit.kind)}</b>
          <select
            aria-label={tr('Mở nội dung đã lưu', 'Open saved content')}
            value={edit?.id || ''}
            disabled={!!run}
            onChange={(e) => {
              const asset = scan.kits.find((a) => a.id === e.target.value);
              load(asset?.kit.kind || kit.kind, asset);
            }}
          >
            <option value="">{tr('Tạo mới', 'Create new')}</option>
            {scan.kits.map((a) => (
              <option key={a.id} value={a.id}>
                {title(a.kit.kind)} · {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="gk-stage">
          <Stage
            kit={kit}
            team={team}
            run={run}
            brush={brush}
            paint={paint}
            guide={guide}
            playing={playing}
            index={index}
            scrub={scrub}
            onMove={move}
          />
        </div>
        {map ? (
          <>
            {run ? (
              <div className="gk-game">
                <div className="gk-stats">
                  <span>♥ {run.hp}</span>
                  <span>MP {run.mana}</span>
                  <span>◆ {run.gold}</span>
                  <span>+{run.bonus} ✦</span>
                  <span>◈ {run.barrier}</span>
                  <span>
                    {tr('Lượt', 'Turn')} {run.turns}
                  </span>
                </div>
                <div className="gk-row">
                  {(
                    [
                      ['←', -1],
                      ['↑', -cols],
                      ['↓', cols],
                      ['→', 1],
                    ] as const
                  ).map(([key, d]) => (
                    <button className="st-btn" key={key} onClick={() => move(d)}>
                      {key}
                    </button>
                  ))}
                  <button className="st-btn cta" onClick={() => move('cast')}>
                    {tr('Dùng kỹ năng', 'Cast skill')} {run.cooldown || ''}
                  </button>
                  <button className="st-btn" onClick={() => move('wait')}>
                    {tr('Chờ', 'Wait')}
                  </button>
                </div>
                <b role="status">
                  {run.won
                    ? tr('Đã qua màn!', 'Level complete!')
                    : !run.hp
                      ? tr('Hết máu', 'Out of HP')
                      : message(run.message, team)}
                </b>
                {team.quest && (
                  <p>
                    {team.quest.text} · {run.counts[team.quest.variant]} / {team.quest.stats.target}{' '}
                    {run.done ? '✓' : ''}
                  </p>
                )}
                <small>
                  {tr(
                    'WASD / phím mũi tên để đi · Space dùng phép · E chờ một lượt.',
                    'WASD / arrows to move · Space to cast · E to wait.',
                  )}
                </small>
              </div>
            ) : (
              <>
                <div className="gk-row">
                  {tiles.map((t, i) => (
                    <button className="st-btn" key={i} aria-pressed={brush === i} onClick={() => select(i)}>
                      {tr(...t)}
                    </button>
                  ))}
                </div>
                <div className="gk-row">
                  <button className="st-btn" disabled={!history.length} title="Ctrl+Z" onClick={() => travel(false)}>
                    <Undo2 size={13} />
                    {tr('Lùi nét', 'Undo stroke')}
                  </button>
                  <button
                    className="st-btn"
                    title="Ctrl+Y"
                    disabled={!future.length}
                    aria-label={tr('Làm lại nét', 'Redo stroke')}
                    onClick={() => travel(true)}
                  >
                    <Redo2 size={14} />
                  </button>
                  <button
                    className="st-btn"
                    onClick={() => {
                      const seed = (kit.stats.seed % 999) + 1;
                      checkpoint();
                      patch({ cells: level(seed), stats: { seed } });
                    }}
                  >
                    <RotateCcw size={13} />
                    {tr('Đổi địa hình', 'New terrain')}
                  </button>
                  <label>
                    <input type="checkbox" checked={guide} onChange={(e) => trace(e.target.checked)} />
                    {tr('Đường đi', 'Route')} · {Math.max(0, path!.path.length - 1)} {tr('bước', 'steps')}
                  </label>
                </div>
              </>
            )}
            <div className="gk-row">
              <button
                className="st-btn cta"
                disabled={!!problems.length}
                onClick={() => simulate(run ? null : startLevel(kit, team))}
              >
                {run ? <Square size={14} /> : <Play size={14} />}
                {run ? tr('Dừng thử', 'Stop test') : tr('Chơi thử map', 'Play level')}
              </button>
              {run && (
                <button className="st-btn" onClick={() => simulate(startLevel(kit, team))}>
                  {tr('Chơi lại', 'Restart')}
                </button>
              )}
            </div>
            {problems.map((code) => (
              <p role="alert" key={code}>
                {message(code, team)}
              </p>
            ))}
          </>
        ) : (
          <>
            {r.frames > 1 && (
              <div className="gk-row">
                <button
                  className="st-btn"
                  onClick={() => {
                    jump(Number(scrub.current?.value || 0));
                    toggle(!playing);
                  }}
                >
                  {playing ? <Pause size={14} /> : <Play size={14} />}
                  {playing ? tr('Tạm dừng', 'Pause') : tr('Phát', 'Play')}
                </button>
                <input
                  aria-label={tr('Khung xem thử', 'Preview frame')}
                  type="range"
                  min={0}
                  max={r.frames - 1}
                  ref={scrub}
                  defaultValue={0}
                  onChange={(e) => {
                    toggle(false);
                    jump(+e.target.value);
                  }}
                />
                <span>
                  {r.frames} × {r.ms} ms
                </span>
              </div>
            )}
            {kit.kind === 'sound' && (
              <button className="st-btn" disabled={invalid} onClick={() => sound(kit)}>
                <Volume2 size={15} />
                {tr('Nghe thử', 'Listen')} · WAV 22.05 kHz
              </button>
            )}
            {kit.kind === 'skill' && (
              <p>
                {tr('Kích hoạt ở khung 5 · Chi phí', 'Cast on frame 5 · Cost')} {kit.stats.cost} MP ·{' '}
                {kit.stats.cooldown} {tr('lượt hồi', 'turn cooldown')}
              </p>
            )}
            {kit.text && <blockquote>{kit.text}</blockquote>}
            <small>
              {tr(
                'Lưu rồi chọn asset này trong Liên kết map để thử cùng các nội dung khác.',
                'Save and select this asset under Level links to try it in a level.',
              )}
            </small>
          </>
        )}
      </section>
      <aside>
        <div className="gk-row">
          <b>{edit ? tr('Đang sửa', 'Editing') : tr('Tạo mới', 'New')}</b>
          {edit && (
            <button className="st-tool" onClick={() => go(edit.id)}>
              {tr('Mở trình sửa', 'Open editor')}
            </button>
          )}
        </div>
        <fieldset disabled={!!run}>
          <label>
            {tr('Tên nội dung', 'Content name')}
            <input maxLength={80} value={name} onChange={(e) => rename(e.target.value)} />
          </label>
          <label>
            {tr('Kiểu', 'Variant')}
            <select
              value={kit.variant}
              onChange={(e) => patch({ variant: +e.target.value, ...(map ? { color: biome[+e.target.value] } : {}) })}
            >
              {r.variants.map((v, i) => (
                <option value={i} key={i}>
                  {tr(...v)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr('Màu chính', 'Main color')}
            <input type="color" value={kit.color} onChange={(e) => patch({ color: e.target.value })} />
          </label>
          {r.fields.map(([key, min, max, , vi, en]) => (
            <label key={key}>
              {tr(vi, en)}
              <input
                type="number"
                min={min}
                max={max}
                value={Number.isNaN(kit.stats[key]) ? '' : kit.stats[key]}
                onChange={(e) => {
                  const value = e.target.valueAsNumber;
                  if (value > max || value < 0 || (Number.isFinite(value) && !Number.isInteger(value))) return;
                  const stats = { ...kit.stats, [key]: value };
                  if (key === 'seed' && value >= min && value <= max) {
                    checkpoint();
                    patch({ stats, cells: level(value) });
                  } else patch({ stats });
                }}
              />
            </label>
          ))}
          {r.line && (
            <textarea
              aria-label={tr('Lời thoại', 'Dialogue')}
              maxLength={280}
              rows={4}
              value={kit.text}
              onChange={(e) => patch({ text: e.target.value })}
            />
          )}
          {map && (
            <>
              <button className="st-btn" aria-expanded={linking} onClick={() => showLinks(!linking)}>
                {tr('Liên kết map', 'Level links')} · {Object.keys(kit.links || {}).length} {linking ? '−' : '+'}
              </button>
              {linking ? (
                kinds.slice(1).map((k) => (
                  <label key={k}>
                    {title(k)}
                    <select
                      aria-label={title(k)}
                      value={kit.links?.[k] || ''}
                      onChange={(e) => {
                        const links = { ...kit.links };
                        if (e.target.value) links[k] = e.target.value;
                        else delete links[k];
                        patch({ links });
                      }}
                    >
                      <option value="">{tr('Mặc định', 'Default')}</option>
                      {kit.links?.[k] && !team[k] && (
                        <option value={kit.links[k]}>{tr('Thiếu asset', 'Missing asset')}</option>
                      )}
                      {scan.kits
                        .filter((a) => a.kit.kind === k)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                    </select>
                  </label>
                ))
              ) : (
                <small>
                  {tr(
                    'Kéo trên lưới để vẽ. Chọn asset đã lưu cho từng vai trò hoặc dùng mẫu để thử.',
                    'Drag to paint. Assign saved assets to roles or try the defaults.',
                  )}
                </small>
              )}
            </>
          )}
        </fieldset>
        <div className="gk-actions">
          {edit && (
            <button className="st-btn cta" disabled={invalid || !!run} onClick={() => save(true)}>
              {tr('Lưu thay đổi', 'Save changes')}
            </button>
          )}
          <button className={'st-btn ' + (edit ? '' : 'cta')} disabled={invalid || !!run} onClick={() => save()}>
            <Plus size={14} />
            {edit ? tr('Tạo bản sao', 'Create copy') : tr('Tạo asset & liên kết', 'Create linked asset')}
          </button>
          {fresh && (
            <>
              <button className="st-btn" disabled={invalid || !!run} onClick={() => save(false, true)}>
                {tr('Tạo bộ 12 asset', 'Create 12 assets')}
              </button>
              <small>
                {tr(
                  'Gồm map, nhiệm vụ nhặt 2 vật phẩm và 10 asset đi kèm.',
                  'Includes this level, a two-item quest and 10 companion assets.',
                )}
              </small>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
