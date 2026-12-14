import { useState, useEffect, useRef } from 'react';
import { api, errText, type ModelDoc, type Track, type Catalog, type AssetRow, type Vec3, type Key } from '../types';
import type { Act } from '../useAsset';
import { blend, centroid, retarget, target } from './tracks';
import { make, ctx2 } from '../canvas';
import { Action, Dialog, Range, tr } from './UI';

const options = (d: ModelDoc, bone: boolean) =>
  bone ? (d.rig?.bones || []).map((b) => ({ id: b.id, name: b.id })) : d.parts.filter((p) => !p.locked);
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}0-9]/gu, '');
type Props = { doc: ModelDoc; catalog: Catalog; act: Act; close: () => void };
export function Motion({ doc, catalog, act, close }: Props) {
  const [rows, R] = useState<AssetRow[]>([]),
    [source, S] = useState(doc),
    [err, E] = useState(''),
    [loading, L] = useState(false);
  const [manual, M] = useState<Record<string, string>>({}),
    [a, A] = useState(0),
    [b, B] = useState(1),
    [mix, X] = useState(0.5);
  const [rig, T] = useState(catalog.rigs[0]?.id),
    [h, H] = useState(1.8);
  const parts = doc.parts.filter((p) => !p.locked),
    [eye, I] = useState(parts.find((p) => /eye|mắt/i.test(p.name))?.id || ''),
    [lip, P] = useState(parts.find((p) => /lip|mouth|miệng/i.test(p.name))?.id || ''),
    [words, W] = useState('A O I E U');
  useEffect(() => {
    api()
      .list()
      .then(
        (r) => R(r.filter((x) => x.id !== doc.id && x.kind === 'model')),
        (e) => E(errText(e)),
      );
  }, [doc.id]);
  const clip = source.clips[a],
    targets = Array.from(new Map(clip?.tracks.map((t) => [target(t), t])).entries());
  const map: Record<string, string> = {};
  for (const [key, t] of targets) {
    const id = t.bone || t.part!,
      name = source.parts.find((p) => p.id === t.part)?.name || id,
      opts = options(doc, !!t.bone);
    map[key] =
      manual[key] ?? (opts.find((p) => norm(p.name) === norm(name)) || opts.find((p) => p.id === id))?.id ?? '';
  }
  const tracks = clip ? retarget(source, doc, clip, map) : [];
  const save = async (
    name: string,
    tracks: Track[],
    length: number,
    fps: number,
    loop = false,
    events: { f: number; name: string }[] = [],
  ) => {
    if (await act([{ op: 'set_clip', name: name.slice(0, 60), tracks, length, fps, loop, events }], { label: name }))
      close();
  };
  const face = async () => {
    const tracks: Track[] = [],
      sounds = Array.from(words.toUpperCase()).filter((x) => 'AEIOU-'.includes(x)),
      length = Math.max(24, sounds.length * 5 + 5);
    for (const p of parts.filter((p) => p.id === eye || p.id === lip)) {
      const key = (f: number, x = 1, z = 1): Key => ({ f, ease: 'smooth', v: [p.s[0] * x, p.s[1], p.s[2] * z] });
      const keys =
        p.id === eye
          ? [key(0), key(6), key(8, 1, 0.05), key(11), key(length)]
          : [
              key(0),
              ...sounds.map((s, i) =>
                key(
                  4 + i * 5,
                  [1, 1.3, 1.45, 0.72, 0.6, 1]['AEIOU-'.indexOf(s)],
                  [2, 1.2, 0.65, 1.6, 0.95, 0.15]['AEIOU-'.indexOf(s)],
                ),
              ),
              key(length),
            ];
      tracks.push({ part: p.id, prop: 's', keys });
    }
    await save('Face', tracks, length, 24);
  };
  const partSelect = (id: string, set: (v: string) => void) => (
    <select value={id} onChange={(e) => set(e.target.value)}>
      <option value="">—</option>
      {parts.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
  return (
    <Dialog title="Motion Lab" close={close}>
      <div className="lab-grid">
        <div className="lab-stack">
          <b>Retarget · Blend</b>
          <select
            disabled={loading}
            value={source.id}
            onChange={async (e) => {
              const id = e.target.value;
              L(true);
              E('');
              try {
                const d = id === doc.id ? doc : (await api().open(id)).doc;
                if (d.kind === 'model') {
                  S(d);
                  A(0);
                  M({});
                }
              } catch (e) {
                E(errText(e));
              } finally {
                L(false);
              }
            }}
          >
            <option value={doc.id}>{doc.name}</option>
            {rows.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          {err && <p role="alert">{err}</p>}
          {!clip ? (
            <p>{tr('Chọn model có động tác.', 'Choose a model with animation.')}</p>
          ) : (
            <>
              <select
                value={a}
                onChange={(e) => {
                  A(+e.target.value);
                  M({});
                }}
              >
                {source.clips.map((c, i) => (
                  <option key={c.id} value={i}>
                    {c.name}
                  </option>
                ))}
              </select>
              {source.id === doc.id ? (
                <>
                  <select value={b} onChange={(e) => B(+e.target.value)}>
                    {doc.clips.map((c, i) => (
                      <option key={c.id} value={i}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <Range name="Mix" v={mix} min={0} max={1} step={0.01} set={X} />
                  <Action
                    disabled={b === a || !doc.clips[b]}
                    run={() =>
                      save(
                        'Blend ' + clip.name,
                        blend(doc, clip, doc.clips[b], mix),
                        clip.length,
                        clip.fps,
                        clip.loop,
                        clip.events,
                      )
                    }
                  >
                    Blend
                  </Action>
                </>
              ) : (
                <>
                  {targets.map(([id, t]) => (
                    <label key={id}>
                      {id} →{' '}
                      <select value={map[id]} onChange={(e) => M({ ...manual, [id]: e.target.value })}>
                        <option value="">—</option>
                        {options(doc, !!t.bone).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <Action
                    disabled={!tracks.length || loading}
                    run={() => save('Retarget ' + clip.name, tracks, clip.length, clip.fps, clip.loop, clip.events)}
                  >
                    Retarget · {tracks.length}/{clip.tracks.length}
                  </Action>
                </>
              )}
            </>
          )}
          <b>Face · 24 fps</b>
          <label>
            {tr('Mắt', 'Eyes')} {partSelect(eye, I)}
          </label>
          <label>
            {tr('Miệng', 'Mouth')} {partSelect(lip, P)}
          </label>
          <input value={words} maxLength={80} placeholder="A E I O U -" onChange={(e) => W(e.target.value)} />
          <Action disabled={eye === lip} run={face}>
            {tr('Tạo cử động khuôn mặt', 'Animate face')}
          </Action>
          <b>Auto Rig</b>
          {!doc.rig && (
            <>
              <select value={rig} onChange={(e) => T(e.target.value)}>
                {catalog.rigs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <Range name={tr('Chiều cao', 'Height')} min={0.1} max={12} step={0.05} v={h} set={H} />
            </>
          )}
          <Action
            disabled={!parts.some((p) => !p.bone)}
            run={async () => {
              if (
                await act(
                  [
                    ...(doc.rig ? [] : [{ op: 'use_rig', template: rig, height: h }]),
                    ...parts.filter((p) => !p.bone).map((p) => ({ op: 'set_part', part: p.id, bone: 'auto' })),
                  ],
                  { label: 'Auto Rig' },
                )
              )
                close();
            }}
          >
            {doc.rig ? 'Auto Weights' : 'Rig + Auto Weights'}
          </Action>
        </div>
        <Capture doc={doc} save={save} />
      </div>
    </Dialog>
  );
}

function Capture({
  doc,
  save,
}: {
  doc: ModelDoc;
  save: (name: string, tracks: Track[], n: number, fps: number) => Promise<void>;
}) {
  const parts = doc.parts.filter((p) => !p.locked),
    [id, D] = useState(parts[0]?.id),
    [url, U] = useState(''),
    [rgb, C] = useState<number[]>([]),
    [radius, R] = useState(55),
    [scale, S] = useState(2);
  const ref = useRef<HTMLVideoElement>(null),
    part = parts.find((p) => p.id === id);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  const track = async () => {
    if (!part) return;
    const v = ref.current!,
      len = Math.min(120, Math.floor(v.duration * 12)),
      c = make(240, Math.min(480, Math.round((240 * v.videoHeight) / v.videoWidth))),
      ctx = ctx2(c);
    const keys: Key[] = [];
    let origin: number[] | undefined;
    for (let f = 0; f < len && v.isConnected; f++) {
      await new Promise<void>((resolve, reject) => {
        const finish = () => {
          clearTimeout(timer);
          v.removeEventListener('seeked', done);
        };
        const done = () => {
            finish();
            resolve();
          },
          timer = setTimeout(() => {
            finish();
            reject(Error('Video timeout'));
          }, 4000);
        v.addEventListener('seeked', done);
        v.currentTime = f / 12;
      });
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const p = centroid(ctx.getImageData(0, 0, c.width, c.height), rgb, radius);
      if (!p) continue;
      origin ??= p;
      const t = part.t,
        position: Vec3 = [
          t[0] + ((p[0] - origin[0]) * scale) / c.width,
          t[1],
          t[2] - ((p[1] - origin[1]) * scale) / c.width,
        ];
      keys.push({ f, v: position, ease: 'linear' });
    }
    if (keys.length < 2) throw Error(tr('Không tìm thấy dấu màu.', 'Marker not found.'));
    if (v.isConnected) await save('Capture', [{ part: id, prop: 't', keys }], len, 12);
  };
  return (
    <div className="lab-side">
      <b>Video → X/Z</b>
      <p>
        {tr(
          'Bấm vào dấu màu riêng biệt trên video. Theo dõi vị trí một bộ phận, 10 giây đầu ở 12 fps. Xử lý tại máy.',
          'Click a distinct marker in the video. Track one part locally over the first 10 seconds at 12 fps.',
        )}
      </p>
      <input
        type="file"
        accept="video/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            U(URL.createObjectURL(f));
            C([]);
          }
        }}
      />
      {url && (
        <video
          muted
          playsInline
          ref={ref}
          src={url}
          style={{ width: '100%', cursor: 'crosshair' }}
          onClick={(e) => {
            const v = e.currentTarget;
            if (!v.videoWidth) return;
            const r = v.getBoundingClientRect(),
              ctx = ctx2(make(1, 1));
            ctx.drawImage(
              v,
              ((e.clientX - r.left) * v.videoWidth) / r.width,
              ((e.clientY - r.top) * v.videoHeight) / r.height,
              1,
              1,
              0,
              0,
              1,
              1,
            );
            C([...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)]);
          }}
        />
      )}
      <select value={id} onChange={(e) => D(e.target.value)}>
        {parts.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {rgb.length > 0 && <div style={{ background: 'rgb(' + rgb.join(',') + ')', height: 12 }} />}
      <Range name={tr('Dung sai', 'Tolerance')} min={5} max={150} v={radius} set={R} />
      <Range name={tr('Độ rộng', 'Width')} min={0.1} max={20} step={0.1} v={scale} set={S} />
      <Action disabled={!part || !rgb.length} run={track}>
        Capture
      </Action>
    </div>
  );
}
