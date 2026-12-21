import { useConfirm } from './ConfirmDialog';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Bell, ChevronRight, Bot, CheckCheck, Download, ExternalLink, Info, MessageSquare, RotateCw, TerminalSquare, Trash2, X } from 'lucide-react';
import type { InboxItem, InboxSnapshot, UpdateState } from '../types';
import { getUiLanguage, t } from '../i18n';
import { MarkdownRenderer } from './MarkdownRenderer';
import flight from '../../build/notices/flight.png';
import './UpdateInbox.css';

/** Trạng thái tự cập nhật từ main (null khi chạy không có Electron/bản giả không hỗ trợ). */
export function useUpdates(): UpdateState | null {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    const api = window.studio.updates;
    if (!api) return;
    let alive = true;
    void api.get().then(s => { if (alive) setState(s); }).catch(() => {});
    const off = api.onChange(s => setState(s));
    return () => { alive = false; off(); };
  }, []);
  return state;
}

export function useInbox(): InboxSnapshot {
  const [snap, setSnap] = useState<InboxSnapshot>({ items: [], unread: 0 });
  useEffect(() => {
    const api = window.studio.inbox;
    if (!api) return;
    let alive = true;
    void api.get().then(s => { if (alive) setSnap(s); }).catch(() => {});
    const off = api.onChange(s => setSnap(s));
    return () => { alive = false; off(); };
  }, []);
  return snap;
}

