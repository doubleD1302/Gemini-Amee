import { useCallback, useEffect, useState } from 'react';
import { Download, FolderOpen, ExternalLink, FileText, FileAudio, X, ChevronLeft, ChevronRight, Maximize2, TriangleAlert, Check, Clock } from 'lucide-react';
import type { ReceivedFile, ReceivedInfo } from '../types';
import { t } from '../i18n';
import './GeminiTools.css';

/**
 * Tệp Gemini tạo ra trong một câu trả lời: ảnh (lưới + trình xem phóng to), video/âm thanh phát ngay trong tin nhắn,
 * tài liệu là chip có Mở / Lưu thành… / Hiện trong thư mục. Byte đọc qua IPC theo id rồi tạo blob URL (bộ nhớ đệm theo id).
 * Tệp nằm trong thư mục tạm và tự xoá sau 24 giờ; chỉ tệp người dùng bấm Lưu mới được giữ (received.keep ở main).
 */
const blobCache = new Map<string, Promise<string>>();
function loadUrl(id: string): Promise<string> {
  let p = blobCache.get(id);
  if (!p) {
    const api = window.studio.received;
    p = api ? api.read(id).then(r => URL.createObjectURL(new Blob([r.data as BlobPart], { type: r.mime }))) : Promise.reject(new Error(t('Không đọc được tệp.')));
    p.catch(() => blobCache.delete(id));
    blobCache.set(id, p);
  }
  return p;
}

function useBlobUrl(id: string, enabled = true) {
  const [state, setState] = useState<{ url: string; error: string }>({ url: '', error: '' });
  useEffect(() => {
    let live = true;
    setState({ url: '', error: '' });
    if (!enabled) return () => { live = false; };
    loadUrl(id).then(url => live && setState({ url, error: '' }), err => live && setState({ url: '', error: String((err && err.message) || err) }));
    return () => { live = false; };
  }, [id, enabled]);
  return state;
}

// Trạng thái lưu trữ theo id (tạm / đã lưu / đã tự xoá), dùng chung giữa lưới, trình xem và nút Lưu.
const infoCache = new Map<string, Promise<ReceivedInfo | null>>();
const infoListeners = new Set<() => void>();
function loadInfo(id: string): Promise<ReceivedInfo | null> {
  let p = infoCache.get(id);
  if (!p) {
    const api = window.studio.received;
    // Bản cũ không có info(): coi như tệp còn và không biết hạn.
    p = api?.info ? api.info(id).catch(() => null) : Promise.resolve({ id, name: '', mime: '', kind: 'file', size: 0, kept: true, expiresAt: null });
    infoCache.set(id, p);
  }
  return p;
}
function refreshInfo(id: string) {
  infoCache.delete(id);
  infoListeners.forEach(fn => fn());
}
/** undefined = đang hỏi; null = đã tự xoá/không còn. */
function useInfo(id: string): ReceivedInfo | null | undefined {
  const [info, setInfo] = useState<ReceivedInfo | null | undefined>(undefined);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick(n => n + 1);
    infoListeners.add(fn);
    return () => { infoListeners.delete(fn); };
  }, []);
  useEffect(() => {
    let live = true;
    loadInfo(id).then(v => { if (live) setInfo(v); });
    return () => { live = false; };
  }, [id, tick]);
  // Tệp tạm vừa quá hạn trong lúc đang mở: hỏi lại để hiện "đã tự xoá".
  useEffect(() => {
    if (!info || info.kept || !info.expiresAt) return;
    const wait = Math.min(Math.max(info.expiresAt - Date.now() + 1000, 1000), 2 ** 31 - 1);
    const timer = window.setTimeout(() => refreshInfo(id), wait);
    return () => window.clearTimeout(timer);
  }, [id, info]);
  return info;
}

