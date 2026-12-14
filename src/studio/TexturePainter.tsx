import { useEffect, useRef, useState } from 'react';
import { Brush, Loader2, PaintBucket, Pipette, X } from 'lucide-react';
import { t } from '../i18n';
import { ctx2, make, pickColor, png } from './canvas';
import { Color, Slider } from './Fields';
import type { ModelScene } from './scene';
import { SurfaceStroke, type Surface, type V3 } from './texpaint';
import { api, errText, type ModelDoc } from './types';
import type { Act } from './useAsset';

export interface TexturePainterProps { id: string; doc: ModelDoc; part: string; scene: ModelScene; act: Act; pixel: boolean; onClose: () => void; onError: (text: string) => void }
const rgb = (c: string): V3 => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) as V3;

/** Vẽ thẳng lên bề mặt một bộ phận. Mỗi nét là một bước hoàn tác; kéo ngoài model vẫn xoay khung nhìn. */
export function TexturePainter({ id, doc, part, scene, act, pixel, onClose, onError }: TexturePainterProps) {
  const p = doc.parts.find(x => x.id === part), mat = p?.material ? doc.materials[p.material] : null, last = p && [...p.mods].reverse().find(m => !m.off);
  const uniqueUV = last ? last.type === 'uv' && last.mode === 'smart' : p?.src.kind === 'mesh' && p.src.smartUV === true;
  const ready = !!mat?.texture && uniqueUV && !doc.parts.some(x => x.id !== part && x.material === p!.material);
  const [size, setSize] = useState(pixel ? 128 : 512), [ao, setAo] = useState(true), [busy, setBusy] = useState(false);
  const [color, setColor] = useState(mat && mat.color !== '#ffffff' ? mat.color : '#c8a060'), [brush, setBrush] = useState(12), [opacity, setOpacity] = useState(1), [soft, setSoft] = useState(pixel ? 0 : .4), [tool, setTool] = useState<'brush' | 'pick'>('brush');
  const canvas = useRef<HTMLCanvasElement | null>(null), shown = useRef(''), pending = useRef(0), [tick, setTick] = useState(0);
  const opt = useRef({ color, brush, opacity, soft, tool, mat: p?.material || '' });
  opt.current = { color, brush, opacity, soft, tool, mat: p?.material || '' };
  useEffect(() => { if (!p || p.locked) onClose(); }, [p, onClose]);

  const tex = ready ? mat!.texture! : '';
  // Ảnh phủ đổi từ bên ngoài (hoàn tác, đổi ảnh, AI sửa): nạp lại. Nét của chính mình đang chờ lưu thì bỏ qua.
  useEffect(() => {
    if (!tex) { canvas.current = null; shown.current = ''; scene.paintOn(null); return; }
    if (pending.current || tex === shown.current) return;
    let on = true;
    api().blob(tex).then(async b => {
      const bmp = await createImageBitmap(new Blob([b as unknown as BlobPart], { type: 'image/png' }));
      if (!on || pending.current) return;
      const c = make(bmp.width, bmp.height);
      ctx2(c).drawImage(bmp, 0, 0);
      canvas.current = c; shown.current = tex;
      scene.paintOn(part, c);
    }).catch(e => onError(errText(e)));
    return () => { on = false; };
  }, [tex, tick, part, scene, onError]);
  useEffect(() => () => scene.paintOn(null), [scene]);

  useEffect(() => {
    const host = scene.canvas.parentElement;
    if (!ready || !host) return;
    let surf: Surface | null = null, stroke: SurfaceStroke | null = null, base: ImageData | null = null, out: ImageData | null = null, at: [number, number] = [0, 0], radius = 1, raf = 0;
    const draw = () => { raf = 0; const c = canvas.current; if (!stroke?.box || !c || !base || !out) return; stroke.blend(base.data, out.data, rgb(opt.current.color), opt.current.opacity, stroke.box); ctx2(c).putImageData(out, 0, 0); scene.refreshPaint(); };
    const dab = (x: number, y: number) => { const h = scene.surfaceAt(x, y); if (h?.part === part) stroke!.dab({ p: h.p, n: h.n, r: radius }); };
    const down = (e: PointerEvent) => {
      const c = canvas.current;
      if (e.button !== 0 || e.target !== scene.canvas || !c) return;
      const h = scene.surfaceAt(e.clientX, e.clientY);
      if (h?.part !== part) return;
      e.stopPropagation(); e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      if (e.altKey || opt.current.tool === 'pick') { if (h.uv) { const m = (v: number) => v - Math.floor(v), q = pickColor(c, Math.min(c.width - 1, Math.floor(m(h.uv[0]) * c.width)), Math.min(c.height - 1, Math.floor(m(1 - h.uv[1]) * c.height))); if (q) setColor(q); } setTool('brush'); return; }
      surf = scene.surface(part);
      if (!surf) return;
      const b = scene.bounds([part]);
      radius = Math.max(1e-4, Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) * opt.current.brush / 400);
      base = ctx2(c).getImageData(0, 0, c.width, c.height); out = new ImageData(base.data.slice(), c.width, c.height);
      stroke = new SurfaceStroke(surf, c.width, c.height, opt.current.soft);
      at = [e.clientX, e.clientY];
      dab(...at); draw();
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    };
    const move = (e: PointerEvent) => {
      const dx = e.clientX - at[0], dy = e.clientY - at[1], n = Math.min(60, Math.ceil(Math.hypot(dx, dy) / 3));
      for (let i = 1; i <= n; i++) dab(at[0] + dx * i / n, at[1] + dy * i / n);
      if (n) at = [e.clientX, e.clientY];
      raf ||= requestAnimationFrame(draw);
    };
    const off = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); cancelAnimationFrame(raf); };
    const up = () => { off(); draw(); const c = canvas.current, did = !!stroke?.box; stroke = null; if (c && did) void commit(c, t('Vẽ lên bề mặt')); };
    host.addEventListener('pointerdown', down, true);
    return () => { off(); host.removeEventListener('pointerdown', down, true); };
  }, [ready, part, scene]);

  const commit = async (c: HTMLCanvasElement, label: string) => {
    pending.current++;
    try { const r = await api().putImage(await png(c)); shown.current = r.blob; if (!await act([{ op: 'set_material', id: opt.current.mat, texture: r.blob }], { label })) shown.current = ''; }
    catch (e) { shown.current = ''; onError(errText(e)); } finally { pending.current--; setTick(n => n + 1); }
  };
  const fill = () => { const c = canvas.current; if (!c) return; const g = ctx2(c); g.globalAlpha = opacity; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height); g.globalAlpha = 1; scene.refreshPaint(); void commit(c, t('Đổ màu')); };
  const prepare = async () => { setBusy(true); try { await api().preparePaint(id, part, { size, ao: ao ? .6 : 0 }); } catch (e) { onError(errText(e)); } finally { setBusy(false); } };
  useEffect(() => { const el = scene.canvas; el.style.cursor = ready ? 'crosshair' : ''; return () => { el.style.cursor = ''; }; }, [ready, scene]);
  if (!p) return null;
  return (
    <section className="st-paint" aria-label={t('Vẽ lên bề mặt')}>
      <header><b><Brush size={13} /> {p.name}</b><button type="button" className="st-icon" title={t('Vẽ xong')} aria-label={t('Vẽ xong')} onClick={onClose}><X size={13} /></button></header>
      {ready ? <>
        <div className="st-row"><span>{t('Màu')}</span><Color value={color} onChange={v => setColor(v.slice(0, 7))} /></div>
        <Slider label={t('Cỡ cọ')} min={1} max={100} step={1} value={brush} onChange={setBrush} />
        <Slider label={t('Độ đậm')} min={.02} max={1} step={.01} value={opacity} onChange={setOpacity} />
        {!pixel && <Slider label={t('Độ mềm')} min={0} max={1} step={.01} value={soft} onChange={setSoft} />}
        <div className="st-btns"><button type="button" className={`st-btn ${tool === 'pick' ? 'on' : ''}`} title={t('Lấy màu từ bề mặt (hoặc giữ Alt rồi bấm)')} onClick={() => setTool(tool === 'pick' ? 'brush' : 'pick')}><Pipette size={12} /> {t('Lấy màu')}</button><button type="button" className="st-btn" onClick={fill}><PaintBucket size={12} /> {t('Phủ kín')}</button></div>
        <p className="st-hint">{t('Kéo trên model để vẽ, kéo ngoài model để xoay.')}</p>
      </> : <>
        <p className="st-hint">{mat?.texture && uniqueUV ? t('Ảnh phủ đang dùng chung với bộ phận khác. Amee sẽ tạo bản riêng để vẽ.') : t('Bộ phận này cần ảnh phủ riêng. Màu đang có được giữ nguyên.')}</p>
        <div className="st-row"><span>{t('Cỡ ảnh phủ')}</span><select value={size} onChange={e => setSize(Number(e.target.value))}>{[64, 128, 256, 512, 1024, 2048].map(n => <option key={n} value={n}>{n} × {n}</option>)}</select></div>
        <label className="st-check-row"><input type="checkbox" checked={ao} onChange={e => setAo(e.target.checked)} /> {t('Thêm bóng ở khe và góc')}</label>
        <div className="st-btns"><button type="button" className="st-btn cta" disabled={busy} onClick={() => void prepare()}>{busy && <Loader2 size={12} className="spin" />} {t('Tạo ảnh phủ')}</button></div>
      </>}
    </section>
  );
}