function relativeTime(at: number, now = Date.now()): string {
  const diff = Math.round((at - now) / 1000);
  const fmt = new Intl.RelativeTimeFormat(getUiLanguage(), { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return fmt.format(Math.round(diff), 'second');
  if (abs < 3600) return fmt.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return fmt.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return fmt.format(Math.round(diff / 86400), 'day');
  return new Date(at).toLocaleDateString(getUiLanguage());
}

/**
 * Nút trên thanh trên cùng: "Khởi động lại để cập nhật" khi bản mới đã tải + xác minh xong;
 * đang tải ⇒ tiến độ; có bản mới nhưng bản đang chạy không tự cài được ⇒ mở trang phát hành.
 */
export function UpdateButton({ state, onInstall }: { state: UpdateState | null; onInstall: () => void }) {
  if (!state) return null;
  if (state.status === 'ready' && state.canInstall) {
    return (
      <button type="button" className="update-restart" onClick={onInstall} title={t('Bản {version} đã tải xong. Bấm để khởi động lại và cập nhật.', { version: state.latest })}>
        <RotateCw size={13} /> <span>{t('Khởi động lại để cập nhật')}</span>
      </button>
    );
  }
  if (state.status === 'downloading') {
    return (
      <span className="update-progress" title={t('Đang tải bản {version} ở chế độ nền', { version: state.latest })}>
        <Download size={13} /> {t('Đang tải bản {version}', { version: state.latest })} · {Math.round(state.progress * 100)}%
      </span>
    );
  }
  if (state.status === 'available' && state.latest) {
    return (
      <button type="button" className="update-available" onClick={() => void window.studio.settings.openRelease(state.url)} title={t('Bản đang chạy không tự cập nhật được. Mở trang phát hành để tải bộ cài.')}>
        <Download size={13} /> <span>{t('Có bản mới {version}', { version: state.latest })}</span>
      </button>
    );
  }
  return null;
}

const KIND_ICON: Record<InboxItem['kind'], ReactNode> = {
  update: <Download size={14} />,
  agent: <Bot size={14} />,
  cli: <TerminalSquare size={14} />,
  chat: <MessageSquare size={14} />,
  info: <Info size={14} />
};

function ReleaseDetails({ item, canInstall, onInstall }: { item: InboxItem; canInstall: boolean; onInstall: () => void }) {
  const { release } = item;
  const notes = release?.notes?.trim() || '';
  const heading = '## Amee ' + item.version + '\n';
  const changes = notes.startsWith(heading) ? notes.slice(heading.length).trimStart() : notes;
  const format = new Intl.DateTimeFormat(getUiLanguage(), { dateStyle: 'medium', timeStyle: 'short' });
  return <div className="notif-detail" tabIndex={0}>
    <div className="notif-version"><img src={flight} alt="" /><h3>{t('Phiên bản {version}', { version: item.version })}</h3></div>
    <div className="notif-detail-actions">
      {canInstall && <button type="button" className="update-restart" onClick={onInstall}><RotateCw size={13} />{t('Khởi động lại để cập nhật')}</button>}
      {release?.url && <button type="button" className="notif-action" onClick={() => void window.studio.settings.openRelease(release.url)}>{t('Mở trang phát hành')} <ExternalLink size={12} /></button>}
    </div>
    <dl className="notif-dates">
      {release?.publishedAt && <><dt>{t('Phát hành')}</dt><dd><time dateTime={release.publishedAt}>{format.format(new Date(release.publishedAt))}</time></dd></>}
      <dt>{t('Nhận thông báo')}</dt><dd><time dateTime={new Date(item.at).toISOString()}>{format.format(item.at)}</time></dd>
    </dl>
    {!changes.startsWith('### ') && <h4>{t('Nội dung cập nhật')}</h4>}
    {changes ? <MarkdownRenderer content={changes} allowApply={false} /> : <p>{t('Chưa có ghi chú phát hành cho phiên bản này.')}</p>}
  </div>;
}

/** Chuông thông báo: số chưa đọc + bảng xem lại các thông báo cũ (lưu bền ở main). */
export function NotificationBell({ snap, update, onInstall }: { snap: InboxSnapshot; update: UpdateState | null; onInstall: () => void }) {
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const api = window.studio.inbox;
  const [selectedId, setSelectedId] = useState('');
  const selected = snap.items.find(item => item.id === selectedId);
  const back = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const fromDesktop = useRef(false);
  useEffect(() => api?.onOpenUpdate?.(key => {
    const item = snap.items.find(i => i.kind === 'update' && i.key === key);
    trigger.current = null;
    fromDesktop.current = !!item;
    setSelectedId(item?.id || '');
    setOpen(true);
    if (item && !item.read) void api.markRead(item.id);
  }), [api, snap.items]);
  useLayoutEffect(() => {
    if (selectedId) back.current?.focus();
    else if (open) trigger.current?.focus({ preventScroll: true });
  }, [selectedId, open]);

  // Mở bảng = đã xem: đánh dấu đã đọc lúc ĐÓNG (để lần mở này vẫn thấy mục nào là mới).
  const unreadRef = useRef(0);
  unreadRef.current = snap.unread;
  const close = () => {
    setOpen(false);
    setSelectedId('');
    trigger.current = null;
    if (unreadRef.current && !fromDesktop.current) void api?.markRead();
    fromDesktop.current = false;
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (document.querySelector('dialog:modal')) return;
      if (ref.current && !ref.current.contains(e.target as Node)) closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('dialog:modal')) return;
      e.stopPropagation();
      if (selectedId) { fromDesktop.current = false; setSelectedId(''); }
      else {
        closeRef.current();
        ref.current?.querySelector<HTMLButtonElement>('.notif-bell')?.focus();
      }
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown, true); document.removeEventListener('keydown', onKey, true); };
  }, [open, selectedId]);

  const toggle = () => { if (open) close(); else setOpen(true); };

  if (!api) return null;
  return (
    <div className="notif" ref={ref}>
      <button type="button" className={`notif-bell ${open ? 'on' : ''}`} onClick={toggle} aria-haspopup="dialog" aria-expanded={open}
        aria-label={snap.unread ? t('Thông báo ({count} chưa đọc)', { count: snap.unread }) : t('Thông báo')} title={t('Thông báo')}>
        <Bell size={15} />
        {snap.unread > 0 && <span className="notif-badge">{snap.unread > 99 ? '99+' : snap.unread}</span>}
      </button>
      {open && (
        <div className="notif-panel" role="dialog" aria-label={t('Thông báo')}>
          <div className="notif-head">
            {selected ? <button type="button" ref={back} className="notif-back" onClick={() => { fromDesktop.current = false; setSelectedId(''); }} aria-label={t('Quay lại danh sách thông báo')}><ArrowLeft size={16} />{t('Chi tiết cập nhật')}</button> : <strong>{t('Thông báo')}</strong>}
            {!selected && <div className="notif-head-actions">
              <button type="button" disabled={!snap.unread} onClick={() => void api.markRead()} title={t('Đánh dấu tất cả là đã đọc')}><CheckCheck size={14} /></button>
              <button type="button" disabled={!snap.items.length} onClick={async () => { if (await confirm('Xoá tất cả thông báo', t('Xoá toàn bộ thông báo?'), true)) void api.clear(); }} title={t('Xoá tất cả thông báo')}><Trash2 size={14} /></button>
            </div>}
          </div>
          {selected && <ReleaseDetails key={selected.id} item={selected} canInstall={selected.action === 'install' && update?.status === 'ready' && update.canInstall && selected.version === update.latest} onInstall={onInstall} />}
          {!selected && update && (update.status === 'ready' || update.status === 'downloading') && (
            <div className="notif-update">
              <div>
                <strong>{update.status === 'ready' ? t('Bản {version} đã sẵn sàng', { version: update.latest }) : t('Đang tải bản {version}', { version: update.latest })}</strong>
                <span>{update.status === 'ready' ? t('Đang dùng {version}', { version: update.current }) : `${Math.round(update.progress * 100)}%`}</span>
              </div>
              {update.status === 'ready' && update.canInstall && <button type="button" className="update-restart" onClick={onInstall}><RotateCw size={13} /> {t('Khởi động lại để cập nhật')}</button>}
            </div>
          )}
          <div className="notif-list" hidden={!!selected} tabIndex={0} aria-label={t('Thông báo')}>
            {snap.items.length === 0 && <p className="notif-empty">{t('Chưa có thông báo nào.')}</p>}
            {snap.items.map(item => (
              <div key={item.id} className={`notif-item ${item.read ? '' : 'unread'}`}>
                <span className={`notif-ico ${item.kind}`}>{KIND_ICON[item.kind]}</span>
                <div className="notif-text">
                  {item.kind === 'update' && item.version
                    ? <button type="button" className="notif-title notif-open" onClick={event => {
                        trigger.current = event.currentTarget;
                        setSelectedId(item.id);
                        if (!item.read) void api.markRead(item.id);
                      }}>{item.title}<ChevronRight size={13} aria-hidden="true" /></button>
                    : <div className="notif-title">{item.title}</div>}
                  {item.body && <div className="notif-body">{item.body}</div>}
                  <div className="notif-meta">
                    <time dateTime={new Date(item.at).toISOString()} title={new Date(item.at).toLocaleString(getUiLanguage())}>{relativeTime(item.at)}</time>
                  </div>
                </div>
                <button type="button" className="notif-remove" onClick={() => void api.remove(item.id)} aria-label={t('Xoá thông báo')} title={t('Xoá thông báo')}><X size={12} /></button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
