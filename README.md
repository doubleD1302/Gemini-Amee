# Gemini Project Studio (v0.3.0)

Ứng dụng Desktop (**Electron + React 19 + TypeScript**) đóng vai trò môi trường đọc hiểu, tìm kiếm và phát triển mã nguồn cục bộ theo phong cách **Antigravity**. Studio kết nối trực tiếp với tài khoản **Gemini Web** (`gemini.google.com`) thông qua tiện ích mở rộng **Chrome / Microsoft Edge (Manifest V3)** hoặc chế độ Copy/Paste dự phòng, đồng thời tích hợp không gian làm việc cho các tác nhân dòng lệnh cục bộ (**Codex CLI** và **Antigravity CLI / `agy`**).

- **Không cần Gemini API key:** Hoạt động trực tiếp trên phiên Gemini Web sẵn có của trình duyệt, không tốn phí thuê bao API riêng.
- **Không can thiệp tài khoản Google:** Không thu thập cookie đăng nhập, không trích xuất OAuth token và không gọi bất kỳ endpoint nội bộ nào của Google.
- **Kiểm soát an toàn đa lớp:** Chế độ **Chat** chỉ đọc mã nguồn; chế độ **Agent** hỗ trợ xem trước **Diff**, lưu **Checkpoint** hoàn tác bên ngoài dự án và bảo vệ nghiêm ngặt trước các lệnh hệ thống nguy hiểm.

> 📖 **Dành cho người mới bắt đầu:** Mở [`START_HERE_VI.md`](./START_HERE_VI.md) hoặc nhấp đúp vào [`HUONG_DAN_NHANH.html`](./HUONG_DAN_NHANH.html) trên trình duyệt để xem hướng dẫn trực quan từng bước.

---

## Tính năng nổi bật

### 1. Chế độ Agent tự chủ qua Gemini Web (Giao thức `gps-tool`)
Do Gemini Web không hỗ trợ MCP trực tiếp, Studio điều phối vòng lặp tác vụ qua các khối văn bản `gps-tool` (*Đọc ngữ cảnh → Lập kế hoạch → Sửa tệp / Chạy lệnh → Kiểm tra kết quả → `finish` hoặc `ask_user`*) với **20 công cụ chuyên biệt**:

- **Đọc, tìm kiếm & lập kế hoạch (tự động chạy):**
  - `read_file`, `list_dir`, `grep`, `search_code` (xếp hạng **BM25** kết hợp ký hiệu hàm/lớp/kiểu, hiểu `camelCase`/`snake_case` và tiếng Việt không dấu).
  - `git_status`, `git_diff`, `process_logs`, `process_stop`.
  - `plan` (hiển thị checklist tiến độ trực quan), `finish`, `ask_user`.
- **Tạo, sửa & xóa tệp (kèm Diff & Checkpoint hoàn tác):**
  - `write_file`, `edit_file` (khối `SEARCH / REPLACE`, hỗ trợ mô phỏng gộp nhiều thay đổi trên cùng một tệp), `delete_file`.
  - Hỗ trợ công tắc **Tự ghi file** ngay tại khung nhập / Cài đặt; khi tắt, bạn có thể duyệt từng thay đổi hoặc từ chối kèm lý do để Agent tự điều chỉnh hướng giải quyết. Mọi thao tác sửa/xóa đều có **Checkpoint** lưu ngoài thư mục dự án để hoàn tác an toàn.
- **Thực thi lệnh, Web Preview & Git:**
  - `run_command` (timeout 60–300 giây, tự động gợi ý lệnh `test`/`typecheck`/`build` từ cấu hình dự án), `process_start`, `process_send` (quản lý tiến trình chạy nền như dev server, watcher).
  - Hỗ trợ bật/tắt công tắc **Tự chạy lệnh**; tuy nhiên các lệnh có nguy cơ phá hủy (xóa ngoài dự án, format, `git reset --hard`, `git clean -fdx`, ép `push`...) **luôn bị chặn lại** để chờ người dùng duyệt thủ công.
  - `preview_open`, `preview_screenshot` (xem trước ứng dụng web trên `localhost` và chụp ảnh giao diện gửi lại cho Agent) cùng `git_commit` (tạo commit cục bộ với danh sách tệp tường minh, không tự động `push`) **luôn bắt buộc duyệt 100%**.
