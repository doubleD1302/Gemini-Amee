import { useMemo, useEffect, useState, useRef } from 'react';
import {
  FolderOpen,
  PanelsTopLeft,
  Gamepad2,
  RefreshCw,
  Link2,
  Check,
  TriangleAlert,
  Map as MapIcon,
} from 'lucide-react';
import { api, errText, type GameScan, type GameReport, type GameLimits, type GameAudit } from '../types';
import { diagnostic } from '../diagnostic';
import { useConfirm } from '../../components/ConfirmDialog';
import type { Notify } from '../EditorFrame';
import type { ProjectLibrary } from '../../types';
import { Dialog, tr } from './UI';
import './game-project.css';
import { GameKit } from './GameKit';
import { MapStudio } from './maps/MapStudio';

export interface GameWorkspace {
  project?: string;
  library: ProjectLibrary;
  switchProject: (id: string, root: string) => Promise<boolean>;
  choose: () => void;
}
interface Props extends GameWorkspace {
  id: string | null;
  open: (id: string) => void;
  notify: Notify;
  onError: (msg: string) => void;
}
const size = (n: number) =>
  n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KiB' : (n / 1048576).toFixed(2) + ' MiB';
function Usage({ row, limits }: { row: GameAudit | GameReport; limits: GameLimits }) {
  const meter = (label: string, n: number, max: number) => (
    <div className={'gp-meter' + (n > max ? ' over' : '')}>
      <span>{label}</span>
      <progress aria-label={label} value={Math.min(n, max)} max={max} />
      <b>{Math.ceil((n / max) * 100)}%</b>
    </div>
  );
  return row.sheet ? (
    <>
      {meter(row.sheet.w + ' × ' + row.sheet.h + ' px', Math.max(row.sheet.w, row.sheet.h), limits.side)}
      {meter('RGBA8 · ' + size(row.sheet.bytes), row.sheet.bytes, limits.mib * 1048576)}
    </>
  ) : row.tris !== undefined ? (
    meter(row.tris + ' △', row.tris, limits.tris)
  ) : null;
}

