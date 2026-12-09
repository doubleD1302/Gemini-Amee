import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Plus, Paperclip, HardDrive, Ellipsis, ChevronRight, Search, Image as ImageIcon, Clapperboard, Music,
  PanelsTopLeft, Telescope, GraduationCap, UserRound, Images, NotebookPen, CodeXml, X
} from 'lucide-react';
import type { GeminiTool, UploadSource } from '../types';
import './GeminiTools.css';
import { t } from '../i18n';

/**
 * Menu "+" giống Gemini Web (chế độ Chat): tải tệp lên, nguồn tải lên trong tab Gemini (Drive/Photos/…),
 * và công cụ Gemini bật hộ trước khi gửi (Tạo hình ảnh/video/nhạc, Canvas, Deep Research…).
 * Công cụ = lựa chọn của Amee; extension bật đúng công cụ đó trên Gemini Web trước khi gửi (khác ⇒ báo lỗi, không gửi thiếu).
 */
export const GEMINI_TOOLS: Record<GeminiTool, { label: string; chip: string; desc: string; icon: ReactNode; more?: boolean }> = {
  search: { label: 'Tìm kiếm trên Google', chip: 'Tìm kiếm', desc: 'Trả lời kèm kết quả tìm kiếm', icon: <Search size={15} /> },
  image: { label: 'Tạo hình ảnh', chip: 'Hình ảnh', desc: 'Trực quan hoá và chỉnh sửa', icon: <ImageIcon size={15} /> },
  video: { label: 'Tạo video', chip: 'Video', desc: 'Hiện thực hoá ý tưởng', icon: <Clapperboard size={15} /> },
  music: { label: 'Tạo nhạc', chip: 'Nhạc', desc: 'Tạo bản âm thanh', icon: <Music size={15} />, more: true },
  canvas: { label: 'Canvas', chip: 'Canvas', desc: 'Lập trình, viết hoặc tạo trang trình bày', icon: <PanelsTopLeft size={15} />, more: true },
  deep_research: { label: 'Deep Research', chip: 'Deep Research', desc: 'Nhận báo cáo chi tiết', icon: <Telescope size={15} />, more: true },
  guided: { label: 'Học có hướng dẫn', chip: 'Học có hướng dẫn', desc: 'Học tập và khám phá những điều mới', icon: <GraduationCap size={15} />, more: true }
};
/** Công cụ tạo media: chỉ gửi đúng câu mô tả (không kèm mã nguồn dự án). */
export const MEDIA_TOOLS: ReadonlySet<GeminiTool> = new Set<GeminiTool>(['image', 'video', 'music']);

const UPLOAD_MORE: { id: UploadSource; label: string; icon: ReactNode }[] = [
  { id: 'photos', label: 'Google Photos', icon: <Images size={15} /> },
  { id: 'notebook', label: 'Sổ ghi chú', icon: <NotebookPen size={15} /> },
  { id: 'code', label: 'Nhập mã', icon: <CodeXml size={15} /> }
];

type Sub = '' | 'uploads' | 'tools';

