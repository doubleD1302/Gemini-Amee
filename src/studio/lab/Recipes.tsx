import { useState } from 'react';
import { api, type Doc, type Op } from '../types';
import { Action, Dialog, tr } from './UI';

function example(d: Doc): Op[] {
  if (d.kind === 'model')
    return [{ op: 'add_part', name: 'Base', t: [0, 0, 0.1], src: { kind: 'box', size: [2, 2, 0.2] } }];
  const frame = d.frames.find((f) => Object.keys(f.cels).length)?.id || d.frames[0].id;
  const draw = d.frames.every((f) => !Object.keys(f.cels).length);
  const ops: Op[] = [];
  if (draw) {
    const w = d.w,
      h = d.h;
    const shapes = [
      ['Body', 0.37, 0.29, 0.26, 0.36, '#6378fa'],
      ['Head', 0.35, 0.1, 0.3, 0.23, '#feb384'],
      ['Arm L', 0.26, 0.32, 0.11, 0.28, '#eb9765'],
      ['Arm R', 0.63, 0.32, 0.11, 0.28, '#eb9765'],
      ['Leg L', 0.37, 0.64, 0.1, 0.29, '#505e82'],
      ['Leg R', 0.53, 0.64, 0.1, 0.29, '#505e82'],
    ] as const;
    shapes.forEach(([name, x, y, a, b, fill], i) => {
      const layer = 'demo-' + i;
      ops.push(
        { op: 'add_layer', name, id: layer },
        { op: 'draw', layer, frame, shapes: [{ shape: 'rect', x: x * w, y: y * h, w: a * w, h: b * h, fill }] },
      );
    });
  }
  ops.push({ op: 'auto_rig', frame }, { op: 'motion_2d', frame, motion: 'Walk', count: 12, fps: 16 });
  return ops;
}
export function Recipes({ doc, disabled }: { doc: Doc; disabled: boolean }) {
  const [open, O] = useState(false),
    [code, C] = useState(''),
    [error, E] = useState(''),
    [name, N] = useState('');
  const key = 'studio.recipes.' + doc.kind;
  const [saved, set] = useState<{ name: string; code: string }[]>(() => {
    try {
      const rows = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(rows) ? rows.filter((x) => typeof x?.code === 'string' && typeof x.name === 'string') : [];
    } catch {
      return [];
    }
  });
  const load = (s: string) => {
    C(s);
    E('');
  };
  const save = (items: typeof saved) => {
    localStorage.setItem(key, JSON.stringify(items));
    set(items);
  };
  const parse = () => {
    const ops = JSON.parse(code);
    if (!Array.isArray(ops) || !ops.length || ops.length > 400) throw Error('JSON · 1–400 ops');
    return ops;
  };
  const info =
    doc.kind === 'image'
      ? {
          layers: doc.layers.map((l) => ({
            id: l.id,
            name: l.name,
            parent: l.joint?.parent,
            pivot: l.joint && [l.joint.x, l.joint.y],
          })),
          frames: doc.frames.map((f) => f.id),
          tags: doc.tags,
          poses: doc.poses?.map((p) => p.name),
        }
      : { parts: doc.parts.map((p) => ({ id: p.id, name: p.name })), bones: doc.rig?.bones.map((b) => b.id) };
  return (
    <>
      <button
        className="st-tool"
        disabled={disabled}
        onClick={() => {
          if (!code) load(JSON.stringify(example(doc), null, 2));
          O(true);
        }}
      >
        Studio Ops
      </button>
      {open && (
        <Dialog title={'Studio Ops · ' + doc.name} close={() => O(false)}>
          <div className="lab-grid">
            <div className="lab-stack">
              <p>
                {tr(
                  'Chạy cùng bộ lệnh JSON với agent. Xem bản nháp, giữ hoặc bỏ toàn bộ thay đổi.',
                  'Use the same JSON commands as the agent. Review the draft, then keep or discard all changes.',
                )}
              </p>
              <textarea
                aria-label="JSON"
                spellCheck={false}
                rows={18}
                style={{ fontFamily: 'monospace', lineHeight: 1.5 }}
                value={code}
                onChange={(e) => load(e.target.value)}
              />
              <div className="lab-row">
                <Action
                  disabled={disabled}
                  run={async () => {
                    await api().previewOps(doc.id, parse());
                    O(false);
                  }}
                >
                  {tr('Chạy thử', 'Preview')}
                </Action>
                <Action run={async () => load(JSON.stringify(parse(), null, 2))}>Format</Action>
                <button className="st-btn" onClick={() => load(JSON.stringify(example(doc), null, 2))}>
                  {tr('Lệnh mẫu', 'Example')}
                </button>
                <input
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      if (f.size > 1e6) throw Error('JSON > 1 MB');
                      load(await f.text());
                    } catch (e) {
                      E(String(e));
                    }
                  }}
                />
              </div>
              {error && <p role="alert">{error}</p>}
              <div className="lab-row">
                <input
                  type="text"
                  value={name}
                  placeholder={tr('Tên quy trình', 'Recipe name')}
                  onChange={(e) => N(e.target.value)}
                  maxLength={60}
                />
                <Action
                  disabled={!name.trim()}
                  run={async () => {
                    parse();
                    save([{ name: name.trim(), code }, ...saved.filter((r) => r.name !== name.trim())]);
                  }}
                >
                  {tr('Lưu trên máy', 'Save locally')}
                </Action>
              </div>
            </div>
            <div className="lab-side">
              {saved.map((r) => (
                <div className="lab-row" key={r.name}>
                  <button
                    className="st-btn"
                    onClick={() => {
                      load(r.code);
                      N(r.name);
                    }}
                  >
                    {r.name}
                  </button>
                  <Action run={async () => save(saved.filter((x) => x !== r))}>×</Action>
                </div>
              ))}
              <b>{tr('Mã trong tài liệu', 'Document IDs')}</b>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(info, null, 2)}</pre>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
