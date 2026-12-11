// Hướng dẫn cài đặt + kết nối Codex CLI / Antigravity CLI / OpenCode CLI (nội dung + trạng thái "đã xem").
// Hàm thuần để test được bằng node. Lệnh cài lấy từ trang chính thức (2026-12-11); Amee tìm exe ở đúng các chỗ
// mà các cách cài này đặt (xem resolveCodex/resolveAgy/resolveOpencode trong desktop/cli-runner.cjs).

export type GuideKind = 'codex' | 'agy' | 'opencode';
export type GuideLang = 'vi' | 'en';
export const GUIDE_KINDS: GuideKind[] = ['codex', 'agy', 'opencode'];
export const GUIDE_SEEN_KEY = 'gps.cliGuideSeen';

export interface InstallMethod { label: string; shell: 'PowerShell'; command: string }
export interface GuideFaq { q: string; a: string }
export interface CliGuideContent {
  kind: GuideKind;
  name: string;
  tagline: string;
  account: string;
  docsUrl: string;
  /** Cần Node.js (cài bằng npm). */
  needsNode: boolean;
  install: InstallMethod[];
  installNote: string;
  verify: string;
  update: string;
  loginCommand: string;
  loginSteps: string[];
  /** Đăng nhập không bắt buộc (OpenCode có model miễn phí). */
  loginOptional: boolean;
  faq: GuideFaq[];
}

