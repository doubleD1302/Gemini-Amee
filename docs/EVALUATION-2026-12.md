# Đánh giá Amee — dự án mẫu, kết quả chạy thử, so sánh và hướng nâng cấp

Ngày: 2026-12-09 · Nhánh: `feature/cli-backends-full-auto` (có thay đổi chưa commit)

## Kiểm tra bản Windows 0.4.0 và Bridge 0.13.0

- `npm test` đạt 433/433. Có test cho hàng đợi Agent và CLI sau khi mở lại, bản sửa trong worktree, sửa file ngoài Agent sau lần test thành công, và hai hàm TypeScript trùng tên ở hai module.
- `npm run test:bridge` chạy extension thật với trang mô phỏng Gemini. Trình duyệt gửi 5 prompt, tải lại một tab, mở tab cạnh tranh và đóng băng tab. Bài thử mô phỏng 8 giờ ngủ, xác nhận Bridge nối lại đúng lượt và chỉ nhận một câu trả lời. Chuyển hẳn sang hội thoại khác trả về `send_uncertain`.
- `node --test tests/browser/packaged.cjs` chạy bản Windows đã đóng gói bằng hồ sơ tạm. Agent tra được định nghĩa ở module khác bằng TypeScript đi kèm, rồi khôi phục đúng mục trong hàng đợi sau khi thoát và mở lại app.

**Benchmark Gemini Web thật, 10/12/2026.** Chạy Chromium với hồ sơ khách và extension trong workspace, trên bản sao của `multi-base`. Bộ chạy chỉ tự duyệt lệnh shell `npm test`. Bộ chấm độc lập nằm ngoài dự án mẫu.

| Mốc đã chấm | Test nền | Test chặng tích lũy |
| --- | --- | --- |
| Chặng 1 | 24/24 | 5/5 |
| Chặng 2 | 24/24 | 11/11 |
| Kiểm tra lại trên đĩa sau chặng 4, gồm chức năng chặng 3 | 24/24 | 22/22 |
| Chặng 5 khi chạm giới hạn 25 lượt | 23/24 | 27/28 |
| Sau phản hồi về nhập CSV | 23/24 | 28/28 |
| Sau phản hồi về test HTTP dùng nhầm server | 24/24 | 28/28 |

Tiến trình đầu bị gián đoạn trước chặng 5. Chặng này tiếp tục từ cùng thư mục, trong hội thoại mới. Lần sửa cuối mất 4 lượt Gemini sau khi người kiểm tra chỉ ra test tạo dữ liệu và đọc dữ liệu trên hai server khác nhau. Kết quả cuối chứng minh chất lượng của dự án mẫu sau hai lần phản hồi. Mức tự chủ qua một đêm liên tục vẫn cần đo riêng.

## 1. Cách làm

- **Dự án mẫu** `sample-todo` (Node, nằm ngoài repo, trong thư mục nháp của phiên): `TodoList` với một lỗi cố ý (`pendingCount()` đếm cả việc đã xong), một test đang đỏ, một dev server HTTP, một `.env` chứa "bí mật" giả, và git repo.
- **Tác vụ chuẩn** dùng cho mọi backend: *sửa `pendingCount`, thêm `remove(id)` kèm test, cập nhật script test, chạy test cho tới khi qua.*
- **Bốn lớp kiểm tra**:
  1. Bộ test của repo, `tsc`, `vite build`.
  2. Kịch bản đầu-cuối Agent: `AgentRunner` + công cụ thật + git/tiến trình thật trên dự án mẫu. Chỉ có "Gemini" là giả (trả lời theo kịch bản, có cố ý mắc lỗi).
  3. Phiên CLI thật (Codex, agy) qua `CliService` với cùng tác vụ.
  4. Giao diện React ở bản dev (Studio giả) trong trình duyệt, và đo RAM của phiên Amee đang chạy.

## 2. Kết quả

### 2.1 Bộ test, kiểu, build

| Hạng mục | Kết quả |
|---|---|
| `npm test` | 399/400 lần đầu. Test hỏng: `docs/diagnose-gemini-dom.js` lệch so với `selectors.js`. Đã chạy lại `node scripts/make-diagnostic-snippet.cjs`, nay **400/400** |
| `npx tsc --noEmit` | Qua |
| `npx vite build` | Qua (cảnh báo chunk lớn) |

### 2.2 Kịch bản đầu-cuối Agent (Gemini giả, mọi thứ khác thật) — 21/22 qua

Đã chạy với "Tự ghi file" và "Tự chạy lệnh" đều bật (mặc định hiện tại).

