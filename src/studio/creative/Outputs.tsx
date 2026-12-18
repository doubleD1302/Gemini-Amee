import { useContext, useState } from 'react';
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FolderInput,
  Pause,
  Play,
  Plus,
  Route,
  Sparkles,
} from 'lucide-react';
import { t } from '../../i18n';
import { BrainContext } from '../context';
import { useConcepts } from '../Concepts';
import { tr } from '../lab/UI';
import { MAX_FRAMES } from '../sprite';
import { api, type Op } from '../types';
import { rememberMode } from './drawing';
import { followPath, outline, tween } from './movement';
import type { Ask, CreativeProps } from './CreativePanel';

interface Base {
  p: CreativeProps;
  blocked: boolean;
  run: (f: () => Promise<void>) => Promise<void>;
}
interface Props extends Base {
  canAsk: boolean;
  ask: Ask;
  empty: boolean;
}

function Player({ p }: { p: CreativeProps }) {
  const { transport: s, doc } = p;
  return (
    <>
      <div className="co-options">
        <button type="button" className="st-btn" onClick={s.toggle} disabled={s.range.from === s.range.to}>
          {s.play ? <Pause size={14} /> : <Play size={14} />}
          {s.play ? tr('Dừng', 'Pause') : tr('Phát', 'Play')}
        </button>
        <select aria-label={tr('Đoạn phim', 'Clip')} value={s.selected} onChange={(e) => s.select(+e.target.value)}>
          <option value={-1}>{tr('Tất cả khung', 'All frames')}</option>
          {doc.tags.map((tag, i) => (
            <option key={i} value={i}>
              {tag.name}
            </option>
          ))}
        </select>
      </div>
      <div className="co-options">
        <button
          className="st-tool"
          type="button"
          aria-label={tr('Khung trước', 'Previous frame')}
          onClick={() => s.step(-1)}
        >
          <ChevronLeft size={14} />
        </button>
        <input
          type="range"
          min={0}
          max={doc.frames.length - 1}
          value={s.frame}
          aria-label={tr('Khung đang xem', 'Current frame')}
          onChange={(e) => s.seek(+e.target.value)}
        />
        <span>
          {s.frame + 1}/{doc.frames.length}
        </span>
        <button className="st-tool" type="button" aria-label={tr('Khung sau', 'Next frame')} onClick={() => s.step(1)}>
          <ChevronRight size={14} />
        </button>
      </div>
    </>
  );
}

