import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Bot, ExternalLink, Folder, FolderOpen, FolderPlus, Folders, LoaderCircle, MessageSquare, MoreHorizontal, Pin, PinOff, Plus, Search, Settings2, TerminalSquare, X } from 'lucide-react';
import type { ChatSession, LocalProject, ProjectAction, ProjectHistoryRow, ProjectLibrary, ProjectsApi, ProjectSearchResult } from '../types';
import { t } from '../i18n';
import { folderName, projectContains, sameProjectFolder } from '../utils/projects';
import './ProjectsPanel.css';

function matchingProjects(projects: LocalProject[], query: string) {
  const needle = query.trim().toLowerCase();
  return projects.filter(project => !needle || [project.name, project.section, ...project.folders].some(item => item.toLowerCase().includes(needle)))
    .sort((left, right) => Number(right.pinned) - Number(left.pinned) || (left.order ?? 100) - (right.order ?? 100)
      || right.lastOpened - left.lastOpened || left.name.localeCompare(right.name));
}

function projectGroups(projects: LocalProject[]) {
  const pinned = projects.filter(project => project.pinned);
  const sections = [...new Set(projects.flatMap(project => !project.pinned && project.section ? [project.section] : []))].sort();
  const ungrouped = projects.filter(project => !project.pinned && !project.section);
  return [
    { id: 'pinned', title: t('Đã ghim'), items: pinned },
    ...sections.map(section => ({ id: 'section:' + section, title: section, items: projects.filter(project => !project.pinned && project.section === section) })),
    { id: 'ungrouped', title: sections.length ? t('Dự án khác') : '', items: ungrouped }
  ].filter(group => group.items.length);
}

interface ListProps {
  library: ProjectLibrary;
  chats: ChatSession[];
  history: ProjectHistoryRow[];
  runningRoots?: string[];
  activeId?: string | null;
  onChat: (id: string) => void;
  onHistory: (project: LocalProject, row: ProjectHistoryRow) => void;
  onNew: (project: LocalProject) => void;
  onAdd: () => void;
  onOpen: (id: string) => void;
  onDetails: (id?: string) => void;
  /** Mở menu "⋯" của một dòng phiên (cuộc trò chuyện hoặc phiên Agent/CLI trong lịch sử dự án). */
  onRowMenu?: (event: MouseEvent<HTMLButtonElement>, target: ProjectRowTarget) => void;
  /** Khoá của dòng đang mở menu ("chat:<id>" / "work:<id>"). */
  menuKey?: string | null;
  /** Ô đổi tên tại chỗ cho cuộc trò chuyện đang được đổi tên (null = không đổi tên dòng này). */
  renameField?: (chatId: string) => ReactNode | null;
}

export type ProjectRowTarget = { kind: 'chat'; id: string; project: LocalProject } | { kind: 'work'; id: string; project: LocalProject; row: ProjectHistoryRow };