| Tính năng | Kết quả |
|---|---|
| Nhiều tool trong một tin nhắn (plan + list_dir + search_code + read_file) | ✅ |
| `search_code` (BM25) tìm đúng `src/todo.js` | ✅ |
| Đọc `.env` bị chặn | ✅ |
| Kế hoạch (`plan`) được ghi và cập nhật | ✅ |
| Tự áp dụng `edit_file` / `write_file` / `delete_file`, mỗi thay đổi có checkpoint | ✅ (4 checkpoint) |
| `run_command` tự chạy ở chế độ toàn quyền, kết quả test quay về model | ✅ |
| Khối gps-tool sai định dạng → báo lỗi để model viết lại | ✅ |
| `SEARCH` không khớp → lỗi rõ ràng, file không bị đổi | ✅ |
| Tính năng mới + test mới chạy qua (pass 3 / fail 0) | ✅ |
| `process_start` dev server | ⚠️ **Phát hiện**, xem bên dưới |
| `process_logs` + `process_stop` | ✅ |
| `git_status` / `git_diff` | ✅ |
| `git_commit` luôn chờ duyệt; commit được tạo sau khi duyệt | ✅ |
| Lệnh nguy hiểm (`git reset --hard`) vẫn chờ duyệt dù đang toàn quyền; từ chối thì không chạy | ✅ |
| `finish` → tin nhắn "Đã hoàn thành" | ✅ |
| Hoàn tác checkpoint khôi phục file đã xoá | ✅ |
| Đo ngữ cảnh theo nguồn; phiên lưu ngoài dự án | ✅ |

**Phát hiện — `process_start` trả về quá sớm.** `TerminalManager.waitForOutput` ([desktop/terminal.cjs:141](../desktop/terminal.cjs:141)) trả về 400 ms sau dòng đầu ra *đầu tiên*. Với `npm run dev`, đó là dòng giới thiệu của npm (`> sample-todo@1.0.0 dev`). Model không thấy dòng `listening on http://localhost:5179`, nên phải tốn thêm một lượt `process_logs`. Mỗi lượt qua Gemini Web tốn vài giây.

**Chi phí ngữ cảnh.** 11 lượt gửi, lượt đầu 7 432 ký tự (≈ 2,1k token). Trong đó mô tả tool chiếm 5 112 ký tự và system prompt 2 100 ký tự. Phần mô tả tool lặp lại mỗi khi mở chat mới (khi recap hoặc đổi ngôn ngữ).

### 2.3 Backend CLI thật (cùng tác vụ, mỗi backend một bản sao dự án)

| Backend | Thời gian | Kết quả `npm test` | Ghi chú |
|---|---|---|---|
| Codex (`codex:dev`, effort low) | **37 s** | 4 pass / 0 fail | 5 lượt dùng tool, 84k token vào (74k từ cache) |
| agy (`agy:account1`, model mặc định) | **75 s** | 5 pass / 0 fail | 12 lượt dùng tool, viết thêm test |

Cả hai đều hoàn thành mà không cần can thiệp. Chế độ CLI của Amee hiệu quả ngang chính các CLI đó, vì nó chạy đúng agent của chúng.

### 2.4 Giao diện và tài nguyên

- **Bản dev (Studio giả, cửa sổ 800×600):** không có lỗi console. Chuyển Chat ↔ Agent, thẻ duyệt có diff, khung Kế hoạch và bảng Ngữ cảnh (popover) đều hiển thị đúng. Có hai hạn chế:
  - `src/dev/mockStudio.ts` không mô phỏng duyệt/từ chối, nên bấm "Duyệt" không đổi gì. Vì vậy không kiểm được luồng tương tác bằng bản dev.
  - Ở 800 px, ba cột cùng mở khiến cột giữa chỉ còn khoảng 330 px. Nên tự thu thanh trái/phải khi cửa sổ hẹp.
- **RAM thật** của phiên Amee đang chạy (bộ nhớ riêng): main 83 MB, GPU 113 MB, renderer 78 MB, network 14 MB, **tổng ≈ 288 MB**. Con số này bình thường với Electron.

### 2.5 Agent qua Gemini Web THẬT (lần đầu chạy đầu-cuối)

Chạy trên Amee đang mở của người dùng (bản dev, Electron thật), Chrome thật, extension 0.12.0, model **Carbon**, cấp độ tư duy **Cao**. Bật "Tự ghi file" và "Tự chạy lệnh". Dự án là một bản sao còn lỗi của `sample-todo`, giao đúng tác vụ chuẩn.

**Kết quả: HOÀN THÀNH, đúng và sạch.** Kiểm lại độc lập: `npm test` 5 pass / 0 fail. `pendingCount` dùng `filter(i => !i.done)`, `remove(id)` ném `not found`, có 3 test cho `remove` (kể cả xoá việc đã xong và xoá hai lần), script test chạy cả hai file. Không cần can thiệp vào code.