export function MotionTab({ p, blocked, empty, canAsk, ask, run }: Props) {
  const { transport: s, doc, route, tracing, trace, setRoute, sel } = p,
    frame = doc.frames[s.frame].id;
  const [fps, F] = useState(12),
    [count, C] = useState(12),
    [motion, M] = useState('Idle');
  const [brief, write] = useState(''),
    [end, setEnd] = useState('');
  const target = doc.frames.find((f) => f.id === end && f.id !== frame) || doc.frames.find((f) => f.id !== frame);
  const rigged = doc.layers.some((l) => l.joint);
  const preview = (ops: Op[]) =>
    run(async () => {
      if (!ops.length) throw new Error(tr('Vẽ một đường dài hơn.', 'Draw a longer path.'));
      const snap = await p.call((id) => api().previewOps(id, ops));
      const draft = snap?.draft?.doc;
      if (draft?.kind === 'image') {
        const tag = draft.tags.length - 1;
        s.select(tag, draft.tags[tag]?.from);
        trace(false);
        setRoute(null);
      }
    });
  const addFrame = async (copy: boolean) => {
    const at = doc.frames.length;
    if (
      await p.act([{ op: 'add_frame', at, ...(copy ? { copy: frame } : {}) }], { label: tr('Thêm khung', 'Add frame') })
    ) {
      s.select(-1, at);
      if (!copy) s.setOnion({ ...s.onion, enabled: true });
    }
  };
  const full = doc.frames.length + count > MAX_FRAMES || doc.tags.length >= 60;
  const choices = [
    ['Idle', tr('Đứng yên', 'Idle')],
    ['Float', tr('Lơ lửng', 'Float')],
    ['Jump', tr('Nhảy', 'Jump')],
    ['Walk', tr('Đi bộ', 'Walk')],
    ['Run', tr('Chạy', 'Run')],
    ['Wave', tr('Vẫy tay', 'Wave')],
  ];
  return (
    <>
      <Player p={p} />
      <div className="co-options">
        <button
          className="st-btn"
          type="button"
          disabled={blocked || doc.frames.length >= MAX_FRAMES}
          onClick={() => void addFrame(false)}
        >
          <Plus size={14} />
          {tr('Khung trống', 'Blank frame')}
        </button>
        <button
          className="st-btn"
          type="button"
          disabled={blocked || doc.frames.length >= MAX_FRAMES}
          onClick={() => void addFrame(true)}
        >
          <Copy size={14} />
          {tr('Chép khung', 'Copy frame')}
        </button>
      </div>
      <label className="co-check">
        <input
          type="checkbox"
          checked={s.onion.enabled}
          onChange={(e) => s.setOnion({ ...s.onion, enabled: e.target.checked })}
        />
        {tr('Hiện mờ khung bên cạnh', 'Onion skin')}
      </label>
      {empty && (
        <p className="co-note">
          {tr(
            'Vẽ tư thế trên khung này hoặc chọn một khung đã có hình.',
            'Draw a pose here or select an occupied frame.',
          )}
        </p>
      )}
      <div className="co-title">
        <strong>{tr('Tạo chuyển động', 'Make it move')}</strong>
      </div>
      <div className="co-actions">
        {choices.map(([id, label]) => (
          <button
            type="button"
            key={id}
            aria-pressed={motion === id && !route}
            onClick={() => {
              M(id);
              trace(false);
              setRoute(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {doc.layers.length === 1 && (
        <p className="co-note">
          {tr(
            'Ảnh một lớp di chuyển cả hình. Để tay chân cử động riêng, hãy tách bộ phận bên dưới.',
            'Single-layer art moves as a whole. Separate limbs below for articulated motion.',
          )}
        </p>
      )}
      <label className="co-between">
        {tr('Số khung', 'Frames')}
        <output>{count}</output>
        <input type="range" min={4} max={32} value={count} onChange={(e) => C(+e.target.value)} />
      </label>
      <label className="co-between">
        {tr('Tốc độ', 'Speed')}
        <output>{fps} fps</output>
        <input type="range" min={2} max={30} value={fps} onChange={(e) => F(+e.target.value)} />
      </label>
      <button
        type="button"
        className={'st-tool' + (tracing || route ? ' on' : '')}
        disabled={blocked || empty}
        onClick={() => {
          trace(!tracing && !route);
          setRoute(null);
        }}
      >
        <Route size={15} />
        {tracing || route ? tr('Hủy đường đi', 'Cancel path') : tr('Vẽ đường đi', 'Draw a path')}
      </button>
      {(tracing || route) && (
        <p className="co-note">
          {tr(
            'Kéo từ điểm đầu đến điểm cuối trên tranh. Vật sẽ dịch chuyển theo độ dài và hướng bạn vẽ.',
            'Drag across the canvas. The subject follows the direction and distance you draw.',
          )}
        </p>
      )}
      {full && (
        <p className="co-note warn">
          {tr('Giảm số khung hoặc tạo bản sao ngắn hơn.', 'Reduce the frame count or make a shorter copy.')}
        </p>
      )}
      <button
        className="st-btn cta"
        type="button"
        disabled={blocked || empty || full || tracing}
        onClick={() =>
          void preview(
            route ? followPath(doc, frame, route, count, fps) : [{ op: 'motion_2d', motion, frame, count, fps }],
          )
        }
      >
        <Play size={14} />
        {tr('Tạo bản xem trước', 'Preview motion')}
      </button>
      {p.snap.draft && (
        <p className="co-note">
          {tr(
            'Bấm Phát để xem. Giữ để thêm đoạn vào cuối hoặc Bỏ để quay lại.',
            'Press Play to preview. Keep to append the clip or discard to return.',
          )}
        </p>
      )}
      {sel && (
        <button type="button" className="st-btn" onClick={p.clear}>
          {t('Bỏ vùng chọn')}
        </button>
      )}
      <section className="co-design">
        <strong>{tr('Từ tư thế đầu đến tư thế cuối', 'Between poses')}</strong>
        {target ? (
          <>
            <label>
              {tr('Khung đích', 'End frame')}
              <select value={target.id} onChange={(e) => setEnd(e.target.value)}>
                {doc.frames.map(
                  (f, i) =>
                    f.id !== frame && (
                      <option key={f.id} value={f.id}>
                        {i + 1} · {f.id}
                      </option>
                    ),
                )}
              </select>
            </label>
            {rigged && (
              <button
                type="button"
                className="st-btn"
                disabled={blocked || full || empty}
                onClick={() => void preview(tween(doc, frame, target.id, count, fps))}
              >
                {tr('Nội suy tư thế xương', 'Tween joint poses')}
              </button>
            )}
            <button
              type="button"
              className="st-btn"
              disabled={!canAsk || !!sel || empty || full || !Object.keys(target.cels).length}
              onClick={() =>
                void ask(
                  'tween',
                  frame + ' → ' + target.id + ' · ' + count + ' frames · ' + fps + ' fps',
                  doc.frames.indexOf(target),
                )
              }
            >
              <Sparkles size={14} />
              {tr('AI vẽ khung trung gian', 'AI in-between frames')}
            </button>
          </>
        ) : (
          <p className="co-note">
            {tr(
              'Thêm một khung, vẽ tư thế thứ hai rồi chọn khung đầu để nối chúng.',
              'Add a frame, draw the second pose and return to the starting frame.',
            )}
          </p>
        )}
        {!p.guest && (
          <button type="button" className="st-btn" disabled={blocked || empty} onClick={() => p.launch('rig')}>
            {tr('Tách bộ phận và gắn xương', 'Separate parts and rig')}
          </button>
        )}
        <button
          type="button"
          className="st-tool"
          disabled={!canAsk || !!sel || empty}
          onClick={() => void ask('parts')}
        >
          {tr('Nhờ AI tách và gắn xương', 'Ask AI to separate and rig')}
        </button>
        {!p.guest && rigged && (
          <button
            type="button"
            className="st-btn"
            disabled={blocked}
            onClick={() => {
              p.pose();
              p.launch('poses');
            }}
          >
            Pose Studio
          </button>
        )}
        <textarea
          rows={2}
          maxLength={1200}
          value={brief}
          onChange={(e) => write(e.target.value)}
          placeholder={tr('Ví dụ, giơ tay chào thật chậm…', 'Wave slowly…')}
          aria-label={tr('Mô tả chuyển động', 'Describe motion')}
        />
        <button
          type="button"
          className="st-btn"
          disabled={!canAsk || !!sel || full || empty}
          onClick={() => void ask('animate', (brief.trim() || motion) + ' · ' + count + ' frames · ' + fps + ' fps')}
        >
          <Sparkles size={14} />
          {tr('Tạo chuyển động bằng AI', 'Animate with AI')}
        </button>
        {!p.guest && (
          <button type="button" className="st-tool" disabled={blocked} onClick={() => p.launch('Director')}>
            AI Director
          </button>
        )}
      </section>
    </>
  );
}

export function ModelTab({ p, blocked, empty, canAsk, ask, run }: Props) {
  const concepts = useConcepts();
  const { doc, transport: s, sel, catalog } = p,
    brain = useContext(BrainContext)!;
  const [type, choose] = useState(doc.type === 'sprite' ? 'character' : 'prop'),
    [style, setStyle] = useState('lowpoly');
  const [description, describe] = useState(''),
    [rig, attach] = useState(false),
    [depth, setDepth] = useState(0.12);
  const create = (manual: boolean) =>
    run(async () => {
      if (!manual && !brain.choice) return;
      const shape = manual && sel?.path ? outline(sel.path) : [];
      if (manual && shape.length < 3)
        throw new Error(tr('Cần khoanh thành một hình khép kín.', 'Draw a closed outline first.'));
      const images = manual ? [] : [await p.snapshot(s.frame)];
      if (doc.design && !images.includes(doc.design.blob)) images.push(doc.design.blob);
      const spec = {
        kind: 'model' as const,
        name: doc.name.slice(0, 70) + ' 3D',
        type,
        style,
        set: doc.set,
      };
      let model;
      try {
        if (manual) {
          model = await api().create(spec);
          await api().apply(
            model.id,
            [
              { op: 'set_material', id: 'ink', color: p.color },
              { op: 'add_part', id: 'outline', material: 'ink', src: { kind: 'extrude', shape, depth } },
            ],
            { label: tr('Dựng theo đường viền', 'Extrude outline') },
          );
        } else {
          const text = [
            tr(
              'Dựng mô hình 3D có thể chỉnh sửa theo bản vẽ đầu tiên. Giữ tỉ lệ, màu, chi tiết đặc trưng và bố trí vật liệu. Kiểm tra từ nhiều góc.',
              'Build an editable 3D model of the first drawing. Match proportions, colors, distinctive features and materials. Check multiple views.',
            ),
            doc.design?.traits,
            description,
            rig
              ? tr(
                  'Gắn xương phù hợp cho nhân vật và tạo đoạn đứng nghỉ.',
                  'Rig the character and add an idle animation.',
                )
              : '',
          ]
            .filter(Boolean)
            .join('\n');
          const pick = await concepts({ target: 'chat', id: null, options: {
            create: spec, text, images, brain: brain.choice!, mode: 'build', auto: false,
          } });
          if (!pick) return;
          model = await api().chat(null, { pick });
        }
        if (p.guest)
          p.notify(
            tr(
              'Đã tạo mục 3D trong thư viện. Trả máy để xem kết quả.',
              '3D entry created. Return to the owner to view it in the library.',
            ),
          );
        else p.onOpen(model.id);
      } catch (error) {
        if (model) p.notify(
          tr(
            'Bản vẽ gốc vẫn còn. Studio đã tạo một mô hình riêng trong thư viện.',
            'Your drawing is safe. A separate model was created in the library.',
          ),
        );
        throw error;
      }
    });
  return (
    <>
      {doc.frames.length > 1 && <Player p={p} />}
      <p className="co-note">
        {tr(
          'Dùng khung đang xem để tạo một asset 3D riêng. Bản 2D vẫn có trong thư viện.',
          'Build a separate 3D asset from this frame. The drawing stays in the library.',
        )}
      </p>
      <button type="button" className="st-btn" disabled={!canAsk || empty || !!sel} onClick={() => void ask('views')}>
        <Sparkles size={14} />
        {tr('AI vẽ góc nghiêng và mặt sau', 'AI side and back views')}
      </button>
      {sel && (
        <button className="st-tool" type="button" onClick={p.clear}>
          {t('Bỏ vùng chọn')}
        </button>
      )}
      {!catalog.blender && (
        <>
          <p className="co-note warn">
            {t('Chưa tìm thấy Blender. Studio dùng Blender (miễn phí, blender.org) để dựng model 3D.')}
          </p>
          {!p.guest && (
            <button
              type="button"
              className="st-btn"
              onClick={() => void run(async () => p.onCatalog(await api().chooseBlender()))}
            >
              {t('Chọn blender.exe…')}
            </button>
          )}
        </>
      )}
      <div className="co-options">
        <select value={type} aria-label={t('Loại asset')} onChange={(e) => choose(e.target.value)}>
          {catalog.types
            .filter((x) => x.kind === 'model')
            .map((x) => (
              <option key={x.id} value={x.id}>
                {t(x.name)}
              </option>
            ))}
        </select>
        <select value={style} aria-label={t('Phong cách')} onChange={(e) => setStyle(e.target.value)}>
          {catalog.styles
            .filter((x) => x.kind === 'model')
            .map((x) => (
              <option key={x.id} value={x.id}>
                {t(x.name)}
              </option>
            ))}
        </select>
      </div>
      <textarea
        value={description}
        maxLength={1500}
        rows={3}
        onChange={(e) => describe(e.target.value)}
        aria-label={tr('Mô tả mô hình', 'Model details')}
        placeholder={tr('Ví dụ, tai tròn, thêm ba lô nhỏ…', 'Round ears and a tiny backpack…')}
      />
      <label className="co-check">
        <input type="checkbox" checked={rig} onChange={(e) => attach(e.target.checked)} />
        {tr('Nhờ AI gắn xương và tạo dáng nghỉ', 'Ask AI to rig and animate an idle pose')}
      </label>
      <button
        className="st-btn cta"
        type="button"
        disabled={empty || !catalog.blender || !canAsk}
        onClick={() => void create(false)}
      >
        <Box size={14} />
        {tr('Dựng mô hình bằng AI', 'Build model with AI')}
      </button>
      <section className="co-design">
        <strong>{tr('Dựng từ đường viền', 'Extrude an outline')}</strong>
        <p className="co-note">
          {tr(
            'Dùng Khoanh vẽ một đường kín, không cắt chéo. Khối sẽ có màu cọ hiện tại.',
            'Use Select to trace a closed, non-intersecting outline. The solid uses your brush color.',
          )}
        </p>
        <label className="co-between">
          {tr('Độ dày', 'Depth')}
          <output>{Math.round(depth * 100)} cm</output>
          <input
            type="range"
            min={0.01}
            max={0.6}
            step={0.01}
            value={depth}
            onChange={(e) => setDepth(+e.target.value)}
          />
        </label>
        <button
          type="button"
          className="st-btn"
          disabled={blocked || !catalog.blender || !sel?.path}
          onClick={() => void create(true)}
        >
          {tr('Tạo khối theo vùng khoanh', 'Extrude selection')}
        </button>
      </section>
    </>
  );
}

export function ShareTab({ p, blocked, run, fork }: Base & { fork: () => Promise<void> }) {
  const { doc, snap } = p;
  const [pending, write] = useState<string | null>(null);
  const notes = pending ?? doc.notes;
  const save = async () => {
    if (notes === doc.notes) return true;
    const result = await p.act([{ op: 'set_meta', notes }], { label: tr('Ghi chú bàn giao', 'Handoff notes') });
    if (result) write((value) => (value === notes ? null : value));
    return !!result;
  };
  const exportFile = (format: string) =>
    run(async () => {
      if (!(await save())) return;
      const r = await api().exportFile(snap.id, format);
      if (r.files) p.notify(t('Đã lưu {files}', { files: r.files.join(', ') }));
    });
  const receive = () =>
    run(async () => {
      const result = await api().importFiles();
      if (result.errors.length) p.onError(result.errors.join('\n'));
      if (result.opened[0]) {
        rememberMode(result.opened[0], true);
        p.onOpen(result.opened[0]);
      }
    });
  return (
    <>
      <p className="co-note">
        {tr(
          'Studio tự lưu trong thư viện trên máy này. Xuất gói Amee để bạn bè có thể chỉnh sửa tiếp trên máy khác.',
          'Studio saves locally. Export an Amee package so a teammate can edit it on another device.',
        )}
      </p>
      <label>
        {tr('Ghi chú cho người nhận', 'Notes for your teammate')}
        <textarea
          disabled={blocked}
          rows={6}
          maxLength={4000}
          value={notes}
          onChange={(e) => write(e.target.value)}
          placeholder={tr('Đã xong phần nào, cần sửa gì tiếp…', 'What is ready and what needs work…')}
        />
      </label>
      <button className="st-btn" type="button" disabled={blocked || notes === doc.notes} onClick={() => void save()}>
        {tr('Lưu ghi chú', 'Save notes')}
      </button>
      <button className="st-btn cta" type="button" disabled={blocked} onClick={() => void exportFile('ameeasset')}>
        <Download size={15} />
        {tr('Lưu gói Amee', 'Save Amee package')}
      </button>
      <p className="co-note">
        {tr(
          'Gói .ameeasset giữ lớp, khung, xương, mẫu đã khóa và ghi chú. Người nhận chọn Nhập tệp để mở một bản riêng.',
          'The .ameeasset includes layers, frames, rig, pinned design and notes. Import it to open a separate copy.',
        )}
      </p>
      <button className="st-btn" type="button" disabled={blocked} onClick={() => void receive()}>
        <FolderInput size={14} />
        {t('Nhập tệp…')}
      </button>
      <button className="st-tool" type="button" disabled={blocked} onClick={() => void fork()}>
        <Copy size={14} />
        {tr('Tạo bản sao', 'Duplicate')}
      </button>
      <section className="co-design">
        <strong>{tr('Cho người làm game', 'For the game developer')}</strong>
        <p className="co-note">
          {doc.frames.length} {tr('khung', 'frames')} · {doc.w} × {doc.h} px · {doc.layers.length} {tr('lớp', 'layers')}
        </p>
        <button type="button" className="st-btn" disabled={blocked} onClick={() => void exportFile('png')}>
          {tr('Ảnh PNG khung đầu', 'First frame PNG')}
        </button>
        <button type="button" className="st-btn" disabled={blocked} onClick={() => void exportFile('sheet')}>
          Sprite sheet + JSON
        </button>
      </section>
    </>
  );
}
