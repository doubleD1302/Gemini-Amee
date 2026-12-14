import { FolderOpen, Play, Braces, Save } from 'lucide-react';
import { useRef, useState } from 'react';
import { api, type Doc } from '../types';
import { Action, Dialog, tr } from './UI';

export function Recipes({ doc, disabled }: { doc: Doc; disabled: boolean }) {
  const file = useRef<HTMLInputElement>(null);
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
      <button className="st-tool" disabled={disabled} onClick={() => O(true)}>
        Studio Ops
      </button>
      {open && (
        <Dialog title={'Studio Ops · ' + doc.name} close={() => O(false)}>
          <div className="lab-grid">
            <div className="lab-stack">
              <div className="lab-row">
                <b>JSON</b>
                <span style={{ flex: 1 }} />
                <button className="st-btn" type="button" onClick={() => file.current?.click()}>
                  <FolderOpen size={14} />
                  {tr('Nhập JSON', 'Import JSON')}
                </button>
                <Action secondary disabled={!code.trim()} run={async () => load(JSON.stringify(parse(), null, 2))}>
                  <Braces size={14} />
                  {tr('Định dạng', 'Format')}
                </Action>
              </div>
              <textarea
                aria-label="JSON"
                spellCheck={false}
                rows={15}
                style={{ fontFamily: 'monospace', lineHeight: 1.5 }}
                value={code}
                onChange={(e) => load(e.target.value)}
              />
              <div className="lab-row">
                <Action
                  disabled={disabled || !code.trim()}
                  run={async () => {
                    await api().previewOps(doc.id, parse());
                    O(false);
                  }}
                >
                  <Play size={14} />
                  {tr('Chạy thử', 'Preview')}
                </Action>
                <input
                  ref={file}
                  hidden
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    try {
                      if (f.size > 1e6) throw Error('JSON > 1 MB');
                      load(await f.text());
                    } catch (e) {
                      E(String(e));
                    }
                  }}
                />
                <span style={{ flex: 1 }} />
                <input
                  type="text"
                  style={{ width: 'min(200px,100%)' }}
                  aria-label={tr('Tên quy trình', 'Recipe name')}
                  value={name}
                  placeholder={tr('Tên quy trình', 'Recipe name')}
                  onChange={(e) => N(e.target.value)}
                  maxLength={60}
                />
                <Action
                  secondary
                  disabled={!code.trim() || !name.trim()}
                  run={async () => {
                    parse();
                    save([{ name: name.trim(), code }, ...saved.filter((r) => r.name !== name.trim())]);
                  }}
                >
                  <Save size={14} />
                  {tr('Lưu trên máy', 'Save locally')}
                </Action>
              </div>
              {error && <p role="alert">{error}</p>}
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
                  <Action secondary run={async () => save(saved.filter((x) => x !== r))}>
                    {tr('Xoá', 'Delete')}
                  </Action>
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