Mốc thời gian (lấy từ phiên đã lưu, tính từ lúc giao việc):

| Mốc | Thời điểm | Ghi chú |
|---|---|---|
| Giao việc | 0 s | Extension đã ngắt; Agent rơi về chế độ chép/dán tay |
| Người dùng mở lại tab Gemini | ≈ 100 s | |
| Lượt 1: `plan` + 4 × `read_file` | 111 s | |
| "Tab Gemini đang ở cuộc trò chuyện khác" → mở chat mới kèm recap | 112 s | Mất một lượt |
| Lượt 1 lặp lại, **giống hệt từng chữ** | 118 s | Chỉ 6 s sau, nghi bắt nhầm câu trả lời cũ (xem bên dưới) |
| Lượt 2: 2 × `edit_file` + `write_file` + `run_command npm test` | 312 s | 194 s; luồng stream đứng ~1,5 phút khi tab Chrome nằm nền |
| Lượt 3: `finish` | 385 s | 73 s cho một tin nhắn ngắn |

- **Thời gian hữu ích** (từ lúc tab sẵn sàng): **≈ 285 s (4,75 phút)**, 3 lượt Gemini thật, ngữ cảnh 20,8k ký tự ≈ 6k token (riêng recap 4,8k ký tự).
- **So với CLI** cùng tác vụ: Codex 37 s, agy 75 s. Chất lượng kết quả ngang nhau, **tốc độ chậm hơn 4–8 lần**.
- Thời gian này cộng cả hai yếu tố bất lợi: cấp độ tư duy **Cao** và tab chạy nền. Nên đo lại với tư duy Thấp và tab ở trước.

**Lỗi và vấn đề phát hiện khi chạy thật:**

1. **Đèn kết nối báo sai khi Gemini trả lời lâu** (đã xác nhận trong mã). Đang có job thì `content.js` không gọi `/v1/next` (`poll()` trả `'busy'`, [extension/content.js:843](../extension/content.js:843)). `/v1/result` thì không cập nhật `lastSeen` ([desktop/bridge.cjs:635](../desktop/bridge.cjs:635)). Hệ quả: câu trả lời dài hơn 30 s (`connectGraceMs`) thì góc phải chuyển "Thủ công", dù dữ liệu vẫn đang chảy về. Đã quan sát nhiều lần. **Cách sửa:** cập nhật `lastSeen` cho mọi yêu cầu đã xác thực có header `X-GPS-Extension-Version` (`/v1/result`, `/v1/file`, `/v1/ui`).
2. **Tab nền làm đứng luồng stream**: số ký tự đứng ở 2 463 hơn một phút rồi mới về đủ. Đúng với rủi ro ghi trong CLAUDE.md ("chưa thấy chạy thật trên tab nền").
3. **Lệch cuộc trò chuyện ngay lượt đầu**: người dùng mở tab mới nên tab ở chat khác. Amee đúng khi mở chat mới kèm recap, nhưng mất một lượt và gửi lại 4,8k ký tự recap.
4. **Nghi bắt nhầm câu trả lời cũ**: sau khi mở chat mới, chỉ 6 s đã có câu trả lời giống hệt câu trước, kể cả các khối `read_file`. Gemini ở tư duy Cao khó trả lời lại y hệt trong 6 s. Nhiều khả năng extension đọc câu trả lời cuối của trang trước khi chat mới hiện ra. Lần này vô hại (chỉ đọc file), nhưng nếu câu cũ chứa `edit_file`/`run_command` thì thao tác có thể bị chạy hai lần. **Cần điều tra trước tiên.**
5. **Khi extension ngắt lúc giao việc**, Agent lặng lẽ chuyển sang chép/dán tay. Đường dự phòng thì tốt, nhưng thiếu thông báo rõ kiểu "Extension không phản hồi — mở/tải lại tab Gemini".
6. **Chữ sai trên màn hình phiên Agent mới**: vẫn ghi "lệnh terminal luôn hỏi bạn trước", trong khi "Tự chạy lệnh" đang bật.

**Đã sửa (cùng ngày, 408/408 test, `tsc` và build qua, kịch bản đầu-cuối 22/22):**
- Lỗi 1 (đèn kết nối): mọi yêu cầu của extension đều cập nhật `lastSeen`.
- Lỗi 4 (bắt nhầm câu trả lời cũ): sửa theo hai lớp.
  - Mỗi lần giao job có **mã thuê** riêng. Tab cũ bị từ chối khi báo kết quả, và phải "claim" lại ngay trước khi điền prompt.
  - Extension bỏ qua các khối trả lời đã có trên trang trước khi gửi.
  - Agent **không chạy lại** câu trả lời trùng từng chữ với lượt trước. Nguyên nhân gốc chưa được chứng minh; cơ chế khả dĩ nhất là tab nền bị đóng băng rồi tỉnh lại sau khi job đã được giao cho tab khác.