export function ProjectSidebar({ library, chats, history, runningRoots = [], activeId, onChat, onHistory, onNew, onAdd, onOpen, onDetails, onRowMenu, menuKey, renameField }: ListProps) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const list = matchingProjects(library.projects, query);
  return (
    <div className="project-sidebar-list">
      <div className="project-bar">
        <button type="button" className="project-button" onClick={onAdd}><FolderPlus size={15} /> {t('Thêm dự án')}</button>
        <button type="button" className="project-icon" onClick={() => onDetails()} aria-label={t('Quản lý dự án')} title={t('Quản lý dự án')}><Settings2 size={15} /></button>
      </div>
      {library.projects.length > 0 && (
        <label className="project-search"><Search size={14} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Tìm dự án…')} aria-label={t('Tìm dự án…')} /></label>
      )}
      {!list.length && <p className="project-muted">{t(query ? 'Không tìm thấy dự án phù hợp.' : 'Thêm thư mục để bắt đầu dự án đầu tiên.')}</p>}
      {projectGroups(list).map(group => (
        <section className="project-list-section" key={group.id} aria-label={group.title || t('Dự án')}>
          {group.title && <h3>{group.title}</h3>}
          {group.items.map(project => {
            const running = runningRoots.some(root => projectContains(project, root));
            const selectedProject = library.active?.projectId === project.id;
            const rows = [
              ...chats.filter(chat => !chat.archived && projectContains(project, chat.workspaceRoot) && chat.messages.length > 0)
                .map(chat => ({ id: chat.id, title: chat.title, kind: '', pinned: !!chat.pinned, updatedAt: chat.updatedAt, open: () => onChat(chat.id),
                  target: { kind: 'chat', id: chat.id, project } as ProjectRowTarget })),
              ...history.filter(row => projectContains(project, row.root)).map(row => ({
                id: row.nativeId, title: row.title, kind: row.kind === 'agent' ? 'Agent' : 'CLI', pinned: false, updatedAt: row.updatedAt, open: () => onHistory(project, row),
                target: { kind: 'work', id: row.id, project, row } as ProjectRowTarget
              }))
            ].sort((a, b) => b.updatedAt - a.updatedAt);
            const visible = expanded[project.id] ? rows : rows.slice(0, 5);
            const active = selectedProject && rows.find(row => row.id === activeId);
            if (active && !visible.includes(active)) visible[visible.length - 1] = active;
            return <div className="project-branch" key={project.id}>
            <div className={'project-sidebar-row' + (selectedProject ? ' active' : '')}>
              <button type="button" className="project-pick" onClick={() => onOpen(project.id)} title={project.folders[0]}>
                {running ? <LoaderCircle size={16} className="spin" aria-label={t('Đang chạy')} /> : selectedProject ? <FolderOpen size={16} /> : <Folder size={16} />}
                <span>{project.name}</span>
              </button>
              <div className="project-row-tools"><button type="button" className="project-icon" onClick={() => onNew(project)} title={t('Cuộc trò chuyện mới')} aria-label={t('Cuộc trò chuyện mới') + ' · ' + project.name}><Plus size={14} /></button>
              <button type="button" className="project-icon" onClick={() => onDetails(project.id)}
                aria-label={t('Quản lý {name}', { name: project.name })} title={t('Quản lý {name}', { name: project.name })}><MoreHorizontal size={15} /></button></div>
            </div>
            <div className="project-session-list">
              {visible.map(row => {
                const key = row.target.kind + ':' + row.target.id;
                const renaming = row.target.kind === 'chat' ? renameField?.(row.id) ?? null : null;
                const menuOpen = menuKey === key;
                return <div key={row.kind + row.id} className={'project-session-row' + (menuOpen ? ' menu-open' : '')}
                  aria-current={selectedProject && row.id === activeId ? 'page' : undefined}>
                  {renaming || <button type="button" className="project-session-link"
                    aria-current={selectedProject && row.id === activeId ? 'page' : undefined}
                    onClick={row.open} title={row.title}>
                    {row.pinned && <Pin size={11} className="project-session-pin" />}
                    <span>{row.title}</span>{row.kind && <small>{row.kind}</small>}
                  </button>}
                  {!renaming && onRowMenu && <button type="button" className={'project-session-menu' + (menuOpen ? ' open' : '')}
                    aria-label={t('Tuỳ chọn cho "{title}"', { title: row.title })} aria-haspopup="menu" aria-expanded={menuOpen}
                    onClick={event => onRowMenu(event, row.target)}><MoreHorizontal size={14} /></button>}
                </div>;
              })}
              {rows.length > 5 && <button type="button" className="project-session-more" aria-expanded={!!expanded[project.id]}
                onClick={() => setExpanded(prev => ({ ...prev, [project.id]: !prev[project.id] }))}>{t(expanded[project.id] ? 'Thu gọn' : 'Hiển thị thêm')}</button>}
            </div>
            </div>;
          })}
        </section>
      ))}
    </div>
  );
}

