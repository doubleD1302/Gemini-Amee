import { useState } from 'react';
import { Box, ChevronRight, Eye, EyeOff, Lock } from 'lucide-react';
import { t } from '../i18n';
import type { ModelScene } from './scene';
import type { Act } from './useAsset';
import type { ModelDoc, Part } from './types';

export type Mark = 'added' | 'changed' | 'broken';
interface Props { doc: ModelDoc; selected: string[]; onSelect: (ids: string[]) => void; act: Act; readOnly: boolean; scene: ModelScene | null; marks: Record<string, Mark> }
/** Cây bộ phận: bấm để chọn, Ctrl/Shift để chọn thêm, kéo thả để gắn vào bộ phận khác. */
export function Parts({ doc, selected, onSelect, act, readOnly, scene, marks }: Props) {
  const [closed, setClosed] = useState<Set<string>>(new Set()), [over, setOver] = useState<string | null>(null);
  const kids = new Map<string | null, Part[]>();
  for (const p of doc.parts) kids.set(p.parent, [...(kids.get(p.parent) || []), p]);
  const order: string[] = [];
  const drop = (e: React.DragEvent, parent: string | null) => {
    e.preventDefault(); e.stopPropagation(); setOver(null);
    const id = e.dataTransfer.getData('text/amee-part'), p = doc.parts.find(x => x.id === id);
    if (!p || id === parent || p.parent === parent || readOnly) return;
    void act([{ op: 'set_part', part: id, parent, ...(scene?.localFor(id, parent) || {}) }], { label: t('Đổi bộ phận cha') });
  };
  const pick = (e: React.MouseEvent, id: string) => {
    if (e.shiftKey && selected.length) { const a = order.indexOf(selected[selected.length - 1]), b = order.indexOf(id); onSelect([...new Set([...selected, ...order.slice(Math.min(a, b), Math.max(a, b) + 1)])]); }
    else if (e.ctrlKey || e.metaKey) onSelect(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]);
    else onSelect([id]);
  };
  const toggle = (id: string) => setClosed(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const row = (p: Part, depth: number): React.ReactNode => {
    order.push(p.id);
    const sub = kids.get(p.id) || [], open = !closed.has(p.id), mark = marks[p.id];
    return (
      <div key={p.id}>
        <div className={`st-part ${selected.includes(p.id) ? 'on' : ''} ${p.hidden ? 'hidden' : ''} ${over === p.id ? 'over' : ''}`} style={{ paddingLeft: 6 + depth * 14 }} role="treeitem" aria-selected={selected.includes(p.id)} tabIndex={0}
          draggable={!readOnly && !p.locked}
          onDragStart={e => { e.dataTransfer.setData('text/amee-part', p.id); e.dataTransfer.effectAllowed = 'move'; }}
          onDragOver={e => { if (e.dataTransfer.types.includes('text/amee-part')) { e.preventDefault(); e.stopPropagation(); setOver(p.id); } }}
          onDragLeave={() => setOver(null)} onDrop={e => drop(e, p.id)}
          onClick={e => pick(e, p.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect([p.id]); } }}>
          {sub.length ? <button type="button" className="tw" aria-label={open ? t('Thu gọn') : t('Mở rộng')} onClick={e => { e.stopPropagation(); toggle(p.id); }}><ChevronRight size={11} className={open ? 'open' : ''} /></button> : <span className="tw" />}
          <i className="dot" style={{ background: p.material ? doc.materials[p.material]?.color : 'transparent' }} />
          <span className="nm" title={p.id}>{p.name}</span>
          {mark && <em className={mark}>{mark === 'added' ? t('mới') : mark === 'changed' ? t('sửa') : t('lỗi')}</em>}
          {p.locked && <Lock size={11} />}
          <button type="button" className="eye" disabled={readOnly || p.locked} aria-label={p.hidden ? t('Hiện') : t('Ẩn')} onClick={e => { e.stopPropagation(); void act([{ op: 'set_part', part: p.id, hidden: !p.hidden }], { label: p.hidden ? t('Hiện') : t('Ẩn') }); }}>{p.hidden ? <EyeOff size={12} /> : <Eye size={12} />}</button>
        </div>
        {open && sub.map(c => row(c, depth + 1))}
      </div>
    );
  };
  return (
    <div className="st-parts" role="tree" aria-label={t('Bộ phận')} onDragOver={e => { if (e.dataTransfer.types.includes('text/amee-part')) e.preventDefault(); }} onDrop={e => drop(e, null)} onClick={e => { if (e.target === e.currentTarget) onSelect([]); }}>
      {(kids.get(null) || []).map(p => row(p, 0))}
      {!doc.parts.length && <div className="st-empty"><Box size={18} /><p>{t('Chưa có bộ phận nào. Thêm hình bằng nút + hoặc mô tả cho AI ở khung chat.')}</p></div>}
    </div>
  );
}