const VI: Record<GuideKind, CliGuideContent> = {
  codex: {
    kind: 'codex',
    name: 'Codex CLI',
    tagline: 'Trợ lý lập trình của OpenAI chạy trong dòng lệnh. Amee chạy Codex ngay trong thư mục dự án và hiện từng bước nó làm ở đây.',
    account: 'Đăng nhập bằng tài khoản ChatGPT. Gói Free, Go, Plus, Pro, Business… đều dùng được, mỗi gói có hạn mức khác nhau.',
    docsUrl: 'https://developers.openai.com/codex/cli/',
    needsNode: true,
    install: [{ label: 'npm', shell: 'PowerShell', command: 'npm i -g @openai/codex' }],
    installNote: 'Lệnh này tải Codex từ kho npm chính thức của OpenAI và cài cho toàn máy. Chờ đến khi dấu nhắc PowerShell hiện lại là xong.',
    verify: 'codex --version',
    update: 'npm i -g @openai/codex@latest',
    loginCommand: 'codex login',
    loginSteps: [
      'Bấm Đăng nhập bên dưới. Amee mở một cửa sổ dòng lệnh (nền đen) chạy codex login cho đúng profile đang chọn.',
      'Trình duyệt tự mở trang đăng nhập của OpenAI. Chọn "Sign in with ChatGPT" và đăng nhập tài khoản của bạn.',
      'Khi trang báo đăng nhập thành công, đóng cửa sổ dòng lệnh rồi bấm Kiểm tra lại ở đây. Chấm của profile chuyển sang màu xanh.',
    ],
    loginOptional: false,
    faq: [
      { q: 'Báo "Không tìm thấy Codex CLI"', a: 'Chạy lại lệnh cài ở bước 1 rồi bấm Kiểm tra lại. Amee tìm Codex trong thư mục npm toàn cục (%APPDATA%\\npm). Nếu bạn cài cách khác, hãy chắc rằng gõ codex trong PowerShell chạy được, rồi khởi động lại Amee.' },
      { q: 'npm báo lỗi hoặc không có npm', a: 'Cài Node.js bản LTS từ nodejs.org (bấm Next đến hết), mở cửa sổ PowerShell MỚI rồi chạy lại lệnh cài.' },
      { q: 'Dùng nhiều tài khoản', a: 'Mỗi profile là một thư mục riêng ~/.codex-<tên> đăng nhập một tài khoản. Thêm profile ở bảng Profile. Khi một tài khoản hết hạn mức, Amee tự chuyển sang profile đã đăng nhập kế tiếp và mang theo ngữ cảnh.' },
      { q: 'Model, mức suy nghĩ, Fast', a: 'Chọn ngay trong khung nhập CLI. Mức suy nghĩ cao làm kỹ hơn nhưng chậm hơn; Fast trả lời nhanh hơn nhưng tốn hạn mức hơn.' },
      { q: 'Cập nhật Codex', a: 'Chạy lệnh npm i -g @openai/codex@latest trong PowerShell.' },
    ],
  },
  agy: {
    kind: 'agy',
    name: 'Antigravity CLI',
    tagline: 'CLI lập trình của Google Antigravity (lệnh agy). Dùng các model Gemini và một số model khác, chạy ngay trong thư mục dự án.',
    account: 'Đăng nhập bằng tài khoản Google. Hạn mức tính theo tuần và theo 5 giờ cho từng nhóm model.',
    docsUrl: 'https://antigravity.google/docs/cli/install',
    needsNode: false,
    install: [{ label: 'PowerShell', shell: 'PowerShell', command: 'irm https://antigravity.google/cli/install.ps1 | iex' }],
    installNote: 'Lệnh này tải và chạy bộ cài chính thức của Google. Bộ cài đặt agy.exe vào %LOCALAPPDATA%\\agy\\bin, Amee tự tìm ở đó. Nếu lệnh báo lỗi, mở trang hướng dẫn chính thức để lấy lệnh mới nhất.',
    verify: 'agy --version',
    update: 'irm https://antigravity.google/cli/install.ps1 | iex',
    loginCommand: 'agy login',
    loginSteps: [
      'Bấm Đăng nhập bên dưới. Amee mở một cửa sổ dòng lệnh chạy agy login cho đúng profile đang chọn và mở trang Google trên trình duyệt.',
      'Chọn đúng tài khoản Google muốn dùng cho profile này, bấm Cho phép, rồi chép mã mà trang web hiện ra.',
      'Dán mã vào cửa sổ dòng lệnh rồi Enter. Amee tự nhận khi đăng nhập xong, bạn có thể đóng cửa sổ.',
    ],
    loginOptional: false,
    faq: [
      { q: 'Báo "Không tìm thấy Antigravity CLI"', a: 'Mở một cửa sổ PowerShell MỚI và gõ agy --version. Nếu chạy được mà Amee vẫn chưa thấy, khởi động lại Amee. Nếu không chạy được, cài lại bằng lệnh ở bước 1.' },
      { q: 'PowerShell chặn chạy script', a: 'Lệnh irm … | iex chạy trực tiếp nên thường không bị chặn. Nếu bị chặn bởi chính sách của công ty, hỏi quản trị viên hoặc làm theo trang hướng dẫn chính thức.' },
      { q: 'Dùng nhiều tài khoản', a: 'Amee tạo sẵn account1, account2, account3, mỗi profile là một thư mục ~/.agy-<tên> đăng nhập một tài khoản Google riêng, không dùng chung với lệnh agy bạn tự gõ trong terminal. Hết hạn mức thì Amee tự chuyển sang profile đã đăng nhập kế tiếp.' },
      { q: 'Xem hạn mức', a: 'Hạn mức tự cập nhật ở đầu khung CLI, trong ô chọn profile, thanh trái và bảng Profile.' },
    ],
  },
  opencode: {
    kind: 'opencode',
    name: 'OpenCode CLI',
    tagline: 'CLI lập trình mã nguồn mở. Dùng được nhiều nhà cung cấp model (OpenCode Zen/Go, Google, OpenAI, Anthropic…) và có sẵn vài model miễn phí.',
    account: 'Không bắt buộc đăng nhập: các model miễn phí của OpenCode chạy được ngay. Đăng nhập một nhà cung cấp để dùng model trong tài khoản của bạn.',
    docsUrl: 'https://opencode.ai/docs',
    needsNode: true,
    install: [{ label: 'npm', shell: 'PowerShell', command: 'npm i -g @opencode/cli' }],
    installNote: 'Lệnh này cài OpenCode từ kho npm. Amee cũng nhận bản cài bằng script chính thức (~/.opencode/bin), Scoop hoặc gói cũ opencode-ai.',
    verify: 'opencode --version',
    update: 'npm i -g @opencode/cli@latest',
    loginCommand: 'opencode auth login',
    loginSteps: [
      'Bấm Đăng nhập bên dưới. Amee mở một cửa sổ dòng lệnh chạy opencode auth login cho đúng profile đang chọn.',
      'Dùng phím mũi tên chọn nhà cung cấp rồi Enter. Làm theo hướng dẫn: đăng nhập trên trình duyệt hoặc dán API key của nhà cung cấp đó.',
      'Xong thì đóng cửa sổ và bấm Kiểm tra lại. Profile "default" dùng chung cấu hình OpenCode sẵn có của máy.',
    ],
    loginOptional: true,
    faq: [
      { q: 'Báo "Không tìm thấy OpenCode CLI"', a: 'Chạy lại lệnh cài ở bước 1 rồi bấm Kiểm tra lại. Nếu bạn cài cách khác, hãy chắc rằng gõ opencode trong PowerShell chạy được, rồi khởi động lại Amee.' },
      { q: 'npm báo lỗi hoặc không có npm', a: 'Cài Node.js bản LTS từ nodejs.org, mở cửa sổ PowerShell MỚI rồi chạy lại lệnh cài.' },
      { q: 'Chọn model', a: 'Model ghi dạng nhà-cung-cấp/tên-model. Mức suy nghĩ (variant) tuỳ từng model và chỉ hiện khi model có hỗ trợ.' },
      { q: 'Dùng nhiều tài khoản', a: 'Thêm profile ở bảng Profile: mỗi profile là một thư mục ~/.opencode-<tên> có cấu hình và đăng nhập riêng.' },
    ],
  },
};