type Tab = 'chats' | 'folders' | 'actions' | 'settings';
interface ManagerProps {
  open: boolean;
  selectedId?: string;
  library: ProjectLibrary;
  sessions: ChatSession[];
  history: ProjectHistoryRow[];
  runningRoots?: string[];
  onOpenWork: (project: LocalProject, row: ProjectHistoryRow) => Promise<boolean>;
  activeSessionId: string | null;
  api: ProjectsApi;
  onClose: () => void;
  onLibrary: (next: ProjectLibrary) => void;
  onAdd: () => void;
  onOpen: (id: string, root?: string, fresh?: boolean, file?: { path: string; line: number }) => Promise<boolean>;
  onOpenChat: (id: string) => Promise<boolean>;
  onRenameChat: (id: string, title: string) => void;
  onChatFlags: (ids: string[], patch: { pinned?: boolean; archived?: boolean }) => void;
  onMoveChat: (id: string, project: LocalProject) => void;
  onRemove: (id: string) => Promise<boolean>;
  onRun: (id: string, index: number) => Promise<void>;
  onRules: (id: string) => Promise<boolean>;
}

export function ProjectManager(props: ManagerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string | undefined>(props.selectedId);
  const [query, setQuery] = useState('');
  const previousOpen = useRef(false);
  useEffect(() => {
    const modal = ref.current;
    if (props.open && !previousOpen.current) {
      setSelected(props.selectedId ?? props.library.active?.projectId);
      setQuery('');
    }
    previousOpen.current = props.open;
    if (props.open && !modal?.open) modal?.showModal();
    if (!props.open && modal?.open) modal.close();
  }, [props.open, props.selectedId, props.library.active?.projectId]);
  const projects = matchingProjects(props.library.projects, query);
  const project = projects.find(item => item.id === selected) ?? projects[0];
  return (
    <dialog className="project-manager" ref={ref} aria-labelledby="project-manager-title" onCancel={e => { e.preventDefault(); props.onClose(); }}>
      <header className="project-manager-header">
        <h2 id="project-manager-title"><Folders size={17} />{t('Thư viện dự án')}</h2>
        <button type="button" className="project-icon" onClick={props.onClose} aria-label={t('Đóng')}><X size={19} /></button>
      </header>
      <div className="project-manager-grid">
        <nav className="project-manager-nav" aria-label={t('Danh sách dự án')}>
          <label className="project-search"><Search size={14} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Tìm dự án…')} aria-label={t('Tìm dự án…')} /></label>
          {projectGroups(projects).map(group => (
            <section className="project-list-section" key={group.id} aria-label={group.title || t('Dự án')}>
              {group.title && <h3>{group.title}</h3>}
              {group.items.map(item => (
                <button type="button" className="project-pick" aria-pressed={project?.id === item.id} key={item.id} onClick={() => setSelected(item.id)}>
                  <Folder size={15} /><span>{item.name}</span>
                </button>
              ))}
            </section>
          ))}
          {!projects.length && <p className="project-muted">{t(query ? 'Không tìm thấy dự án phù hợp.' : 'Thêm thư mục để bắt đầu dự án đầu tiên.')}</p>}
          <button type="button" className="project-button project-add" onClick={props.onAdd}><Plus size={15} /> {t('Thêm dự án')}</button>
        </nav>
        {props.open && project && <ProjectDetails key={project.id} project={project} {...props} />}
      </div>
    </dialog>
  );
}

