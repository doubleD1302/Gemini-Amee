import { useEffect, useMemo, useRef, useState } from 'react';
import { Bone, FlipHorizontal2, Pause, Play, Trash2 } from 'lucide-react';
import { cutPose } from '../anim';
import { compose, ctx2 } from '../canvas';
import { EASE, type ImageDoc, type PoseValue, type SavedPose } from '../types';
import { MAX_FRAMES, frameMs } from '../sprite';
import type { Art } from './Rig';
import { Action, Dialog, Range, tr } from './UI';
import { capturePose, editableJoints, mirrorPairs, transition } from './poses';

type Props = Pick<Art, 'doc' | 'get' | 'act' | 'transport' | 'close'>;

function posed(doc: ImageDoc, index: number, values: PoseValue[]) {
  const f = doc.frames[index];
  const map = new Map(values.map((v) => [v.layer, v]));
  return {
    ...doc,
    frames: [f],
    layers: doc.layers.map((l) => {
      const v = map.get(l.id);
      return !v || !l.joint ? l : { ...l, joint: { ...l.joint, keys: [{ ...v, frame: f.id }] } };
    }),
  };
}

function Thumbnail({ doc, get, pose, index }: { doc: ImageDoc; get: Art['get']; pose: SavedPose; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ctx2(ref.current!),
      k = 112 / Math.max(doc.w, doc.h);
    g.clearRect(0, 0, 112, 112);
    g.save();
    g.translate((112 - doc.w * k) / 2, (112 - doc.h * k) / 2);
    g.scale(k, k);
    g.imageSmoothingEnabled = !doc.pixel;
    compose(g, posed(doc, index, pose.joints), 0, get);
    g.restore();
  }, [doc, index, get, pose]);
  return <canvas ref={ref} width={112} height={112} />;
}

function Skeleton({ doc, root, select }: { doc: ImageDoc; root: string; select: (id: string) => void }) {
  const poses = cutPose(doc, doc.frames[0].id);
  const points = new Map(
    doc.layers.flatMap((l) => {
      const j = l.joint,
        p = poses.get(l.id);
      if (!j || !p) return [];
      return [[l.id, { x: p.x + p.cos * j.x - p.sin * j.y, y: p.y + p.sin * j.x + p.cos * j.y }]] as const;
    }),
  );
  const active = new Set(editableJoints(doc, root).map((l) => l.id));
  return (
    <svg className="pose-skeleton" viewBox={'0 0 ' + doc.w + ' ' + doc.h}>
      {doc.layers.map((l) => {
        const a = points.get(l.joint?.parent || ''),
          b = points.get(l.id);
        return (
          a &&
          b && (
            <line
              key={l.id}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={active.has(l.id) ? '#6eeaff' : '#939dac'}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          )
        );
      })}
      {doc.layers.map((l) => {
        const p = points.get(l.id);
        return (
          p && (
            <circle
              key={l.id}
              cx={p.x}
              cy={p.y}
              r={Math.max(doc.w, doc.h) * 0.017}
              stroke="#122332"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
              fill={root === l.id ? '#ffb948' : active.has(l.id) ? '#6eeaff' : '#939dac'}
              onClick={() => select(l.id === root ? '' : l.id)}
            >
              <title>{l.name}</title>
            </circle>
          )
        );
      })}
    </svg>
  );
}