export function GeminiToolsMenu({ tool, onTool, personal, onPersonal, onPickFiles, onUploadSource, connected, disabled }: {
  tool: GeminiTool | '';
  onTool: (t: GeminiTool | '') => void;
  personal: boolean | undefined;
  onPersonal: (v: boolean) => void;
  onPickFiles: (files: File[]) => void;
  onUploadSource: (s: UploadSource) => void;
  connected: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<Sub>('');
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) { setOpen(false); setSub(''); } };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setSub(''); } };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const close = () => { setOpen(false); setSub(''); };
  const pickTool = (t: GeminiTool) => { onTool(tool === t ? '' : t); close(); };
  const needsWeb = !connected;
  const webTitle = needsWeb ? t('Cần extension đã kết nối với tab Gemini Web') : undefined;

  const toolRow = (id: GeminiTool) => {
    const d = GEMINI_TOOLS[id];
    return (
      <button key={id} type="button" role="menuitemcheckbox" aria-checked={tool === id} className={`gt-item ${tool === id ? 'on' : ''}`}
        disabled={needsWeb} title={webTitle} onClick={() => pickTool(id)} onMouseEnter={() => !d.more && setSub('')}>
        <span className="gt-ico">{d.icon}</span>
        <span className="gt-text"><b>{t(d.label)}</b><small>{t(d.desc)}</small></span>
        {tool === id && <span className="gt-check" aria-hidden="true">✓</span>}
      </button>
    );
  };

  return (
    <div className="gt-wrap" ref={wrap}>
      <button type="button" className={`gt-plus ${open ? 'open' : ''} ${tool ? 'has-tool' : ''}`} disabled={disabled}
        aria-haspopup="menu" aria-expanded={open} aria-label={t('Tải tệp lên và công cụ Gemini')} title={t('Tải tệp lên và công cụ Gemini')}
        onClick={() => { setOpen(v => !v); setSub(''); }}>
        <Plus size={16} />
      </button>
      <input ref={input} type="file" multiple hidden onChange={e => { const list = Array.from(e.target.files || []); e.target.value = ''; if (list.length) onPickFiles(list); }} />
      {open && (
        <div className="gt-menu" role="menu" aria-label={t('Tải tệp lên và công cụ')}>
          <button type="button" role="menuitem" className="gt-item" onMouseEnter={() => setSub('')} onClick={() => { close(); input.current?.click(); }}>
            <span className="gt-ico"><Paperclip size={15} /></span><span className="gt-text"><b>{t('Tải tệp lên')}</b><small>{t('Ảnh, tài liệu, tệp mã nguồn')}</small></span>
          </button>
          <button type="button" role="menuitem" className="gt-item" disabled={needsWeb} title={webTitle} onMouseEnter={() => setSub('')} onClick={() => { close(); onUploadSource('drive'); }}>
            <span className="gt-ico"><HardDrive size={15} /></span><span className="gt-text"><b>{t('Thêm từ Drive')}</b><small>{t('Chọn tệp trong tab Gemini')}</small></span>
          </button>
          <div className={`gt-item gt-parent ${sub === 'uploads' ? 'on' : ''}`} role="menuitem" aria-haspopup="menu" aria-expanded={sub === 'uploads'} tabIndex={0}
            onMouseEnter={() => setSub('uploads')} onClick={() => setSub(s => (s === 'uploads' ? '' : 'uploads'))} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'ArrowRight') setSub('uploads'); }}>
            <span className="gt-ico"><Ellipsis size={15} /></span><span className="gt-text"><b>{t('Lựa chọn tải lên khác')}</b></span><ChevronRight size={14} className="gt-chev" />
            {sub === 'uploads' && (
              <div className="gt-menu gt-submenu" role="menu" onClick={e => e.stopPropagation()}>
                {UPLOAD_MORE.map(u => (
                  <button key={u.id} type="button" role="menuitem" className="gt-item" disabled={needsWeb} title={webTitle} onClick={() => { close(); onUploadSource(u.id); }}>
                    <span className="gt-ico">{u.icon}</span><span className="gt-text"><b>{t(u.label)}</b></span>
                  </button>
                ))}
                <p className="gt-note">{t('Mở bộ chọn trong tab Gemini; tệp sẽ đi kèm câu hỏi kế tiếp.')}</p>
              </div>
            )}
          </div>
          <div className="gt-sep" role="separator" />
          {(['search', 'image', 'video'] as GeminiTool[]).map(toolRow)}
          <div className={`gt-item gt-parent ${sub === 'tools' ? 'on' : ''}`} role="menuitem" aria-haspopup="menu" aria-expanded={sub === 'tools'} tabIndex={0}
            onMouseEnter={() => setSub('tools')} onClick={() => setSub(s => (s === 'tools' ? '' : 'tools'))} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'ArrowRight') setSub('tools'); }}>
            <span className="gt-ico"><Ellipsis size={15} /></span><span className="gt-text"><b>{t('Các công cụ khác')}</b></span><ChevronRight size={14} className="gt-chev" />
            {sub === 'tools' && (
              <div className="gt-menu gt-submenu up" role="menu" onClick={e => e.stopPropagation()}>
                {(['music', 'canvas', 'deep_research', 'guided'] as GeminiTool[]).map(toolRow)}
                <label className="gt-item gt-toggle" title={t('Bật/tắt Trí thông minh cá nhân trên Gemini Web (Labs) trước khi gửi')}>
                  <span className="gt-ico"><UserRound size={15} /></span>
                  <span className="gt-text"><b>{t('Trí thông minh cá nhân')}</b><small>{personal === undefined ? t('Labs · đang theo Gemini Web') : 'Labs'}</small></span>
                  <input type="checkbox" role="switch" checked={personal === true} disabled={needsWeb} onChange={e => onPersonal(e.target.checked)} />
                  <span className="gt-switch" aria-hidden="true" />
                </label>
              </div>
            )}
          </div>
          {needsWeb && <p className="gt-note">{t('Công cụ Gemini cần extension đã kết nối với tab Gemini Web.')}</p>}
        </div>
      )}
    </div>
  );
}

/** Nút công cụ đang chọn, hiện trong khung nhập (giống "Bỏ chọn Hình ảnh" của Gemini). */
export function GeminiToolChip({ tool, onClear }: { tool: GeminiTool; onClear: () => void }) {
  const d = GEMINI_TOOLS[tool];
  const label = t('Bỏ chọn {tool}', { tool: t(d.chip) });
  return (
    <button type="button" className="gt-chip" onClick={onClear} aria-label={label} title={MEDIA_TOOLS.has(tool) ? t('{tool}: chỉ gửi đúng câu mô tả, không kèm mã nguồn dự án. Bấm để bỏ chọn.', { tool: t(d.label) }) : label}>
      <span className="gt-chip-ico">{d.icon}</span>
      <span>{t(d.chip)}</span>
      <X size={12} className="gt-chip-x" />
    </button>
  );
}
