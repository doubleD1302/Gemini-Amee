import { useState } from 'react';
import { Brain, ChevronRight, Eye, FileDiff, FileInput, FilePen, FilePlus, FileX, FolderSearch, Globe, Plug, SquareTerminal } from 'lucide-react';
import type { CliChange } from '../types';
import { changeKind, changeTotals, type ChangeKind, type ToolKind } from '../utils/cliTranscript';
import { t } from '../i18n';
import './CliChanges.css';

const CHANGE: Record<ChangeKind, { icon: typeof FilePen; label: string }> = {
  add: { icon: FilePlus, label: 'Tạo' },
  update: { icon: FilePen, label: 'Sửa' },
  delete: { icon: FileX, label: 'Xoá' },
  rename: { icon: FileInput, label: 'Đổi tên' }
};
const TOOL: Record<ToolKind, { icon: typeof FilePen; label: string }> = {
  command: { icon: SquareTerminal, label: 'Chạy lệnh' },
  delete: { icon: FileX, label: 'Lệnh xoá' },
  read: { icon: Eye, label: 'Đọc' },
  search: { icon: FolderSearch, label: 'Tìm trong dự án' },
  web: { icon: Globe, label: 'Tìm web' },
  mcp: { icon: Plug, label: 'Công cụ' },
  think: { icon: Brain, label: 'Suy nghĩ' }
};

/** Biểu tượng của một bước chạy lệnh / đọc / tìm / suy nghĩ. */
export function ToolIcon({ kind }: { kind: ToolKind }) {
  const { icon: Icon, label } = TOOL[kind];
  return <span className={`cli-ti ${kind}`} role="img" aria-label={t(label)} title={t(label)}><Icon size={13} /></span>;
}

/** "+12 −3"; không rõ số dòng (ảnh, file quá lớn, file bị lọc) hoặc chỉ đổi tên ⇒ không hiện gì. */
export function LineCount({ added, removed }: { added?: number; removed?: number }) {
  if (added === undefined || removed === undefined || (!added && !removed)) return null;
  return (
    <span className="cli-lines" title={t('Thêm {added} dòng, bớt {removed} dòng', { added, removed })}>
      <span className={added ? 'plus' : 'zero'}>+{added}</span> <span className={removed ? 'minus' : 'zero'}>−{removed}</span>
    </span>
  );
}

export function ChangeRow({ change, status }: { change: CliChange; status?: string }) {
  const kind = changeKind(change.kind), { icon: Icon, label } = CHANGE[kind];
  const slash = change.path.lastIndexOf('/') + 1;
  return (
    <div className={`cli-change ${kind} ${status === 'failed' ? 'failed' : ''}`}>
      <span className="cli-change-kind"><Icon size={13} aria-hidden="true" /> {t(label)}</span>
      <code title={change.path}>
        {change.from && <><span className="cli-change-from">{change.from}</span> → </>}
        <span className="cli-change-dir">{change.path.slice(0, slash)}</span>{change.path.slice(slash)}
      </code>
      {change.viaShell && <span className="cli-change-via" title={t('CLI không báo file này là do công cụ sửa file: có thể do lệnh đã chạy, hoặc do chương trình khác sửa cùng lúc')}>{t('qua lệnh')}</span>}
      {status === 'failed' ? <span className="cli-change-fail">{t('lỗi')}</span> : <LineCount added={change.added} removed={change.removed} />}
    </div>
  );
}

const SHOWN = 8;
/** Tổng kết cuối lượt: file nào đã tạo/sửa/xoá so với lúc lượt bắt đầu, kèm tổng số dòng. */
export function ChangeSummary({ changes, total }: { changes: CliChange[]; total?: number }) {
  const [open, setOpen] = useState(true), [all, setAll] = useState(false);
  if (!changes.length) return null;
  const sum = changeTotals(changes), count = Math.max(total || 0, changes.length);
  const shown = all ? changes : changes.slice(0, SHOWN);
  return (
    <div className="cli-item cli-summary">
      <button type="button" className="cli-summary-head" onClick={() => setOpen(v => !v)} aria-expanded={open}>
        <ChevronRight size={12} className={open ? 'rot' : ''} />
        <FileDiff size={14} />
        <strong>{t('Thay đổi trong lượt này')}</strong>
        <span className="cli-summary-count">{t('{n} file', { n: count })}</span>
        <LineCount added={sum.added} removed={sum.removed} />
      </button>
      {open && (
        <div className="cli-summary-body">
          {shown.map(c => <ChangeRow key={c.path} change={c} />)}
          {changes.length > SHOWN && <button type="button" className="cli-summary-more" onClick={() => setAll(v => !v)}>{all ? t('Thu gọn') : t('Xem thêm {n} file', { n: changes.length - SHOWN })}</button>}
          {all && count > changes.length && <div className="cli-summary-rest">{t('và {n} file khác', { n: count - changes.length })}</div>}
        </div>
      )}
    </div>
  );
}