- Lỗi 5: khi extension không phản hồi lúc đang chờ, phiên Agent hiện thông báo kèm nút "Mở tab Gemini".
- Lỗi 6: chữ giới thiệu theo đúng công tắc "Tự chạy lệnh".
- `process_start` (mục 2.2): chờ tới dòng "sẵn sàng" hoặc tới khi đầu ra lặng.
- **Chưa làm:** lỗi 2 (tab nền) và lỗi 3 (lệch cuộc trò chuyện ở lượt đầu) cần đo lại trên Gemini thật. Extension 0.12.1 cần được nạp lại trong Chrome.

### 2.6 Tác vụ dài (SPEC.md) — sau khi sửa P0

Tác vụ: nâng dự án todo thành ứng dụng hoàn chỉnh theo một `SPEC.md` khoảng 5,8k ký tự:
- `TodoList` có mức ưu tiên, hạn chót, tag, lọc/sắp xếp, việc quá hạn, thống kê, lưu/khôi phục JSON, 6 loại lỗi với thông điệp chính xác;
- lưu file nguyên tử;
- API HTTP 8 route;
- CLI;
- ít nhất 20 test, README, `.gitignore`.

Prompt giống nhau cho mọi backend: *"Thực hiện toàn bộ yêu cầu trong SPEC.md… Làm cho tới khi npm test qua hết. Không commit."* Chấm bằng **24 test ẩn** (agent không thấy). Dự án gốc được 1/24, bản cài đặt mẫu 24/24.

| Backend | Thời gian | Điểm ẩn | `npm test` của agent | Ghi chú |
|---|---|---|---|---|
| Codex CLI (`dev`, effort low) | **163 s** | **24/24** | 26 pass | 13 lượt dùng tool |
| agy CLI (`account1`) | **234 s** | **24/24** | 22 pass | 18 lượt dùng tool |
| **Amee → Gemini Web** (Carbon, tư duy Trung bình, tab ở cửa sổ riêng) | **459 s** | **24/24** | 25 pass | 7 lượt Gemini, 0 lỗi định dạng, 0 lần mất kết nối, 0 lần mở chat mới, ngữ cảnh 86k ký tự ≈ 25k token (6% ngân sách) |

Diễn biến phía Gemini Web (giây tính từ lúc giao việc):

| Mốc | Diễn biến |
|---|---|
| 14 s | Lập kế hoạch + đọc 5 tệp |
| 32 s | Đọc lại `SPEC.md`, vì kết quả lần đầu bị cắt (xem phát hiện bên dưới) |
| 245 s | Một tin nhắn ghi cả 4 tệp nguồn + `.gitignore` + `package.json` (lượt dài nhất, 213 s) |
| 358 s | README + 4 tệp test |
| 416 s | Bổ sung test, chạy `npm test` |
| 429 s | Tự sửa script test (lỗi `node --test test` trên Windows), chạy lại |
| 459 s | `finish` |

**Kết luận:** với tác vụ cỡ này, chất lượng **ngang** agy và Codex (cùng 24/24). Tốc độ **chậm hơn agy khoảng 2 lần, chậm hơn Codex khoảng 2,8 lần**. Lần chạy ngắn trước chậm 4–8 lần chủ yếu vì tab nền và lỗi kết nối, giờ đã hết.

Chưa kiểm được: một phiên thật sự dài, hàng chục lượt có mở chat mới kèm recap. Gemini gom thao tác rất mạnh nên xong tác vụ này chỉ trong 7 lượt.

**Phát hiện mới — kết quả tool bị chia đều ngân sách.** `formatToolResults` ([desktop/agent-protocol.cjs:132](../desktop/agent-protocol.cjs:132)) chia đều 28 000 ký tự cho mọi kết quả trong một tin nhắn. Lượt đầu có 6 kết quả nên mỗi cái chỉ được ~4 600 ký tự. `SPEC.md` (5,8k ký tự kèm số dòng) bị cắt mất phần giữa, dù các kết quả khác rất ngắn, và Gemini phải tốn thêm một lượt để đọc lại. **Đã sửa** (`allocateBudget`, kiểu "rót nước"): kết quả ngắn lấy đúng phần cần, phần dư dồn cho kết quả dài. Có test hồi quy: một tệp 6,5k ký tự đi cùng 5 kết quả ngắn không còn bị cắt.

### 2.7 Phiên dài nhiều chặng — 5 yêu cầu nối tiếp trong một phiên, ép chuyển chat

