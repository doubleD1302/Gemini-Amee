import { lazy, Suspense, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Eye,
  PersonStanding,
  Grid2X2,
  PanelsTopLeft,
  Maximize2,
  Minimize2,
  BoxSelect,
  Sun,
  Sunset,
  Moon,
  LockKeyhole,
  WandSparkles,
  Cuboid,
} from 'lucide-react';
import type { CameraMode } from './MapWorld';
import { Check, Dices, Download, Layers, Plus, RotateCcw, Save, Sparkles, ZoomIn, ZoomOut } from 'lucide-react';
import { getUiLanguage } from '../../../i18n';
import { BrainPicker } from '../../Brain';
import { diagnostic } from '../../diagnostic';
import { BrainContext } from '../../context';
import { api, errText, type AssetRow, type GameReport, type GameScan } from '../../types';
import { make, ctx2 } from '../../canvas';
import { tr } from '../UI';
import { MapSeed, MapToolbar, TilePalette, drawGrid, useMapTools } from '../MapTools';
import {
  isoBounds,
  isoCell,
  isoTransform,
  obliqueCell,
  obliqueBounds,
  obliqueTransform,
  isoAtlas,
  isoSize,
  walkIso,
} from '../mapProjection';
import { atlasCols, projections, styles, lights, lockKeys, type LockKey, type DesignMode } from '../mapLayout';
import {
  blocked,
  genres,
  themes,
  unit,
  ground,
  props,
  slots,
  routeFor,
  objectPacks,
  defaultProjection,
  sideScroller,
  suggestedTheme,
  type Settings,
  type Layer,
} from '../mapLayout';
import { generate, initial } from './generate';
import {
  bitmap,
  colors,
  drawMap,
  drawLighting,
  lightCanvas,
  extract,
  makeAtlas,
  png,
  sampleIndex,
  type Sample,
  type Skins,
} from './art';
import {
  badMarkers,
  composePlan,
  styleNames,
  lightNames,
  repairRoute,
  genreKeywords,
  genreNames,
  layouts,
  packNames,
  searchKey,
  themeNames,
  tileNames,
  type Scene,
} from './compose';
import { Assets, Samples } from './Assets';
import './maps.css';
const MapWorld = lazy(() => import('./MapWorld'));

function presets() {
  const cache = new Map<string, HTMLCanvasElement>();
  return genres.map((genre) => {
    const m = generate({
      ...initial,
      cols: 24,
      rows: 16,
      genre,
      projection: defaultProjection(genre),
      theme: suggestedTheme[genre] ?? 'grove',
    });
    const c = make(m.cols * unit, m.rows * unit),
      thumb = make(160, 94);
    const key = m.theme + m.projection;
    if (!cache.has(key)) cache.set(key, makeAtlas(m.theme, {}, sideScroller(genre), m.style));
    drawMap(ctx2(c), m, cache.get(key)!, true, {}, false);
    ctx2(thumb).drawImage(c, 0, 0, thumb.width, thumb.height);
    return thumb.toDataURL();
  });
}
function stylePreviews() {
  return styles.map((style) => {
    const atlas = makeAtlas('grove', {}, false, style);
    const c = make(72, 48);
    const g = ctx2(c);
    const m = { ...initial, style, cols: 3, rows: 2, terrain: [6, 6, 6, 0, 3, 2], objects: [1, 3, 1, 2, 0, 0] };
    drawMap(g, m, atlas);
    return c.toDataURL();
  });
}

