import { useRef } from 'react';
import { FileText, Paperclip, X } from 'lucide-react';
import { ATTACH_ACCEPT, ATTACH_MAX_FILES, formatSize, type ComposerFile } from '../utils/attachments';
import './ComposerAttachments.css';
import { t } from '../i18n';

/** Nút kẹp giấy mở hộp chọn tệp. */
export function AttachButton({ disabled, count, onPick, title }: { disabled?: boolean; count: number; onPick: (files: File[]) => void; title?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const full = count >= ATTACH_MAX_FILES;
  return (
    <>
      <button
        type="button"
        className="att-btn"
        disabled={disabled || full}
        onClick={() => input.current?.click()}
        title={full ? t('Đã đủ {count} tệp', { count: ATTACH_MAX_FILES }) : (title || t('Đính kèm ảnh hoặc tệp văn bản (hoặc dán Ctrl+V / kéo thả vào khung nhập)'))}
        aria-label={t('Đính kèm tệp')}
      >
        <Paperclip size={15} />
      </button>
      <input
        ref={input} type="file" hidden multiple accept={ATTACH_ACCEPT}
        onChange={e => { const f = Array.from(e.target.files || []); e.target.value = ''; if (f.length) onPick(f); }}
      />
    </>
  );
}

/** Hàng tệp chờ gửi: ảnh có ảnh thu nhỏ, tệp văn bản có biểu tượng. */
export function AttachmentStrip({ files, onRemove, note }: { files: ComposerFile[]; onRemove: (id: string) => void; note?: string }) {
  if (!files.length) return null;
  return (
    <div className="att-strip">
      {files.map(f => (
        <div key={f.id} className={`att-item ${f.kind}`} title={`${f.name} · ${formatSize(f.size)}`}>
          {f.kind === 'image' && f.previewUrl
            ? <img className="att-thumb" src={f.previewUrl} alt="" />
            : <span className="att-icon"><FileText size={16} /></span>}
          <span className="att-text">
            <span className="att-name">{f.name}</span>
            <span className="att-meta">{f.kind === 'image' ? t('Ảnh') : t('Văn bản')} · {formatSize(f.size)}</span>
          </span>
          <button type="button" className="att-remove" onClick={() => onRemove(f.id)} aria-label={t('Bỏ {name}', { name: f.name })}><X size={12} /></button>
        </div>
      ))}
      {note && <span className="att-note">{note}</span>}
    </div>
  );
}

/** Lớp phủ khi kéo tệp vào khung nhập. */
export function DropOverlay({ show }: { show: boolean }) {
  if (!show) return null;
  return <div className="att-drop" aria-hidden="true"><Paperclip size={16} /> {t('Thả để đính kèm (ảnh PNG/JPEG/GIF/WEBP hoặc tệp văn bản)')}</div>;
}