Điểm xuất phát chung là kết quả todo-pro (24/24) của Codex. Tôi giao **5 chặng nối tiếp trong CÙNG một phiên**, mỗi chặng dựa trên mã của chặng trước:
1. dự án;
2. việc lặp lại (cộng ngày, ngày cuối tháng);
3. tìm kiếm không dấu + thao tác hàng loạt tất-cả-hoặc-không;
4. hoàn tác 20 bước;
5. xuất/nhập CSV theo RFC 4180.

Mỗi chặng là một file `specs/stage-N.md`, chỉ được chép vào dự án khi tới chặng đó. Prompt chặng nào cũng giống nhau: *"Thực hiện yêu cầu trong specs/stage-N.md. Giữ mọi tính năng cũ; npm test phải qua hết. Không commit."*

Cách chấm:
- 28 test ẩn **cộng dồn**: sau chặng N chạy test của các chặng 1..N;
- cộng 24 test ẩn của SPEC gốc, để bắt lỗi làm hỏng tính năng cũ;
- bản cài đặt mẫu được 28/28, điểm xuất phát được 0/28.

Với Amee, ngân sách ngữ cảnh tạm hạ xuống **20k token** để ép chuyển chat nhiều lần. agy và Codex dùng cơ chế nén ngữ cảnh riêng của chúng.

| Chặng (điểm cộng dồn) | Codex CLI | agy CLI | **Amee → Gemini Web** |
|---|---|---|---|
| 1 | 5/5 · 91 s | 5/5 · 181 s | 5/5 · 21 phút |
| 2 | 11/11 · 79 s | 11/11 · 150 s | 11/11 · 16 phút |
| 3 | 17/17 · 92 s | 17/17 · 136 s | 17/17 · 14 phút |
| 4 | 22/22 · 97 s | 22/22 · 110 s | 22/22 · 6 phút |
| 5 | 28/28 · 123 s | 28/28 · 139 s | **28/28** · 43 phút |
| Test cũ (SPEC gốc) | 24/24 ở mọi chặng | 24/24 | 24/24 |
| Tổng | **8 phút** | **12 phút** | **≈ 99 phút**, 46 lượt, **5 lần chuyển chat** |

Thời gian của Amee gồm cả các lần kẹt kể ở dưới, khoảng 30 phút.

**Đã kiểm chứng:**
- Phiên dài qua Gemini Web cho kết quả đúng ngang agy/Codex, không lần nào làm hỏng tính năng cũ.
- Sau mỗi lần chuyển chat, Gemini làm tiếp đúng việc chỉ dựa vào bản tóm tắt do ứng dụng ghi.
- Ngay cả khi tab Gemini bị đổi giữa chừng (Chrome → Edge → tab Chrome mới), Amee tự gửi bản tóm tắt vào chat mới (`conversation_mismatch`) và làm tiếp.
- Thông báo "Extension không phản hồi… Mở tab Gemini" hiện đúng trong cửa sổ Electron thật.

**Phải can thiệp tay 7 lần:**

