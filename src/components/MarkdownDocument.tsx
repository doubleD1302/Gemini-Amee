import React, { useEffect, useState } from 'react';
import { Check, CheckCheck, Copy, FileCode, FolderOpen, Loader2, Terminal, Zap } from 'lucide-react';
import ReactMarkdown, { type Components, type ExtraProps, type Options, type UrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { remarkTableBreaks } from '../utils/markdown';
import { remarkReplyLinks, replyPath, webAddress, type ReplyPaths } from '../utils/replyLinks';
import { getUiLanguage, t } from '../i18n';
import 'katex/dist/katex.min.css';

const remarkPlugins: NonNullable<Options['remarkPlugins']> = [remarkGfm, remarkMath, remarkTableBreaks];
const rehypePlugins: Options['rehypePlugins'] = [[rehypeKatex, { trust: false }]];

const NON_APPLY_LANGS = new Set([
  'bash', 'sh', 'zsh', 'shell', 'console', 'powershell', 'ps1', 'pwsh', 'cmd', 'bat', 'dos', 'diff', 'patch', 'gps-tool'
]);

function sanitizeRelPath(raw: string): string {
  const clean = raw.trim().replace(/^['"`]+|['"`]+$/g, '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean || clean.length > 200) return '';
  if (/[<>:"|?*\x00-\x1f]/.test(clean)) return '';
  if (clean.startsWith('/') || /^[a-zA-Z]:/.test(clean) || clean.split('/').includes('..')) return '';
  return clean;
}

interface CodeBlockProps {
  language: string;
  code: string;
  precedingContext?: string;
  activeFile?: string;
  availableFiles?: { path: string }[];
  allowApply?: boolean;
  onProposeWrite?: (filePath: string, content: string) => Promise<void> | void;
  onOpenFile?: (filePath: string, line?: number) => void;
}

function parseFileTarget(language: string, rawCode: string, precedingContext = ''): { targetFile: string; cleanCode: string } {
  let targetFile = '';
  let cleanCode = rawCode;
  const baseLang = language.split(':')[0]?.trim().toLowerCase() || '';

  // 1. Language tag e.g. ```typescript:src/App.tsx
  if (language.includes(':')) {
    const afterColon = language.slice(language.indexOf(':') + 1).trim();
    const safe = sanitizeRelPath(afterColon);
    if (safe) targetFile = safe;
  }

  // 2. Check first 5 lines for comment e.g. // FILE: path/to/file or # FILE: path/to/file
  const lines = rawCode.split('\n');
  for (let j = 0; j < Math.min(lines.length, 5); j++) {
    const line = lines[j].trim();
    const match = line.match(/^(?:\/\/|#|\/\*|--|<!--)\s*(?:FILE|File|file|ĐƯỜNG DẪN|Đường dẫn|filepath):\s*([^\r\n*>]+?)(?:\*\/|-->)?$/i);
    if (match && match[1]) {
      const safe = sanitizeRelPath(match[1]);
      if (safe) {
        targetFile = safe;
        const codeArr = [...lines];
        codeArr.splice(j, 1);
        cleanCode = codeArr.join('\n').replace(/^\s*[\r\n]/, '');
        break;
      }
    }
  }

  // 3. Check preceding context lines only for non-shell code blocks
  if (!targetFile && precedingContext && !NON_APPLY_LANGS.has(baseLang)) {
    const match = precedingContext.match(/`([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]{1,10})`/) ||
                  precedingContext.match(/(?:file|tệp|tạo|sửa|cập nhật)\s*[:`'"]*([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]{1,10})/i);
    if (match && match[1]) {
      const safe = sanitizeRelPath(match[1]);
      if (safe) targetFile = safe;
    }
  }

  return { targetFile, cleanCode };
}

function CodeBlock({
  language,
  code,
  precedingContext,
  activeFile,
  availableFiles,
  allowApply = false,
  onProposeWrite,
  onOpenFile
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const [applying, setApplying] = useState(false);
  const [proposed, setProposed] = useState(false);
  const [showInput, setShowInput] = useState(false);
  const [blockError, setBlockError] = useState('');

  const displayLang = language.split(':')[0]?.trim() || 'code';
  const isShellLike = NON_APPLY_LANGS.has(displayLang.toLowerCase());
  const { targetFile: detectedTarget, cleanCode } = parseFileTarget(language, code, precedingContext);
  const [customPath, setCustomPath] = useState(detectedTarget || activeFile || '');

  useEffect(() => {
    if (!showInput) {
      setCustomPath(detectedTarget || activeFile || '');
    }
  }, [detectedTarget, activeFile, showInput]);

  const handleCopy = async () => {
    try {
      if (window.studio?.copy) {
        await window.studio.copy(cleanCode || code);
      } else {
        await navigator.clipboard.writeText(cleanCode || code);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handlePropose = async (destPath: string) => {
    const target = sanitizeRelPath(destPath || customPath);
    if (!target) {
      setBlockError('Hãy nhập đường dẫn tương đối hợp lệ trong dự án (ví dụ: src/App.tsx).');
      setShowInput(true);
      return;
    }
    setBlockError('');
    try {
      setApplying(true);
      if (onProposeWrite) {
        await onProposeWrite(target, cleanCode);
      } else if (window.studio?.proposeWrite) {
        await window.studio.proposeWrite(target, cleanCode);
      } else {
        throw new Error('Chức năng đề xuất ghi file cần chạy trong ứng dụng Amee.');
      }
      setProposed(true);
      setShowInput(false);
      setTimeout(() => setProposed(false), 3500);
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : String(err);
      setBlockError(raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, ''));
    } finally {
      setApplying(false);
    }
  };

  const targetBasename = detectedTarget ? detectedTarget.split('/').pop() : '';
  const lineCount = code ? code.split('\n').length : 0;
  const canPropose = allowApply && !isShellLike && code.trim().length > 0;

  return (
    <div className="code-block-wrapper">
      <div className="code-block-header">
        <div className="code-block-header-left">
          <span className="code-block-lang">
            <Terminal size={12} />
            {displayLang.toUpperCase()}
          </span>
          <span className="code-block-lines">{lineCount} dòng</span>
          {detectedTarget && (
            <span
              className="code-block-target-file"
              title={onOpenFile ? `Bấm để xem ${detectedTarget} (hoặc bấm nút Đề xuất ghi để đổi đường dẫn)` : `File mục tiêu: ${detectedTarget}`}
              onClick={() => {
                if (onOpenFile && availableFiles?.some(f => f.path === detectedTarget)) {
                  onOpenFile(detectedTarget);
                } else if (canPropose) {
                  setShowInput(s => !s);
                }
              }}
              style={{ cursor: (onOpenFile || canPropose) ? 'pointer' : 'default' }}
            >
              <FileCode size={11} />
              {detectedTarget}
            </span>
          )}
        </div>
        <div className="code-block-actions">
          {canPropose && (
            <button
              className={`code-apply-btn ${proposed ? 'applied' : ''}`}
              onClick={() => {
                if (detectedTarget && !showInput) {
                  void handlePropose(detectedTarget);
                } else {
                  setBlockError('');
                  setShowInput(s => !s);
                }
              }}
              disabled={applying}
              title={detectedTarget
                ? `Tạo đề xuất ghi vào ${detectedTarget} (xem diff & duyệt ở tab Agent)`
                : 'Chọn file dự án để xem diff & duyệt ghi ở tab Agent'}
            >
              {applying ? (
                <>
                  <Loader2 size={12} className="spin" />
                  <span>Đang tạo diff…</span>
                </>
              ) : proposed ? (
                <>
                  <CheckCheck size={12} />
                  <span>Đã gửi sang tab Agent!</span>
                </>
              ) : (
                <>
                  <Zap size={12} />
                  <span>{detectedTarget ? `Đề xuất ghi ${targetBasename}` : 'Đề xuất ghi file…'}</span>
                </>
              )}
            </button>
          )}
          <button
            className={`code-copy-btn ${copied ? 'copied' : ''}`}
            onClick={handleCopy}
            title="Sao chép toàn bộ mã này"
          >
            {copied ? (
              <>
                <Check size={12} />
                <span>Đã chép!</span>
              </>
            ) : (
              <>
                <Copy size={12} />
                <span>Sao chép mã</span>
              </>
            )}
          </button>
        </div>
      </div>

      {showInput && canPropose && (
        <div className="code-target-input-bar">
          <span>File đích (sẽ hiện diff để duyệt):</span>
          <input
            type="text"
            list="gps-files-list"
            value={customPath}
            onChange={e => { setCustomPath(e.target.value); setBlockError(''); }}
            placeholder="Ví dụ: src/App.tsx"
            onKeyDown={e => {
              if (e.key === 'Enter') void handlePropose(customPath);
              if (e.key === 'Escape') setShowInput(false);
            }}
            autoFocus
          />
          {availableFiles && availableFiles.length > 0 && (
            <datalist id="gps-files-list">
              {availableFiles.map(f => (
                <option key={f.path} value={f.path} />
              ))}
            </datalist>
          )}
          <button className="confirm-btn" onClick={() => void handlePropose(customPath)} disabled={applying}>
            Xem Diff &amp; Duyệt
          </button>
          <button className="cancel-btn" onClick={() => { setShowInput(false); setBlockError(''); }}>Hủy</button>
        </div>
      )}

      {blockError && (
        <div className="code-block-error" role="alert">
          <span>{blockError}</span>
          <button onClick={() => setBlockError('')} aria-label="Đóng thông báo lỗi">×</button>
        </div>
      )}

      <pre className="code-block-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

type MarkdownOptions = {
  lines: string[];
  replyPaths?: ReplyPaths;
  sessionId?: string;
  activeFile?: string;
  availableFiles?: { path: string }[];
  availableSet: ReadonlySet<string>;
  allowApply: boolean;
  onProposeWrite?: CodeBlockProps['onProposeWrite'];
  onOpenFile?: CodeBlockProps['onOpenFile'];
};

const OptionsContext = React.createContext<MarkdownOptions>({ lines: [], availableSet: new Set(), allowApply: false });

function MarkdownPre({ node, children }: React.ComponentProps<'pre'> & ExtraProps) {
  const options = React.useContext(OptionsContext);
  const codeNode = node?.children.find(child => child.type === 'element' && child.tagName === 'code');
  const textNode = codeNode?.type === 'element' ? codeNode.children[0] : undefined;
  if (codeNode?.type !== 'element' || textNode?.type !== 'text') return <pre>{children}</pre>;

  const classes = codeNode.properties.className;
  const info = Array.isArray(classes) ? classes.find(name => typeof name === 'string' && name.startsWith('language-')) : undefined;
  const start = (node?.position?.start.line ?? 1) - 1;
  return (
    <CodeBlock
      language={typeof info === 'string' ? info.slice('language-'.length) : ''}
      code={textNode.value.replace(/\n$/, '')}
      precedingContext={options.lines.slice(Math.max(0, start - 4), start).join(' ')}
      activeFile={options.activeFile}
      availableFiles={options.availableFiles}
      allowApply={options.allowApply}
      onProposeWrite={options.onProposeWrite}
      onOpenFile={options.onOpenFile}
    />
  );
}

function MarkdownCode({ children }: React.ComponentProps<'code'>) {
  const { availableSet, onOpenFile, replyPaths } = React.useContext(OptionsContext);
  if (!replyPaths && typeof children === 'string' && onOpenFile && availableSet.has(children)) {
    return <button type="button" className="inline-code clickable-file" onClick={() => onOpenFile(children)} title={t('Mở {path}', { path: children })}>{children}</button>;
  }
  return <code className="inline-code">{children}</code>;
}

function LocalLink({ path, children }: { path: string; children: React.ReactNode }) {
  const { replyPaths, sessionId, onOpenFile } = React.useContext(OptionsContext);
  const [error, setError] = useState('');
  const open = async () => {
    if (!replyPaths) return;
    setError('');
    try {
      const result = await window.studio.openReplyPath(path, replyPaths.root, sessionId, !!onOpenFile);
      if (result.kind === 'preview') onOpenFile?.(result.path, result.line);
    } catch {
      setError(t('Không mở được {path}. Hãy kiểm tra đường dẫn và dự án đang mở.', { path }));
    }
  };
  return <>
    <button type="button" className="md-link md-local" title={t('Mở {path}', { path })} onClick={open}>
      <FolderOpen size={14} aria-hidden="true" />{children || path}
    </button>
    {error && <span role="alert" className="md-link-error">{error}</span>}
  </>;
}

function MarkdownLink({ node: _node, href, className, children, ...props }: React.ComponentProps<'a'> & ExtraProps) {
  if (!href) return <span>{children}</span>;
  if (!href.startsWith('#') && !/^https?:\/\//i.test(href)) return <LocalLink path={href}>{children}</LocalLink>;
  return <a {...props} className={className ? 'md-link ' + className : 'md-link'} href={href}
    title={href.startsWith('#') ? props.title : href} target={href.startsWith('#') ? undefined : '_blank'}
    rel="noopener noreferrer">{children || href}</a>;
}

const components: Components = {
  pre: MarkdownPre,
  code: MarkdownCode,
  table: ({ node: _node, ...props }) => (
    <div className="md-table-container" tabIndex={0} role="region" aria-label={t('Bảng dữ liệu')}>
      <table className="md-table" {...props} />
    </div>
  ),
  a: MarkdownLink,
  // Hình ngoài chỉ được mở khi bấm. Ảnh Gemini tạo ra vẫn đi qua ReceivedFiles.
  img: ({ src, alt }) => {
    const label = alt ? t('Ảnh: {name}', { name: alt }) : t('Mở ảnh');
    return <MarkdownLink href={typeof src === 'string' ? src : undefined}>{label}</MarkdownLink>;
  },
};

const urlTransform = (paths?: ReplyPaths): UrlTransform => (url, key) => {
  if (key === 'href' && /^#[\w.:-]+$/.test(url)) return url;
  return webAddress(url) || (paths && (key === 'href' || key === 'src') ? replyPath(url, paths) : '');
};

export interface MarkdownRendererProps {
  content: string;
  replyPaths?: ReplyPaths;
  sessionId?: string;
  activeFile?: string;
  availableFiles?: { path: string }[];
  allowApply?: boolean;
  onProposeWrite?: CodeBlockProps['onProposeWrite'];
  onOpenFile?: CodeBlockProps['onOpenFile'];
}

export default function MarkdownDocument({
  content,
  replyPaths,
  sessionId,
  activeFile,
  availableFiles,
  allowApply = false,
  onProposeWrite,
  onOpenFile
}: MarkdownRendererProps) {
  const noteId = React.useId();
  const availableSet = React.useMemo(() => new Set(availableFiles?.map(file => file.path)), [availableFiles]);
  const lines = React.useMemo(() => content.split(/\r?\n/), [content]);
  const language = getUiLanguage();
  // Incoming snapshots also re-render the transcript. Only parse the document whose text changed.
  const document = React.useMemo(() => (
    <ReactMarkdown
      remarkPlugins={replyPaths ? [...remarkPlugins, [remarkReplyLinks, replyPaths]] : remarkPlugins}
      rehypePlugins={rehypePlugins}
      remarkRehypeOptions={{ clobberPrefix: 'amee-' + noteId + '-', footnoteLabel: t('Chú thích'), footnoteBackLabel: t('Quay lại nội dung') }}
      components={components}
      urlTransform={urlTransform(replyPaths)}
      skipHtml
    >
      {content}
    </ReactMarkdown>
  ), [content, noteId, language, replyPaths]);
  if (!content) return null;

  return (
    <OptionsContext.Provider value={{ lines, activeFile, availableFiles, availableSet, allowApply, onProposeWrite, onOpenFile, replyPaths, sessionId }}>
      <div className="markdown-content">
        {document}
      </div>
    </OptionsContext.Provider>
  );
}
