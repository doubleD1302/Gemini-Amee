import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Play, RotateCcw, Eraser, Pause, Route, Volume2, Plus, Square } from 'lucide-react';
import { api, type GameScan } from '../types';
import { make, ctx2 } from '../canvas';
import { tr } from './UI';
import { drawGrid, MapSeed, MapToolbar, TilePalette, useMapTools } from './MapTools';
import { levelGuide } from './levelGuide';
import {
  kinds,
  recipes,
  cols,
  tiles,
  preset,
  level,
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
function tileImages(team: Team, variant: number, color: string) {
  const atlas = picture({ ...preset('map'), variant, color, cells: tiles.map((_, i) => i) });
  return tiles.map((_, i) => {
    const kind = icons[i];
    if (kind) return picture(team[kind] || preset(kind)).toDataURL();
    const c = make(16, 16);
    ctx2(c).drawImage(atlas, -16 * i, 0);
    return c.toDataURL();
  });
}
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
  editor,
  guide,
  playing,
  index,
  scrub,
  onMove,
}: {
  kit: Kit;
  team: Team;
  run: Run | null;
  editor: ReturnType<typeof useMapTools>;
  guide: ReturnType<typeof levelGuide> | null;
  playing: boolean;
  index: number;
  scrub: React.RefObject<HTMLInputElement | null>;
  onMove: (action: number | 'cast' | 'wait') => void;
}) {
  const map = kit.kind === 'map';
  const graphics = useMemo(() => frames(kit), [kit]);
  const sprites = useMemo(
    () =>
      map ? Object.fromEntries(kinds.filter((k) => k !== 'map').map((k) => [k, frames(team[k] || preset(k))])) : {},
    [map, team],
  );
  const { overlay, canvasRef } = editor;
  useEffect(() => {
    if (map) canvasRef.current?.focus({ preventScroll: true });
  }, [!!run, map, canvasRef]);
  useEffect(() => {
    const c = canvasRef.current!,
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
        if (!run && guide) {
          ctx.fillStyle = '#fff9bd';
          for (const p of guide.path) ctx.fillRect((p % cols) * 16 + 7, Math.floor(p / cols) * 16 + 7, 3, 3);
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
        if (!run) {
          if (guide) {
            const mark = (i: number) => ctx.strokeRect((i % cols) * 16 + 1, Math.floor(i / cols) * 16 + 1, 14, 14);
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#ff617b';
            guide.inaccessible.forEach(mark);
            ctx.strokeStyle = '#ffd35c';
            guide.clear.forEach(mark);
            ctx.lineWidth = 1;
          }
          drawGrid(ctx, overlay, '#11162728');
        } else {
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
  }, [canvasRef, map, graphics, sprites, guide, overlay, kit, run, playing, index, scrub]);
  return (
    <canvas
      className={map ? 'gk-map' : 'gk-icon'}
      ref={canvasRef}
      tabIndex={0}
      aria-label={map ? tr('Sân chơi', 'Playfield') : title(kit.kind)}
      width={graphics[0].width}
      height={graphics[0].height}
      style={{ cursor: map && !run ? 'crosshair' : 'default' }}
      {...(map && !run && editor.canvas)}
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
  scan: GameScan;
  current: string | null;
  back: () => void;
  go: (id: string) => void;
  work: (job: () => Promise<void>) => Promise<void>;
}
export function GameKit({ scan, current, back, go, work }: Props) {
  const first = scan.kits.find((a) => a.id === current);
  const [edit, setEdit] = useState(first),
    [kit, set] = useState<Kit>(() => first?.kit || preset('map'));
  const [name, rename] = useState(first?.name || recipes.map.name);
  const [run, simulate] = useState<Run | null>(null),
    [guide, trace] = useState(true),
    [playing, toggle] = useState(() => !reducedMotion()),
    [index, jump] = useState(0);
  const scrub = useRef<HTMLInputElement>(null);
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
  const editor = useMapTools({
    cells: kit.cells || [],
    seed: kit.stats.seed,
    cols,
    tileCount: tiles.length,
    markers: [3, 4],
    apply: ({ cells, seed }) => set({ ...kit, cells, stats: { ...kit.stats, seed } }),
  });
  const generate = (seed: number) => editor.commit(level(seed), seed);
  const display = useMemo(() => (editor.draft ? { ...kit, cells: editor.draft } : kit), [kit, editor.draft]);
  const images = useMemo(
    () => (map ? tileImages(team, kit.variant, kit.color) : []),
    [team, map, kit.variant, kit.color],
  );
  const problems = useMemo(() => {
    const issues = map ? checkLevel(kit, team) : [];
    if (kit.links && Object.keys(kit.links).some((k) => !team[k as Kind])) issues.push('link');
    return issues;
  }, [kit, team, map]);
  const path = useMemo(() => (map ? levelGuide(display.cells!) : null), [map, display.cells]);
  const clearPath = () => {
    if (!path?.clear.length) return;
    const cells = kit.cells!.slice();
    for (const i of path.clear) cells[i] = 0;
    editor.commit(cells);
    editor.canvasRef.current?.focus({ preventScroll: true });
  };
  const load = (kind: Kind, asset?: KitAsset) => {
    const next = asset?.kit || preset(kind);
    setEdit(asset);
    set(next);
    rename(asset?.name || recipes[kind].name);
    simulate(null);
    editor.reset();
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
    editor.canvasRef.current?.focus({ preventScroll: true });
    const next = play(run, team, action);
    if (team.sound && next.turns !== run.turns && ['item', 'cast', 'bought', 'relic'].includes(next.message))
      sound(team.sound);
    simulate(next);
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
    <div className="gk" onKeyDown={map && !run ? editor.keyDown : undefined}>
      <nav>
        <button className="st-tool" onClick={back}>
          <ArrowLeft size={14} />
          {tr('Dự án game', 'Game project')}
        </button>
        {kinds.map((k) => (
          <button
            key={k}
            className="gk-kind"
            aria-pressed={kit.kind === k}
            disabled={!!run}
            onClick={() => {
              if (k !== 'map' || !map) load(k);
            }}
          >
            <img alt="" src={preview(k)} />
            {title(k)}
          </button>
        ))}
      </nav>
      <section>
        <div className="gk-row">
          <b>{title(kit.kind)}</b>
          {scan.kits.length > 0 && (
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
          )}
        </div>
        {map && !run && <MapToolbar editor={editor} />}
        <div className="gk-stage">
          <Stage
            kit={display}
            team={team}
            run={run}
            editor={editor}
            guide={guide ? path : null}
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
              <TilePalette editor={editor} labels={tiles.map((t) => tr(...t))} images={images} />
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
              {problems.includes('blocked') && (
                <>
                  <p role="alert">{message('blocked', team)}</p>
                  <button
                    className="st-btn"
                    onClick={clearPath}
                    disabled={!!editor.draft}
                    aria-label={tr('Mở đường', 'Open route')}
                    title={tr(
                      'Dọn ít ô đá hoặc nước nhất để đến đích.',
                      'Clear the fewest rocks or water tiles needed to reach the exit.',
                    )}
                  >
                    <Route size={14} />
                    {tr('Mở đường', 'Open route')} · {path!.clear.length}{' '}
                    {tr('ô', path!.clear.length === 1 ? 'tile' : 'tiles')}
                  </button>
                </>
              )}
              {!run && (
                <label className="gk-route">
                  <input type="checkbox" checked={guide} onChange={(e) => trace(e.target.checked)} />
                  {tr('Đường đi', 'Route')}
                  {!!path!.path.length && (
                    <>
                      {' '}
                      · {path!.path.length - 1} {tr('bước', 'steps')}
                    </>
                  )}
                </label>
              )}
            </div>
            {problems
              .filter((code) => code !== 'blocked')
              .map((code) => (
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
          {r.fields.map(([key, min, max, , vi, en]) =>
            key === 'seed' ? (
              <MapSeed key={key} seed={kit.stats.seed} generate={generate} />
            ) : (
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
                    patch({ stats: { ...kit.stats, [key]: value } });
                  }}
                />
              </label>
            ),
          )}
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
              <div className="gk-row gk-terrain">
                <button className="st-btn" onClick={() => generate((kit.stats.seed % 999) + 1)}>
                  <RotateCcw size={13} />
                  {tr('Đổi địa hình', 'New terrain')}
                </button>
                <button
                  className="st-btn"
                  disabled={!kit.cells!.some((v) => v === 1 || v === 2)}
                  title={tr('Xoá đá và nước, giữ lại các vật thể.', 'Clear rocks and water, keep all objects.')}
                  onClick={() => editor.commit(kit.cells!.map((v) => (v === 1 || v === 2 ? 0 : v)))}
                >
                  <Eraser size={13} />
                  {tr('Xoá địa hình', 'Clear terrain')}
                </button>
              </div>
              <button className="st-btn" aria-expanded={linking} onClick={() => showLinks(!linking)}>
                {tr('Liên kết map', 'Level links')} · {Object.keys(kit.links || {}).length} {linking ? '−' : '+'}
              </button>
              {linking &&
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
                ))}
              {!linking && !run && (
                <p>
                  {guide && !!path!.inaccessible.length
                    ? tr(
                        'Viền đỏ chỉ nơi không thể tới. Viền vàng gợi ý ô cần dọn để mở đường đến đích.',
                        'Red marks unreachable tiles. Gold marks obstacles to clear for a route to the exit.',
                      )
                    : editor.single
                      ? tr('Nhấp vào ô mới để di chuyển điểm đã chọn.', 'Click a new tile to move the selected marker.')
                      : tr(
                          'Alt + nhấp để lấy mẫu · Chuột phải để xoá · Esc để huỷ nét đang vẽ.',
                          'Alt + click to sample · Right-click to erase · Esc to cancel a stroke.',
                        )}
                </p>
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
              <button
                title={tr(
                  'Gồm map, nhiệm vụ nhặt 2 vật phẩm và 10 asset đi kèm.',
                  'Includes this level, a two-item quest and 10 companion assets.',
                )}
                className="st-btn"
                disabled={invalid || !!run}
                onClick={() => save(false, true)}
              >
                {tr('Tạo bộ 12 asset', 'Create 12 assets')}
              </button>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
