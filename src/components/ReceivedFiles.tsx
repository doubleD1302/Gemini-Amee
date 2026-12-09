import { useCallback, useEffect, useState } from 'react';
import { Download, FolderOpen, ExternalLink, FileText, FileAudio, X, ChevronLeft, ChevronRight, Maximize2, TriangleAlert } from 'lucide-react';
import type { ReceivedFile } from '../types';
import './GeminiTools.css';

/**
 * Tệp Gemini tạo ra trong một câu trả lời: ảnh (lưới + trình xem phóng to), video/âm thanh phát ngay trong tin nhắn,
 * tài liệu là chip có Mở / Lưu thành… / Hiện trong thư mục. Byte đọc qua IPC theo id rồi tạo blob URL (bộ nhớ đệm theo id).
 */
const blobCache = new Map<string, Promise<string>>();
function loadUrl(id: string): Promise<string> {
  let p = blobCache.get(id);
  if (!p) {
    const api = window.studio.received;
    p = api ? api.read(id).then(r => URL.createObjectURL(new Blob([r.data as BlobPart], { type: r.mime }))) : Promise.reject(new Error('Không đọc được tệp.'));
    p.catch(() => blobCache.delete(id));
    blobCache.set(id, p);
  }
  return p;
}

function useBlobUrl(id: string) {
  const [state, setState] = useState<{ url: string; error: string }>({ url: '', error: '' });
  useEffect(() => {
    let live = true;
    setState({ url: '', error: '' });
    loadUrl(id).then(url => live && setState({ url, error: '' }), err => live && setState({ url: '', error: String((err && err.message) || err) }));
    return () => { live = false; };
  }, [id]);
  return state;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function FileActions({ file, onNotice, compact = false }: { file: ReceivedFile; onNotice?: (m: string) => void; compact?: boolean }) {
  const api = window.studio.received;
  const run = (fn: () => Promise<unknown>, ok?: (v: unknown) => string) => {
    fn().then(v => { const m = ok ? ok(v) : ''; if (m) onNotice?.(m); }).catch(err => onNotice?.(String((err && err.message) || err)));
  };
  if (!api) return null;
  return (
    <div className={`rf-actions ${compact ? 'compact' : ''}`}>
      <button type="button" onClick={() => run(() => api.save(file.id), v => (v ? `Đã lưu: ${String(v)}` : ''))} title="Lưu thành…"><Download size={13} />{!compact && <span>Lưu</span>}</button>
      <button type="button" onClick={() => run(() => api.open(file.id))} title="Mở bằng ứng dụng mặc định"><ExternalLink size={13} />{!compact && <span>Mở</span>}</button>
      <button type="button" onClick={() => run(() => api.reveal(file.id))} title="Hiện trong thư mục"><FolderOpen size={13} />{!compact && <span>Thư mục</span>}</button>
    </div>
  );
}

function Thumb({ file, onOpen }: { file: ReceivedFile; onOpen: () => void }) {
  const { url, error } = useBlobUrl(file.id);
  return (
    <button type="button" className="rf-thumb" onClick={onOpen} disabled={!url} title={`${file.name} · ${formatBytes(file.size)} — bấm để xem lớn`}>
      {url ? <img src={url} alt={file.name} draggable={false} /> : <span className="rf-ph">{error ? 'Không đọc được ảnh' : 'Đang tải…'}</span>}
      {url && <span className="rf-zoom" aria-hidden="true"><Maximize2 size={13} /></span>}
    </button>
  );
}

function Lightbox({ files, index, onIndex, onClose, onNotice }: { files: ReceivedFile[]; index: number; onIndex: (i: number) => void; onClose: () => void; onNotice?: (m: string) => void }) {
  const file = files[index];
  const { url } = useBlobUrl(file.id);
  const [actual, setActual] = useState(false);
  const go = useCallback((d: number) => { setActual(false); onIndex((index + d + files.length) % files.length); }, [index, files.length, onIndex]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && files.length > 1) go(1);
      else if (e.key === 'ArrowLeft' && files.length > 1) go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onClose, files.length]);
  return (
    <div className="rf-lightbox" role="dialog" aria-modal="true" aria-label={`Xem ảnh ${file.name}`} onClick={onClose}>
      <div className="rf-lb-bar" onClick={e => e.stopPropagation()}>
        <span className="rf-lb-name" title={file.name}>{file.name}</span>
        <span className="rf-lb-meta">{formatBytes(file.size)}{files.length > 1 ? ` · ${index + 1}/${files.length}` : ''}</span>
        <FileActions file={file} onNotice={onNotice} />
        <button type="button" className="rf-lb-close" onClick={onClose} aria-label="Đóng (Esc)"><X size={16} /></button>
      </div>
      <div className={`rf-lb-stage ${actual ? 'actual' : ''}`}>
        {url && <img src={url} alt={file.name} onClick={e => { e.stopPropagation(); setActual(a => !a); }} title={actual ? 'Bấm để vừa khung' : 'Bấm để xem kích thước thật'} />}
      </div>
      {files.length > 1 && (
        <>
          <button type="button" className="rf-lb-nav prev" onClick={e => { e.stopPropagation(); go(-1); }} aria-label="Ảnh trước"><ChevronLeft size={22} /></button>
          <button type="button" className="rf-lb-nav next" onClick={e => { e.stopPropagation(); go(1); }} aria-label="Ảnh sau"><ChevronRight size={22} /></button>
        </>
      )}
    </div>
  );
}