function prompts(mode: DesignMode) {
  if (mode === 'restyle')
    return [
      tr(
        'Vẽ lại như bản khắc trên giấy cổ. Giữ nguyên lưới và góc nhìn.',
        'Use engraved parchment. Keep the grid and view.',
      ),
      tr(
        'Chuyển thành phố điện tử dưới trăng, viền sáng xanh và hồng.',
        'Use a moonlit synthwave look with cyan and pink rims.',
      ),
      tr('Tranh rừng mùa thu lúc hoàng hôn, giữ các vật thể.', 'Paint an autumn grove at sunset. Keep every object.'),
    ];
  if (mode === 'edit')
    return [
      tr(
        'Đặt hai đuốc giữa tuyến và rương ở gần đích. Giữ đường đi.',
        'Place two torches midway and a chest near the exit. Keep the path open.',
      ),
      tr(
        'Tạo lối đi an toàn đến đích và gắn biển chỉ dẫn ở đầu đường.',
        'Make a safe route to the exit with a sign at its start.',
      ),
      tr(
        'Thêm đèn cạnh cờ xuất phát và đổi ánh sáng sang hoàng hôn.',
        'Add a lamp by the start flag and switch to sunset.',
      ),
    ];
  return [
    tr(
      'Thành cổ mùa thu, góc xiên, tranh vẽ lúc hoàng hôn. Đuốc bên cổng, rương ở sân trong.',
      'Oblique autumn citadel painted at sunset. Torches at the gate and a chest inside.',
    ),
    tr(
      'Đền trên biển ngọc, đa giác đẳng cự. Đặt pha lê dọc đường và một người gác ở đích.',
      'Low-poly isometric lagoon shrines with crystals along the route and a guard at the exit.',
    ),
    tr(
      'Màn chạy nhìn ngang trong thành phố điện tử dưới trăng, có xu và lò xo.',
      'Moonlit synthwave city runner in side view with coins and springs.',
    ),
  ];
}
type Saved = { id: string; revision: string; game?: string; scene: Scene };
type Preview = { scene: Scene; summary: string };
type MapStudioProps = {
  scan: GameScan;
  current: string | null;
  go: (id: string) => void;
  modified: (dirty: boolean) => void;
  beforeLeave: () => Promise<boolean>;
};
export function MapStudio({ scan, current, go, modified, beforeLeave }: MapStudioProps) {
  const brain = useContext(BrainContext)!;
  const [scene, setScene] = useState<Scene>(() => ({ name: 'Willow Vale', map: generate(initial), skins: {} }));
  const [past, setPast] = useState<Scene[]>([]),
    [future, setFuture] = useState<Scene[]>([]);
  const [saved, remember] = useState<Saved>();
  const original = useRef(scene);
  const [rows, list] = useState<AssetRow[]>([]);
  const [tab, openTab] = useState<'ai' | 'assets' | 'export'>('ai');
  const [layer, setLayer] = useState<Layer>('terrain'),
    [zoom, setZoom] = useState(1);
  const [guide, trace] = useState(false),
    [collision, mask] = useState(false),
    [showObjects, show] = useState(true);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [filter, setFilter] = useState('');
  const genreFilter = searchKey(filter);
  const [lastPack, setPack] = useState(0);
  const [camera, setCamera] = useState<CameraMode>();
  const [mode, selectMode] = useState<DesignMode>('new'),
    [brief, describe] = useState('');
  const [locks, pin] = useState<LockKey[]>([]);
  const [focus, maximize] = useState(false);
  const [idea, nextIdea] = useState(0);
  const [draft, propose] = useState<Preview>(),
    [compare, toggle] = useState(false);
  const [busy, wait] = useState(''),
    [error, fail] = useState(''),
    [notice, tell] = useState('');
  const [report, result] = useState<GameReport>(),
    [replace, allow] = useState(false),
    [token, undoExport] = useState('');
  const live = useRef(''),
    request = useRef(0);
  const { ticket } = scan;
  const { map } = scene;
  const thumbs = useMemo(presets, []);
  const swatches = useMemo(stylePreviews, []);
  const canUpdate = saved?.game === scan.game.dir;
  const clean = canUpdate && saved?.scene === scene;
  const dirty = !!draft || scene !== (saved?.scene ?? original.current);
  useEffect(() => modified(dirty), [modified, dirty]);
  const clear = () => {
    fail('');
    tell('');
    result(undefined);
    allow(false);
  };
  function commit(next: Scene) {
    if (next === scene) return;
    setPast([...past.slice(-39), scene]);
    setFuture([]);
    setScene(next);
    clear();
  }
  function travel(forward: boolean) {
    const stack = forward ? future : past,
      last = stack.at(-1);
    if (!last) return;
    (forward ? setFuture : setPast)(stack.slice(0, -1));
    (forward ? setPast : setFuture)([...(forward ? past : future), scene]);
    setScene(last);
    clear();
  }
  function rebuild(patch: Partial<Settings>) {
    if (patch.genre) {
      patch.projection = defaultProjection(patch.genre);
      patch.theme = suggestedTheme[patch.genre] ?? map.theme;
    }
    commit({ ...scene, map: generate({ ...map, ...patch }) });
    if (patch.cols) setZoom(1);
  }
  const editor = useMapTools({
    cells: map[layer],
    seed: map.seed,
    cols: map.cols,
    tileCount: layer === 'terrain' ? ground.length : props.length,
    markers: layer === 'objects' ? [4, 5] : [],
    initialGrid: false,
    pickCell:
      map.projection === 'oblique'
        ? (u, v) => {
            const { width, height } = obliqueBounds(map);
            return obliqueCell(map, u * width, v * height);
          }
        : map.projection === 'iso'
          ? (u, v) => {
              const { width, height } = isoBounds(map);
              return isoCell(map, u * width, v * height);
            }
          : undefined,
    apply: ({ cells }) => commit({ ...scene, map: { ...map, [layer]: cells } }),
    history: {
      undo: past.length ? () => travel(false) : undefined,
      redo: future.length ? () => travel(true) : undefined,
    },
  });
  const locked = !!busy || !!draft;
  const active = draft && !compare ? draft.scene : scene;
  const view = useMemo(
    () => (editor.draft && !locked ? { ...active.map, [layer]: editor.draft } : active.map),
    [active.map, editor.draft, locked, layer],
  );
  const atlas = useMemo(
    () => makeAtlas(view.theme, active.skins, view.projection === 'side', view.style, view.light),
    [view.theme, view.projection, view.style, view.light, active.skins],
  );
  const images = useMemo(() => slots.map((s) => extract(atlas, sampleIndex(s)).toDataURL()), [atlas]);
  const names = tileNames(),
    overlay = editor.overlay;
  const route = useMemo(() => routeFor(view), [view]);
  const side = sideScroller(view.genre);
  const preview = side && (camera === 'first' || camera === 'third') ? 'orbit' : camera;
  const pack =
    layer === 'objects' && editor.tile
      ? objectPacks.findIndex((group) => group.some((key) => key === props[editor.tile]))
      : lastPack;
  const objectIds = [0, ...objectPacks[pack].map((key) => props.indexOf(key))];
  useEffect(() => setPack(pack), [pack]);
  const track = view.genre === 'circuit' || view.genre === 'defense';
  const slot = layer === 'terrain' ? ground[editor.tile] : editor.tile ? props[editor.tile] : undefined;
  const canvasRef = editor.canvasRef;
  const isoTiles = useMemo(() => {
    if (view.projection !== 'iso' && view.projection !== 'oblique') return null;
    const img = isoAtlas(ctx2(atlas).getImageData(0, 0, atlas.width, atlas.height).data, view.projection === 'oblique');
    const tiles = make(img.w, img.h);
    ctx2(tiles).putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
    return tiles;
  }, [atlas, view.projection]);
  // Keep the existing light field while dragging. Recalculate when a stroke commits.
  const visibleObjects = showObjects || !!draft;
  const light = useMemo(
    () => lightCanvas(active.map, active.skins, !!isoTiles, visibleObjects),
    [active.map, active.skins, isoTiles, visibleObjects],
  );
  const artwork = useMemo(() => {
    if (isoTiles) {
      const { width, height } = view.projection === 'oblique' ? obliqueBounds(view) : isoBounds(view);
      const c = make(width, height),
        g = ctx2(c);
      walkIso(view, visibleObjects, (id, x, y) =>
        g.drawImage(
          isoTiles,
          (id % atlasCols) * isoSize,
          Math.floor(id / atlasCols) * isoSize,
          isoSize,
          isoSize,
          x,
          y,
          isoSize,
          isoSize,
        ),
      );
      drawLighting(g, light);
      return c;
    }
    const c = make(view.cols * unit, view.rows * unit);
    drawMap(ctx2(c), view, atlas, visibleObjects, active.skins, false);
    drawLighting(ctx2(c), light);
    return c;
  }, [view, atlas, isoTiles, visibleObjects, active.skins, light]);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const g = ctx2(c);
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(artwork, 0, 0);
    g.save();
    if (view.projection === 'iso') isoTransform(g, view);
    if (view.projection === 'oblique') obliqueTransform(g, view);
    if (collision) {
      g.fillStyle = '#fb314970';
      view.terrain.forEach((_, i) => {
        if (blocked(view, i)) g.fillRect((i % view.cols) * unit, Math.floor(i / view.cols) * unit, unit, unit);
      });
    }
    if (guide && !side) {
      g.fillStyle = '#fffdad';
      for (const i of route.slice(1, -1))
        g.fillRect((i % view.cols) * unit + 10, Math.floor(i / view.cols) * unit + 10, 5, 5);
    }
    if (!locked) drawGrid(g, overlay, '#18244542', unit);
    g.restore();
  }, [artwork, view, guide, collision, side, route, overlay, locked, canvasRef, preview]);
  async function run(label: string, job: (valid: () => boolean) => Promise<void>) {
    const key = ++request.current,
      valid = () => live.current === ticket && key === request.current;
    wait(label);
    fail('');
    tell('');
    try {
      await job(valid);
    } catch (e) {
      if (valid()) fail(errText(e));
    } finally {
      if (valid()) wait('');
    }
  }
  async function load(id: string, valid: () => boolean) {
    const data = await api().mapOpen(ticket, id);
    const image = await bitmap(data.atlas);
    if (!valid()) return;
    const { skins: labels, atlas: _atlas, version: _version, ...map } = data.map;
    const skins: Skins = {};
    for (const key of slots)
      if (labels[key]) skins[key] = { name: labels[key]!, image: extract(image, sampleIndex(key)) };
    const next = { map: { ...map, style: map.style ?? 'pixel', light: map.light ?? 'day' }, name: data.name, skins };
    setScene(next);
    remember({ id, scene: next, revision: data.revision, game: data.linked ? scan.game.dir : undefined });
    setCamera(undefined);
    setPast([]);
    setFuture([]);
    setZoom(1);
    editor.reset();
    clear();
    selectMode('edit');
  }
  const initialized = useRef(false);
  useEffect(() => {
    live.current = ticket;
    clear();
    wait('');
    undoExport('');
    propose(undefined);
    toggle(false);
    setSamples([]);
    void run('load', async (valid) => {
      const all = await api().list();
      if (!valid()) return;
      list(all);
      if (!initialized.current && current && all.some((x) => x.id === current && x.mapStudio))
        await load(current, valid);
      if (valid()) initialized.current = true;
    });
    return () => {
      live.current = '';
      void api()
        .mapStop(ticket)
        .catch(() => {});
    };
  }, [ticket]);
  const save = (copy: boolean) =>
    run('save', async (valid) => {
      const image = await png(atlas);
      if (!valid()) return;
      const skins = Object.fromEntries(Object.entries(scene.skins).map(([k, s]) => [k, s.name]));
      const response = await api().mapSave(ticket, {
        map,
        name: scene.name.trim(),
        atlas: image,
        skins,
        ...(!copy && saved && canUpdate ? { id: saved.id, revision: saved.revision } : {}),
      });
      if (!valid()) return;
      remember({ ...response, scene, game: scan.game.dir });
      clear();
      tell(tr('Đã lưu vào thư viện', 'Saved to library'));
      selectMode('edit');
      const all = await api().list();
      if (valid()) list(all);
    });
  const ask = () =>
    run('ai', async (valid) => {
      if (!brain.choice) return;
      const preview = make(map.cols * unit, map.rows * unit);
      drawMap(ctx2(preview), map, atlas, true, scene.skins);
      const scale = Math.min(1, 900 / preview.width);
      const image = make(Math.round(preview.width * scale), Math.round(preview.height * scale));
      ctx2(image).drawImage(preview, 0, 0, image.width, image.height);
      const sheet = make(64 * samples.length, 64);
      const g = ctx2(sheet);
      g.imageSmoothingEnabled = false;
      samples.forEach((s, i) => g.drawImage(s.image, i * 64, 0, 64, 64));
      const options = {
        text: brief.trim(),
        mode,
        locks,
        map,
        brain: brain.choice,
        english: getUiLanguage() === 'en',
        preview: await png(image),
        samples: samples.map((s) => s.name),
        sheet: samples.length ? await png(sheet) : undefined,
      };
      if (!valid()) return;
      const response = await api().mapPlan(ticket, options);
      if (valid()) {
        propose(composePlan(response, scene, mode, samples, locks));
        setCamera(undefined);
        maximize(false);
        setZoom(1);
        toggle(false);
        trace(false);
        mask(false);
      }
    });
  const cancel = () => {
    request.current++;
    wait('');
    void api()
      .mapStop(ticket)
      .catch(() => {});
  };
  function switchLayer(next: Layer) {
    if (next === layer) return;
    setLayer(next);
    editor.select(next === 'objects' ? objectIds[1] : 1);
    if (next === 'objects') show(true);
  }
  const noRoute = badMarkers(view) || (!side && !route.length);
  const invalidDraft = useMemo(
    () =>
      !!draft &&
      mode !== 'restyle' &&
      (badMarkers(draft.scene.map) || (!sideScroller(draft.scene.map.genre) && !routeFor(draft.scene.map).length)),
    [draft, mode],
  );
  const repair = useMemo(
    () => (noRoute && !compare && !editor.draft && !(draft && mode === 'restyle') ? repairRoute(view) : undefined),
    [view, noRoute, compare, editor.draft, draft, mode],
  );
  const style = view.style ?? 'pixel';
  const appearance = [
    genreNames()[genres.indexOf(view.genre)],
    [tr('Từ trên', 'Top-down'), tr('Đẳng cự', 'Isometric'), tr('Nhìn ngang', 'Side view'), tr('Góc xiên', 'Oblique')][
      projections.indexOf(view.projection)
    ],
    themeNames()[themes.indexOf(view.theme)],
    styleNames()[styles.indexOf(style)],
    lightNames()[lights.indexOf(view.light ?? 'day')],
  ];
  const delta = draft
    ? draft.scene.map.terrain.filter((t, i) => t !== map.terrain[i] || draft.scene.map.objects[i] !== map.objects[i])
        .length
    : 0;
  return (
    <div className={'ms' + (focus ? ' ms-focus' : '')} onKeyDown={locked || preview ? undefined : editor.keyDown}>
      <section className="ms-left">
        <fieldset disabled={locked}>
          <label className="ms-library-title">
            <b>{tr('Thể loại', 'Genre')}</b>
            <small>{genreNames()[genres.indexOf(view.genre)]}</small>
          </label>
          <input
            type="search"
            aria-label={tr('Tìm thể loại', 'Find genre')}
            placeholder={tr('Tìm trong ' + genres.length + ' thể loại…', 'Search ' + genres.length + ' genres…')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="ms-genres" key={filter}>
            {genres.map(
              (genre, i) =>
                genreKeywords[i].includes(genreFilter) && (
                  <button
                    key={genre}
                    aria-pressed={view.genre === genre}
                    onClick={() => {
                      if (map.genre !== genre) rebuild({ genre });
                    }}
                  >
                    <img src={thumbs[i]} alt="" />
                    {genreNames()[i]}
                  </button>
                ),
            )}
            {!genreKeywords.some((name) => name.includes(genreFilter)) && (
              <small>{tr('Không tìm thấy thể loại.', 'No matching genres.')}</small>
            )}
          </div>
          <div className="ms-library-title">
            <b>{tr('Phong cách', 'Art style')}</b>
            <small>{appearance[3]}</small>
          </div>
          <div className="ms-styles" role="group" aria-label={tr('Phong cách đồ họa', 'Art style')}>
            {styles.map((value, i) => (
              <button
                key={value}
                title={styleNames()[i]}
                aria-label={styleNames()[i]}
                aria-pressed={style === value}
                onClick={() => {
                  if (style !== value) commit({ ...scene, map: { ...map, style: value } });
                }}
              >
                <img src={swatches[i]} alt="" />
              </button>
            ))}
          </div>
          <div className="ms-pair ms-lights" role="group" aria-label={tr('Ánh sáng', 'Lighting')}>
            {lights.map((value, i) => {
              const Icon = [Sun, Sunset, Moon][i];
              return (
                <button
                  key={value}
                  title={lightNames()[i]}
                  aria-label={lightNames()[i]}
                  aria-pressed={(view.light ?? 'day') === value}
                  onClick={() => {
                    if ((map.light ?? 'day') !== value)
                      commit({ ...scene, map: { ...map, style: map.style ?? 'pixel', light: value } });
                  }}
                >
                  <Icon size={16} />
                </button>
              );
            })}
          </div>
          <div className="ms-library-title">
            <b>{tr('Môi trường', 'Environment')}</b>
            <small>{themeNames()[themes.indexOf(view.theme)]}</small>
          </div>
          <div className="ms-colors">
            {themes.map((theme, i) => (
              <button
                key={theme}
                title={themeNames()[i]}
                aria-label={themeNames()[i]}
                aria-pressed={view.theme === theme}
                onClick={() => {
                  if (theme !== map.theme) commit({ ...scene, map: { ...map, theme } });
                }}
              >
                {[0, 3, 6].map((c) => (
                  <i key={c} style={{ background: colors[theme][c] }} />
                ))}
              </button>
            ))}
          </div>
          <label>
            {tr('Kích thước', 'Grid size')}
            <select
              aria-label={tr('Kích thước', 'Grid size')}
              value={map.cols}
              onChange={(e) => {
                const [cols, rows] = layouts.find((s) => s[0] === +e.target.value)!;
                rebuild({ cols, rows });
              }}
            >
              {layouts.map(([x, y]) => (
                <option key={x} value={x}>
                  {x} × {y}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr('Mật độ', 'Density')}
            <select
              aria-label={tr('Mật độ', 'Density')}
              value={map.density}
              onChange={(e) => rebuild({ density: +e.target.value })}
            >
              {Array.from(new Set([0, 25, 55, 80, 100, map.density]))
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    {n}%
                  </option>
                ))}
            </select>
          </label>
          <MapSeed seed={map.seed} generate={(seed) => rebuild({ seed })} />
          <button className="st-btn" onClick={() => rebuild({ seed: (map.seed % 999) + 1 })}>
            <Dices size={15} />
            {tr('Đổi bố cục', 'Shuffle layout')}
          </button>
          <p>
            {tr(
              'Đổi thể loại, cỡ, mật độ hoặc hạt giống sẽ dựng lại bản đồ. Ctrl+Z để lùi.',
              'Genre, size, density and seed rebuild the layout. Ctrl+Z to undo.',
            )}
          </p>
        </fieldset>
      </section>
      <section className="ms-center">
        <div className="ms-row ms-title">
          <input
            type="text"
            aria-label={tr('Tên bản đồ', 'Map name')}
            maxLength={80}
            value={active.name}
            disabled={locked}
            onChange={(e) => {
              clear();
              setScene({ ...scene, name: e.target.value });
            }}
          />
          <select
            disabled={locked}
            value={saved?.id || ''}
            aria-label={tr('Mở bản đồ', 'Open map')}
            onChange={async (e) => {
              const id = e.target.value;
              if (!(await beforeLeave())) return;
              if (!id) {
                remember(undefined);
                setScene(original.current);
                setCamera(undefined);
                editor.reset();
                setPast([]);
                setFuture([]);
                selectMode('new');
                setZoom(1);
                clear();
                return;
              }
              void run('load', (v) => load(id, v));
            }}
          >
            <option value="">{tr('Bản đồ mới', 'New map')}</option>
            {rows
              .filter((x) => x.mapStudio)
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {row.set} · {row.name}
                </option>
              ))}
          </select>
          <button
            className="st-tool"
            aria-label={tr('Toàn khung', 'Focus view')}
            title={tr('Toàn khung', 'Focus view')}
            aria-pressed={focus}
            disabled={!!draft}
            onClick={() => maximize(!focus)}
          >
            {focus ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
        <div className="ms-cameras" role="group" aria-label={tr('Góc nhìn', 'View')}>
          {projections.map((p, i) => {
            const label = [
              tr('Từ trên', 'Top-down'),
              tr('Đẳng cự', 'Isometric'),
              tr('Nhìn ngang', 'Side view'),
              tr('Góc xiên', 'Oblique'),
            ][i];
            const Icon = [Grid2X2, Layers, PanelsTopLeft, BoxSelect][i];
            return (
              <button
                key={p}
                aria-pressed={!preview && view.projection === p}
                disabled={locked && view.projection !== p}
                aria-label={label}
                title={label}
                onClick={() => {
                  setCamera(undefined);
                  if (view.projection !== p) {
                    commit({ ...scene, map: { ...map, projection: p } });
                    setZoom(1);
                  }
                }}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            );
          })}
          <em />
          {(['orbit', 'ortho', 'first', 'third'] as const).map((mode, i) => {
            const label = [
              tr('Xoay 3D', '3D orbit'),
              tr('Sa bàn', 'Diorama'),
              tr('Góc thứ nhất', 'First person'),
              tr('Góc thứ ba', 'Third person'),
            ][i];
            const Icon = [Box, Cuboid, Eye, PersonStanding][i];
            return (
              <button
                key={mode}
                aria-pressed={preview === mode}
                aria-label={label}
                title={side && i > 1 ? tr('Dùng cho game di chuyển trên mặt đất', 'For ground-based maps') : label}
                disabled={side && i > 1}
                onClick={() => setCamera(mode)}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
        {preview ? (
          <Suspense fallback={<p>{tr('Đang dựng cảnh…', 'Building scene…')}</p>}>
            <MapWorld mode={preview} map={view} atlas={atlas} skins={active.skins} />
          </Suspense>
        ) : (
          <>
            <fieldset disabled={locked}>
              <MapToolbar editor={editor} />
            </fieldset>
            <div className="ms-viewport">
              <div className="ms-frame">
                <canvas
                  ref={canvasRef}
                  width={artwork.width}
                  height={artwork.height}
                  tabIndex={0}
                  aria-label={tr('Bản đồ nhiều lớp', 'Layered map')}
                  style={{
                    width: 'calc(min(100cqw, ' + (100 * artwork.width) / artwork.height + 'cqh) * ' + zoom + ')',
                    imageRendering: style === 'pixel' ? 'pixelated' : 'auto',
                    cursor: locked ? 'default' : 'crosshair',
                  }}
                  {...(!locked && editor.canvas)}
                />
              </div>
            </div>
            <div className="ms-row ms-view">
              <label>
                <input
                  type="checkbox"
                  checked={guide && !side}
                  disabled={side}
                  onChange={(e) => trace(e.target.checked)}
                />
                {tr('Đường đi', 'Route')}
              </label>
              <label>
                <input type="checkbox" checked={collision} onChange={(e) => mask(e.target.checked)} />
                {tr('Va chạm', 'Collision')}
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={showObjects || !!draft}
                  disabled={layer === 'objects' || !!draft}
                  onChange={(e) => show(e.target.checked)}
                />
                {tr('Vật thể', 'Objects')}
              </label>
              <div className="ms-zoom">
                <button
                  className="st-tool"
                  aria-label={tr('Thu nhỏ', 'Zoom out')}
                  onClick={() => setZoom(zoom - 0.5)}
                  disabled={zoom === 1}
                >
                  <ZoomOut size={15} />
                </button>
                <button className="st-tool" onClick={() => setZoom(1)} title={tr('Vừa khung', 'Fit')}>
                  {zoom * 100}%
                </button>
                <button
                  className="st-tool"
                  aria-label={tr('Phóng to', 'Zoom in')}
                  onClick={() => setZoom(zoom + 0.5)}
                  disabled={zoom === 4}
                >
                  <ZoomIn size={15} />
                </button>
              </div>
            </div>
          </>
        )}
        {preview ? (
          <small>
            {tr(
              'Xem thử 3D · Chọn một góc nhìn 2D để vẽ tiếp.',
              '3D preview · Choose one of the 2D views to resume editing.',
            )}
          </small>
        ) : (
          <fieldset disabled={locked}>
            <div className="ms-row ms-layers">
              <Layers size={14} />
              <button className="st-tool" aria-pressed={layer === 'terrain'} onClick={() => switchLayer('terrain')}>
                {tr('Địa hình', 'Terrain')}
              </button>
              <button className="st-tool" aria-pressed={layer === 'objects'} onClick={() => switchLayer('objects')}>
                {tr('Đặt vật thể', 'Place objects')}
              </button>
              {layer === 'objects' ? (
                <select
                  aria-label={tr('Bộ vật thể', 'Object pack')}
                  value={pack}
                  onChange={(e) => editor.select(props.indexOf(objectPacks[+e.target.value][0]))}
                >
                  {packNames().map((name, i) => (
                    <option value={i} key={i}>
                      {name} · {objectPacks[i].length}
                    </option>
                  ))}
                </select>
              ) : (
                <small>
                  {tr('Ô', 'Tile')} {unit} px · {artwork.width} × {artwork.height}
                </small>
              )}
            </div>
            <TilePalette
              editor={editor}
              ids={layer === 'objects' ? objectIds : undefined}
              labels={layer === 'terrain' ? names.slice(0, 8) : [tr('Xoá', 'Erase'), ...names.slice(8)]}
              images={layer === 'terrain' ? images.slice(0, 8) : ['', ...images.slice(8)]}
            />
          </fieldset>
        )}
        <small className={noRoute ? 'ms-warn' : ''}>
          {repair && (!locked || draft) && (
            <button
              className="st-tool"
              title={tr(
                'Mở lối bằng đường, cầu hoặc bỏ vật cản. Có thể hoàn tác.',
                'Carve roads or bridges and clear obstacles. You can undo this.',
              )}
              onClick={() => {
                if (draft) propose({ ...draft, scene: { ...draft.scene, map: repair } });
                else commit({ ...scene, map: repair });
                trace(true);
              }}
            >
              {side ? tr('Thêm bệ đỡ', 'Add support') : tr('Nối lại đường', 'Repair route')}
            </button>
          )}
          {noRoute
            ? track
              ? tr(
                  'Nối điểm đầu và đích bằng đường hoặc cầu. Đường đua có tối đa 64 mốc pha lê.',
                  'Connect start and exit with roads or bridges. Use at most 64 race checkpoints.',
                )
              : side
                ? tr(
                    'Đặt cờ trên ô trống ngay phía trên tường hoặc cầu.',
                    'Put each flag in a clear cell directly above a wall or bridge.',
                  )
                : tr('Kiểm tra điểm đầu, đích và các ô chặn đường.', 'Check start, exit and blocked cells.')
            : side
              ? tr(
                  'Đi cảnh · Xem va chạm, kiểm tra bước nhảy trong game.',
                  'Platformer · Inspect collision, test jumps in your game.',
                )
              : (view.genre === 'circuit'
                  ? tr('Qua các mốc pha lê', 'Via crystal checkpoints')
                  : view.genre === 'defense'
                    ? tr('Tuyến quái', 'Enemy path')
                    : tr('Đường ngắn nhất', 'Shortest route')) +
                ' · ' +
                (route.length - 1) +
                ' ' +
                tr('bước', 'steps')}{' '}
          · {view.objects.filter(Boolean).length} {tr('vật thể', 'objects')}
        </small>
      </section>
      <aside>
        <div className="ms-pair ms-tabs">
          <button disabled={locked} aria-pressed={tab === 'ai'} onClick={() => openTab('ai')}>
            <Sparkles size={14} /> AI
          </button>
          <button disabled={locked} aria-pressed={tab === 'assets'} onClick={() => openTab('assets')}>
            Asset
          </button>
          <button disabled={locked} aria-pressed={tab === 'export'} onClick={() => openTab('export')}>
            {tr('Xuất', 'Export')}
          </button>
        </div>
        <div className="ms-options">
          {draft ? (
            <div className="ms-approval">
              <b>
                {compare ? tr('Bản gốc', 'Original') : tr('Bản nháp AI', 'AI proposal')} · {appearance[0]}
              </b>
              <p>{appearance.slice(1).join(' · ')}</p>
              <strong>
                {delta} {tr('ô thay đổi', 'changed cells')} ·{' '}
                {slots.filter((s) => draft.scene.skins[s] !== scene.skins[s]).length} {tr('mẫu mới', 'new skins')}
              </strong>
              {draft.summary && <p>{draft.summary}</p>}
              {invalidDraft && (
                <p className="ms-warn">
                  {tr(
                    'Cần sửa tuyến hoặc điểm đứng trước khi dùng bản nháp.',
                    'Fix the route or marker support before applying.',
                  )}
                </p>
              )}
              <div className="ms-row">
                <button className="st-btn" aria-pressed={compare} onClick={() => toggle(!compare)}>
                  {compare ? tr('Xem bản nháp', 'View proposal') : tr('So với bản gốc', 'Show original')}
                </button>
                <button
                  className="st-btn"
                  onClick={() => {
                    propose(undefined);
                    toggle(false);
                  }}
                >
                  {tr('Bỏ bản nháp', 'Discard proposal')}
                </button>
                <button
                  className="st-btn cta"
                  disabled={invalidDraft}
                  onClick={() => {
                    commit(draft.scene);
                    propose(undefined);
                    toggle(false);
                    selectMode('edit');
                    show(true);
                  }}
                >
                  <Check size={15} />
                  {tr('Dùng bản nháp', 'Use proposal')}
                </button>
              </div>
            </div>
          ) : (
            tab === 'ai' && (
              <>
                <b>{tr('Thiết kế cùng AI', 'Design with AI')}</b>
                <fieldset disabled={locked}>
                  <div className="ms-pair">
                    <button aria-pressed={mode === 'new'} onClick={() => selectMode('new')}>
                      {tr('Dựng mới', 'Generate')}
                    </button>
                    <button
                      aria-pressed={mode === 'edit'}
                      aria-label={tr('Sửa map này', 'Edit current')}
                      onClick={() => selectMode('edit')}
                    >
                      {tr('Sửa map', 'Edit')}
                    </button>
                    <button aria-pressed={mode === 'restyle'} onClick={() => selectMode('restyle')}>
                      {tr('Mỹ thuật', 'Restyle')}
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    maxLength={2000}
                    aria-label={tr('Ý tưởng bản đồ', 'Map brief')}
                    placeholder={tr(
                      'Làng ven sông mùa thu, hai cầu gỗ và một rương bí mật ở đảo phía đông…',
                      'Autumn river town with two bridges and a hidden chest on the eastern island…',
                    )}
                    value={brief}
                    onChange={(e) => describe(e.target.value)}
                  />
                  <button
                    className="ms-inspire"
                    onClick={() => {
                      describe(prompts(mode)[idea % prompts(mode).length]);
                      nextIdea(idea + 1);
                    }}
                  >
                    <WandSparkles size={13} />
                    {tr('Thử ý tưởng mẫu', 'Try an example')}
                  </button>
                  <div className="ms-locks">
                    <small>
                      <LockKeyhole size={12} />
                      {tr('Giữ nguyên khi AI thiết kế', 'Keep unchanged')}
                    </small>
                    {lockKeys.map((key, i) => {
                      const fixed = key === 'genre' && mode !== 'new';
                      return (
                        <button
                          key={key}
                          disabled={fixed}
                          aria-label={tr('Giữ nguyên ', 'Keep ') + appearance[i]}
                          aria-pressed={fixed || locks.includes(key)}
                          onClick={() => pin(locks.includes(key) ? locks.filter((k) => k !== key) : [...locks, key])}
                        >
                          {fixed || locks.includes(key) ? <LockKeyhole size={11} /> : null}
                          {appearance[i]}
                        </button>
                      );
                    })}
                  </div>
                  {samples.length > 0 && (
                    <Samples samples={samples} remove={(i) => setSamples(samples.filter((_, n) => i !== n))} />
                  )}
                  <button className="st-btn" onClick={() => openTab('assets')}>
                    <Plus size={14} />
                    {tr('Chọn asset cho AI', 'Choose assets for AI')} · {samples.length}/8
                  </button>
                  <BrainPicker brain={brain} align="right" />
                  {brain.problem && <p>{brain.problem}</p>}
                  <p>
                    {mode === 'restyle'
                      ? tr(
                          'AI chỉ đổi phần nhìn và mẫu gắn. Hai lớp ô và vị trí vật thể được giữ nguyên.',
                          'Art and sample bindings only. Both grids and all object positions stay fixed.',
                        )
                      : mode === 'new'
                        ? tr(
                            'AI chọn bố cục và điểm nhấn. Studio tìm ô trống có thể đi tới để đặt vật thể.',
                            'AI plans the layout and landmarks. Studio places them on reachable, empty tiles.',
                          )
                        : tr(
                            'AI dùng hai lớp ô và tuyến hiện tại để sửa đúng vùng.',
                            'AI uses both grids and the current route for targeted edits.',
                          )}{' '}
                    {tr(
                      'Gửi mô tả, ảnh map và mẫu đã chọn khi tạo nháp.',
                      'Generation sends your brief, map preview and selected samples.',
                    )}
                  </p>
                </fieldset>
                {busy === 'ai' ? (
                  <button className="st-btn" onClick={cancel}>
                    {tr('Dừng tạo bản nháp', 'Stop generation')}
                  </button>
                ) : (
                  <button
                    className="st-btn cta"
                    disabled={locked || !brief.trim() || !brain.choice || !!brain.problem}
                    onClick={ask}
                  >
                    <Sparkles size={15} />
                    {tr('Tạo bản nháp AI', 'Generate AI proposal')}
                  </button>
                )}
              </>
            )
          )}
          {tab === 'assets' && (
            <fieldset disabled={locked}>
              <Assets
                key={ticket}
                scan={scan}
                rows={rows}
                images={images}
                selectTile={(i) => {
                  const terrain = i < ground.length;
                  setCamera(undefined);
                  setLayer(terrain ? 'terrain' : 'objects');
                  if (!terrain) show(true);
                  editor.select(terrain ? i : i - ground.length + 1);
                  editor.setTool('brush');
                }}
                slot={slot === 'empty' ? undefined : slot}
                skins={scene.skins}
                bind={(skins) => commit({ ...scene, skins })}
                samples={samples}
                setSamples={setSamples}
              />
            </fieldset>
          )}
          {tab === 'export' && (
            <>
              <b>
                {scan.game.engine} · {scan.folder}
              </b>
              <p>
                {tr(
                  'Gói gồm ảnh PNG, bộ ô, bản đồ Tiled và JSON chứa va chạm, điểm xuất phát, đích cùng vị trí vật thể.',
                  'Includes PNG, tileset, Tiled map and JSON with collisions, start, exit and object positions.',
                )}
              </p>
              {view.projection === 'oblique' && (
                <p>
                  {tr(
                    'Có thêm ảnh góc xiên, bộ ô riêng và thông số chiếu trong JSON.',
                    'Includes an oblique PNG, projected tileset and projection parameters in JSON.',
                  )}
                </p>
              )}
              {view.projection === 'iso' && (
                <p>
                  {tr(
                    'Kèm map đẳng cự .iso.tmj, ảnh và bộ ô riêng.',
                    'Includes .iso.tmj with an isometric image and tileset.',
                  )}
                </p>
              )}
              {preview && (
                <p>
                  {tr(
                    'Góc 3D chỉ dùng để xem thử. Gói xuất giữ bản đồ 2D.',
                    '3D is a preview. Export keeps the 2D map.',
                  )}
                </p>
              )}
              {!clean && (
                <p>{tr('Lưu vào game đang chọn trước khi xuất.', 'Save to the selected game before exporting.')}</p>
              )}
              <button
                className="st-btn"
                disabled={locked || !clean}
                onClick={() =>
                  void run('test', async (valid) => {
                    result(undefined);
                    allow(false);
                    const r = await api().gameTest(ticket, saved!.id, false);
                    if (valid()) result(r);
                  })
                }
              >
                {tr('Kiểm tra gói xuất', 'Check export')}
              </button>
              {report && clean && (
                <>
                  {report.issues.map((issue, i) => (
                    <p role={issue.level === 'error' ? 'alert' : undefined} key={i}>
                      {diagnostic(issue.text)}
                    </p>
                  ))}
                  {report.files.map((f) => (
                    <small key={f.name}>
                      {f.replace ? '⚠ ' : ''}
                      {f.name}
                    </small>
                  ))}
                  {report.files.some((f) => f.replace) && (
                    <label>
                      <input type="checkbox" checked={replace} onChange={(e) => allow(e.target.checked)} />
                      {tr('Cho phép thay tệp trùng tên', 'Replace matching files')}
                    </label>
                  )}
                  {!!report.files.length && (
                    <button
                      className="st-btn cta"
                      disabled={locked || report.over || (!replace && report.files.some((f) => f.replace))}
                      onClick={() =>
                        void run('export', async (valid) => {
                          const output = await api().gameExport(ticket, saved!.id, report.receipt, replace);
                          if (valid()) {
                            undoExport(output.token);
                            result(undefined);
                            tell(tr('Đã xuất vào game', 'Exported to game'));
                          }
                        })
                      }
                    >
                      <Download size={14} />
                      {tr('Xuất vào game', 'Export to game')}
                    </button>
                  )}
                </>
              )}
              {token && (
                <button
                  className="st-btn"
                  disabled={locked}
                  onClick={() =>
                    void run('undo', async (valid) => {
                      await api().undoExport(token);
                      if (valid()) {
                        undoExport('');
                        result(undefined);
                        tell(tr('Đã hoàn tác', 'Undone'));
                      }
                    })
                  }
                >
                  <RotateCcw size={14} />
                  {tr('Hoàn tác lần xuất', 'Undo export')}
                </button>
              )}
            </>
          )}
        </div>
        <div className="ms-save">
          {error && <p role="alert">{error}</p>}
          {busy ? (
            <p role="status">
              {busy === 'ai' ? tr('AI đang dựng bản nháp…', 'Generating proposal…') : tr('Đang xử lý…', 'Working…')}
            </p>
          ) : (
            notice && <p role="status">{notice}</p>
          )}
          {saved && !canUpdate && (
            <p>{tr('Lưu bản sao để dùng map này trong game đang chọn.', 'Save a copy for this game.')}</p>
          )}
          <button className="st-btn cta" disabled={locked || !scene.name.trim() || clean} onClick={() => save(false)}>
            <Save size={14} />
            {canUpdate
              ? tr('Lưu thay đổi', 'Save changes')
              : saved
                ? tr('Lưu cho game này', 'Save for this game')
                : tr('Lưu bản đồ', 'Save map')}
          </button>
          {canUpdate && (
            <div className="ms-row">
              <button className="st-btn" disabled={locked || !scene.name.trim()} onClick={() => save(true)}>
                {tr('Tạo bản sao', 'Save a copy')}
              </button>
              <button className="st-btn" disabled={locked || !clean} onClick={() => go(saved!.id)}>
                {tr('Mở ảnh 2D', 'Open 2D image')}
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