- **Đa phiên song song & Khôi phục bền vững:** Hỗ trợ chạy tối đa **3 phiên Agent song song** (mỗi phiên gắn với một cuộc trò chuyện Gemini riêng và tự xếp hàng qua cầu nối). Tiến độ phiên (mục tiêu, timeline, kế hoạch, sổ tiến độ `Ledger`) được lưu bền ngoài dự án; khi mở lại ứng dụng, các yêu cầu chờ duyệt cũ tự động hết hạn an toàn và phiên được nối tiếp trên cuộc trò chuyện mới kèm bản tóm tắt (`recap`).

### 2. Không gian làm việc CLI cục bộ (Codex CLI & Antigravity CLI)
- Điều phối song song tối đa **8 phiên CLI** (**Codex CLI** và **Antigravity CLI / `agy`**) làm việc trực tiếp trên thư mục dự án ngay trong giao diện Studio.
- **Đa hồ sơ (Multi-profile) cô lập:** Quản lý nhiều tài khoản độc lập (`~/.codex-<tên>` và `~/.agy-<tên>`), hỗ trợ mở cửa sổ đăng nhập riêng cho từng hồ sơ mà Studio không bao giờ đọc nội dung tệp khóa/thông tin xác thực.
- Tùy chọn nhanh model, mức độ suy luận (`effort`), chế độ `Fast` (với Codex), theo dõi hạn mức sử dụng (`rate_limits` / `usage`) và gửi kèm ảnh hoặc tệp văn bản vào phiên CLI.

### 3. Đồng bộ Model 2 chiều, Đo lường Ngữ cảnh & Đính kèm
- **Đồng bộ Model & Cấp độ tư duy:** Chọn model Gemini và cấp độ tư duy (*Thấp / Trung bình / Cao*) ngay trong khung nhập của Studio hoặc đổi trực tiếp trên trang Gemini Web — trạng thái hai bên tự động đồng bộ hai chiều.
- **Bảng phân bổ ngữ cảnh (`ContextMeter`):** Theo dõi tỷ lệ % và ước lượng token tiêu thụ theo từng thành phần (*System prompt, Công cụ, Cây thư mục, Quy tắc, Hội thoại, Đính kèm...*). Khi hội thoại tiến gần ngưỡng ngân sách (mặc định `240.000` ký tự), Agent tự động chuyển sang cuộc trò chuyện Gemini mới kèm sổ tiến độ `Ledger` để giữ mạch làm việc không bị tràn ngữ cảnh.
- **Ghim tệp `@` & Đính kèm đa phương thức:** Gõ `@đường/dẫn` để ghim tối đa **8 tệp** quan trọng luôn đi kèm câu hỏi; đính kèm tối đa **3 tệp** gồm ảnh chụp lỗi (`PNG`, `JPEG`, `GIF`, `WEBP` ≤ 4 MB) hoặc tệp văn bản (`UTF-8` ≤ 100 KB) bằng nút kẹp giấy, kéo-thả hoặc `Ctrl+V`.

### 4. Cầu nối Extension thế hệ mới (Auto-Pair & Long-Poll)
- **Tự động ghép nối (Auto-pair):** Ngay sau khi nạp tiện ích vào trình duyệt, Extension tự tìm Studio trên cổng mặc định `47821` và bật hộp thoại hệ thống *"Cho phép / Từ chối"* trên Desktop mà không cần sao chép mã thủ công (vẫn hỗ trợ dán **Pairing JSON** truyền thống).
- **Kết nối tức thì & ổn định ở tab nền:** Cơ chế HTTP Long-Poll nối tiếp kết hợp Web Lock giúp duy trì kết nối liên tục ngay cả khi tab Gemini không hiển thị trên màn hình, kiểm tra tương thích giao thức (`Protocol v2`) và tự tải lại tiện ích khi phát hiện bản cập nhật mới trên đĩa.

### 5. Quy tắc & Kỹ năng theo dự án (`.gps/`)
- Thiết lập quy ước mã nguồn riêng trong `.gps/rules.md` và các kỹ năng chuyên biệt trong `.gps/skills/<tên-kỹ-năng>.md` (sử dụng frontmatter `description` để Agent chỉ đọc phần thân kỹ năng khi tác vụ cần tới).
- **Duyệt nội dung tin cậy theo mã băm:** Quy tắc từ kho mã nguồn lạ hoặc bị chỉnh sửa bên ngoài Studio sẽ chuyển sang trạng thái *Chờ duyệt* và **không** được nạp vào Agent cho tới khi bạn xem xét và bấm duyệt nội dung đó (lưu mã băm ngoài dự án, có thể thu hồi bất cứ lúc nào và không thể ghi đè quy tắc an toàn hệ thống).

