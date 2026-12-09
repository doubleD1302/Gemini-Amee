<div align="center">

<img src="public/favicon.svg" width="88" height="88" alt="Logo Amee" />

# Amee

**Trợ lý lập trình trên máy bạn, chạy bằng chính tài khoản Gemini Web của bạn.**
Hỏi về mã nguồn, giao việc cho Agent tự sửa code và chạy lệnh. Không cần API key.

[![Giấy phép MIT](https://img.shields.io/badge/gi%E1%BA%A5y%20ph%C3%A9p-MIT-a5a3f2?style=flat-square)](LICENSE)
![Phiên bản](https://img.shields.io/badge/phi%C3%AAn%20b%E1%BA%A3n-0.3.0-2c2b29?style=flat-square)
![Nền tảng](https://img.shields.io/badge/Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-2c2b29?style=flat-square)
![Electron](https://img.shields.io/badge/Electron%20%2B%20React%2019-2c2b29?style=flat-square)

[Bắt đầu nhanh](#bắt-đầu-nhanh) · [Tính năng](#tính-năng) · [Cách hoạt động](#cách-hoạt-động) · [An toàn](#an-toàn--quyền-riêng-tư) · [Đóng góp](#phát-triển)

</div>

---

> **Amee** trước đây tên là *Gemini Project Studio*. Dự án độc lập, không liên kết với Google.

## Vì sao có Amee

Gemini Web rất giỏi, nhưng không đọc được dự án trên máy bạn và không có MCP. Amee lấp khoảng trống đó:

- **Đọc dự án cục bộ** và tự chọn đúng các file liên quan để gửi kèm câu hỏi.
- **Điều khiển tab Gemini Web** qua một extension nhỏ: điền câu hỏi, bấm gửi, đưa câu trả lời về.
- **Biến Gemini thành Agent**: Gemini gọi công cụ bằng các khối văn bản ` ```gps-tool `, Amee thực thi trên máy bạn — có diff, điểm khôi phục và bước duyệt.

Không API key. Không đọc cookie Google. Không gọi endpoint nội bộ của Google.

## Tính năng

| | |
|---|---|
| 💬 **Chat** | Hỏi đáp về dự án ở chế độ chỉ đọc. Ngữ cảnh được chọn bằng BM25 + ký hiệu; ghim file bằng `@đường/dẫn`; dán ảnh/tệp bằng `Ctrl+V`. |
| 🤖 **Agent** | Giao một mục tiêu: Gemini tự đọc code, lập kế hoạch, sửa file, chạy lệnh qua nhiều lượt. Kế hoạch hiện bên phải, xong việc có tin nhắn *Đã hoàn thành*. Tối đa 3 phiên song song. |
| 🧰 **Công cụ Gemini** *(thử nghiệm)* | Menu **+** trong khung nhập: tạo ảnh / video / nhạc, Canvas, Deep Research, Học có hướng dẫn, Tìm kiếm Google, thêm tệp từ Drive. |
| 🖼️ **Tệp nhận về** *(thử nghiệm)* | Ảnh, video, nhạc, tài liệu Gemini tạo ra được lưu về máy; ảnh xem phóng to, video/nhạc phát ngay trong Amee. |
| ⌨️ **CLI** | Chạy Codex CLI và Antigravity CLI ngay trong thư mục dự án, nhiều tài khoản, theo dõi hạn mức. |
| 🔁 **Đồng bộ model** | Chọn model và cấp độ tư duy trong Amee hoặc trên Gemini Web — hai bên luôn khớp. |
| 📏 **Ngữ cảnh** | Biểu đồ phân bổ token theo nguồn; Agent tự mở chat mới kèm bản tóm tắt khi gần đầy. |
| 🧩 **Quy tắc dự án** | `.gps/rules.md` và `.gps/skills/*.md`, chỉ có hiệu lực sau khi bạn duyệt đúng nội dung. |
| 🛠️ **Bàn làm việc** | Git, Terminal, Xem trước web (localhost), trình sửa file, lịch sử chat có tìm kiếm. |
| 📱 **Điều khiển từ điện thoại** | Web app trong mạng LAN (tắt mặc định), ghép nối bằng mã QR: giao việc, duyệt, dừng phiên. |

## Bắt đầu nhanh

**Cần có:** [Node.js 22+](https://nodejs.org/), Chrome hoặc Edge đã đăng nhập [gemini.google.com](https://gemini.google.com/app). Tuỳ chọn: `git`, Codex CLI, Antigravity CLI.

```powershell
git clone https://github.com/doubleD1302/Gemini-Amee.git
cd Gemini-Amee
npm install
npm run dev
```

Trên Windows có thể nhấp đúp **`start-windows.bat`** (tự cài thư viện lần đầu). Gặp lỗi tải Electron thì chạy **`repair-windows.bat`** — xem [WINDOWS_INSTALL_FIX.md](WINDOWS_INSTALL_FIX.md).

### Kết nối Gemini Web

1. Mở `chrome://extensions` (hoặc `edge://extensions`), bật **Chế độ dành cho nhà phát triển**.
2. Bấm **Tải tiện ích đã giải nén** → chọn thư mục [`extension/`](extension).
3. Mở hoặc tải lại tab Gemini. Amee hiện hộp thoại **Ghép nối extension** → bấm **Cho phép**.

Xong. Từ lần sau extension tự ghép nối và tự cập nhật theo ứng dụng. Nút **?** trên thanh trên cùng của Amee có hướng dẫn đầy đủ.

> **Không muốn cài extension?** Amee vẫn chạy bằng sao chép – dán: Amee chép sẵn prompt kèm ngữ cảnh, bạn dán vào Gemini rồi dán câu trả lời ngược lại.

## Cách hoạt động

```mermaid
flowchart LR
  subgraph PC["Máy của bạn"]
    A["Amee (Electron)<br/>đọc dự án · chạy công cụ"]
    B["Bridge<br/>127.0.0.1:47821"]
    A <--> B
  end
  subgraph Browser["Chrome / Edge"]
    E["Extension<br/>Amee Bridge"]
    G["Tab Gemini Web<br/>(tài khoản của bạn)"]
    E <--> G
  end
  B <-- "long-poll + token" --> E
```

1. Bạn hỏi hoặc giao việc → Amee dựng prompt kèm các file liên quan (đã rào và gắn nhãn *dữ liệu không tin cậy*).
2. Extension nhận việc qua bridge cục bộ, điền vào Gemini, chờ câu trả lời và gửi về.
3. Ở chế độ Agent, Amee đọc các khối `gps-tool` trong câu trả lời, thực thi (đọc/sửa file, chạy lệnh, git…) rồi gửi kết quả cho lượt tiếp theo.

## Phím tắt

| Phím | Tác dụng |
|---|---|
| `Enter` · `Shift+Enter` | Gửi · xuống dòng |
| `@` | Ghim file vào ngữ cảnh |
| `Ctrl+Shift+A` | Đổi Chat ↔ Agent |
| `Ctrl+N` · `Ctrl+H` | Chat mới · lịch sử |
| `Ctrl+K` | Tìm file |
| `Ctrl+B` · `Ctrl+J` | Ẩn/hiện thanh trái · bảng phải |
| `Ctrl+1…4` | Tab Mã nguồn · Agent · Kết nối · Cài đặt |

## An toàn & quyền riêng tư

- **Dữ liệu chỉ đi tới tab Gemini của bạn** (hoặc CLI bạn chọn). `.env`, khoá, chứng chỉ và file trong `.gitignore` không bao giờ được gửi kèm.
- **Mọi thay đổi file có điểm khôi phục** lưu ngoài dự án. Có thể bật *Tự ghi file* / *Tự chạy lệnh*; lệnh nguy hiểm (xoá diện rộng, format, ép push, tải-và-chạy script…) **luôn** chờ bạn duyệt. Commit git và xem trước web luôn cần duyệt.
- **Git an toàn:** không bao giờ push/pull/reset; commit chỉ gồm file bạn chọn; hook tắt mặc định; chống cấu hình độc trong repo lạ.
- **Bridge cục bộ:** chỉ nghe trên `127.0.0.1`, token 256-bit; ghép nối chỉ nhận `Origin` của extension và luôn hỏi bạn trước.
- **Không rác trong dự án:** cài đặt, phiên đã lưu, tệp nhận về đều nằm trong thư mục dữ liệu ứng dụng.
- **Chống prompt injection:** nội dung file, kết quả lệnh, log, tệp đính kèm và quy tắc dự án đều được rào và đánh dấu không tin cậy.

<details>
<summary><b>Cấu trúc mã nguồn</b></summary>

```text
desktop/      Electron main (CommonJS, không dependency runtime)
  main.cjs        IPC, cửa sổ, nhiều phiên Agent/CLI
  bridge.cjs      HTTP 127.0.0.1: hàng đợi job, long-poll, ghép nối, đồng bộ model, nhận tệp
  agent*.cjs      vòng lặp Agent, giao thức gps-tool, system prompt, recap
  tools.cjs       công cụ đọc/sửa file, tìm kiếm, lệnh, git, xem trước web
  received.cjs    lưu tệp Gemini tạo ra (ngoài dự án, kiểm tra magic bytes)
  cli-*.cjs       Codex CLI / Antigravity CLI và hồ sơ đăng nhập
  remote*.        điều khiển từ điện thoại (LAN)
extension/    Chrome/Edge MV3: background, content (tự động hoá DOM Gemini), selectors, md
src/          React 19 + TypeScript (Vite): App, AgentPanel, CliWorkspace, GeminiTools, ...
tests/        node:test — agent, bridge, extension, selectors (chạy trên ảnh chụp DOM thật), ...
docs/         đóng gói, lộ trình, công cụ chẩn đoán DOM
```

</details>

## Phát triển

```powershell
npm test              # bộ test node:test (tests/*.test.cjs)
npm run typecheck     # tsc --noEmit (strict)
npm run build         # build giao diện bằng Vite
npm run package:win   # bộ cài Windows — xem docs/PACKAGING.md
```

Mọi tính năng mới cần có test; logic Agent được test bằng Gemini giả. Hướng dẫn chi tiết về kiến trúc và các bất biến an toàn nằm trong [CLAUDE.md](CLAUDE.md). Issue và pull request đều được chào đón.

## Giới hạn

- **Gemini Web không phải API:** khi Google đổi giao diện, bộ chọn DOM có thể vỡ. Nút *Kiểm tra bộ chọn* trên nhãn của extension giúp chẩn đoán; chế độ sao chép – dán luôn dùng được.
- **Phần thử nghiệm:** menu công cụ Gemini, tệp nhận về và tải ảnh vào Gemini mới được dựng theo cấu trúc trang thật, chưa chạy trọn vẹn trên mọi tài khoản/ngôn ngữ.
- **Ngữ cảnh là ước lượng** (~3,5 ký tự/token).
- **Bộ cài chưa ký số** (SmartScreen có thể cảnh báo) và chưa tự cập nhật.
- Tự động hoá giao diện web có thể không phù hợp điều khoản dịch vụ của nhà cung cấp — bạn tự chịu trách nhiệm khi sử dụng.

## Giấy phép

[MIT](LICENSE). Việc dùng Gemini Web, Codex CLI và Antigravity CLI tuân theo điều khoản của từng nhà cung cấp.
