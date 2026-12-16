import type { Link, PhrasingContent, Root, RootContent } from 'mdast';
import type { WorkspaceInfo } from '../types';

export function indexReplyPaths(workspace: WorkspaceInfo | null) {
  const known = new Set<string>();
  for (const file of workspace?.files ?? []) {
    let name = file.path;
    while (name && !known.has(name)) {
      known.add(name);
      const slash = name.lastIndexOf('/');
      if (slash < 0) break;
      name = name.slice(0, slash);
    }
  }
  const aliases = new Set(workspace?.folders?.map(f => f.alias.toLowerCase()));
  return { root: workspace?.root ?? null, known, aliases };
}
export type ReplyPaths = ReturnType<typeof indexReplyPaths>;

const position = /(?::\d+(?::\d+)?|#L\d+(?:C\d+|-L?\d+)?)$/i;

export function webAddress(value: string) {
  const url = /^www\./i.test(value) ? 'https://' + value
    : /^(?:localhost|127\.0\.0\.1):\d+(?:[/?#]|$)/i.test(value) ? 'http://' + value : value;
  if (!/^https?:\/\//i.test(url) || /[\x00-\x20\\]/.test(url)) return '';
  try {
    const parsed = new URL(url);
    return parsed.hostname && !parsed.username && !parsed.password ? url : '';
  } catch { return ''; }
}

// The Markdown parser percent-encodes Unicode, spaces and Windows separators.
// Decode local targets once, never decode a web query or fragment.
export function replyPath(url: string, paths: ReplyPaths) {
  let name: string;
  try { name = decodeURIComponent(url.replace(/%(?![\da-f]{2})/gi, '%25')); } catch { return ''; }
  if (/^file:/i.test(name)) {
    if (!/^file:\/\/(?:localhost)?\/(?!\/)/i.test(name)) return '';
    name = name.replace(/^file:\/\/(?:localhost)?/i, '');
  }
  name = name.replace(/^\/(?=[a-z]:[\\/])/i, '');
  const normalized = name.replaceAll('\\', '/').replace(position, '');
  if (!normalized || /^(?:[\w.-]+:)?\/\//.test(normalized) || normalized.split('/').includes('..') ||
      /[\x00-\x1f<>|"?*]/.test(normalized)) return '';
  const scheme = /^([\w.-]+):\//.exec(normalized);
  if (scheme && !/^[a-z]$/i.test(scheme[1]) && !paths.aliases.has(scheme[1].toLowerCase())) return '';
  if (normalized.slice(scheme?.[0].length ?? 0).includes(':')) return '';
  return name;
}

const fileName = /\.(?:[cm]?[jt]sx?|json|html?|css|scss|md|txt|csv|xml|ya?ml|toml|py|rs|go|java|cs|cpp|h|sh|ps1|vue|svelte|pdf|docx|xlsx|pptx|zip|7z|rar|exe|msi|apk|png|jpe?g|webp|gif|svg|glb|gltf|fbx|blend|mp[34]|wav|webm)$/i;
const command = /^(?:git|npm|npx|pnpm|yarn|node|python3?|cd|ls|cat|cp|mv|rm|mkdir|start|open|explorer|code)\s/i;
function looksLocal(value: string, paths: ReplyPaths, inline: boolean) {
  const name = value.replaceAll('\\', '/').replace(position, '');
  if (paths.known.has(name)) return true;
  if (command.test(name) || /\s\/|\/\s|^[\w.]+\(|\s[=+|]\s/.test(name) || name === '/') return false;
  if (/^(?:file:\/\/|\/|\.\/|[\w.-]+:\/)/i.test(name)) return true;
  if (/[\s=()]/.test(name) && !inline) return false;
  return fileName.test(name) || name.endsWith('/') ||
    (name.includes('/') && (inline || paths.known.has(name.split('/')[0])));
}

function link(url: string, child: PhrasingContent): Link {
  return { type: 'link', url, children: [child] };
}

// GFM already handles normal web links. Scan only prose, never fenced code,
// math or the contents of another link. Keep punctuation outside the target.
function prose(value: string, paths: ReplyPaths): PhrasingContent[] {
  const parts: PhrasingContent[] = [];
  const tokens = /(?:^|(?<=[\s("'“‘]))(?:\[([^\]\n]+)\]\(([^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)|["“]([^"”\n]+)["”]|['‘]([^'’\n]+)['’]|[^\s"'<>“”‘’]+)/gu;
  let cursor = 0;
  for (const match of value.matchAll(tokens)) {
    if (match.index! < cursor) continue;
    const [raw, label, destination, doubleQuoted, singleQuoted] = match;
    const quoted = doubleQuoted ?? singleQuoted;
    let target = destination ?? quoted ?? raw;
    if (!destination && !quoted) {
      // A bare Windows path may contain spaces. Stop at the next clause or path.
      if (/^\/?[a-z]:[\\/]/i.test(raw)) {
        const rest = value.slice(match.index);
        const end = rest.search(/[\n,;!?"<>“”]|\.\s|\s+(?:(?:và|hoặc|để|and|or|to)\s|[a-z]:[\\/]|[-–—·|])/i);
        target = (end < 0 ? rest : rest.slice(0, end)).trimEnd();
      }
      target = target.replace(/[.,;:!?…\]}]+$/u, '');
      if (target.endsWith(')') && !target.includes('(')) target = target.slice(0, -1);
    }
    if (!webAddress(target)) {
      if (!destination && !looksLocal(target, paths, !!quoted)) continue;
      if (!replyPath(target, paths)) continue;
    }
    const start = match.index! + (quoted ? 1 : 0);
    if (start > cursor) parts.push({ type: 'text', value: value.slice(cursor, start) });
    parts.push(link(target, { type: 'text', value: label ?? target }));
    cursor = start + (destination ? raw.length : target.length);
  }
  if (cursor < value.length) parts.push({ type: 'text', value: value.slice(cursor) });
  return parts;
}

export function remarkReplyLinks(paths: ReplyPaths) {
  return (tree: Root) => {
    function visit(node: Root | RootContent) {
      if (!('children' in node) || node.type === 'link' || node.type === 'linkReference') return;
      const children: RootContent[] = [];
      for (const child of node.children) {
        if (child.type === 'text') children.push(...prose(child.value, paths));
        else if (child.type === 'inlineCode') {
          const target = child.value.replace(/^(["'])(.+)\1$/, '$2');
          const clickable = webAddress(target) || (looksLocal(target, paths, true) && replyPath(target, paths));
          children.push(clickable ? link(target, child) : child);
        } else {
          visit(child);
          children.push(child);
        }
      }
      node.children = children;
    }
    visit(tree);
  };
}
