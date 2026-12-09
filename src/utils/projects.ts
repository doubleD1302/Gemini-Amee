import type { ChatSession, LocalProject } from '../types';

export function projectFolderKey(root?: string): string {
  if (!root) return '';
  const windows = /^(?:[a-z]:[\\/]|\\\\|\/\/)/i.test(root);
  const normalized = (windows ? root.replace(/\\/g, '/') : root).replace(/\/+$/, '') || '/';
  return windows ? normalized.toLowerCase() : normalized;
}

export function sameProjectFolder(a?: string, b?: string) {
  return projectFolderKey(a) === projectFolderKey(b);
}

export function projectContains(project: LocalProject, root?: string) {
  return !!root && project.folders.some(folder => sameProjectFolder(folder, root));
}

export function sessionForFolder(sessions: ChatSession[], root?: string, preferred?: string | null) {
  const candidates = sessions.filter(session => !session.archived && sameProjectFolder(session.workspaceRoot, root));
  return candidates.find(session => session.id === preferred) ?? candidates.reduce<ChatSession | undefined>(
    (latest, session) => !latest || session.updatedAt > latest.updatedAt ? session : latest, undefined
  );
}

export function folderName(root: string) {
  return root.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || root;
}

const ACTIVE_CHATS_KEY = 'gps.projectChatByFolder';
function savedChats(): [string, string][] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(ACTIVE_CHATS_KEY) || '[]');
    return Array.isArray(value) ? value.filter(item => Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string') : [];
  } catch { return []; }
}
export function preferredProjectChat(root?: string): string | undefined {
  return root ? savedChats().find(([key]) => key === projectFolderKey(root))?.[1] : undefined;
}

export function rememberProjectChat(root: string | undefined, id: string) {
  if (!root) return;
  const key = projectFolderKey(root);
  try {
    const previous = savedChats().filter(([folder]) => folder !== key);
    localStorage.setItem(ACTIVE_CHATS_KEY, JSON.stringify([[key, id], ...previous].slice(0, 150)));
  } catch { /* lịch sử chat vẫn được giữ trong bộ nhớ */ }
}
