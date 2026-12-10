import { useState } from 'react';
import { t } from '../i18n';
import { compareImages } from '../utils/compareImages';

async function raster(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    if (bitmap.width * bitmap.height > 12_000_000) throw new Error(t('Ảnh vượt quá 12 triệu điểm ảnh.'));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    return { pixels: ctx.getImageData(0, 0, canvas.width, canvas.height), png: canvas.toDataURL('image/png') };
  } finally { bitmap.close(); }
}

async function capturePair(file: File) {
  const ref = await raster(file);
  const shot = await window.studio.preview.comparisonShot!();
  const actual = await raster(new Blob([Uint8Array.from(atob(shot.data), c => c.charCodeAt(0))], { type: 'image/png' }));
  const { mask, total, changed, bounds } = compareImages(ref.pixels, actual.pixels);
  const canvas = document.createElement('canvas');
  canvas.width = mask.width; canvas.height = mask.height;
  canvas.getContext('2d')!.putImageData(mask, 0, 0);
  return { total, changed, bounds, url: shot.url, reference: ref.png, actual: actual.png, diff: canvas.toDataURL(),
    refSize: ref.pixels.width + '×' + ref.pixels.height, pageSize: actual.pixels.width + '×' + actual.pixels.height };
}

export function ImageComparison({ sessionId }: { sessionId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof capturePair>> | null>(null);
  const [busy, setBusy] = useState(false), [note, setNote] = useState('');
  const [attached, setAttached] = useState(false);
  async function compare() {
    if (!file) return;
    setBusy(true); setNote(''); setAttached(false); setResult(null);
    try { setResult(await capturePair(file)); }
    catch (e) { setNote(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  async function attach() {
    if (!result) return;
    setBusy(true); setNote('');
    try {
      await window.studio.preview.attachPair!(sessionId, result.reference.split(',')[1], result.actual.split(',')[1]);
      setAttached(true); setNote(t('Đã đính kèm hai ảnh cho lượt Agent tiếp theo.'));
    } catch (e) { setNote(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  return <section className="image-comparison" aria-busy={busy}>
    <label><strong>{t('Ảnh mẫu')}</strong>
      <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => {
        const next = e.target.files?.[0];
        setFile(null); setResult(null); setNote(''); setAttached(false);
        if (!next) return;
        if (next.size > 16 * 1024 * 1024 || !['image/png','image/jpeg','image/webp'].includes(next.type)) {
          setNote(t('Chọn ảnh PNG, JPEG hoặc WebP tối đa 16 MB.')); return;
        }
        setFile(next);
      }} />
    </label>
    <button className="agent-btn" disabled={!file || busy} onClick={compare}>{t('Chụp localhost và so sánh')}</button>
    {result && <>
      <div className="comparison-pair">
        <figure><figcaption>{t('Ảnh mẫu')} · {result.refSize}</figcaption><img alt={t('Ảnh mẫu')} src={result.reference}/></figure>
        <figure><figcaption title={result.url}>localhost · {result.pageSize}</figcaption><img alt="localhost" src={result.actual}/></figure>
      </div>
      <figure><figcaption>{t('Vùng khác biệt (màu hồng)')}</figcaption><img alt={t('Vùng khác biệt')} src={result.diff}/></figure>
      <div role="status">{t('{changed}/{total} điểm ảnh khác nhau', { changed: result.changed, total: result.total })} ({(100 * result.changed / result.total).toLocaleString(undefined, { maximumFractionDigits: 2 })}%)
        {result.bounds && <div>{t('Khung bao (x, y)')} · ({result.bounds.left}, {result.bounds.top}) → ({result.bounds.right}, {result.bounds.bottom})</div>}
        {result.refSize !== result.pageSize && <small>{t('Hai ảnh khác kích thước. Phần dư cũng được tính là khác biệt.')}</small>}
      </div>
      <button className="agent-btn" disabled={busy || attached} onClick={attach}>{t('Đính kèm cặp ảnh cho Agent')}</button>
    </>}
    {note && <div role="status">{note}</div>}
  </section>;
}