### 6. Điều khiển từ xa trên điện thoại (Mobile Remote PWA)
- Máy chủ điều khiển qua mạng nội bộ (LAN, mặc định **TẮT**, cổng `47823`) tích hợp trong tab **Cài đặt**, kết nối nhanh bằng mã **QR** chứa khóa ghép nối 256-bit nằm sau `#k=` (không gửi khóa qua URL truy vấn, tự động khóa IP tạm thời nếu nhập sai nhiều lần).
- Giao diện Web App (PWA) tối ưu cho màn hình di động, cập nhật luồng sự kiện thời gian thực (SSE), hỗ trợ xem tiến độ, giao việc, trả lời câu hỏi, **Duyệt / Từ chối** từng thao tác hoặc dừng phiên Agent & CLI từ xa (không mở quyền sửa tệp trực tiếp hay thay đổi cài đặt hệ thống).

### 7. Không gian làm việc tích hợp (Code, Git, Terminal, Preview & Lịch sử)
- **Bố cục 3 vùng trực quan:** Thanh bên trái quản lý *Phiên (Chat, Agent, CLI)* và *Cây thư mục* (lập chỉ mục tối đa **2.500 tệp**, bỏ qua tệp trên **180 KB**, độ sâu tối đa **11** cấp); khung hội thoại trung tâm; và bảng **Inspector** bên phải gồm 4 tab (`Mã nguồn`, `Agent`, `Kết nối`, `Cài đặt`).
- **Trình biên tập & Công cụ tích hợp:** Xem/sửa tệp có thanh số dòng đồng bộ cuộn, nhảy thẳng tới dòng khớp khi tìm kiếm toàn dự án, mở nhanh tệp tại dòng thay đổi bằng trình soạn thảo ngoài (VS Code, Cursor...), kèm bảng **Git**, **Terminal**, **Xem trước Web** và **Thông báo hệ thống** khi ứng dụng chạy nền.
- **Lịch sử trò chuyện bền vững:** Lưu tự động theo thời gian thực, tìm kiếm toàn văn, lọc theo dự án hiện tại hoặc tất cả dự án, hỗ trợ *"Tạo lại"* / *"Sửa & gửi lại"* từ bất kỳ lượt tin nhắn nào và xuất ra `.md` hoặc sao lưu `.json`.

---

## Yêu cầu hệ thống