| # | Chuyện gì xảy ra | Tình trạng |
|---|---|---|
| 1–2 | **Lỗi extension: mỗi lần mở chat mới đều kẹt.** Vòng `capture()` chạy mỗi 300 ms ngay khi nhận job, nhưng vẫn dùng mốc "câu trả lời cũ" của job TRƯỚC. Trong lúc extension mở chat mới, nó đọc câu trả lời cuối của lượt trước và báo `streaming`. `claim` sau đó thấy job không còn `dispatched` nên trả `stale`, tab bỏ job mà không gửi prompt. Job treo 2 phút rồi lỗi với chữ cũ. Mọi lần chuyển chat đều dính. Có lẽ đây cũng là nguyên nhân thật của lỗi 4 ở mục 2.5. | **Đã sửa:** extension 0.12.2 chỉ đọc câu trả lời sau khi đã gửi prompt; `ensureNewChat` đòi trang trống *ổn định*; bridge bỏ qua `sent`/`streaming`/`final` đến trước `claim`. Có test hồi quy. |
| 3 | Gemini trả câu từ chối mặc định "Tôi là một mô hình ngôn ngữ nên điều đó nằm ngoài mục đích…" giữa chừng. Amee coi là câu hỏi cho người dùng và dừng. | **Đã sửa:** `classifyBrokenReply` (`canned_refusal`) tự nhắc tại chỗ ở lần 1, mở chat mới kèm recap ở lần 2 (hoặc ngay khi chat ≥ 55k ký tự) mà không ghi đè `ledger.lastNote`. Có test. |
| 4 | Gemini **chép lại nguyên văn** tin nhắn kết quả tool (6 025 ký tự, nằm trong `model-response`), Amee dừng chờ. | **Đã sửa:** `classifyBrokenReply` (`echoed_prompt`) tự nhắc Gemini tiếp tục / mở chat mới kèm recap khi lặp lại. Có test. |
| 5–6 | **Lỗi extension: Gemini trả về khung trống** (suy nghĩ xong, không có chữ). Extension giữ job mãi: tab ngừng hỏi việc, Amee báo mất kết nối, "Thử lại" cũng treo. Lúc 12:40 tab Chrome tưởng như bị đơ cũng là vì lỗi này. Phải mở tab Gemini mới. Lần đầu mở bằng nút trong Amee thì vào trình duyệt mặc định là Edge, khiến chặng 3 (từ lúc đổi tab) và chặng 4 chạy bằng **model Neon**. | **Đã sửa & gia cố:** extension 0.12.3–0.12.4 báo `empty_response` khi nút Dừng *hoặc* khung suy nghĩ tắt 15 s không chữ, hạ `giveUpNoText` xuống 3 phút (< watchdog 4 phút), bridge trả `stale` nếu job đã chốt lỗi; Agent mở chat mới kèm recap khi `empty_response` xảy ra lúc hội thoại đã dài; nút "Mở tab Gemini" mở đúng trình duyệt đã ghép nối (`lastBrowser`). Có test. |
| 7 | Trình duyệt thứ hai (Edge) cũng có extension nên cùng hỏi việc, hai trình duyệt giành job. | **Đã sửa:** extension 0.12.4 gửi `clientId` theo từng tab; bridge ghim phiên và đồng bộ model vào tab đang chạy (`clientAffinityMs`), cảnh báo khi có >1 tab/trình duyệt mở extension, và tự chuyển dự phòng khi tab chủ đóng. Có test. |

**Quan sát về ngữ cảnh:**
- Trong chat mới còn ngắn, mỗi lượt Gemini chỉ mất khoảng 10–20 s. Khi hội thoại dài (60–80k ký tự), mỗi lượt mất 3–5 phút và hay trả lời hỏng hơn (ba lần hỏng đều xảy ra khi hội thoại đã ≥ 60k ký tự).
- Bản tóm tắt chỉ ghi file nào đã sửa, không ghi nội dung. Vì vậy sau mỗi lần chuyển chat, Gemini dùng 1–3 lượt đọc lại mã, và `read_file` bị cắt nên phải đọc nhiều lần.

**Kết luận:** về chất lượng, Amee qua Gemini Web **đã làm được phiên dài nhiều chặng** (28/28, ngang agy). Về độ tự chủ thì **chưa ngang**: agy và Codex chạy 5 chặng không cần ai đụng vào, còn Amee cần 7 lần can thiệp. 4 lần trong số đó do lỗi extension, đã sửa; 3 lần còn lại do Gemini trả lời hỏng, Amee chưa tự xử lý.

### 2.8 Vẫn CHƯA kiểm được

- Hộp thoại ghép nối extension (lần này extension đã ghép sẵn), điều khiển từ điện thoại, thông báo Windows.
- Đổi model/cấp độ tư duy bằng extension, công cụ tạo ảnh/video, tải ảnh lên Gemini.

## 3. So sánh với các app agent khác

Đối thủ chính:
- **Antigravity:** IDE dựa trên VS Code, có Agent Manager điều phối nhiều agent, trình duyệt tích hợp cho agent bấm/điền/đọc console, và "artifacts" (kế hoạch, walkthrough, ảnh chụp, bản ghi trình duyệt).
- **Cursor, Windsurf:** IDE có tab-complete và agent.
- **Claude Code, Codex CLI:** agent dòng lệnh/desktop, có MCP, hooks, subagent, worktree, tạo PR.
- **Cline/Roo:** extension VS Code, có MCP, đọc lỗi từ panel Problems.

