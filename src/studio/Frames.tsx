import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Layers2, Pause, Play, Plus, Tag, Trash2, X } from 'lucide-react';
import { t } from '../i18n';
import { compose, ctx2, make } from './canvas';
import { Num } from './Fields';
import type { Act } from './useAsset';
import type { ImageDoc } from './types';

interface Props { doc: ImageDoc; get: (id: string) => HTMLCanvasElement | undefined; frame: number; setFrame: (i: number) => void; act: Act; readOnly: boolean; play: boolean; setPlay: (v: boolean) => void; onion: boolean; setOnion: (v: boolean) => void; layer: string; onError: (s: string) => void }

function Thumb({ doc, i, get }: { doc: ImageDoc; i: number; get: Props['get'] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const full = make(doc.w, doc.h), k = Math.min(1, 96 / Math.max(doc.w, doc.h));
    compose(ctx2(full), doc, i, get);
    c.width = Math.max(1, Math.round(doc.w * k)); c.height = Math.max(1, Math.round(doc.h * k));
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = !doc.pixel;
    g.drawImage(full, 0, 0, c.width, c.height);
  }, [doc, i, get]);
  return <canvas ref={ref} className={doc.pixel ? 'px' : ''} />;
}

/** Dải khung hình: phát thử, thêm, nhân bản, đổi thứ tự bằng kéo thả và chia đoạn (đứng, đi, đánh…). */
export function Frames({ doc, get, frame, setFrame, act, readOnly, play, setPlay, onion, setOnion }: Props) {
  const f = doc.frames[frame], n = doc.frames.length, [tagging, setTagging] = useState(false), [over, setOver] = useState(-1), ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [frame]);
  const add = async (copy: boolean) => { const s = await act([{ op: 'add_frame', at: frame + 1, ...(copy ? { copy: f.id } : {}) }], { label: copy ? t('Nhân bản khung hình') : t('Thêm khung hình') }); if (s) setFrame(frame + 1); };
  const tags = doc.tags.map(({ name, from, to, loop }) => ({ name, from, to, loop }));
  const setTags = (list: typeof tags) => void act([{ op: 'set_tags', tags: list }], { label: t('Chia đoạn') });
  return (
    <div className="st-frames">
      <div className="st-frames-bar">
        <button type="button" className="st-tool" disabled={n < 2} title={`${play ? t('Dừng phát') : t('Phát')} (Enter)`} aria-label={play ? t('Dừng phát') : t('Phát')} onClick={() => setPlay(!play)}>{play ? <Pause size={14} /> : <Play size={14} />}</button>
        <button type="button" className="st-icon" disabled={n < 2} title={`${t('Khung trước')} (,)`} aria-label={t('Khung trước')} onClick={() => setFrame((frame - 1 + n) % n)}><ChevronLeft size={14} /></button>
        <span className="st-num-text">{frame + 1}/{n}</span>
        <button type="button" className="st-icon" disabled={n < 2} title={`${t('Khung sau')} (.)`} aria-label={t('Khung sau')} onClick={() => setFrame((frame + 1) % n)}><ChevronRight size={14} /></button>
        <Num label="ms" int step={10} min={10} max={60000} value={f.ms} disabled={readOnly} title={t('Thời gian hiện khung này')} onChange={(v, m) => void act([{ op: 'set_frame', frame: f.id, ms: v }], { label: t('Đổi thời gian'), merge: m && `${m}-${f.id}` })} />
        {n > 1 && <button type="button" className="st-link" disabled={readOnly} onClick={() => void act(doc.frames.map(x => ({ op: 'set_frame', frame: x.id, ms: f.ms })), { label: t('Đổi thời gian') })}>{t('Dùng cho mọi khung')}</button>}
        <i className="st-gap" />
        <button type="button" className={`st-tool ${onion ? 'on' : ''}`} disabled={n < 2} aria-pressed={onion} title={t('Hiện mờ khung trước và sau')} aria-label={t('Hiện mờ khung trước và sau')} onClick={() => setOnion(!onion)}><Layers2 size={14} /></button>
        <button type="button" className={`st-tool ${tagging ? 'on' : ''}`} disabled={n < 2} aria-pressed={tagging} title={t('Chia đoạn')} aria-label={t('Chia đoạn')} onClick={() => setTagging(!tagging)}><Tag size={14} /></button>
        <button type="button" className="st-tool" disabled={readOnly} title={t('Nhân bản khung hình')} aria-label={t('Nhân bản khung hình')} onClick={() => void add(true)}><Copy size={14} /></button>
        <button type="button" className="st-tool" disabled={readOnly || n < 2} title={t('Xoá khung hình')} aria-label={t('Xoá khung hình')} onClick={() => void act([{ op: 'remove_frame', frame: f.id }], { label: t('Xoá khung hình') }).then(s => { if (s) setFrame(Math.max(0, frame - 1)); })}><Trash2 size={14} /></button>
      </div>
      {tagging && <div className="st-tags">
        {tags.map((x, i) => <div key={i} className="st-tag">
          <input className="st-text" defaultValue={x.name} key={x.name} disabled={readOnly} maxLength={40} aria-label={t('Tên đoạn')} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={e => { const v = e.target.value.trim(); if (v && v !== x.name) setTags(tags.map((y, k) => (k === i ? { ...y, name: v } : y))); }} />
          <Num label={t('Từ')} int min={1} max={x.to + 1} value={x.from + 1} disabled={readOnly} onChange={v => setTags(tags.map((y, k) => (k === i ? { ...y, from: v - 1 } : y)))} />
          <Num label={t('Đến')} int min={x.from + 1} max={n} value={x.to + 1} disabled={readOnly} onChange={v => setTags(tags.map((y, k) => (k === i ? { ...y, to: v - 1 } : y)))} />
          <label><input type="checkbox" checked={x.loop} disabled={readOnly} onChange={e => setTags(tags.map((y, k) => (k === i ? { ...y, loop: e.target.checked } : y)))} /> {t('Lặp')}</label>
          <button type="button" className="st-icon" disabled={readOnly} title={t('Xoá')} aria-label={t('Xoá')} onClick={() => setTags(tags.filter((_, k) => k !== i))}><X size={12} /></button>
        </div>)}
        <button type="button" className="st-link" disabled={readOnly} onClick={() => { const from = tags.length ? Math.min(n - 1, tags[tags.length - 1].to + 1) : 0; setTags([...tags, { name: t('Đoạn {n}', { n: tags.length + 1 }), from, to: n - 1, loop: true }]); }}><Plus size={12} /> {t('Thêm đoạn')}</button>
      </div>}
      <div className="st-strip" ref={ref}>
        {doc.frames.map((x, i) => { const tag = doc.tags.find(y => i >= y.from && i <= y.to); return (
          <button key={x.id} type="button" className={`${i === frame ? 'on' : ''} ${over === i ? 'over' : ''}`} title={`${i + 1} · ${x.ms} ms${tag ? ` · ${tag.name}` : ''}`} aria-current={i === frame} onClick={() => setFrame(i)}
            draggable={!readOnly && n > 1} onDragStart={e => { e.dataTransfer.setData('text/amee-frame', x.id); e.dataTransfer.effectAllowed = 'move'; }} onDragOver={e => { if (e.dataTransfer.types.includes('text/amee-frame')) { e.preventDefault(); setOver(i); } }} onDragLeave={() => setOver(-1)}
            onDrop={e => { const id = e.dataTransfer.getData('text/amee-frame'); setOver(-1); if (!id || id === x.id) return; e.preventDefault(); void act([{ op: 'move_frame', frame: id, at: i }], { label: t('Đổi thứ tự khung hình') }).then(s => { if (s) setFrame(i); }); }}>
            <Thumb doc={doc} i={i} get={get} /><span>{i + 1}</span>{tag && i === tag.from && <em>{tag.name}</em>}
          </button>); })}
        <button type="button" className="add" disabled={readOnly} title={t('Thêm khung hình')} aria-label={t('Thêm khung hình')} onClick={() => void add(false)}><Plus size={15} /></button>
      </div>
    </div>
  );
}