- **Hệ điều hành:** Windows 10/11 (hỗ trợ đầy đủ script khởi chạy và đóng gói bộ cài), macOS hoặc Linux.
- **Môi trường:** [Node.js 22 LTS](https://nodejs.org/) trở lên và `npm`.
- **Trình duyệt:** Google Chrome hoặc Microsoft Edge (hỗ trợ Manifest V3), đã đăng nhập `https://gemini.google.com/app`.
- **Tùy chọn bổ sung:** `git` (để sử dụng bảng Git tích hợp); **Codex CLI** hoặc **Antigravity CLI (`agy`)** nếu sử dụng tính năng CLI Workspace.

---

## Cài đặt & Khởi chạy nhanh

### Trên Windows (Khuyên dùng)
1. Cài đặt **Node.js 22 LTS**.
2. Nhấp đúp vào **`start-windows.bat`** để tự động kiểm tra, cài đặt thư viện (lần đầu mất khoảng 1–2 phút) và khởi chạy Studio ở chế độ phát triển. *(Nếu đã có bản đóng gói trong `release\win-unpacked`, bạn có thể dùng **`Chay-Studio-Moi.bat`** để mở nhanh).*
3. Nếu quá trình tải Electron lần đầu gặp lỗi mạng (`ECONNRESET`) hoặc khóa tệp, hãy đóng cửa sổ và nhấp đúp vào **`repair-windows.bat`** để dọn gói lỗi và tải lại (xem chi tiết tại [`WINDOWS_INSTALL_FIX.md`](./WINDOWS_INSTALL_FIX.md)).

### Bằng dòng lệnh (Windows / macOS / Linux)

```powershell
npm install
npm run dev
```

Sau khi cửa sổ Studio xuất hiện, nhấn **Chọn thư mục dự án** (hoặc nút mở thư mục ở thanh bên trái) để nạp mã nguồn của bạn.

---

## Kết nối với Gemini Web

### Cách 1: Tự động qua Extension (Chrome / Edge — Khuyên dùng)
1. Trong Studio, mở bảng Inspector bên phải → tab **Kết nối** (`Ctrl+3`) → bấm **Mở thư mục extension**.
2. Mở trình duyệt để nạp tiện ích:
   - **Chrome:** Truy cập `chrome://extensions` → bật **Developer mode** → bấm **Load unpacked** → chọn thư mục `extension`.
   - **Edge:** Truy cập `edge://extensions` → bật **Chế độ dành cho nhà phát triển (Developer mode)** → bấm **Tải phần mở rộng chưa giải nén (Load unpacked)** → chọn thư mục `extension`.
3. **Ghép nối với Studio:**
   - *Tự động:* Khi Studio đang mở ở cổng mặc định `47821`, một hộp thoại xác nhận sẽ hiện lên trên Studio — bấm **Cho phép** để hoàn tất ghép nối.
   - *Thủ công:* Trong tab **Kết nối** của Studio, bấm **Copy pairing JSON** → mở biểu tượng tiện ích **Gemini Project Studio Bridge** trên trình duyệt → bấm **⚡ Tự động dán** → **Lưu & Kết nối**.
4. Mở `https://gemini.google.com/app`, đăng nhập tài khoản Google và giữ tab này mở (tải lại tab một lần nếu vừa cài tiện ích). Khi trạng thái chuyển sang **Đã kết nối**, bạn có thể trò chuyện hoặc giao việc cho Agent ngay lập tức.

> 💡 **Khi cập nhật phiên bản mới:** Nếu dùng bản đóng gói trên Windows, bạn có thể chạy `cap-nhat-extension.bat` để đồng bộ tiện ích mới nhất rồi bấm **🔄 Tải lại (Reload)** trong trang quản lý tiện ích của trình duyệt.

### Cách 2: Thủ công qua Clipboard (Không cần cài Extension)
1. Nhập câu hỏi trong Studio và nhấn **Gửi** — toàn bộ prompt kèm ngữ cảnh mã nguồn sẽ tự động được sao chép vào bộ nhớ tạm (Clipboard).
2. Chuyển sang tab `https://gemini.google.com/app` và nhấn `Ctrl+V` để gửi câu hỏi.
3. Sao chép câu trả lời của Gemini, quay lại Studio và bấm **Dán câu trả lời thủ công**.

---

## Phím tắt thông dụng

| Phím tắt | Chức năng |
| :--- | :--- |
| `Enter` / `Shift+Enter` | Gửi tin nhắn / Xuống dòng trong khung nhập |
| `@` | Gợi ý và ghim nhanh tệp trong dự án vào ngữ cảnh |
| `Ctrl+Shift+A` | Chuyển đổi nhanh giữa chế độ **Chat** và **Agent** |
| `Ctrl+N` | Bắt đầu cuộc trò chuyện mới |
| `Ctrl+H` | Mở ngăn lịch sử trò chuyện |
| `Ctrl+K` | Tìm kiếm nhanh tên tệp hoặc nội dung mã nguồn |
| `Ctrl+B` | Ẩn / Hiện thanh bên trái (Phiên & Cây thư mục) |
| `Ctrl+J` | Ẩn / Hiện bảng Inspector bên phải |
| `Ctrl+1` / `2` / `3` / `4` | Mở nhanh tab **Mã nguồn** / **Agent** / **Kết nối** / **Cài đặt** |
| `Ctrl+S` | Lưu thay đổi khi đang chỉnh sửa tệp trong tab Mã nguồn |

---

## Mô hình bảo mật & Quyền riêng tư

- **Cầu nối cục bộ cô lập:** Local Bridge chỉ lắng nghe trên giao diện loopback `127.0.0.1` (cổng mặc định `47821`), xác thực mọi yêu cầu bằng **Bearer token 256-bit** so sánh an toàn theo thời gian (timing-safe). Điểm cuối ghép nối `/v1/pair` kiểm tra nghiêm ngặt `Origin: chrome-extension://...`, từ chối ngay mọi truy cập từ trang web thông thường và không bật CORS.
- **Phân tách đặc quyền & Không phụ thuộc runtime ngoài:** Chỉ tiến trình chính của Electron (`desktop/*.cjs`) mới có quyền truy cập hệ thống tệp. Toàn bộ giao diện được đóng gói tĩnh qua Vite; `app.asar` hoàn toàn không chứa `node_modules` runtime. Extension chỉ giữ quyền tối thiểu (`storage`, `http://127.0.0.1/*` và content script trên `gemini.google.com`).
- **Chống thoát thư mục & Lọc tệp nhạy cảm:** Mọi thao tác đọc/ghi tệp trong dự án đều đối chiếu `realpath` của thư mục cha gần nhất để chặn symlink/junction thoát ra ngoài và thực hiện ghi nguyên tử. Hệ thống tự động chặn cứng `.env`, khóa bí mật, chứng chỉ, tệp nhị phân, `.git`, `node_modules`, `dist`... Mọi dữ liệu vận hành (phiên làm việc, cài đặt, dấu duyệt quy tắc, checkpoint) đều lưu tại `userData` **bên ngoài** thư mục dự án.
- **Chống Prompt Injection & Làm cứng công cụ:** Nội dung tệp, kết quả lệnh, log tiến trình, tệp đính kèm, kế hoạch `plan` và quy tắc `.gps` luôn được đóng rào động (`fenceFor`) và gắn nhãn dữ liệu không tin cậy trong prompt. Các thao tác đọc/commit Git chạy trực tiếp qua `execFile` (không qua shell) với cờ vô hiệu hóa `fsmonitor`, `ext-diff` và Git hooks mặc định để phòng ngừa cấu hình độc hại từ repo lạ.
- **Lưu ý về dữ liệu gửi đi:** Các đoạn mã nguồn hoặc ảnh đính kèm được chọn làm ngữ cảnh sẽ được gửi tới tài khoản Gemini Web (hoặc công cụ CLI bạn chọn) khi thực hiện truy vấn. Hãy luôn kiểm tra phạm vi mã nguồn trước khi gửi lên dịch vụ đám mây đối với các dự án bảo mật.

---

## Cấu trúc thư mục

```text
gemini-project-studio/
├── desktop/               # Electron Main Process & lõi hệ thống (CommonJS, 0 runtime deps):
│   ├── main.cjs           # Điều phối IPC, cửa sổ Electron, đa phiên Agent & CLI
│   ├── bridge.cjs         # Máy chủ HTTP 127.0.0.1, Long-Poll, Auto-pair, đồng bộ Model
│   ├── agent.cjs          # Vòng lặp AgentRunner, chính sách duyệt & khôi phục phiên
│   ├── agent-protocol.cjs # Phân tích cú pháp khối gps-tool, system prompt & bản tóm tắt recap
│   ├── tools.cjs          # 20 công cụ đọc/ghi tệp, tìm kiếm, chạy lệnh, Git & Web Preview
│   ├── cli-runner.cjs     # Tích hợp thực thi Codex CLI & Antigravity CLI (agy)
│   ├── cli-profiles.cjs   # Quản lý đa hồ sơ đăng nhập độc lập cho CLI
│   ├── context.cjs        # Đo phân bổ ngữ cảnh (ContextMeter) & sổ tiến độ (Ledger)
│   ├── remote.cjs         # Máy chủ điều khiển từ xa trên điện thoại (LAN + SSE)
│   ├── remote-ui/         # Giao diện PWA thuần cho trình duyệt di động
│   └── ...                # workspace, bm25, checkpoints, diff, git, terminal, settings...
├── extension/             # Tiện ích Chrome/Edge (Manifest V3):
│   ├── background.js      # Service worker cầu nối, tự ghép nối & tự tải lại khi cập nhật
│   ├── content.js         # Tự động hóa DOM Gemini Web, Long-Poll, đính kèm ảnh & chuyển model
│   ├── selectors.js       # Bảng bộ chọn DOM đa tầng dự phòng & công cụ chẩn đoán
│   ├── md.js              # Trích xuất Markdown & bảo toàn khối code từ DOM Gemini
│   └── popup.html / .js   # Giao diện cấu hình và kiểm tra kết nối nhanh
├── src/                   # Giao diện Desktop React 19 + TypeScript (Vite):
│   ├── components/        # AgentPanel, CliWorkspace, ContextUsage, ComposerModelPicker,
│   │                      # ComposerAttachments, RulesPanel, GitPanel, TerminalPanel,
│   │                      # PreviewPanel, RemotePanel, SettingsPanel, ChatHistoryDrawer...
│   ├── utils/             # Xử lý tệp đính kèm, lưu trữ lịch sử, gợi ý @mentions
│   └── App.tsx            # Bố cục 3 vùng chính, khung nhập hợp nhất, tìm kiếm & trình sửa mã
├── scripts/               # Kịch bản chạy dev, sinh icon, tạo snippet chẩn đoán DOM & cập nhật
├── tests/                 # Bộ kiểm thử tự động trên Node.js (agent, bridge, tools, selectors...)
├── docs/                  # Tài liệu đóng gói (PACKAGING.md), lộ trình (ROADMAP.md) & chẩn đoán DOM
├── START_HERE_VI.md       # Cẩm nang khởi đầu nhanh bằng tiếng Việt
├── HUONG_DAN_NHANH.html   # Trang hướng dẫn trực quan ngoại tuyến cho người mới
└── *.bat                  # Các kịch bản khởi chạy, sửa lỗi và cập nhật nhanh trên Windows
```

---

## Phát triển, Kiểm thử & Đóng gói

```powershell
npm test              # Chạy toàn bộ bộ kiểm thử tự động Node.js (tests/*.test.cjs)
npm run typecheck     # Kiểm tra kiểu tĩnh TypeScript (tsc --noEmit)
npm run build         # Đóng gói giao diện React bằng Vite ra thư mục dist/
npm start             # Khởi chạy trực tiếp Electron từ bản build trong dist/
```

**Đóng gói bộ cài đặt trên Windows:**

```powershell
npm run package:win
```

Lệnh trên tạo bộ cài NSIS (`Gemini Project Studio Setup <version>.exe`), bản chạy ngay (`Portable.exe`) và thư mục `release/win-unpacked/`. Thư mục tiện ích trình duyệt đi kèm nằm tại `resources/extension` (có thể mở nhanh ngay từ tab **Kết nối** trong ứng dụng). Studio không tự động đăng bản phát hành và không tự tải tệp thực thi ngầm; bạn có thể kiểm tra phiên bản mới chủ động bằng nút **Kiểm tra bản cập nhật** trong tab **Cài đặt**. Xem chi tiết quy trình phát hành và ký mã tại [`docs/PACKAGING.md`](./docs/PACKAGING.md).

---

## Giới hạn hiện tại

- **Sự thay đổi DOM của Gemini Web:** Giao diện web của Google không phải là API cố định. Khi Google thay đổi cấu trúc trang, bạn có thể bấm nút **"Kiểm tra bộ chọn"** trên thanh HUD của tiện ích để chẩn đoán nhanh hoặc dùng chế độ Copy/Paste thủ công trong lúc chờ cập nhật bảng `SELECTORS`.
- **Tương tác trình duyệt nâng cao:** Một số thao tác tự động hóa DOM phức tạp (như tải ảnh trực tiếp vào khung nhập Gemini Web hoặc tự động chuyển URL cuộc trò chuyện khi chạy nhiều phiên trên cùng một tab) có thể phụ thuộc vào phiên bản trình duyệt và giao diện tài khoản Google thực tế.
- **Ước lượng ngữ cảnh & Tìm kiếm cục bộ:** Thống kê token hiện dựa trên phép ước lượng ký tự (~3,5 ký tự/token) và tìm kiếm mã nguồn sử dụng thuật toán BM25 + ký hiệu cục bộ thay vì vector embedding.
- **Chữ ký số & Cập nhật tự động:** Bộ cài đặt hiện chưa tích hợp chữ ký số mã nguồn (Windows SmartScreen có thể hiển thị cảnh báo với bản build chưa ký) và chưa hỗ trợ tự động cập nhật nền (xem [`docs/PACKAGING.md`](./docs/PACKAGING.md) và [`docs/ROADMAP.md`](./docs/ROADMAP.md)).

---

## Giấy phép

Dự án được phát triển độc lập cho mục đích cá nhân và nghiên cứu nội bộ. Các thư viện mã nguồn mở đi kèm giữ nguyên giấy phép gốc của từng gói; việc sử dụng Gemini Web và các công cụ CLI tuân theo điều khoản dịch vụ của từng nhà cung cấp tương ứng.