function ProjectDetails({ project, library, sessions, history, onOpenWork, activeSessionId, api, onLibrary, onOpen, onOpenChat, onRenameChat, onChatFlags, onMoveChat, onRemove, onRun, onRules }: ManagerProps & { project: LocalProject }) {
  const [tab, setTab] = useState<Tab>('chats');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const [fileQuery, setFileQuery] = useState('');
  const [results, setResults] = useState<ProjectSearchResult | null>(null);
  const [actionIndex, setActionIndex] = useState<number | null>(null);
  const [editChatId, setEditChatId] = useState('');
  const [optionsId, setOptionsId] = useState('');
  const projectChats = useMemo(() => sessions.filter(chat => chat.messages.length && projectContains(project, chat.workspaceRoot)),
    [sessions, project]);
  const visibleChats = projectChats.filter(chat => Boolean(chat.archived) === archived).filter(chat => {
    const needle = search.trim().toLowerCase();
    return !needle || chat.title.toLowerCase().includes(needle) || chat.messages.some(message => message.text.toLowerCase().includes(needle));
  }).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt);
  const openCount = projectChats.filter(chat => !chat.archived).length;
  const work = history.filter(row => projectContains(project, row.root));
  const visibleSessions = [
    ...visibleChats.map(chat => ({ id: chat.id, updatedAt: chat.updatedAt, pinned: !!chat.pinned, chat, work: null })),
    ...work.filter(row => !archived && row.title.toLowerCase().includes(search.trim().toLowerCase())).map(row => ({ id: row.id, updatedAt: row.updatedAt, pinned: false, chat: null, work: row }))
  ].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  const active = library.active?.projectId === project.id;
  const action = actionIndex === null ? undefined : project.actions[actionIndex];
  const group = projectGroups(matchingProjects(library.projects, '')).find(item => item.items.some(p => p.id === project.id));
  const position = group?.items.findIndex(item => item.id === project.id) ?? 0;
  const act = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) {
      setError((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, ''));
    } finally { setBusy(false); }
  };
  const update = (fn: () => Promise<ProjectLibrary>) => act(async () => onLibrary(await fn()));
  const saveAction = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const next: ProjectAction = { name: String(fields.get('name') || '').trim(), command: String(fields.get('command') || '').trim() };
    void act(async () => {
      const actions = [...project.actions];
      if (actionIndex === null) actions.push(next);
      else actions[actionIndex] = next;
      onLibrary(await api.edit(project.id, { actions }));
      form.reset();
      setActionIndex(null);
    });
  };
  const tabs: { id: Tab; label: string }[] = [
    { id: 'chats', label: 'Phiên làm việc' }, { id: 'folders', label: 'Thư mục' }, { id: 'actions', label: 'Lệnh và quy tắc' }, { id: 'settings', label: 'Cài đặt' }
  ];
  return (
    <article className="project-detail" aria-busy={busy}>
      <header className="project-identity">
        <div className="project-folder-mark"><FolderOpen size={24} strokeWidth={1.5} /></div>
        <div className="project-identity-text"><h3 title={project.name}>{project.name}</h3><p title={project.folders[0]}>{project.folders[0]}</p></div>
        <button type="button" className="project-button primary" disabled={busy} onClick={() => void act(() => onOpen(project.id, undefined, true))}><Plus size={15} /> {t('Chat mới')}</button>
      </header>
      <div className="project-tabs" aria-label={t('Mục dự án')}>
        {tabs.map(item => <button type="button" aria-pressed={tab === item.id} key={item.id} onClick={() => setTab(item.id)}>{t(item.label)}</button>)}
      </div>
      {error && <p className="project-error" role="alert">{error}</p>}
      {tab === 'settings' && <section className="project-settings">
      <h4>{t('Tên dự án')}</h4>
      <div className="project-bar">
        <form className="project-name-form" key={project.name} onSubmit={event => {
          event.preventDefault();
          const name = String(new FormData(event.currentTarget).get('name') || '').trim();
          if (name && name !== project.name) void update(() => api.edit(project.id, { name }));
        }}>
          <input name="name" aria-label={t('Tên dự án')} defaultValue={project.name} maxLength={100} required />
          <button type="submit" className="project-button" disabled={busy}>{t('Lưu tên')}</button>
        </form>
      </div>
      <h4>{t('Vị trí trong danh sách')}</h4><div className="project-bar">
        <button type="button" className="project-button" disabled={busy} aria-label={t(project.pinned ? 'Bỏ ghim dự án' : 'Ghim dự án')}
          title={t(project.pinned ? 'Bỏ ghim dự án' : 'Ghim dự án')} onClick={() => void update(() => api.edit(project.id, { pinned: !project.pinned }))}>
          {project.pinned ? <PinOff size={15} /> : <Pin size={15} />}{t(project.pinned ? 'Bỏ ghim dự án' : 'Ghim dự án')}
        </button>
        <button type="button" className="project-icon" disabled={busy || position <= 0} aria-label={t('Đưa dự án lên')}
          title={t('Đưa dự án lên')} onClick={() => void update(() => api.reorder(project.id, -1))}><ArrowUp size={15} /></button>
        <button type="button" className="project-icon" disabled={busy || position >= (group?.items.length ?? 1) - 1} aria-label={t('Đưa dự án xuống')}
          title={t('Đưa dự án xuống')} onClick={() => void update(() => api.reorder(project.id, 1))}><ArrowDown size={15} /></button>
      </div>
      <h4>{t('Nhóm dự án')}</h4><form className="project-name-form" key={project.section} onSubmit={event => {
        event.preventDefault();
        const section = String(new FormData(event.currentTarget).get('section') || '').trim();
        if (section !== project.section) void update(() => api.edit(project.id, { section }));
      }}>
        <input name="section" aria-label={t('Nhóm dự án')} placeholder={t('Nhóm dự án…')} maxLength={60} defaultValue={project.section} list="amee-project-sections" />
        <datalist id="amee-project-sections">{[...new Set(library.projects.map(item => item.section).filter(Boolean))].map(section => <option key={section} value={section} />)}</datalist>
        <button type="submit" className="project-button" disabled={busy}>{t('Lưu nhóm')}</button>
      </form>
      <div className="project-bar">
        <button type="button" className="project-button" disabled={busy} onClick={() => void act(() => onOpen(project.id))}><FolderOpen size={15} /> {t('Mở dự án')}</button>
        <button type="button" className="project-button danger" disabled={busy} onClick={() => void act(() => onRemove(project.id))}>{t('Gỡ khỏi danh sách')}</button>
      </div>
      </section>}
      {tab === 'chats' && (
        <>
          {(projectChats.length > 0 || work.length > 0) && <div className="project-filter">
            <label className="project-search"><Search size={14} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Tìm phiên…')} aria-label={t('Tìm phiên…')} /></label>
            <select aria-label={t('Trạng thái phiên')} value={archived ? 'archived' : 'open'} onChange={e => {setArchived(e.target.value === 'archived'); setOptionsId('');}}>
              <option value="open">{t('Đang dùng')} ({openCount + work.length})</option>
              <option value="archived">{t('Đã lưu trữ')} ({projectChats.length - openCount})</option>
            </select>
          </div>}
          {!visibleSessions.length && <div className="project-empty"><MessageSquare size={24} strokeWidth={1.4} /><p>{t(search.trim() ? 'Không tìm thấy phiên phù hợp.' : archived ? 'Chưa có phiên lưu trữ.' : 'Chưa có phiên làm việc.')}</p></div>}
          {visibleSessions.map(({ chat, work: row }) => row ? (
            <div className="project-detail-row" key={row.id}>
              <button className="project-pick" type="button" disabled={busy} onClick={() => void act(() => onOpenWork(project, row))} title={row.title}>
                {row.kind === 'agent' ? <Bot size={15} /> : <TerminalSquare size={15} />}<span>{row.title}</span><small>{row.kind === 'agent' ? 'Agent' : 'CLI'}</small>
              </button>
            </div>
          ) : chat && (
            <div className="project-detail-row" key={chat.id}>
              {editChatId === chat.id ? (
                <form className="project-name-form" onSubmit={event => {
                  event.preventDefault();
                  onRenameChat(chat.id, String(new FormData(event.currentTarget).get('title') || '').trim());
                  setEditChatId('');
                }}>
                  <input name="title" aria-label={t('Tên cuộc trò chuyện')} defaultValue={chat.title} maxLength={160} required />
                  <button className="project-button" type="submit">{t('Lưu')}</button>
                </form>
              ) : (
                <button type="button" className="project-pick" aria-current={chat.id === activeSessionId ? 'true' : undefined}
                  disabled={busy || !!chat.archived} onClick={() => void act(() => onOpenChat(chat.id))} title={chat.title}>
                  <MessageSquare size={15} /><span>{chat.title}</span>{chat.pinned && <Pin size={12} />}
                </button>
              )}
              <button type="button" className="project-icon" aria-label={t('Tùy chọn phiên') + ' · ' + chat.title} aria-expanded={optionsId === chat.id}
                onClick={() => setOptionsId(optionsId === chat.id ? '' : chat.id)}><MoreHorizontal size={16} /></button>
              {optionsId === chat.id && <div className="project-chat-options">{!chat.archived && <>
                <button type="button" className="project-button" onClick={() => {setEditChatId(chat.id); setOptionsId('');}}>{t('Đổi tên')}</button>
                <button type="button" className="project-icon" aria-label={t(chat.pinned ? 'Bỏ ghim chat' : 'Ghim chat')}
                  title={t(chat.pinned ? 'Bỏ ghim chat' : 'Ghim chat')} onClick={() => onChatFlags([chat.id], { pinned: !chat.pinned })}>
                  {chat.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                </button>
              </>}
              <button type="button" className="project-icon" aria-label={t(chat.archived ? 'Khôi phục chat' : 'Lưu trữ chat')}
                title={t(chat.archived ? 'Khôi phục chat' : 'Lưu trữ chat')} onClick={() => onChatFlags([chat.id], { archived: !chat.archived })}>{chat.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}</button>
              {library.projects.length > 1 && !chat.archived && (
                <select aria-label={t('Chuyển chat sang dự án')} value="" onChange={e => {
                  const target = library.projects.find(item => item.id === e.target.value);
                  if (target) onMoveChat(chat.id, target);
                }}>
                  <option value="">{t('Chuyển chat…')}</option>
                  {library.projects.filter(item => item.id !== project.id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              )}
              </div>}
            </div>
          ))}
          {!archived && openCount > 0 && <button type="button" className="project-archive-all" onClick={() => onChatFlags(projectChats.filter(chat => !chat.archived).map(chat => chat.id), { archived: true })}><Archive size={13} /> {t('Lưu trữ tất cả chat')}</button>}
        </>
      )}
      {tab === 'folders' && (
        <>
          <button type="button" className="project-button" disabled={busy} onClick={() => void update(() => api.addFolders(project.id))}><FolderPlus size={15} /> {t('Thêm thư mục')}</button>
          {project.folders.length > 1 && api.setTogether && <p className="project-muted">{t('Bật các thư mục cần dùng cùng lúc. Chat, Agent và CLI đọc và sửa được file trong mọi thư mục đang bật.')}</p>}
          {project.folders.map((root, i) => {
            const selected = active && sameProjectFolder(library.active?.root, root);
            const isMain = sameProjectFolder(active ? library.active?.root : project.folders[0], root);
            const together = isMain || !!project.together?.some(folder => sameProjectFolder(folder, root));
            return (
              <div className="project-detail-row" key={root}>
                {project.folders.length > 1 && api.setTogether && <input type="checkbox" className="project-together" checked={together} disabled={busy || isMain}
                  title={t(isMain ? 'Thư mục đang mở luôn được dùng' : 'Làm việc cùng lúc')} aria-label={t('Làm việc cùng lúc') + ' · ' + folderName(root)}
                  onChange={() => void update(() => api.setTogether!(project.id, root, !together))} />}
                <button type="button" className="project-pick" title={root} disabled={busy} aria-current={selected ? 'true' : undefined} onClick={() => void act(() => onOpen(project.id, root))}>
                  <Folder size={15} /><span>{folderName(root)}</span>
                  {i === 0 && <small>{t('Thư mục chính')}</small>}
                </button>
                {i !== 0 && <button type="button" className="project-button" disabled={busy} onClick={() => void update(() => api.edit(project.id, { primary: root }))}>{t('Đặt làm chính')}</button>}
                <button type="button" className="project-icon" disabled={busy} title={t('Hiện trong thư mục')} aria-label={t('Hiện trong thư mục')} onClick={() => void act(() => api.reveal(project.id, root))}><ExternalLink size={14} /></button>
                {project.folders.length > 1 && <button type="button" className="project-icon" disabled={busy || selected} title={t('Gỡ thư mục')} aria-label={t('Gỡ thư mục')} onClick={() => void update(() => api.removeFolder(project.id, root))}><X size={15} /></button>}
              </div>
            );
          })}
          <form className="project-bar" onSubmit={e => {
            e.preventDefault();
            void act(async () => setResults(await api.search(project.id, fileQuery)));
          }}>
            <label className="project-search"><Search size={14} /><input value={fileQuery} disabled={busy} onChange={e => { setFileQuery(e.target.value); setResults(null); }} placeholder={t('Tìm trong các thư mục…')} aria-label={t('Tìm trong các thư mục…')} /></label>
            <button type="submit" disabled={busy || fileQuery.trim().length < 2} className="project-button">{t('Tìm kiếm')}</button>
          </form>
          {results?.unavailable.length ? <p className="project-muted">{t('Không mở được {count} thư mục.', { count: results.unavailable.length })}</p> : null}
          {results && !results.hits.length && <p className="project-muted">{t('Không tìm thấy file phù hợp.')}</p>}
          {results?.hits.map(hit => (
            <button type="button" className="project-hit" key={JSON.stringify([hit.root, hit.path, hit.line])}
              disabled={busy} onClick={() => void act(() => onOpen(project.id, hit.root, false, hit))}>
              <strong>{folderName(hit.root)} / {hit.path}:{hit.line}</strong><small>{hit.snippet}</small>
            </button>
          ))}
        </>
      )}
      {tab === 'actions' && (
        <>
          <button type="button" className="project-button" disabled={busy} onClick={() => void act(() => onRules(project.id))}>{t('Mở quy tắc và kỹ năng')}</button>
          <p className="project-muted">{t('Lệnh lưu sẵn chạy trong thư mục chính khi bạn bấm Chạy.')}</p>
          {project.actions.map((item, i) => (
            <div className="project-detail-row" key={i}>
              <span className="project-command" title={item.command}>{item.name}<code>{item.command}</code></span>
              <button className="project-button" type="button" disabled={busy || !active} onClick={() => void act(() => onRun(project.id, i))}><TerminalSquare size={14} /> {t('Chạy')}</button>
              <button className="project-button" type="button" disabled={busy} onClick={() => setActionIndex(i)}>{t('Sửa')}</button>
              <button className="project-icon" type="button" disabled={busy} aria-label={t('Gỡ lệnh')} onClick={() => {
                setActionIndex(null);
                void update(() => api.edit(project.id, { actions: project.actions.filter((_, index) => index !== i) }));
              }}><X size={15} /></button>
            </div>
          ))}
          <form className="project-action-form" onSubmit={saveAction} key={actionIndex ?? 'new'}>
            <input name="name" defaultValue={action?.name ?? ''} maxLength={80} required placeholder={t('Tên lệnh')} aria-label={t('Tên lệnh')} />
            <input name="command" defaultValue={action?.command ?? ''} maxLength={2000} required placeholder="npm test" aria-label={t('Câu lệnh')} />
            <div className="project-bar">
              <button type="submit" className="project-button" disabled={busy || (actionIndex === null && project.actions.length >= 12)}>{t(actionIndex === null ? 'Thêm lệnh' : 'Lưu lệnh')}</button>
              {actionIndex !== null && <button type="button" className="project-button" onClick={() => setActionIndex(null)}>{t('Hủy')}</button>}
            </div>
          </form>
        </>
      )}
    </article>
  );
}