function MediaPlayer({ file, onNotice }: { file: ReceivedFile; onNotice?: (m: string) => void }) {
  const { url, error } = useBlobUrl(file.id);
  return (
    <figure className={`rf-media ${file.kind}`}>
      {file.kind === 'video'
        ? (url ? <video src={url} controls preload="metadata" playsInline /> : <div className="rf-ph rf-ph-video">{error ? 'Không đọc được video' : 'Đang tải video…'}</div>)
        : (url ? <audio src={url} controls preload="metadata" /> : <div className="rf-ph">{error ? 'Không đọc được âm thanh' : 'Đang tải…'}</div>)}
      <figcaption>
        {file.kind === 'audio' && <FileAudio size={13} />}
        <span className="rf-name" title={file.name}>{file.name}</span>
        <span className="rf-size">{formatBytes(file.size)}</span>
        <FileActions file={file} onNotice={onNotice} compact />
      </figcaption>
    </figure>
  );
}

export function ReceivedFiles({ files, fileErrors = 0, onNotice }: { files?: ReceivedFile[]; fileErrors?: number; onNotice?: (m: string) => void }) {
  const [view, setView] = useState(-1);
  const list = files || [];
  if (!list.length && !fileErrors) return null;
  const images = list.filter(f => f.kind === 'image');
  const media = list.filter(f => f.kind === 'video' || f.kind === 'audio');
  const docs = list.filter(f => f.kind === 'file');
  return (
    <div className="rf">
      {images.length > 0 && (
        <div className={`rf-grid n${Math.min(images.length, 4)}`}>
          {images.map((f, i) => <Thumb key={f.id} file={f} onOpen={() => setView(i)} />)}
        </div>
      )}
      {media.map(f => <MediaPlayer key={f.id} file={f} onNotice={onNotice} />)}
      {docs.length > 0 && (
        <div className="rf-docs">
          {docs.map(f => (
            <div key={f.id} className="rf-doc">
              <FileText size={16} className="rf-doc-ico" />
              <span className="rf-doc-text"><b title={f.name}>{f.name}</b><small>{formatBytes(f.size)}</small></span>
              <FileActions file={f} onNotice={onNotice} compact />
            </div>
          ))}
        </div>
      )}
      {fileErrors > 0 && (
        <p className="rf-warn"><TriangleAlert size={13} /> Không chuyển về được {fileErrors} tệp. Mở tab Gemini để tải thủ công.</p>
      )}
      {view >= 0 && images[view] && <Lightbox files={images} index={view} onIndex={setView} onClose={() => setView(-1)} onNotice={onNotice} />}
    </div>
  );
}