/** "23 giờ" / "40 phút" còn lại tới lúc tự xoá. */
export function formatRemaining(ms: number): string {
  if (ms >= 60 * 60 * 1000) return t('{n} giờ', { n: Math.ceil(ms / (60 * 60 * 1000)) });
  return t('{n} phút', { n: Math.max(1, Math.ceil(ms / 60000)) });
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function FileActions({ file, onNotice, compact = false }: { file: ReceivedFile; onNotice?: (m: string) => void; compact?: boolean }) {
  const api = window.studio.received;
  const info = useInfo(file.id);
  const run = (fn: () => Promise<unknown>, ok?: (v: unknown) => string) => {
    fn().then(v => { const m = ok ? ok(v) : ''; if (m) onNotice?.(m); }).catch(err => onNotice?.(String((err && err.message) || err)));
  };
  if (!api || info === null) return null;
  const kept = !!info?.kept;
  const save = () => run(() => api.save(file.id), v => {
    if (!v) return '';
    refreshInfo(file.id);
    return t('Đã lưu: {path}. Amee giữ lại tệp này, không tự xoá.', { path: String(v) });
  });
  return (
    <div className={`rf-actions ${compact ? 'compact' : ''}`}>
      <button type="button" className={kept ? 'kept' : ''} onClick={save}
        title={kept ? t('Đã lưu · bấm để lưu thêm một bản') : t('Lưu thành… (giữ lại, không tự xoá sau 24 giờ)')}>
        {kept ? <Check size={13} /> : <Download size={13} />}{!compact && <span>{kept ? t('Đã lưu') : t('Lưu')}</span>}
      </button>
      <button type="button" onClick={() => run(() => api.open(file.id))} title={t('Mở bằng ứng dụng mặc định')}><ExternalLink size={13} />{!compact && <span>{t('Mở')}</span>}</button>
      <button type="button" onClick={() => run(() => api.reveal(file.id))} title={t('Hiện trong thư mục')}><FolderOpen size={13} />{!compact && <span>{t('Thư mục')}</span>}</button>
    </div>
  );
}

const EXPIRED = () => t('Đã tự xoá (quá 24 giờ, chưa lưu)');

function Thumb({ file, onOpen }: { file: ReceivedFile; onOpen: () => void }) {
  const info = useInfo(file.id);
  const { url, error } = useBlobUrl(file.id, info !== null);
  const gone = info === null;
  return (
    <button type="button" className={`rf-thumb ${gone ? 'gone' : ''}`} onClick={onOpen} disabled={!url || gone}
      title={gone ? `${file.name} · ${EXPIRED()}` : `${file.name} · ${formatBytes(file.size)} — ${t('bấm để xem lớn')}`}>
      {url && !gone ? <img src={url} alt={file.name} draggable={false} /> : <span className="rf-ph">{gone ? EXPIRED() : error ? t('Không đọc được ảnh') : t('Đang tải…')}</span>}
      {url && !gone && <span className="rf-zoom" aria-hidden="true"><Maximize2 size={13} /></span>}
      {info?.kept && <span className="rf-kept" title={t('Đã lưu · không tự xoá')}><Check size={11} />{t('Đã lưu')}</span>}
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
    <div className="rf-lightbox" role="dialog" aria-modal="true" aria-label={`${t('Xem ảnh')} ${file.name}`} onClick={onClose}>
      <div className="rf-lb-bar" onClick={e => e.stopPropagation()}>
        <span className="rf-lb-name" title={file.name}>{file.name}</span>
        <span className="rf-lb-meta">{formatBytes(file.size)}{files.length > 1 ? ` · ${index + 1}/${files.length}` : ''}</span>
        <FileActions file={file} onNotice={onNotice} />
        <button type="button" className="rf-lb-close" onClick={onClose} aria-label={t('Đóng (Esc)')}><X size={16} /></button>
      </div>
      <div className={`rf-lb-stage ${actual ? 'actual' : ''}`}>
        {url && <img src={url} alt={file.name} onClick={e => { e.stopPropagation(); setActual(a => !a); }} title={actual ? t('Bấm để vừa khung') : t('Bấm để xem kích thước thật')} />}
      </div>
      {files.length > 1 && (
        <>
          <button type="button" className="rf-lb-nav prev" onClick={e => { e.stopPropagation(); go(-1); }} aria-label={t('Ảnh trước')}><ChevronLeft size={22} /></button>
          <button type="button" className="rf-lb-nav next" onClick={e => { e.stopPropagation(); go(1); }} aria-label={t('Ảnh sau')}><ChevronRight size={22} /></button>
        </>
      )}
    </div>
  );
}

function MediaPlayer({ file, onNotice }: { file: ReceivedFile; onNotice?: (m: string) => void }) {
  const info = useInfo(file.id);
  const gone = info === null;
  const { url, error } = useBlobUrl(file.id, !gone);
  const placeholder = gone ? EXPIRED() : error ? (file.kind === 'video' ? t('Không đọc được video') : t('Không đọc được âm thanh')) : (file.kind === 'video' ? t('Đang tải video…') : t('Đang tải…'));
  return (
    <figure className={`rf-media ${file.kind}`}>
      {file.kind === 'video'
        ? (url && !gone ? <video src={url} controls preload="metadata" playsInline /> : <div className="rf-ph rf-ph-video">{placeholder}</div>)
        : (url && !gone ? <audio src={url} controls preload="metadata" /> : <div className="rf-ph">{placeholder}</div>)}
      <figcaption>
        {file.kind === 'audio' && <FileAudio size={13} />}
        <span className="rf-name" title={file.name}>{file.name}</span>
        <span className="rf-size">{formatBytes(file.size)}</span>
        <FileActions file={file} onNotice={onNotice} compact />
      </figcaption>
    </figure>
  );
}

function DocChip({ file, onNotice }: { file: ReceivedFile; onNotice?: (m: string) => void }) {
  const gone = useInfo(file.id) === null;
  return (
    <div className={`rf-doc ${gone ? 'gone' : ''}`}>
      <FileText size={16} className="rf-doc-ico" />
      <span className="rf-doc-text"><b title={file.name}>{file.name}</b><small>{gone ? EXPIRED() : formatBytes(file.size)}</small></span>
      <FileActions file={file} onNotice={onNotice} compact />
    </div>
  );
}

/** Dòng nhắc chung: tệp tạm sẽ tự xoá, bấm Lưu để giữ. Ẩn khi mọi tệp đã lưu/đã xoá. */
function TempNote({ files }: { files: ReceivedFile[] }) {
  const [infos, setInfos] = useState<(ReceivedInfo | null)[]>([]);
  const [tick, setTick] = useState(0);
  const key = files.map(f => f.id).join(',');
  useEffect(() => {
    const fn = () => setTick(n => n + 1);
    infoListeners.add(fn);
    return () => { infoListeners.delete(fn); };
  }, []);
  useEffect(() => {
    let live = true;
    Promise.all(files.map(f => loadInfo(f.id))).then(v => { if (live) setInfos(v); });
    return () => { live = false; };
  }, [key, tick]);   // key thay cho mảng files (mảng mới mỗi lần dựng lại)
  const temp = infos.filter((i): i is ReceivedInfo => !!i && !i.kept && !!i.expiresAt);
  if (!temp.length) return null;
  const soonest = Math.min(...temp.map(i => i.expiresAt as number));
  return (
    <p className="rf-temp"><Clock size={12} /> {t('Tệp tạm, tự xoá sau {left}. Bấm Lưu để giữ lại.', { left: formatRemaining(soonest - Date.now()) })}</p>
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
          {docs.map(f => <DocChip key={f.id} file={f} onNotice={onNotice} />)}
        </div>
      )}
      {list.length > 0 && <TempNote files={list} />}
      {fileErrors > 0 && (
        <p className="rf-warn"><TriangleAlert size={13} /> {t('Không chuyển về được {n} tệp. Mở tab Gemini để tải thủ công.', { n: fileErrors })}</p>
      )}
      {view >= 0 && images[view] && <Lightbox files={images} index={view} onIndex={setView} onClose={() => setView(-1)} onNotice={onNotice} />}
    </div>
  );
}
