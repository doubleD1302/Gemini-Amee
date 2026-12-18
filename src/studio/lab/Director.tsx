import { useContext, useState, useEffect, useMemo, useRef } from 'react';
import { BrainContext } from '../context';
import { useConcepts } from '../Concepts';
import { BrainPicker } from '../Brain';
import type { Joint } from '../anim';
import { api, type Op } from '../types';
import { compose, ctx2, make } from '../canvas';
import { motionOps, moves } from './motion';
import { MAX_FRAMES } from '../sprite';
import { Action, Dialog, Range, tr } from './UI';
import { upload, type Art } from './Rig';

export function Director({ doc, get, act, transport: s, close }: Art) {
  const concepts = useConcepts();
  const brain = useContext(BrainContext)!;
  const [motion, M] = useState('Run'),
    [fps, F] = useState(12),
    [count, C] = useState(8),
    [strength, S] = useState(1),
    [brief, B] = useState('');
  const frame = doc.frames[s.frame],
    empty = !Object.keys(frame.cels).length;
  const commands = useMemo(
    () => motionOps(doc, s.frame, motion, count, fps, strength),
    [doc, s.frame, motion, count, fps, strength],
  );
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (empty) return;
    const c = canvas.current!,
      g = ctx2(c);
    const frames = commands
      .filter((o) => o.op === 'add_frame')
      .map((o) => ({ id: String(o.id), ms: Number(o.ms), cels: { ...frame.cels } }));
    for (const op of commands)
      if (op.op === 'set_cel') {
        const f = frames.find((f) => f.id === op.frame);
        if (f) delete f.cels[String(op.layer)];
      }
    const layers = doc.layers.map((l) => {
      const joint = commands.find((o) => o.op === 'set_joint' && o.layer === l.id)?.joint as Joint | undefined;
      return joint ? { ...l, joint } : l;
    });
    const preview = { ...doc, layers, frames: [...doc.frames, ...frames] };
    let i = 0,
      timer: ReturnType<typeof setTimeout>;
    const draw = () => {
      g.clearRect(0, 0, c.width, c.height);
      compose(g, preview, doc.frames.length + i, get);
      timer = setTimeout(draw, frames[i].ms);
      i = (i + 1) % frames.length;
    };
    draw();
    return () => clearTimeout(timer);
  }, [commands, doc, get, frame, empty]);
  const pack = ['Idle', 'Walk', 'Run', 'Jump', 'Land'].filter(
    (name) => !doc.tags.some((t) => t.name.toLowerCase() === name.toLowerCase()),
  );
  const packOps = (): Op[] => {
    const states = { ...doc.game?.states };
    for (const k of ['idle', 'walk', 'run', 'jump', 'land'] as const)
      states[k] ??= doc.tags.find((t) => t.name.toLowerCase() === k)?.name || k[0].toUpperCase() + k.slice(1);
    states.fall ??= states.jump;
    return [
      { op: 'auto_rig', frame: frame.id },
      ...pack.map((motion) => ({ op: 'motion_2d', frame: frame.id, motion, count, fps, strength })),
      { op: 'set_game', states },
    ];
  };
  const [lock, L] = useState(true);
  const [skin, N] = useState('');
  const skins = doc.game?.skins || [];
  const send = async () => {
    const images: string[] = [];
    if (!empty && lock) {
      const c = make(doc.w, doc.h);
      compose(ctx2(c), doc, s.frame, get);
      images.push(await upload(c));
    }
    const spec = JSON.stringify({
      reference: frame.id,
      size: [doc.w, doc.h],
      layers: doc.layers.map((l) => l.id),
      palette: doc.palette,
    });
    const text = [
      brief,
      'Create an editable ' +
        motion +
        ' clip with ' +
        count +
        ' frames at ' +
        fps +
        ' FPS. Preserve previous clips. Separate parts, rig and key poses, add events and render a contact sheet. Check the motion and correct drift before review.',
      lock
        ? 'Use the same character throughout. Match proportions, silhouette, outfit, palette and baseline. Reuse reference cels for cutouts. ' +
          spec
        : '',
    ].join('\n');
    const pick = await concepts({ target: 'chat', id: doc.id, options: {
      text,
      images,
      brain: brain.choice!,
      mode: empty && doc.frames.length === 1 ? 'build' : 'edit',
      review: true,
      auto: false,
    } });
    if (!pick) return;
    await api().chat(doc.id, { pick });
    close();
  };
  return (
    <Dialog title="Animation Director" close={close}>
      <div className="lab-grid">
        <div className="lab-stack">
          <b>{tr('Thư viện chuyển động', 'Motion library')}</b>
          <div className="lab-row">
            {moves.map((m) => (
              <button key={m} className={'st-btn ' + (m === motion ? 'cta' : '')} onClick={() => M(m)}>
                {m}
              </button>
            ))}
          </div>
          <div
            style={{
              background: 'var(--bg-input)',
              borderRadius: 8,
              display: 'grid',
              placeItems: 'center',
              height: 155,
            }}
          >
            <canvas
              ref={canvas}
              width={doc.w}
              height={doc.h}
              style={{
                height: 150,
                maxWidth: '100%',
                objectFit: 'contain',
                imageRendering: doc.pixel ? 'pixelated' : 'auto',
              }}
            />
          </div>
          <Range name="FPS" min={2} max={60} v={fps} set={F} />
          <Range name={tr('Số khung', 'Frames')} min={4} max={32} v={count} set={C} />
          <Range name={tr('Biên độ', 'Strength')} min={0.1} max={1.5} step={0.1} v={strength} set={S} />
          <p>
            {tr(
              'Tạo đoạn mới từ tư thế hiện tại. Đặt tên lớp Arm L/R, Boot L/R, Eye hoặc Tay, Chân, Mắt để áp dụng chuyển động riêng.',
              'Append poses from this frame. Name limbs Arm L/R, Boot L/R or Eye to animate each part.',
            )}
          </p>
          <Action
            disabled={
              empty ||
              doc.tags.length >= 60 ||
              doc.frames.length + count > MAX_FRAMES ||
              (motion === 'Blink' && !doc.layers.some((l) => /eye|mắt/i.test(l.name)))
            }
            run={async () => {
              if (await act(commands, { label: 'Motion · ' + motion })) {
                s.select(doc.tags.length, doc.frames.length);
                close();
              }
            }}
          >
            {tr('Thêm đoạn từ mẫu', 'Append preset')}
          </Action>
          {pack.length > 0 && (
            <Action
              disabled={
                empty || doc.tags.length + pack.length > 60 || doc.frames.length + count * pack.length > MAX_FRAMES
              }
              run={async () => {
                await api().previewOps(doc.id, packOps());
                close();
              }}
            >
              {tr('Tạo bản nháp game', 'Draft game animations')} · {pack.join(' / ')} + Auto Rig
            </Action>
          )}
          <fieldset>
            <legend>Skins</legend>
            <p>{tr('Lưu các lớp đang hiện thành một bộ trang phục.', 'Save visible layers as an outfit.')}</p>
            <input
              maxLength={40}
              value={skin}
              onChange={(e) => N(e.target.value)}
              placeholder={tr('Tên trang phục', 'Outfit name')}
            />
            <button
              className="st-btn"
              disabled={!skin.trim() || skins.length >= 24}
              onClick={() =>
                void act(
                  [
                    {
                      op: 'set_game',
                      skins: [
                        ...skins,
                        { name: skin.trim(), layers: doc.layers.filter((l) => !l.hidden).map((l) => l.id) },
                      ],
                    },
                  ],
                  { label: 'Skin' },
                ).then((r) => {
                  if (r) N('');
                })
              }
            >
              {tr('Lưu trang phục', 'Save outfit')}
            </button>
            {skins.map((sk, i) => (
              <div className="lab-row" key={i}>
                <button
                  className="st-btn"
                  onClick={() =>
                    void act(
                      doc.layers
                        .filter((l) => !l.locked)
                        .map((l) => ({ op: 'set_layer', layer: l.id, hidden: !sk.layers.includes(l.id) })),
                      { label: 'Skin' },
                    )
                  }
                >
                  {sk.name}
                </button>
                <button
                  className="st-tool"
                  onClick={() =>
                    void act([{ op: 'set_game', skins: skins.filter((_, k) => k !== i) }], { label: 'Skin' })
                  }
                >
                  ×
                </button>
              </div>
            ))}
          </fieldset>
        </div>
        <div className="lab-side">
          <b>AI Director</b>
          <BrainPicker brain={brain} />
          <textarea
            rows={6}
            maxLength={2500}
            placeholder={tr('Mô tả nhân vật và động tác…', 'Describe the character and action…')}
            value={brief}
            onChange={(e) => B(e.target.value)}
          />
          <label>
            <input type="checkbox" checked={lock} onChange={(e) => L(e.target.checked)} />{' '}
            {tr('Giữ thiết kế nhân vật', 'Keep character design')}
          </label>
          <p>
            {brain.problem ||
              tr(
                'Gửi yêu cầu và khung tham chiếu tới AI đã chọn. Kiểm tra bản nháp trước khi giữ.',
                'Send the brief and reference frame to the selected AI. Review the draft before keeping it.',
              )}
          </p>
          <Action disabled={!brain.choice || !!brain.problem || (empty && !brief.trim())} run={send}>
            {tr('Tạo bản nháp AI', 'Create AI draft')}
          </Action>
        </div>
      </div>
    </Dialog>
  );
}