| Khía cạnh | Antigravity / Cursor / Claude Code | Amee (Gemini Web) | Mức thiệt |
|---|---|---|---|
| Đường truyền model | API, function calling gốc | Tự động hoá DOM + giao thức văn bản; dễ vỡ khi Gemini đổi giao diện, có rủi ro ToS | **Cao** |
| Độ trễ | Một lần gọi API | Đã đo, tác vụ dài (24 test ẩn): Gemini Web 459 s so với agy 234 s, Codex 163 s. Cùng 24/24, chậm hơn agy ~2 lần. Lần đo ngắn trước (tab nền, tư duy Cao) chậm 4–8 lần | **Trung bình** (đã đo) |
| Bám định dạng tool | Có cấu trúc, gần như không lỗi | Phụ thuộc model tự viết khối `gps-tool`, chồng lên system prompt riêng của Gemini Web; có retry ≤2 | Trung bình–cao |
| Nhiều tool/lượt | Có | **Có** (đã kiểm) | Ngang |
| Checkpoint/hoàn tác | Có | Có, mỗi thay đổi một checkpoint | Ngang |
| Duyệt + chế độ toàn quyền | Có | Có, lệnh nguy hiểm vẫn hỏi | Ngang |
| MCP / mở rộng công cụ | Có (Claude Code, Cursor, Cline, Codex) | **Không** | Cao |
| Agent song song | Agent Manager / subagent / worktree / cloud | 3 phiên, **chung thư mục làm việc** và chung một tab Gemini | Cao |
| Trình duyệt cho agent | Antigravity, Cursor: bấm/điền/đọc console | Chỉ mở localhost + chụp màn hình (có duyệt) | Trung bình |
| Chẩn đoán ngôn ngữ (LSP/tsc) | IDE đọc lỗi trực tiếp | Không; model phải tự chạy lệnh | Trung bình |
| Tab-complete trong editor | Có | Không | Trung bình (Amee không nhắm IDE) |
| Báo cáo cho người duyệt | Walkthrough, ảnh, bản ghi | Kế hoạch + "Đã hoàn thành" + chip file + diff | Thấp–trung bình |
| Tích hợp GitHub (PR, CI) | Codex/Claude Code/Copilot tạo PR | Không push/PR theo thiết kế | Thấp (chủ ý) |
| Quản lý ngữ cảnh | Token thật, nén có kiểm soát | Ước lượng ký tự/3,5; recap sang chat mới. Đã đo phiên 5 chặng, 5 lần chuyển chat: vẫn 28/28, nhưng mỗi lần chuyển tốn 1–3 lượt đọc lại mã | Trung bình |
| Chi phí | Gói trả phí / API | Dùng gói Gemini Web sẵn có, Google Search sẵn trong Gemini | **Amee lợi** |
| Gom nhiều backend | Mỗi app một hệ | Gemini Web + Codex + agy, nhiều profile, điều khiển từ điện thoại | **Amee lợi** |

**Tóm lại:** ở chế độ CLI, Amee mạnh ngang Codex/agy (đã đo). Chế độ Gemini Web đã làm đúng cả tác vụ dài (24/24 test ẩn) và phiên 5 chặng có ép chuyển chat (28/28), ngang agy và Codex về chất lượng. Nhưng phiên 5 chặng còn cần 7 lần can thiệp tay: 4 lần do lỗi extension (đã sửa), 3 lần do Gemini trả lời hỏng. Ở chế độ Gemini Web, khoảng cách với Antigravity nằm ở đường truyền và khả năng mở rộng (MCP, song song, trình duyệt), không nằm ở các tính năng an toàn hay hoàn tác. Hai mảng này Amee đã ngang hoặc tốt hơn.

## 4. Hướng nâng cấp (theo thứ tự ưu tiên)

### P0 — Sửa các lỗi lộ ra khi chạy thật, rồi đo lại
0. **Đã chạy tác vụ chuẩn qua Gemini Web thật** (mục 2.5): hoàn thành đúng, chậm hơn CLI 4–8 lần. Cần làm ngay:
   - **Điều tra nghi vấn bắt nhầm câu trả lời cũ sau khi mở chat mới** (mục 2.5, lỗi 4). Extension chỉ nên nhận câu trả lời xuất hiện *sau* lúc gửi, ví dụ đếm số khối trả lời trước khi gửi và chờ đúng khối mới, cộng thêm kiểm tra URL cuộc trò chuyện. Rủi ro: thao tác ghi/chạy lệnh bị thực hiện hai lần.
   - **Sửa đèn kết nối**: `/v1/result`, `/v1/file`, `/v1/ui` cũng cập nhật `lastSeen` (mục 2.5, lỗi 1). Có test.
   - **Thông báo rõ khi extension không phản hồi lúc giao việc**, kèm nút mở tab Gemini, thay vì lặng lẽ chuyển sang chép/dán tay.
   - **Sửa chữ "lệnh terminal luôn hỏi bạn trước"** để khớp với công tắc "Tự chạy lệnh".
   - **Đo lại** với tư duy Thấp/Trung bình và tab Gemini ở cửa sổ riêng phía trước, để tách độ trễ của model khỏi độ trễ do tab nền.
