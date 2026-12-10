import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Check, Copy, FolderOpen, Globe2, PlugZap, X, Rocket, MessagesSquare, Keyboard,
  ClipboardPaste, ShieldCheck, ArrowRight, Bot, MessageCircle, TerminalSquare
} from 'lucide-react';
import { AmeeLogo } from './AmeeLogo';
import { CliSetupGuide } from './CliSetupGuide';
import type { GuideKind } from '../utils/cliGuide';
import { t } from '../i18n';
import { SHORTCUTS, combosFor, formatCombo, type ShortcutOverrides } from '../utils/shortcuts';
import './OnboardingModal.css';

export type TabType = 'quickstart' | 'extension' | 'modes-models' | 'cli' | 'manual' | 'prompts' | 'safety';
export type ModelOption = 'gemini-pro' | 'gemini-flash' | 'gemini-thinking' | 'auto' | (string & {});
export type ModeOption = 'general' | 'bug-audit' | 'refactor' | 'docs' | 'vibe-code';
type Browser = 'chrome' | 'edge';

interface OnboardingModalProps {
  shortcuts: ShortcutOverrides;
  isOpen: boolean;
  onClose: () => void;
  onOpenFolder: () => void;
  onCopyPairInfo: () => void;
  onShowExtension: () => void;
  onOpenGemini: (browser?: 'default' | 'edge' | 'chrome') => void;
  onSelectPrompt: (prompt: string) => void;
  isConnected: boolean;
  bridgeUrl?: string;
  hasWorkspace?: boolean;
  workspaceName?: string;
  initialTab?: TabType;
  /** Giữ để tương thích; model/cấp độ tư duy giờ chọn ngay trong khung nhập. */
  selectedModel?: ModelOption;
  onSelectModel?: (model: ModelOption) => void;
  selectedMode?: ModeOption;
  onSelectMode?: (mode: ModeOption) => void;
}

type Section = 'quickstart' | 'extension' | 'modes' | 'cli' | 'keys' | 'manual' | 'safety';

const NAV: { id: Section; label: string; icon: typeof Rocket }[] = [
  { id: 'quickstart', label: 'Bắt đầu', icon: Rocket },
  { id: 'extension', label: 'Cài extension', icon: PlugZap },
  { id: 'modes', label: 'Chat, Agent & CLI', icon: MessagesSquare },
  { id: 'cli', label: 'Cài & kết nối CLI', icon: TerminalSquare },
  { id: 'keys', label: 'Phím tắt & mẹo', icon: Keyboard },
  { id: 'manual', label: 'Không dùng extension', icon: ClipboardPaste },
  { id: 'safety', label: 'An toàn & dữ liệu', icon: ShieldCheck },
];

/** Tab cũ (App vẫn có thể truyền) → mục mới. */
export function sectionFromTab(tab: TabType | undefined): Section {
  if (tab === 'extension') return 'extension';
  if (tab === 'modes-models' || tab === 'prompts') return 'modes';
  if (tab === 'cli') return 'cli';
  if (tab === 'manual') return 'manual';
  if (tab === 'safety') return 'safety';
  return 'quickstart';
}

const TRY_PROMPTS = [
  'Dự án này làm gì và được tổ chức ra sao?',
  'Cài đặt, chạy và test dự án thế nào?',
  'Có lỗi tiềm ẩn hay chỗ nào cần sửa?',
];

