import React, { useEffect, useState } from 'react';
import { Check, CheckCheck, Copy, FileCode, Loader2, Square, CheckSquare, Terminal, Zap } from 'lucide-react';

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
  onOpenFile?: (filePath: string) => void;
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
        throw new Error('Chức năng đề xuất ghi file cần chạy trong ứng dụng Gemini Project Studio.');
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

function splitTableCells(row: string): string[] {
  const trimmed = row.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (trimmed[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += trimmed[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

// Inline formatting helper for inline code, bold+italic, bold, italic, strikethrough, and safe http(s) links
function renderInline(text: string, onOpenFile?: (path: string) => void, availableSet?: Set<string>): React.ReactNode[] {
  const regex = /(``.+?``|`[^`]+`|\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*\n]+\*|~~[^~]+~~|\[[^\]]+\]\([^)\s]+\))/g;
  const parts = text.split(regex);

  return parts.map((part, i) => {
    if (!part) return null;
    if (part.startsWith('``') && part.endsWith('``') && part.length > 4) {
      const inner = part.slice(2, -2).trim();
      if (onOpenFile && availableSet?.has(inner)) {
        return (
          <code key={i} className="inline-code clickable-file" onClick={() => onOpenFile(inner)} title={`Mở ${inner}`}>
            {inner}
          </code>
        );
      }
      return <code key={i} className="inline-code">{inner}</code>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      const inner = part.slice(1, -1);
      if (onOpenFile && availableSet?.has(inner)) {
        return (
          <code key={i} className="inline-code clickable-file" onClick={() => onOpenFile(inner)} title={`Mở ${inner}`}>
            {inner}
          </code>
        );
      }
      return <code key={i} className="inline-code">{inner}</code>;
    }
    if (part.startsWith('***') && part.endsWith('***') && part.length >= 6) {
      return <strong key={i}><em>{part.slice(3, -3)}</em></strong>;
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return <strong key={i}>{renderInline(part.slice(2, -2), onOpenFile, availableSet)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length >= 2) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('~~') && part.endsWith('~~') && part.length >= 4) {
      return <del key={i}>{part.slice(2, -2)}</del>;
    }
    if (part.startsWith('[') && part.includes('](') && part.endsWith(')')) {
      const match = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (match) {
        const [, label, href] = match;
        if (/^https?:\/\//i.test(href)) {
          return (
            <a
              key={i}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="md-link"
            >
              {label}
            </a>
          );
        }
        return <span key={i}>{label} ({href})</span>;
      }
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export function MarkdownRenderer({
  content,
  activeFile,
  availableFiles,
  allowApply = false,
  onProposeWrite,
  onOpenFile
}: {
  content: string;
  activeFile?: string;
  availableFiles?: { path: string }[];
  allowApply?: boolean;
  onProposeWrite?: (filePath: string, content: string) => Promise<void> | void;
  onOpenFile?: (filePath: string) => void;
}) {
  if (!content) return null;

  const availableSet = React.useMemo(
    () => (availableFiles && availableFiles.length ? new Set(availableFiles.map(f => f.path)) : undefined),
    [availableFiles]
  );

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced Code Block: supports 3+ backticks or tildes so nested code blocks never break
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\n]*)$/.exec(line);
    if (fenceMatch) {
      const fenceSeq = fenceMatch[1];
      const fenceChar = fenceSeq[0] === '`' ? '`' : '~';
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceSeq.length},}[ \\t]*$`);
      const language = (fenceMatch[2] || '').trim().split(/\s+/)[0] || '';
      const precedingLines = lines.slice(Math.max(0, i - 4), i).join(' ');
      const codeLines: string[] = [];
      const blockStart = i;
      i++;
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing fence
      elements.push(
        <CodeBlock
          key={`code-${blockStart}`}
          language={language}
          code={codeLines.join('\n')}
          precedingContext={precedingLines}
          activeFile={activeFile}
          availableFiles={availableFiles}
          allowApply={allowApply}
          onProposeWrite={onProposeWrite}
          onOpenFile={onOpenFile}
        />
      );
      continue;
    }

    // GFM Markdown Table: requires header row + valid separator row (never swallows lines if single row!)
    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      const startIdx = i;
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
        tableLines.push(lines[i]);
        i++;
      }
      if (tableLines.length >= 2 && /^\|[\s:|-]+\|$/.test(tableLines[1].trim()) && tableLines[1].includes('-')) {
        const headerCols = splitTableCells(tableLines[0]);
        const bodyLines = tableLines.slice(2);

        elements.push(
          <div key={`table-${startIdx}`} className="md-table-container">
            <table className="md-table">
              <thead>
                <tr>
                  {headerCols.map((c, colIdx) => (
                    <th key={colIdx}>{renderInline(c, onOpenFile, availableSet)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bodyLines.map((rowStr, rowIdx) => {
                  const cols = splitTableCells(rowStr);
                  return (
                    <tr key={rowIdx}>
                      {headerCols.map((_, cIdx) => (
                        <td key={cIdx}>{renderInline(cols[cIdx] ?? '', onOpenFile, availableSet)}</td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
        continue;
      }
      // Not a valid table: restore index so no lines are skipped
      i = startIdx;
    }

    // Headings (# to ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const contentNodes = renderInline(text, onOpenFile, availableSet);
      if (level === 1) elements.push(<h1 key={`h1-${i}`} className="md-h1">{contentNodes}</h1>);
      else if (level === 2) elements.push(<h2 key={`h2-${i}`} className="md-h2">{contentNodes}</h2>);
      else if (level === 3) elements.push(<h3 key={`h3-${i}`} className="md-h3">{contentNodes}</h3>);
      else elements.push(<h4 key={`h4-${i}`} className="md-h4">{contentNodes}</h4>);
      i++;
      continue;
    }

    // Horizontal Rule
    if (/^ {0,3}(\*{3,}|-{3,}|_{3,})\s*$/.test(line)) {
      elements.push(<hr key={`hr-${i}`} className="md-hr" />);
      i++;
      continue;
    }

    // Blockquote (> or > text)
    if (/^\s*>\s?/.test(line)) {
      const startQuote = i;
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      elements.push(
        <blockquote key={`quote-${startQuote}`} className="md-quote">
          {quoteLines.map((ql, qIdx) => (
            <p key={qIdx}>{renderInline(ql, onOpenFile, availableSet)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered List (-, *, +) with task list support
    if (/^\s*[-*+]\s+/.test(line)) {
      const startUl = i;
      const listItems: { indent: number; text: string; task: 'done' | 'todo' | null }[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const m = /^(\s*)[-*+]\s+(.*)$/.exec(lines[i]);
        const rawItem = m ? m[2] : lines[i];
        const indent = m ? Math.min(3, Math.floor(m[1].length / 2)) : 0;
        const taskMatch = /^\[([ xX])\]\s+(.*)$/.exec(rawItem);
        if (taskMatch) {
          listItems.push({ indent, text: taskMatch[2], task: taskMatch[1].toLowerCase() === 'x' ? 'done' : 'todo' });
        } else {
          listItems.push({ indent, text: rawItem, task: null });
        }
        i++;
      }
      elements.push(
        <ul key={`ul-${startUl}`} className="md-ul">
          {listItems.map((item, itemIdx) => (
            <li
              key={itemIdx}
              className={item.task ? `md-task-li ${item.task}` : undefined}
              style={item.indent ? { marginLeft: `${item.indent * 16}px` } : undefined}
            >
              {item.task === 'done' && <CheckSquare size={13} className="md-task-ico done" />}
              {item.task === 'todo' && <Square size={13} className="md-task-ico" />}
              <span>{renderInline(item.text, onOpenFile, availableSet)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered List (1. or 1))
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const startOl = i;
      const listItems: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        listItems.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i++;
      }
      elements.push(
        <ol key={`ol-${startOl}`} className="md-ol">
          {listItems.map((item, itemIdx) => (
            <li key={itemIdx}>{renderInline(item, onOpenFile, availableSet)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Empty Line
    if (!line.trim()) {
      elements.push(<div key={`empty-${i}`} className="md-space" />);
      i++;
      continue;
    }

    // Regular paragraph
    elements.push(
      <p key={`p-${i}`} className="md-p">
        {renderInline(line, onOpenFile, availableSet)}
      </p>
    );
    i++;
  }

  return <div className="markdown-content">{elements}</div>;
}