1. **Lặp lại phép đo** sau mỗi bản sửa: tỉ lệ hoàn thành, số lượt, giây/lượt, số lần sai định dạng, số lần phải can thiệp.
2. **Bộ đếm cục bộ trong app** (không gửi đi đâu): giây/lượt, tỉ lệ retry định dạng, số lần recap. Hiển thị trong bảng Ngữ cảnh, để mọi tối ưu sau này có số liệu.
3. **Sửa `process_start`**: chờ tới khi đầu ra *im lặng* khoảng 800 ms, hoặc tới khi thấy URL `localhost`/"ready"/"listening", thay vì 400 ms sau dòng đầu tiên. Có test.
4. **Studio giả có trạng thái** (duyệt/từ chối/tiến lượt), để kiểm được luồng UI bằng trình duyệt mà không cần Electron.

### P1 — Giảm số lượt và tăng độ tin cậy ở chế độ Gemini Web
4a. **Tự xử lý câu trả lời hỏng của Gemini** (mục 2.7): câu từ chối mặc định giữa nhiệm vụ, hoặc câu trả lời chứa lại `[TOOL RESULT` / phần mở đầu prompt của Amee, thì tự nhắc Gemini một lần (như retry định dạng) thay vì dừng chờ người dùng.
4b. **Bản tóm tắt khi chuyển chat kèm "bản đồ mã"**: chữ ký hàm/route của các file đã sửa (vài trăm ký tự), để Gemini không phải đọc lại cả file sau mỗi lần chuyển. Nới `read_file` khi chỉ đọc một file.
4c. **Ngân sách ngữ cảnh mặc định nên nhỏ** (khoảng 20–30k token): chat ngắn trả lời nhanh hơn 10 lần và ít hỏng hơn. Cần đo thêm điểm cân bằng với số lần đọc lại.
4d. **Nút "Mở tab Gemini" mở đúng trình duyệt đã ghép nối** (hoặc cảnh báo khi có hai trình duyệt cùng hỏi việc), thay vì trình duyệt mặc định.
5. **Tự kiểm tra sau mỗi loạt sửa**: dùng lệnh `test`/`typecheck` mà `project-hints` đã suy ra, tự chạy và đính kết quả vào lượt kế tiếp. Model không phải tự gọi `run_command` nữa, giảm khoảng 1 lượt mỗi vòng sửa.
6. **Rút gọn mô tả tool** (5,1k ký tự/chat mới): giữ đầy đủ các tool hay dùng, các tool hiếm (preview, process_send, git_commit…) chỉ ghi một dòng kèm `help: <tool>` để xem cú pháp.
7. **Định tuyến tác vụ**: tác vụ nhiều bước gợi ý chạy bằng CLI (đã đo nhanh và chắc), còn Gemini Web dùng cho hỏi đáp, phân tích, tạo ảnh/video, Deep Research.
8. **Git worktree cho mỗi phiên song song**: mỗi phiên `s2`/`s3` làm trong worktree riêng (thư mục ngoài dự án) để không ghi đè nhau. Gộp lại bằng thao tác có duyệt.
9. **MCP client** (stdio, cấu hình ngoài dự án, mỗi server phải được duyệt): ánh xạ tool MCP thành `gps-tool`, mặc định kind `exec` (cần duyệt). Đây là đúng tinh thần chat-on-steroids và là khoảng trống lớn nhất so với Claude Code/Cursor/Cline.

### P2 — Tiến gần Antigravity
10. **Agent trình duyệt cho localhost**: mở rộng `web-preview` với `click`/`type`/`read_console`, chỉ localhost, mỗi thao tác có duyệt (hoặc theo chế độ toàn quyền nhưng vẫn chỉ localhost).
11. **Walkthrough khi `finish`**: gom diff + kết quả test + ảnh chụp xem trước thành một thẻ duyệt, giống artifacts của Antigravity.
12. **Chẩn đoán TypeScript/ESLint nền** sau khi ghi file, đưa lỗi mới phát sinh vào lượt kế tiếp. Rẻ hơn LSP đầy đủ.
13. **UI hẹp**: tự thu thanh trái/phải dưới khoảng 1000 px.

### Không khuyến nghị
- **Tab-complete trong editor qua Gemini Web**: độ trễ của đường truyền DOM không phù hợp.
- **Thêm Gemini API** làm backend thứ tư: nhanh và chắc nhất, nhưng trái nguyên tắc "không có API key Gemini". Chỉ nên cân nhắc nếu người dùng chủ động muốn, dưới dạng tuỳ chọn.

## Nguồn (tính năng Antigravity)
- [Google Developers Blog — Build with Google Antigravity](https://developers.googleblog.com/en/build-with-google-antigravity-our-new-agentic-development-platform/)
- [Thoughtworks Radar — Google Antigravity](https://www.thoughtworks.com/radar/tools/google-antigravity)
- [The New Stack — Antigravity is Google's new agentic development platform](https://thenewstack.io/antigravity-is-googles-new-agentic-development-platform/)