export function OnboardingModal(props: OnboardingModalProps) {
  const {
    isOpen, onClose, onOpenFolder, onCopyPairInfo, onShowExtension, onOpenGemini, onSelectPrompt,
    isConnected, bridgeUrl, hasWorkspace = false, workspaceName = '', initialTab = 'quickstart',
  } = props;
  const [section, setSection] = useState<Section>(sectionFromTab(initialTab));
  const [browser, setBrowser] = useState<Browser>('chrome');
  const [cliKind, setCliKind] = useState<GuideKind>('codex');
  const [copied, setCopied] = useState('');
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [section]);

  useEffect(() => { if (isOpen) setSection(sectionFromTab(initialTab)); }, [initialTab, isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const url = bridgeUrl || 'http://127.0.0.1:47821';
  const copy = async (key: string, text: string) => {
    try {
      if (window.studio?.copy) await window.studio.copy(text); else await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(c => (c === key ? '' : c)), 1800);
    } catch { /* bỏ qua */ }
  };
  const copyPair = () => { onCopyPairInfo(); setCopied('pair'); window.setTimeout(() => setCopied(c => (c === 'pair' ? '' : c)), 1800); };
  const tryPrompt = (p: string) => { onSelectPrompt(p); onClose(); };
  const doneCount = (hasWorkspace ? 1 : 0) + (isConnected ? 2 : 0);

  const extUrl = browser === 'edge' ? 'edge://extensions' : 'chrome://extensions';

  return (
    <div className="guide-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="guide" role="dialog" aria-modal="true" aria-label="Hướng dẫn sử dụng Amee">
        <aside className="guide-nav">
          <div className="guide-brand">
            <AmeeLogo size={26} className="guide-logo" />
            <div>
              <strong>Amee</strong>
              <span>{t("Hướng dẫn")}</span>
            </div>
          </div>
          <nav>
            {NAV.map(item => {
              const Icon = item.icon;
              return (
                <button key={item.id} type="button" className={section === item.id ? 'on' : ''} onClick={() => setSection(item.id)}>
                  <Icon size={15} />
                  <span>{item.label}</span>
                  {item.id === 'quickstart' && <em className={doneCount === 3 ? 'ok' : ''}>{doneCount}/3</em>}
                </button>
              );
            })}
          </nav>
          <div className={`guide-conn ${isConnected ? 'ok' : ''}`}>
            <i />
            <span>{isConnected ? 'Gemini Web đã kết nối' : 'Chưa kết nối Gemini Web'}</span>
          </div>
        </aside>

        <main className="guide-main" ref={mainRef}>
          <button type="button" className="guide-close" onClick={onClose} aria-label="Đóng hướng dẫn"><X size={16} /></button>

          {section === 'quickstart' && (
            <Page title="Bắt đầu trong 3 bước" lead="Amee đọc dự án trên máy bạn, gửi câu hỏi kèm đúng các file liên quan sang Gemini Web và đưa câu trả lời về đây. Không cần API key.">
              <ol className="guide-steps">
                <Step n={1} done={hasWorkspace} title="Mở thư mục dự án"
                  text={hasWorkspace ? <>Đang mở <b>{workspaceName}</b>. Amee lập chỉ mục cục bộ, tự bỏ qua <code>.env</code>, khoá và file trong <code>.gitignore</code>.</> : 'Chọn thư mục chứa mã nguồn bạn muốn làm việc.'}
                  action={<button type="button" className="g-btn" onClick={onOpenFolder}><FolderOpen size={14} />{hasWorkspace ? 'Đổi thư mục' : t("Chọn thư mục")}</button>} />
                <Step n={2} done={isConnected} title="Cài extension Amee Bridge"
                  text="Cài một lần vào Chrome hoặc Edge. Từ đó extension tự cập nhật theo ứng dụng."
                  action={<button type="button" className="g-btn ghost" onClick={() => setSection('extension')}>Xem cách cài<ArrowRight size={14} /></button>} />
                <Step n={3} done={isConnected} title="Mở Gemini Web và cho phép ghép nối"
                  text={<>Đăng nhập <b>gemini.google.com</b>. Lần đầu, Amee hiện hộp thoại <b>"Ghép nối extension"</b> — bấm <b>Cho phép</b>. Giữ tab Gemini mở trong lúc làm việc.</>}
                  action={<button type="button" className="g-btn ghost" onClick={() => onOpenGemini('default')}><Globe2 size={14} />Mở Gemini</button>} />
              </ol>

              <h3 className="guide-h3">Thử một câu hỏi</h3>
              <div className="guide-try">
                {TRY_PROMPTS.map(p => (
                  <button key={p} type="button" onClick={() => tryPrompt(p)} disabled={!hasWorkspace}>
                    <span>{p}</span><ArrowRight size={14} />
                  </button>
                ))}
              </div>
              {!hasWorkspace && <p className="guide-note">Mở một thư mục dự án trước để thử các câu hỏi này.</p>}
            </Page>
          )}

          {section === 'extension' && (
            <Page title="Cài extension Amee Bridge" lead="Extension là cầu nối giữa Amee và tab Gemini Web: nó điền câu hỏi, bấm gửi và chép câu trả lời về. Chỉ cài một lần.">
              <div className="guide-seg" role="tablist" aria-label="Trình duyệt">
                {(['chrome', 'edge'] as Browser[]).map(b => (
                  <button key={b} type="button" role="tab" aria-selected={browser === b} className={browser === b ? 'on' : ''} onClick={() => setBrowser(b)}>
                    {b === 'chrome' ? 'Google Chrome' : 'Microsoft Edge'}
                  </button>
                ))}
              </div>
              <ol className="guide-steps">
                <Step n={1} title="Mở trang quản lý tiện ích"
                  text={<>Dán địa chỉ này vào thanh địa chỉ của {browser === 'edge' ? 'Edge' : 'Chrome'}:</>}
                  action={<button type="button" className="g-code" onClick={() => void copy('url', extUrl)}><code>{extUrl}</code>{copied === 'url' ? <Check size={13} /> : <Copy size={13} />}</button>} />
                <Step n={2} title='Bật "Chế độ dành cho nhà phát triển"'
                  text={browser === 'edge' ? 'Công tắc nằm ở cột bên trái (Developer mode).' : 'Công tắc nằm ở góc trên bên phải (Developer mode).'} />
                <Step n={3} title={browser === 'edge' ? 'Bấm "Tải giải nén" và chọn thư mục extension' : 'Bấm "Tải tiện ích đã giải nén" và chọn thư mục extension'}
                  text={<>{t("Chọn thư mục")} <code>extension</code> của Amee (Load unpacked).</>}
                  action={<button type="button" className="g-btn" onClick={onShowExtension}><FolderOpen size={14} />Mở thư mục extension</button>} />
                <Step n={4} title="Tải lại tab Gemini và bấm Cho phép"
                  text={<>Mở hoặc F5 tab <b>gemini.google.com</b>. Amee hỏi <b>"Ghép nối extension"</b> — bấm <b>Cho phép</b>. Góc dưới tab Gemini sẽ hiện nhãn <b>Sẵn sàng</b>.</>}
                  action={<button type="button" className="g-btn ghost" onClick={() => onOpenGemini(browser)}><Globe2 size={14} />Mở Gemini bằng {browser === 'edge' ? 'Edge' : 'Chrome'}</button>} />
              </ol>

              <h3 className="guide-h3">Nếu chưa kết nối</h3>
              <dl className="guide-faq">
                <div><dt>Nhãn báo "chưa ghép nối"</dt><dd>Kiểm tra Amee đang mở, rồi F5 tab Gemini. Nếu lỡ bấm Từ chối, đợi khoảng 1 phút để extension hỏi lại.</dd></div>
                <div><dt>Extension báo cũ hơn ứng dụng</dt><dd>Bấm nút tải lại (↻) của Amee Bridge trong trang tiện ích. Sau lần này extension tự cập nhật.</dd></div>
                <div><dt>Bạn đổi cổng bridge</dt><dd>Tự ghép nối chỉ dùng cổng mặc định. Với cổng khác, chép mã rồi dán vào popup của extension.
                  <button type="button" className="g-link" onClick={copyPair}>{copied === 'pair' ? 'Đã chép mã' : 'Chép mã kết nối'}</button></dd></div>
              </dl>
              <p className="guide-note mono">Bridge: {url}</p>
            </Page>
          )}

          {section === 'modes' && (
            <Page title="Chat, Agent và CLI" lead="Công tắc Chat ↔ Agent nằm ngay trong khung nhập. Model và cấp độ tư duy cũng chọn ở đó, đồng bộ hai chiều với Gemini Web.">
              <div className="guide-cards">
                <Card icon={<MessageCircle size={16} />} title="Chat" tag="chỉ đọc">
                  Hỏi về dự án. Amee tự gom các file liên quan nhất làm ngữ cảnh. Không file nào bị sửa; code trong câu trả lời có nút <b>Đề xuất ghi</b> để bạn xem diff trước.
                </Card>
                <Card icon={<Bot size={16} />} title="Agent" tag="tự làm việc">
                  Giao một mục tiêu: Gemini tự đọc code, lập kế hoạch, sửa file và chạy lệnh qua nhiều lượt. Kế hoạch và các thay đổi hiện ở tab <b>Agent</b> bên phải; xong việc sẽ có tin nhắn <b>Đã hoàn thành</b>.
                </Card>
                <Card icon={<TerminalSquare size={16} />} title="CLI" tag="Codex · Antigravity · OpenCode">
                  Chạy Codex CLI, Antigravity CLI hoặc OpenCode CLI ngay trong thư mục dự án, mỗi profile một tài khoản. Mở từ thanh trái, mục <b>{t("Vibe bằng CLI")}</b>.
                  <button type="button" className="g-link" onClick={() => setSection('cli')}>{t('Xem cách cài & kết nối CLI')}</button>
                </Card>
              </div>

              <h3 className="guide-h3">Hai công tắc của Agent</h3>
              <dl className="guide-faq">
                <div><dt>{t("Tự ghi file")}</dt><dd>Bật: áp dụng ngay mọi thay đổi file, mỗi thay đổi có điểm khôi phục để hoàn tác. Tắt: từng thay đổi chờ bạn duyệt kèm diff.</dd></div>
                <div><dt>{t("Tự chạy lệnh")}</dt><dd>Bật: lệnh terminal chạy không cần hỏi. Lệnh nguy hiểm (xoá diện rộng, format, ép push, tải-và-chạy script…) <b>vẫn luôn hỏi</b>. Commit git và xem trước web luôn cần duyệt.</dd></div>
              </dl>

              <h3 className="guide-h3">Ngữ cảnh</h3>
              <p className="guide-p">Vòng % trong khung nhập cho biết cuộc trò chuyện Gemini đã dùng bao nhiêu ngân sách ngữ cảnh. Gần ngưỡng, Agent tự mở chat mới kèm bản tóm tắt tiến độ. Ngân sách chỉnh ở <b>{t("Cài đặt")}</b> (tính bằng token, là ước lượng).</p>
            </Page>
          )}

          {section === 'cli' && (
            <Page title="Cài & kết nối CLI" lead="Từng bước cài Codex CLI, Antigravity CLI hoặc OpenCode CLI, đăng nhập tài khoản rồi giao việc. Trạng thái bên dưới là trạng thái thật trên máy bạn.">
              <CliSetupGuide kind={cliKind} onKindChange={setCliKind} />
            </Page>
          )}

          {section === 'keys' && (
            <Page title="Phím tắt & mẹo" lead="Những thao tác dùng nhiều nhất.">
              <table className="guide-keys">
                <tbody>
                  <KeyRow keys={['Enter']} text={t("Gửi")} />
                  <KeyRow keys={['Shift', 'Enter']} text={t("Xuống dòng")} />
                  <KeyRow keys={['@']} text="Ghim file vào ngữ cảnh (luôn gửi kèm, kể cả câu hỏi nối tiếp)" />
                  {SHORTCUTS.map(({ id, label }) => (
                    <tr key={id}>
                      <td>{combosFor(id, props.shortcuts).map(combo => <kbd key={combo}>{formatCombo(combo)}</kbd>)}</td>
                      <td>{t(label)}</td>
                    </tr>
                  ))}
                  <KeyRow keys={['Ctrl', 'V']} text={t("Dán ảnh hoặc tệp văn bản vào tin nhắn (tối đa 3 tệp)")} />
                  <KeyRow keys={['Esc']} text={t("Đóng hộp thoại")} />
                </tbody>
              </table>
              <h3 className="guide-h3">Mẹo</h3>
              <ul className="guide-list">
                <li>Câu trả lời chưa ổn? Di chuột lên câu hỏi để <b>Sửa & gửi lại</b>, hoặc bấm <b>{t("Tạo lại")}</b>.</li>
                <li>Viết quy tắc riêng cho dự án ở <code>.gps/rules.md</code> (tab Agent → Quy tắc). Quy tắc chỉ có hiệu lực sau khi bạn duyệt.</li>
                <li>Điều khiển Agent từ điện thoại trong cùng Wi-Fi: <b>Cài đặt → Điều khiển từ điện thoại</b>, quét mã QR.</li>
              </ul>
            </Page>
          )}

          {section === 'manual' && (
            <Page title="Không dùng extension" lead="Mọi thứ vẫn dùng được bằng sao chép – dán, với bất kỳ trình duyệt nào.">
              <ol className="guide-steps">
                <Step n={1} title="Đặt câu hỏi trong Amee" text="Amee gom ngữ cảnh và tự chép prompt hoàn chỉnh vào bộ nhớ tạm." />
                <Step n={2} title="Dán vào Gemini" text={<>Mở <b>gemini.google.com</b>, bấm <kbd>Ctrl</kbd> <kbd>V</kbd> rồi gửi.</>}
                  action={<button type="button" className="g-btn ghost" onClick={() => onOpenGemini('default')}><Globe2 size={14} />Mở Gemini</button>} />
                <Step n={3} title="Đưa câu trả lời về" text={<>Chép câu trả lời của Gemini, dán vào ô <b>{t("Dán câu trả lời thủ công")}</b> ở tab <b>{t("Kết nối")}</b> bên phải.</>} />
              </ol>
              <p className="guide-note">Agent cũng chạy được thủ công: mỗi lượt Amee tạo prompt để bạn dán, rồi bạn dán câu trả lời lại.</p>
            </Page>
          )}

          {section === 'safety' && (
            <Page title="An toàn & dữ liệu" lead="Bạn luôn biết cái gì rời máy và cái gì bị thay đổi.">
              <dl className="guide-faq">
                <div><dt>Gửi đi đâu</dt><dd>Chỉ gửi vào tab Gemini Web bạn đang đăng nhập. Amee không dùng API key và không đọc cookie Google.</dd></div>
                <div><dt>File nhạy cảm</dt><dd><code>.env</code>, khoá, chứng chỉ và file trong <code>.gitignore</code> không bao giờ được gửi kèm.</dd></div>
                <div><dt>Hoàn tác</dt><dd>Mọi thay đổi file của Agent có điểm khôi phục lưu <b>ngoài</b> dự án; hoàn tác từng file ở tab Thay đổi.</dd></div>
                <div><dt>Git</dt><dd>Amee không bao giờ push, pull hay reset. Commit chỉ gồm các file bạn chọn và cần xác nhận.</dd></div>
                <div><dt>Dữ liệu của Amee</dt><dd>Cài đặt, phiên đã lưu và mã ghép nối nằm trong thư mục dữ liệu ứng dụng, không tạo file rác trong dự án.</dd></div>
                <div><dt>Kết nối nội bộ</dt><dd>Bridge chỉ nghe trên <code>127.0.0.1</code> và cần mã. Điều khiển từ điện thoại tắt mặc định.</dd></div>
              </dl>
            </Page>
          )}
        </main>
      </div>
    </div>
  );
}

function Page({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <section className="guide-page">
      <h2>{title}</h2>
      <p className="guide-lead">{lead}</p>
      {children}
    </section>
  );
}

function Step({ n, title, text, action, done }: { n: number; title: string; text: ReactNode; action?: ReactNode; done?: boolean }) {
  return (
    <li className={`guide-step ${done ? 'done' : ''}`}>
      <span className="guide-step-n" aria-hidden="true">{done ? <Check size={13} strokeWidth={3} /> : n}</span>
      <div className="guide-step-body">
        <strong>{title}</strong>
        <p>{text}</p>
        {action && <div className="guide-step-action">{action}</div>}
      </div>
    </li>
  );
}

function Card({ icon, title, tag, children }: { icon: ReactNode; title: string; tag: string; children: ReactNode }) {
  return (
    <div className="guide-card">
      <div className="guide-card-head">{icon}<strong>{title}</strong><span>{tag}</span></div>
      <p>{children}</p>
    </div>
  );
}

function KeyRow({ keys, text }: { keys: string[]; text: string }) {
  return (
    <tr>
      <td>{keys.map((k, i) => <span key={k}>{i > 0 && <i>+</i>}<kbd>{k}</kbd></span>)}</td>
      <td>{text}</td>
    </tr>
  );
}
