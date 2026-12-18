import { useEffect, useRef } from 'react';
import type { ProjectLibrary } from '../types';
import { folderFeedback } from './gestures';

// Compare committed project snapshots, so a cancelled picker, a failed
// operation, an initial restore or a change to the file filter stays quiet.
export function useFolderFeedback(ready: boolean, library: ProjectLibrary, root: string | undefined, dirs: string[], filter: string) {
  const previous = useRef<{ library: ProjectLibrary; root?: string; dirs: string[]; filter: string }>(null);
  useEffect(() => {
    if (!ready) return;
    const old = previous.current;
    previous.current = { library, root, dirs, filter };
    if (!old || !root) return;
    if (old.library !== library) {
      const known = new Set(old.library.projects.flatMap(project => project.folders));
      const added = library.projects.flatMap(project => project.folders).find(folder => !known.has(folder));
      if (added) {
        const row = Array.from(document.querySelectorAll<HTMLButtonElement>('.project-manager[open] .project-detail-row .project-pick'))
          .find(button => button.title === added);
        return folderFeedback('add',row);
      }
      const active = library.projects.find(p => p.id === library.active?.projectId);
      const before = old.library.projects.find(p => p.id === active?.id);
      if (active && before && active.lastOpened !== before.lastOpened) return folderFeedback('open');
    }
    if (old.root !== root) {
      if (!window.studio.projects) folderFeedback('open');
      return;
    }
    if (old.dirs === dirs || filter !== old.filter || dirs.length === 0) return;
    const known = new Set(old.dirs);
    const added = dirs.find(dir => !dir.includes(':/') && !dir.endsWith(':') && !known.has(dir));
    if (added) {
      const row = document.querySelector('.folder-row[data-path="'+CSS.escape(added)+'"]');
      if (row) folderFeedback('add',row);
    }
  },[ready,library,root,dirs,filter]);
}