export function PoseLibrary({ doc, get, act, transport, close }: Props) {
  const [sourceIndex, seek] = useState(transport.frame),
    [title, rename] = useState(''),
    [selected, pick] = useState(''),
    [start, begin] = useState('');
  const [mirror, flip] = useState(false),
    [bones, show] = useState(true),
    [root, branch] = useState(''),
    [strength, mix] = useState(100);
  const [count, length] = useState(12),
    [fps, speed] = useState(12),
    [curve, easing] = useState('smooth'),
    [loop, repeat] = useState(false);
  const [clip, label] = useState(''),
    [playing, play] = useState(false),
    [tick, scrub] = useState(0),
    [tab, mode] = useState<'frame' | 'clip'>('frame');
  const [confirm, ask] = useState(''),
    [error, warn] = useState('');
  const poses = doc.poses || [],
    target = poses.find((p) => p.name === selected) ?? poses[0],
    first = poses.find((p) => p.name === start);
  const source = Math.min(sourceIndex,doc.frames.length-1);
  const frame = doc.frames[source],
    creating = tab === 'clip',
    timeline = creating ? count : 1;
  const index = Math.min(tick, timeline - 1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const original=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const g=ctx2(original.current!);
    g.clearRect(0,0,doc.w,doc.h);
    compose(g,doc,source,get);
  },[doc,source,get]);
  const rigged = doc.layers.filter((l) => l.joint),
    active = editableJoints(doc, root);
  const pairs = mirrorPairs(doc.layers).size / 2;
  const samples = useMemo(
    () =>
      target
        ? transition(
            doc,
            frame.id,
            target,
            { mix: strength / 100, mirror, root },
            timeline,
            curve,
            loop,
            creating ? first : undefined,
          )
        : [capturePose(doc, frame.id)],
    [doc, frame, target, root, strength, mirror, timeline, curve, loop, creating, first],
  );
  const preview = useMemo(() => posed(doc, source, samples[index] || samples[0]), [doc, source, index, samples]);
  useEffect(() => {
    const g = ctx2(canvas.current!);
    g.clearRect(0, 0, doc.w, doc.h);
    compose(g, preview, 0, get);
  }, [doc, get, preview]);
  useEffect(() => {
    if (!playing || !creating || !target) return;
    const timer = setTimeout(
      () => {
        if (index === count - 1 && !loop) {
          play(false);
          return;
        }
        scrub((index + 1) % count);
      },
      frameMs(index, fps),
    );
    return () => clearTimeout(timer);
  }, [playing, creating, index, count, loop, fps, target]);
  const reset = () => {
    play(false);
    scrub(0);
    ask('');
    warn('');
  };
  const name = title.trim(),
    duplicate = poses.some((p) => p.name === name);
  const sourceEmpty = !Object.keys(frame.cels).length;
  const save = async () => {
    if (!name) return;
    const result = await act([{ op: 'save_pose', name, frame: frame.id }], { label: tr('Lưu tư thế', 'Save pose') });
    if (result) {
      pick(name);
      rename('');
      flip(false);
      reset();
    } else warn(tr('Không lưu được tư thế.', 'Could not save this pose.'));
  };
  const blocked = creating
    ? doc.layers.some((l) => l.locked)
      ? tr('Mở khóa các lớp để tạo đoạn mới.', 'Unlock all layers to append a clip.')
      : count + doc.frames.length > MAX_FRAMES || doc.tags.length >= 60
        ? tr('Đã vượt giới hạn khung hoặc đoạn.', 'Too many frames or clips.')
        : doc.tags.some((t) => t.name === clip.trim())
          ? tr('Tên đoạn đã tồn tại.', 'This clip name is taken.')
          : ''
    : '';
  const commit = async () => {
    if (!target) return;
    const options = { frame: frame.id, pose: target.name, mix: strength / 100, mirror, root };
    const op = creating
      ? { op: 'pose_clip', ...options, start: first?.name, name: clip.trim(), count, fps, ease: curve, loop }
      : { op: 'apply_pose', ...options };
    if (await act([op], { label: 'Pose Studio · ' + (creating ? clip.trim() : target.name) })) {
      if (creating) transport.select(doc.tags.length, doc.frames.length);
      else transport.seek(source);
      close();
    } else
      warn(
        tr(
          'Không ghi được thay đổi. Hãy kiểm tra khớp và các lớp khóa.',
          'Could not commit. Check joints and locked layers.',
        ),
      );
  };
  return (
    <Dialog title={'Pose Studio · ' + doc.name} close={close}>
      <div className="lab-grid">
        <section className="lab-stack pose-main">
          <div className="lab-row">
            <b>
              {tr('Khung nguồn', 'Source frame')} {source + 1} / {doc.frames.length}
            </b>
            <input
              className="pose-scrub"
              type="range"
              aria-label={tr('Khung nguồn', 'Source frame')}
              min={1}
              max={doc.frames.length}
              value={source + 1}
              onChange={(e) => {
                seek(+e.target.value - 1);
                reset();
              }}
            />
            <button className={'st-tool ' + (bones ? 'on' : '')} aria-pressed={bones} onClick={() => show(!bones)}>
              <Bone size={14} />
              {tr('Xương', 'Bones')}
            </button>
          </div>
          <div className={target?'pose-compare':''}>
          <div className="pose-view" hidden={!target}>
            <canvas ref={original} width={doc.w} height={doc.h} className={doc.pixel?'px':''}/>
            <small>{tr('Gốc','Source')} · {source+1}</small>
          </div>
          <div className="pose-view">
            <canvas ref={canvas} width={doc.w} height={doc.h} className={doc.pixel ? 'px' : ''} />
            {bones && <Skeleton doc={preview} root={root} select={branch} />}
            <small>{target ? tr('Xem trước','Preview')+' · '+target.name : tr('Tư thế gốc', 'Source pose')}</small>
            {sourceEmpty && <strong>{tr('Khung nguồn trống', 'Empty source frame')}</strong>}
          </div>
          </div>
          {creating && target && (
            <div className="lab-row">
              <button
                className="st-btn"
                onClick={() => {
                  if (!playing && index === count - 1) scrub(0);
                  play(!playing);
                }}
              >
                {playing ? <Pause size={14} /> : <Play size={14} />}
                {tr('Xem thử', 'Preview')}
              </button>
              <input
                className="pose-scrub"
                aria-label="Timeline"
                type="range"
                min={1}
                max={count}
                value={index + 1}
                onChange={(e) => {
                  play(false);
                  scrub(+e.target.value - 1);
                }}
              />
              <span>
                {index + 1} / {count} · {(count / fps).toFixed(2)} s
              </span>
            </div>
          )}
          <div className="pose-save">
            <input
              aria-label={tr('Tên tư thế', 'Pose name')}
              placeholder={tr('Đặt tên cho tư thế ở khung nguồn…', 'Name the source pose…')}
              value={title}
              maxLength={48}
              onChange={(e) => rename(e.target.value)}
            />
            <Action disabled={!name || duplicate || !rigged.length || poses.length >= 32} run={save}>
              {tr('Lưu khung nguồn', 'Save source pose')}
            </Action>
          </div>
          {duplicate && <p>{tr('Tên tư thế đã tồn tại.', 'This pose name is taken.')}</p>}
          {poses.length > 0 ? (
            <div className="pose-list">
              {poses.map((p) => (
                <button
                  key={p.name}
                  aria-pressed={p === target}
                  onClick={() => {
                    pick(p.name);
                    reset();
                  }}
                >
                  <Thumbnail pose={p} doc={doc} index={source} get={get} />
                  <span>{p.name}</span>
                </button>
              ))}
            </div>
          ) : (
            <p>
              {rigged.length
                ? tr(
                    'Lưu một khung, rồi kéo thanh khung nguồn đến dáng khác để ghép chuyển động.',
                    'Save a pose, then scrub to a different source frame to create a transition.',
                  )
                : tr('Mở Rig & Mesh và tạo khớp trước.', 'Create joints in Rig & Mesh first.')}
            </p>
          )}
        </section>
        <section className="lab-side">
          <div className="pose-tabs">
            <button
              className="st-btn"
              aria-pressed={!creating}
              onClick={() => {
                mode('frame');
                reset();
              }}
            >
              {tr('Một khung', 'One frame')}
            </button>
            <button
              className="st-btn"
              aria-pressed={creating}
              onClick={() => {
                mode('clip');
                reset();
              }}
            >
              {tr('Đoạn mới', 'New clip')}
            </button>
          </div>
          {creating && (
            <label>
              {tr('Bắt đầu', 'From')}
              <select
                value={first?.name || ''}
                onChange={(e) => {
                  begin(e.target.value);
                  reset();
                }}
              >
                <option value="">{tr('Khung nguồn', 'Source frame')}</option>
                {poses.map((p) => (
                  <option key={p.name}>{p.name}</option>
                ))}
              </select>
            </label>
          )}
          <div className="lab-row">
            <b>
              {tr('Đích', 'To')} · {target?.name || '—'}
            </b>
            {target && (
              <button className="st-tool" aria-label={tr('Xoá tư thế', 'Delete pose')} onClick={() => ask(target.name)}>
                <Trash2 size={14} />
              </button>
            )}
          </div>
          {target && confirm === target.name && (
            <div className="lab-row">
              <Action
                run={async () => {
                  if (
                    await act([{ op: 'remove_pose', name: target.name }], { label: tr('Xoá tư thế', 'Delete pose') })
                  ) {
                    if (first === target) begin('');
                    pick('');
                    reset();
                  }
                }}
              >
                {tr('Xác nhận xoá', 'Confirm deletion')}
              </Action>
              <button className="st-btn" onClick={() => ask('')}>
                {tr('Hủy', 'Cancel')}
              </button>
            </div>
          )}
          <label>
            {tr('Nhánh xương', 'Bone branch')}
            <select value={root} onChange={(e) => branch(e.target.value)}>
              <option value="">{tr('Toàn bộ', 'Whole rig')}</option>
              {rigged.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <button className={'st-tool ' + (mirror ? 'on' : '')} aria-pressed={mirror} onClick={() => flip(!mirror)}>
            <FlipHorizontal2 size={14} />
            {tr('Đổi trái / phải', 'Mirror pose')} · {pairs} {tr('cặp', 'pairs')}
          </button>
          <Range name={tr('Mức trộn %', 'Mix %')} min={0} max={100} v={strength} set={mix} />
          {creating ? (
            <>
              <input
                type="text"
                aria-label={tr('Tên đoạn', 'Clip name')}
                placeholder={tr('Tên đoạn mới', 'Clip name')}
                value={clip}
                maxLength={48}
                onChange={(e) => label(e.target.value)}
              />
              <Range
                name={tr('Số khung', 'Frames')}
                min={2}
                max={120}
                v={count}
                set={(v) => {
                  length(v);
                  reset();
                }}
              />
              <Range name="FPS" min={1} max={60} v={fps} set={speed} />
              <label>
                {tr('Nội suy', 'Easing')}
                <select value={curve} onChange={(e) => easing(e.target.value)}>
                  {Object.entries(EASE).map(([k, v]) => (
                    <option value={k} key={k}>
                      {tr(v, k)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <input type="checkbox" checked={loop} onChange={(e) => repeat(e.target.checked)} />{' '}
                {tr('Vòng lặp đi và về', 'Loop back to start')}
              </label>
            </>
          ) : (
            <p>
              {tr(
                'Chỉ chỉnh khớp ở khung nguồn. Các khung khác giữ nguyên tư thế.',
                'Edit the source frame only. Other frames keep their poses.',
              )}
            </p>
          )}
          <p>
            {active.length} / {rigged.length}{' '}
            {tr(
              'khớp đang chọn. Chọn trực tiếp một khớp trên hình để giới hạn nhánh.',
              'joints selected. Click a joint in the preview to isolate its branch.',
            )}
          </p>
          {blocked && <p role="alert">{blocked}</p>}
          {error && <p role="alert">{error}</p>}
          <Action
            disabled={
              !active.length || !target || !strength || !!blocked || (creating && (!clip.trim() || sourceEmpty))
            }
            run={commit}
          >
            {creating ? tr('Tạo đoạn chuyển động', 'Create transition') : tr('Áp dụng tư thế', 'Apply pose')}
          </Action>
        </section>
      </div>
    </Dialog>
  );
}