const EN: Record<GuideKind, CliGuideContent> = {
  codex: {
    ...VI.codex,
    tagline: 'OpenAI\'s coding assistant for the command line. Amee runs Codex right in your project folder and shows every step here.',
    account: 'Sign in with a ChatGPT account. Free, Go, Plus, Pro, Business… all work, each with its own limits.',
    installNote: 'This downloads Codex from OpenAI\'s official npm package and installs it for the whole machine. It is done when the PowerShell prompt comes back.',
    loginSteps: [
      'Click Sign in below. Amee opens a command window (black) running codex login for the selected profile.',
      'Your browser opens the OpenAI sign-in page. Choose "Sign in with ChatGPT" and sign in.',
      'When the page says you are signed in, close the command window and click Check again here. The profile dot turns green.',
    ],
    faq: [
      { q: '"Codex CLI not found"', a: 'Run the install command from step 1 again, then click Check again. Amee looks for Codex in the global npm folder (%APPDATA%\\npm). If you installed it another way, make sure typing codex in PowerShell works, then restart Amee.' },
      { q: 'npm fails or is missing', a: 'Install the LTS version of Node.js from nodejs.org (click Next to the end), open a NEW PowerShell window and run the install command again.' },
      { q: 'Several accounts', a: 'Each profile is its own folder ~/.codex-<name> signed in to one account. Add profiles in the Profile panel. When one account hits its limit, Amee switches to the next signed-in profile and carries the context over.' },
      { q: 'Model, effort, Fast', a: 'Pick them in the CLI composer. Higher effort is more thorough but slower; Fast answers sooner but uses more of your limit.' },
      { q: 'Updating Codex', a: 'Run npm i -g @openai/codex@latest in PowerShell.' },
    ],
  },
  agy: {
    ...VI.agy,
    tagline: 'Google Antigravity\'s coding CLI (the agy command). Uses Gemini and some other models, right in your project folder.',
    account: 'Sign in with a Google account. Limits are weekly and per 5 hours for each model group.',
    installNote: 'This downloads and runs Google\'s official installer. It puts agy.exe in %LOCALAPPDATA%\\agy\\bin, where Amee finds it. If the command fails, open the official guide for the latest command.',
    loginSteps: [
      'Click Sign in below. Amee opens a command window running agy login for the selected profile and opens the Google page in your browser.',
      'Pick the Google account you want for this profile, click Allow, then copy the code the page shows.',
      'Paste the code into the command window and press Enter. Amee notices when you are signed in; you can close the window.',
    ],
    faq: [
      { q: '"Antigravity CLI not found"', a: 'Open a NEW PowerShell window and type agy --version. If that works but Amee still cannot find it, restart Amee. If it does not work, install again with the command from step 1.' },
      { q: 'PowerShell blocks scripts', a: 'irm … | iex runs the installer directly, so it is usually not blocked. If a company policy blocks it, ask your admin or follow the official guide.' },
      { q: 'Several accounts', a: 'Amee creates account1, account2 and account3; each profile is a folder ~/.agy-<name> signed in to its own Google account, separate from the agy command you run in a terminal. When one hits its limit, Amee switches to the next signed-in profile.' },
      { q: 'Checking limits', a: 'Limits update on their own at the top of the CLI view, in the profile picker, the sidebar and the Profile panel.' },
    ],
  },
  opencode: {
    ...VI.opencode,
    tagline: 'An open-source coding CLI. Works with many model providers (OpenCode Zen/Go, Google, OpenAI, Anthropic…) and ships a few free models.',
    account: 'Signing in is optional: OpenCode\'s free models work right away. Sign in to a provider to use the models in your own account.',
    installNote: 'This installs OpenCode from npm. Amee also finds installs made with the official script (~/.opencode/bin), Scoop or the older opencode-ai package.',
    loginSteps: [
      'Click Sign in below. Amee opens a command window running opencode auth login for the selected profile.',
      'Use the arrow keys to pick a provider and press Enter. Follow the prompts: sign in in your browser or paste that provider\'s API key.',
      'Then close the window and click Check again. The "default" profile uses this computer\'s existing OpenCode setup.',
    ],
    faq: [
      { q: '"OpenCode CLI not found"', a: 'Run the install command from step 1 again, then click Check again. If you installed it another way, make sure typing opencode in PowerShell works, then restart Amee.' },
      { q: 'npm fails or is missing', a: 'Install the LTS version of Node.js from nodejs.org, open a NEW PowerShell window and run the install command again.' },
      { q: 'Choosing a model', a: 'Models are written provider/model-name. The thinking level (variant) depends on the model and only shows when the model supports it.' },
      { q: 'Several accounts', a: 'Add profiles in the Profile panel: each profile is a folder ~/.opencode-<name> with its own settings and sign-ins.' },
    ],
  },
};