export function GameProject(
  p: Props & { children: (workspace: React.ReactNode, tools: React.ReactNode) => React.ReactNode },
) {
  const [active, set] = useState(false);
  const [mode, setMode] = useState<'kit' | 'maps' | 'project'>('project');
  const launch = (target: typeof mode) => {
    if (!p.project) return p.choose();
    setMode(target);
    set(true);
  };
  const folders = p.library.projects.flatMap((project) =>
    project.folders.map((root) => ({
      id: project.id,
      root,
      label: project.name + (project.folders.length > 1 ? ' · ' + root.split(/[\\/]/).pop() : ''),
    })),
  );
  const index = folders.findIndex((f) => f.id === p.library.active?.projectId && f.root === p.library.active.root);
  useEffect(
    () =>
      api().onEvent((e) => {
        if (e.type === 'project') set(false);
      }),
    [],
  );
  const workspace = (
    <div className="gp-workspace">
      <button className="st-tool" title={tr('Thư viện dự án', 'Project library')} onClick={p.choose}>
        <FolderOpen size={15} />
        {folders.length > 1 ? tr('Thư viện dự án', 'Project library') : p.project || tr('Mở dự án', 'Open project')}
      </button>
      {folders.length > 1 && (
        <select
          aria-label={tr('Dự án Amee', 'Amee project')}
          value={index}
          title={folders[index]?.root}
          onChange={(e) => {
            const f = folders[Number(e.target.value)];
            if (f) void p.switchProject(f.id, f.root).catch((err) => p.onError(errText(err)));
          }}
        >
          {index < 0 && (
            <option disabled value={-1}>
              {tr('Chọn dự án', 'Select project')}
            </option>
          )}
          {folders.map((f, i) => (
            <option key={f.id + f.root} value={i} title={f.root}>
              {f.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
  const tools = (
    <>
      <button className="st-btn gp-maps" title="Map Studio" onClick={() => launch('maps')}>
        <MapIcon size={16} /> Map Studio
      </button>
      <button className="st-btn gp-kit" title="Game Kit" onClick={() => launch('kit')}>
        <Gamepad2 size={16} /> Game Kit
      </button>
      <button className="st-btn" title={tr('Dự án game', 'Game project')} onClick={() => launch('project')}>
        <PanelsTopLeft size={16} />
        {tr('Dự án game', 'Game project')}
      </button>
    </>
  );
  return (
    <>
      {p.children(workspace, tools)}
      {active && <Dashboard {...p} initialKit={mode === 'kit'} maps={mode === 'maps'} close={() => set(false)} />}
    </>
  );
}
function Dashboard({
  id,
  choose,
  open,
  notify,
  onError,
  close,
  initialKit,
  maps,
}: Props & { close: () => void; initialKit: boolean; maps: boolean }) {
  const [kit, showKit] = useState(!!initialKit);
  const [mapModified, setMapModified] = useState(false);
  const confirmDiscard = useConfirm();
  const beforeLeave = async () =>
    !mapModified ||
    (await confirmDiscard(
      tr('Bỏ thay đổi', 'Discard changes'),
      tr('Bạn sẽ mất các chỉnh sửa bản đồ chưa lưu. Tiếp tục?', 'Unsaved map edits will be lost. Continue?'),
      true,
    ));
  const [scan, setScan] = useState<GameScan | null>(null),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const [limits, configure] = useState<GameLimits>({ side: 2048, mib: 16, tris: 12000 }),
    [saved, confirm] = useState(false);
  const [report, result] = useState<GameReport | null>(null),
    [replace, allow] = useState(false),
    [godot, engine] = useState('');
  const [file, select] = useState(''),
    [name, title] = useState(''),
    [query, filter] = useState(''),
    [only, issues] = useState(false);
  const [tab, show] = useState(id ? 'test' : 'files'),
    [mode, createMode] = useState('scout');
  const [token, undo] = useState(''),
    live = useRef(true);
  const [rig, includeRig] = useState(false);
  const [audit, setAudit] = useState<GameAudit[] | null>(null);
  useEffect(
    () => () => {
      if (scan?.ticket) void api().gameClose(scan.ticket);
    },
    [scan?.ticket],
  );
  const run = async (work: () => Promise<void>) => {
    wait(true);
    fail('');
    try {
      await work();
    } catch (e) {
      fail(errText(e));
    } finally {
      wait(false);
    }
  };
  const refresh = async (dir?: string) => {
    const next = await api().gameScan(id, dir);
    if (!live.current) {
      if (next) await api().gameClose(next.ticket);
      return;
    }
    setScan(next);
    setAudit(null);
    createMode('scout');
    includeRig(false);
    result(null);
    allow(false);
    engine('');
    select('');
    confirm(false);
    filter('');
    undo('');
    if (next) configure(next.profile);
  };
  useEffect(() => {
    live.current = true;
    void run(() => refresh());
    return () => {
      live.current = false;
    };
  }, [id]);
  const go = (next: string) => {
    if (live.current) {
      close();
      open(next);
    }
  };
  const change = async () => {
    if (!(await beforeLeave())) return;
    close();
    choose();
  };
  const dirty = scan && JSON.stringify(limits) !== JSON.stringify(scan.profile);
  const setting = (key: keyof GameLimits, label: string, min: number, max: number) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={limits[key] || ''}
        onChange={(e) => {
          confirm(false);
          configure({ ...limits, [key]: Number(e.target.value) });
          setAudit(null);
          result(null);
          engine('');
        }}
      />
    </label>
  );
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (
      scan?.inventory.filter(
        (a) =>
          a.file.toLowerCase().includes(term) &&
          (!only ||
            a.duplicate ||
            a.invalid ||
            Math.max(a.w || 0, a.h || 0) > limits.side ||
            (a.w || 0) * (a.h || 0) * 4 > limits.mib * 1048576),
      ) || []
    );
  }, [scan?.inventory, query, only, limits.side, limits.mib]);
  const totals = useMemo(
    () => ({
      bytes: scan?.inventory.reduce((n, a) => n + a.bytes, 0) || 0,
      duplicates: scan?.inventory.filter((a) => a.duplicate).length || 0,
    }),
    [scan?.inventory],
  );
  const current = scan?.inventory.find((a) => a.file === file);
  const replaceCount = report?.files.filter((f) => f.replace).length || 0;
  const save = async (link: boolean) => {
    if (!scan) return;
    const profile = await api().gameSave(scan.ticket, limits, id, link);
    setScan({ ...scan, profile, linked: !!id && link });
    confirm(true);
    result(null);
    engine('');
  };
  return (
    <Dialog
      title={maps ? 'Map Studio' : kit ? 'Game Kit' : tr('Dự án game', 'Game project')}
      close={async () => {
        if (await beforeLeave()) close();
      }}
    >
      <fieldset className="gp" disabled={busy} aria-busy={busy}>
        <div className="gp-top">
          <button className="st-btn" onClick={change}>
            <FolderOpen size={15} />
            {scan?.root || tr('Chọn dự án', 'Select project')}
          </button>
          {scan && (
            <>
              <select
                aria-label={tr('Game đang chọn', 'Selected game')}
                value={scan.game.dir}
                onChange={(e) => void run(() => refresh(e.target.value))}
              >
                {scan.games.map((g) => (
                  <option key={g.dir} value={g.dir}>
                    {g.engine} · {g.dir || scan.root}
                  </option>
                ))}
              </select>
              <button className="st-tool" onClick={() => void run(() => refresh(scan.game.dir))}>
                <RefreshCw size={14} />
                {tr('Quét lại', 'Rescan')}
              </button>
              <small>
                {scan.game.marker} {scan.game.viewport?.join(' × ')}
              </small>
            </>
          )}
        </div>
        {busy && <div role="status">{tr('Đang xử lý…', 'Working…')}</div>}
        {error && <p role="alert">{error}</p>}
        {scan && kit && (
          <GameKit key={scan.ticket} scan={scan} current={id} go={go} work={run} back={() => showKit(false)} />
        )}
        {scan && maps && (
          <MapStudio scan={scan} current={id} go={go} modified={setMapModified} beforeLeave={beforeLeave} />
        )}
        {scan && !maps && !kit && (
          <div className="gp-main">
            <section className="lab-stack">
              <div className="gp-tabs">
                {[
                  ['files', tr('Phân tích', 'Analyze')],
                  ['new', tr('Tạo & nhập', 'Create & import')],
                  ['audit', tr('Kiểm tra cả bộ', 'Check linked assets')],
                  ['test', tr('Kiểm thử & xuất', 'Test & export')],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    className={'st-tool ' + (tab === key ? 'on' : '')}
                    aria-pressed={tab === key}
                    onClick={() => show(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {tab === 'audit' && (
                <>
                  <p>
                    {tr(
                      'Đo từng asset đã liên kết theo hạn mức game. Bản nháp được bỏ qua. Không xuất tệp.',
                      'Measure each linked asset against the game limits. Drafts are skipped. No files are exported.',
                    )}
                  </p>
                  {scan.assets.length ? (
                    <button
                      className="st-btn cta"
                      disabled={!!dirty}
                      onClick={() =>
                        void run(async () => {
                          setAudit(null);
                          setAudit(await api().gameAudit(scan.ticket));
                        })
                      }
                    >
                      {tr('Kiểm tra asset liên kết', 'Check linked assets now')} · {scan.assets.length}
                    </button>
                  ) : (
                    <p>
                      {tr(
                        'Chưa có asset liên kết. Tạo mới hoặc liên kết asset đang mở.',
                        'Create or link an asset to get started.',
                      )}
                    </p>
                  )}
                  {audit && (
                    <>
                      <b>
                        {audit.length} asset · {audit.filter((a) => a.over).length} {tr('vượt hạn mức', 'over budget')}{' '}
                        · {audit.filter((a) => a.issues.some((i) => i.level === 'error')).length}{' '}
                        {tr('có lỗi', 'with errors')}
                      </b>
                      {audit.map((row) => {
                        const asset = scan.assets.find((a) => a.id === row.id);
                        return (
                          <div className="gp-review" key={row.id}>
                            <div className="gp-top">
                              <b>
                                {asset?.kind === 'image' ? '2D' : '3D'} · {asset?.name}
                              </b>
                              <button className="st-btn" onClick={() => (row.id === id ? show('test') : go(row.id))}>
                                {row.id === id ? tr('Kiểm thử & xuất', 'Test & export') : tr('Mở asset', 'Open asset')}
                              </button>
                            </div>
                            <Usage row={row} limits={limits} />
                            {row.draft && <small>{tr('Có bản nháp chưa duyệt', 'Pending draft')}</small>}
                            {row.issues.map((issue, i) => (
                              <p key={i} role={issue.level === 'error' ? 'alert' : undefined}>
                                {diagnostic(issue.text)}
                              </p>
                            ))}
                          </div>
                        );
                      })}
                    </>
                  )}
                </>
              )}
              {tab === 'files' && (
                <>
                  <small>
                    {scan.inventory.length} {tr('tài nguyên', 'resources')} · {size(totals.bytes)}
                    {totals.duplicates > 0 && (
                      <span>
                        {' '}
                        · {totals.duplicates} {tr('PNG trùng', 'duplicate PNGs')}
                      </span>
                    )}
                    {' · '}
                    {scan.checked} {tr('tệp đã quét', 'files scanned')}{' '}
                    {scan.truncated &&
                      tr(
                        '· Kết quả một phần do giới hạn quét hoặc tệp không đọc được',
                        '· Partial results due to scan limits or unreadable files',
                      )}
                  </small>
                  {!!scan.missing.length && (
                    <details>
                      <summary>
                        <TriangleAlert size={13} /> {tr('Đường dẫn cần kiểm tra', 'Check these references')} ·{' '}
                        {scan.missing.length}
                      </summary>
                      {scan.missing.map((x) => (
                        <p key={x.file}>
                          {x.source} → {x.file}
                        </p>
                      ))}
                    </details>
                  )}
                  <div className="gp-top">
                    <input
                      type="search"
                      placeholder={tr('Tìm tài nguyên…', 'Search resources…')}
                      value={query}
                      onChange={(e) => filter(e.target.value)}
                    />
                    <label>
                      <input type="checkbox" checked={only} onChange={(e) => issues(e.target.checked)} />
                      {tr('Trùng, lỗi hoặc vượt hạn mức', 'Duplicates, invalid or over budget')}
                    </label>
                  </div>
                  <div className="gp-list">
                    {filtered.slice(0, 150).map((a) => (
                      <div key={a.file} className="gp-entry">
                        <div>
                          <b>{a.file}</b>
                          <small>
                            {size(a.bytes)}{' '}
                            {a.w && a.h ? ' · ' + a.w + ' × ' + a.h + ' · RGBA8 ' + size(a.w * a.h * 4) : ''}{' '}
                            {a.invalid && tr('PNG lỗi', 'Invalid PNG')}
                          </small>
                          {a.source && <small>← {a.source}</small>}
                          {a.duplicate && <small>≡ {a.duplicate}</small>}
                        </div>
                        {!!a.w && !!a.h && a.w <= 4096 && a.h <= 4096 && a.bytes <= 16777216 && (
                          <button
                            className="st-btn"
                            onClick={() => {
                              select(a.file);
                              createMode('import');
                              show('new');
                            }}
                          >
                            {tr('Dùng ảnh', 'Use PNG')}
                          </button>
                        )}
                      </div>
                    ))}
                    {!filtered.length && <p>{tr('Không có tài nguyên phù hợp.', 'No matching resources.')}</p>}
                    {filtered.length > 150 && (
                      <small>
                        150 / {filtered.length} · {tr('Lọc theo tên để xem thêm', 'Filter by name to see more')}
                      </small>
                    )}
                  </div>
                </>
              )}
              {tab === 'new' && (
                <>
                  <button className="st-btn" disabled={!!dirty} onClick={() => showKit(true)}>
                    <Gamepad2 size={16} /> Game Kit ·{' '}
                    {tr('Bản đồ, kỹ năng, vật phẩm, NPC, nhiệm vụ…', 'Levels, skills, items, NPCs, quests…')}
                  </button>
                  <label>
                    {tr('Mẫu khởi tạo', 'Template')}
                    <select value={mode} onChange={(e) => createMode(e.target.value)}>
                      <option value="scout">
                        {tr('Scout · 8 khớp, 2 tư thế, Idle & Walk', 'Scout · 8 joints, 2 poses, Idle & Walk')}
                      </option>
                      <option value="blank">
                        {tr('Sprite trống theo cỡ ảnh', 'Empty sprite matching image size')}
                      </option>
                      {file && (
                        <option value="import">{tr('Bản sao PNG có thể chỉnh sửa', 'Editable PNG copy')}</option>
                      )}
                      <option value="model">
                        {tr('Model trống theo hạn mức tam giác', 'Empty model with triangle budget')}
                      </option>
                    </select>
                  </label>
                  {mode !== 'model' && (
                    <>
                      <small>
                        {current
                          ? current.file + ' · ' + current.w + ' × ' + current.h
                          : tr('Cỡ PNG nhỏ phổ biến hoặc mặc định', 'Common small PNG size or default') +
                            ' · ' +
                            (scan.typical || [64, 64]).join(' × ')}
                      </small>
                      <p>
                        {tr(
                          'Chọn PNG trong Phân tích để lấy bảng màu. Scout dùng khung vuông 16–256 px.',
                          'Select a PNG under Analyze to sample its palette. Scout uses a 16–256 px square frame.',
                        )}
                      </p>
                      {file && (
                        <button
                          className="st-btn"
                          onClick={() => {
                            select('');
                            createMode('scout');
                          }}
                        >
                          {tr('Bỏ ảnh mẫu', 'Clear reference')}
                        </button>
                      )}
                    </>
                  )}
                  <label>
                    {tr('Tên asset', 'Asset name')}
                    <input
                      value={name}
                      maxLength={80}
                      placeholder={mode === 'scout' ? 'Scout' : file || 'Asset'}
                      onChange={(e) => title(e.target.value)}
                    />
                  </label>
                  <button
                    className="st-btn cta"
                    disabled={!!dirty}
                    onClick={() =>
                      void run(async () =>
                        go(
                          await api().gameCreate(scan.ticket, {
                            mode,
                            file: mode === 'model' ? '' : file,
                            name: name.trim() || (mode === 'model' ? 'Model' : mode === 'scout' ? 'Scout' : ''),
                          }),
                        ),
                      )
                    }
                  >
                    {tr('Tạo và liên kết', 'Create and link')}
                  </button>
                </>
              )}
              {tab === 'test' && (
                <>
                  {!id ? (
                    <p>
                      {tr(
                        'Mở asset đã liên kết hoặc tạo asset để kiểm thử.',
                        'Open a linked asset or create one to test it.',
                      )}
                    </p>
                  ) : (
                    <>
                      <p>
                        {tr(
                          'Kiểm tra asset đã giữ, dựng thử gói xuất và đối chiếu hạn mức. Không chạy mã của game.',
                          'Check the saved asset, build its export bundle and compare budgets. Game code stays idle.',
                        )}
                      </p>
                      {!scan.linked && scan.linkedDir !== undefined && (
                        <p className="gp-warning">
                          {tr('Asset đang liên kết với', 'Asset linked to')} <b>{scan.linkedDir || scan.root}</b>.{' '}
                          {tr('Đích kiểm thử và xuất đang chọn là', 'Testing and exporting to')} <b>{scan.folder}</b>.
                        </p>
                      )}
                      {scan.game.engine === 'Godot' && scan.assets.find((a) => a.id === id)?.kind !== 'model' && (
                        <label>
                          <input
                            type="checkbox"
                            checked={rig}
                            onChange={(e) => {
                              includeRig(e.target.checked);
                              result(null);
                              engine('');
                            }}
                          />
                          {tr('Kèm cảnh .tscn nếu sprite có xương', 'Include a .tscn scene for rigged sprites')}
                        </label>
                      )}
                      <div className="gp-top">
                        <button
                          className="st-btn cta"
                          disabled={!!dirty}
                          onClick={() =>
                            void run(async () => {
                              result(null);
                              allow(false);
                              engine('');
                              result(await api().gameTest(scan.ticket, id, rig));
                            })
                          }
                        >
                          {tr('Kiểm thử asset', 'Test asset')}
                        </button>
                        {report?.files.some((f) => f.name.endsWith('.level.json')) && (
                          <button
                            className="st-btn"
                            onClick={() =>
                              void run(async () => {
                                if (await api().gamePlayable(scan.ticket, id, report.receipt))
                                  engine(tr('✓ Đã lưu bản chơi thử HTML', '✓ HTML playtest saved'));
                              })
                            }
                          >
                            {tr('Lưu bản chơi thử HTML', 'Save HTML playtest')}
                          </button>
                        )}
                        {scan.game.engine === 'Godot' && report?.files.length && !report.over ? (
                          <button
                            className="st-btn"
                            onClick={() =>
                              void run(async () => {
                                const r = await api().gameGodot(scan.ticket, id, report.receipt);
                                engine(
                                  r
                                    ? (r.ok ? '✓ ' : '⚠ ') + diagnostic(r.text)
                                    : tr('Chưa tìm thấy Godot.', 'Godot was not found.'),
                                );
                              })
                            }
                          >
                            {tr('Thử trong Godot', 'Run in Godot')}
                          </button>
                        ) : null}
                      </div>
                      {godot && <p>{godot}</p>}
                      {report && (
                        <>
                          <b>
                            {report.format} → {scan.folder}
                          </b>
                          <Usage row={report} limits={limits} />
                          {report.sheet && (
                            <small>
                              {report.frames} {tr('khung', 'frames')} · {report.joints} {tr('khớp', 'joints')} ·{' '}
                              {report.events} {tr('sự kiện', 'events')}
                            </small>
                          )}
                          {report.issues.map((issue, i) => (
                            <p key={i} role={issue.level === 'error' ? 'alert' : undefined}>
                              {diagnostic(issue.text)}
                            </p>
                          ))}
                          {report.over && <b>{tr('Vượt hạn mức game', 'Over game budget')}</b>}
                          {report.canOptimize ? (
                            <button
                              className="st-btn cta"
                              onClick={() =>
                                void run(async () => {
                                  const after = await api().gameOptimize(scan.ticket, id, report.receipt);
                                  close();
                                  notify(
                                    tr('Bản nháp tối ưu', 'Optimization draft') +
                                      ' · ' +
                                      (after.sheet ? size(after.sheet.bytes) : after.tris + ' △'),
                                  );
                                })
                              }
                            >
                              {tr('Tạo nháp tối ưu', 'Preview optimization')}
                              {report.sheet?.resize
                                ? ' · ' +
                                  report.sheet.resize.w +
                                  ' × ' +
                                  report.sheet.resize.h +
                                  ' → ' +
                                  size(report.sheet.resize.bytes)
                                : ''}
                            </button>
                          ) : (
                            report.over && (
                              <p>
                                {tr(
                                  'Hãy chỉnh thủ công để giữ khóa, lưới, lát cắt hoặc rig 3D.',
                                  'Adjust manually to preserve locks, grids, slices or 3D rigs.',
                                )}
                              </p>
                            )
                          )}
                          {!!report.files.length && !report.over && (
                            <>
                              {report.files.map((f) => (
                                <small key={f.name}>
                                  {f.replace ? '⚠ ' : ''}
                                  {f.name} · {size(f.bytes)}
                                </small>
                              ))}
                              {!!replaceCount && (
                                <label>
                                  <input type="checkbox" checked={replace} onChange={(e) => allow(e.target.checked)} />
                                  {tr('Cho phép thay thế tệp đã đánh dấu', 'Allow replacement of marked files')} (
                                  {replaceCount})
                                </label>
                              )}
                              <button
                                className="st-btn cta"
                                disabled={!!replaceCount && !replace}
                                onClick={() =>
                                  void run(async () => {
                                    const out = await api().gameExport(scan.ticket, id, report.receipt, replace);
                                    result(null);
                                    undo(out.token);
                                    notify(tr('Đã xuất', 'Exported') + ' · ' + scan.folder, [
                                      {
                                        label: tr('Hoàn tác', 'Undo'),
                                        run: () =>
                                          void api()
                                            .undoExport(out.token)
                                            .catch((e) => onError(errText(e))),
                                      },
                                    ]);
                                  })
                                }
                              >
                                {tr('Xuất vào game', 'Export to game')}
                              </button>
                            </>
                          )}
                        </>
                      )}
                      {token && (
                        <button
                          className="st-btn"
                          onClick={() =>
                            void run(async () => {
                              await api().undoExport(token);
                              undo('');
                            })
                          }
                        >
                          <Check size={14} />
                          {tr('Đã xuất · Hoàn tác lần xuất', 'Exported · Undo export')}
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
            <aside className="lab-side">
              <b>{tr('Cấu hình game', 'Game settings')}</b>
              <small>
                {scan.image} / {scan.model} → {scan.folder}
              </small>
              {setting('side', tr('Cạnh atlas tối đa (px)', 'Maximum atlas side (px)'), 16, 8192)}
              {setting('mib', tr('Bộ nhớ RGBA8 (MiB)', 'RGBA8 memory (MiB)'), 1, 256)}
              {setting('tris', tr('Tam giác mỗi model', 'Triangles per model'), 12, 2000000)}
              <button className="st-btn" onClick={() => void run(() => save(scan.linked))}>
                {saved && !dirty ? '✓ ' : ''}
                {tr('Lưu cấu hình', 'Save settings')}
              </button>
              {dirty && <small>{tr('Lưu để dùng hạn mức mới.', 'Save to use the new limits.')}</small>}
              {id && (
                <button
                  className="st-btn"
                  onClick={() =>
                    void run(async () => {
                      await save(!scan.linked);
                      await refresh(scan.game.dir);
                    })
                  }
                >
                  <Link2 size={14} />
                  {scan.linked ? tr('Bỏ liên kết', 'Unlink asset') : tr('Liên kết asset đang mở', 'Link current asset')}
                </button>
              )}
              {scan.assets.length > 0 && (
                <b>
                  {tr('Asset liên kết', 'Linked assets')} · {scan.assets.length}
                </b>
              )}
              {scan.assets.map((a) => (
                <button className="st-tool" key={a.id} disabled={id === a.id} onClick={() => go(a.id)}>
                  {a.kind === 'image' ? '2D' : '3D'} · {a.name}
                </button>
              ))}
            </aside>
          </div>
        )}
      </fieldset>
    </Dialog>
  );
}