export function cliGuide(kind: GuideKind, lang: GuideLang = 'vi'): CliGuideContent {
  return (lang === 'en' ? EN : VI)[kind] || VI.codex;
}

/* ---------- đã xem: chỉ tự mở lần đầu mỗi loại CLI ---------- */
export function parseSeen(raw: string | null | undefined): GuideKind[] {
  try {
    const v = JSON.parse(raw || '[]');
    return Array.isArray(v) ? GUIDE_KINDS.filter(k => v.includes(k)) : [];
  } catch { return []; }
}
export function shouldAutoShowGuide(seen: GuideKind[], kind: string): kind is GuideKind {
  return (GUIDE_KINDS as string[]).includes(kind) && !seen.includes(kind as GuideKind);
}
export function markGuideSeen(seen: GuideKind[], kind: GuideKind): GuideKind[] {
  return seen.includes(kind) ? seen : GUIDE_KINDS.filter(k => k === kind || seen.includes(k));
}
/** Tự mở hướng dẫn cho `kind` nếu chưa xem lần nào; ghi "đã xem" ngay lúc mở (đóng = đã xem). */
export function takeFirstGuide(kind: string, storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): GuideKind | null {
  if (!storage) return null;
  const seen = parseSeen(storage.getItem(GUIDE_SEEN_KEY));
  if (!shouldAutoShowGuide(seen, kind)) return null;
  try { storage.setItem(GUIDE_SEEN_KEY, JSON.stringify(markGuideSeen(seen, kind))); } catch { /* bỏ qua */ }
  return kind;
}

/** Trạng thái từng bước: đã cài / đã đăng nhập (OpenCode: đăng nhập không bắt buộc). */
export function guideProgress(kind: GuideKind, installed: Partial<Record<GuideKind, boolean>> | null, profiles: { kind: string; loggedIn: boolean }[]) {
  const own = profiles.filter(p => p.kind === kind);
  const isInstalled = !!(installed && installed[kind]);
  const loggedIn = own.filter(p => p.loggedIn).length;
  const ready = isInstalled && (loggedIn > 0 || kind === 'opencode');
  return { installed: isInstalled, profiles: own.length, loggedIn, ready };
}
