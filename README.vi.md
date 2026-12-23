<div align="center">

<img src="public/favicon.svg" width="80" height="80" alt="Logo Amee">

# Amee

**Trợ lý lập trình trên máy tính dùng Gemini Web**

Hỏi về mã nguồn, xem các thay đổi do Agent thực hiện, hoặc chạy Codex, Antigravity hay OpenCode CLI trong cùng một dự án. Amee dùng phiên Gemini Web đang mở trong trình duyệt của bạn.

[![Tải cho Windows](https://img.shields.io/badge/T%E1%BA%A3i%20cho%20Windows-GitHub%20Releases-A5A3F2?style=for-the-badge)](https://github.com/doubleD1302/Gemini-Amee/releases/latest)

[English](README.md) · Tiếng Việt · [Tải mã nguồn ZIP](https://github.com/doubleD1302/Gemini-Amee/archive/refs/heads/main.zip)

</div>

## Amee làm được gì

| Chế độ | Cách dùng |
| --- | --- |
| **Chat** | Hỏi đáp chỉ đọc về dự án. Amee chọn file liên quan và bạn có thể ghim thêm bằng `@file` hoặc `@thư_mục/`. Khi chọn thư mục, ô chat hiện số file được chọn, số bị lược trong chỉ mục và số ký tự dự kiến gửi. Xem các bước suy nghĩ Gemini hiển thị và bấm gửi câu hỏi gợi ý khi có. |
| **Agent** | Giao việc nhiều bước cho Gemini. Amee hiện kế hoạch và diff, tạo điểm hoàn tác và hỗ trợ tối đa ba phiên Agent song song. |
| **CLI** | Chạy Codex CLI, Antigravity CLI hoặc OpenCode CLI trong thư mục dự án, với hồ sơ riêng và thông tin hạn mức. Amee hiện kế hoạch của CLI, ký hiệu tạo, sửa, xoá, đổi tên cho từng file cùng số dòng thêm và bớt. Khi một hồ sơ hết hạn mức, việc được chuyển sang hồ sơ khác cùng loại. |
| **Studio** | Làm tài nguyên game: model 3D low-poly, ảnh và sprite 2D, texture, hoạt hình. Sửa bằng tay hoặc nhờ CLI làm, rồi xuất cho Godot, Unity, Unreal, three.js hoặc Blender. |

Khi **Agent** hoặc **CLI** đưa ra các phương án, bấm một nút dưới câu hỏi để gửi ngay lựa chọn trong cùng phiên. Bản nháp và tệp đang chờ gửi vẫn nằm trong ô nhập. Bạn cũng có thể tự gõ câu trả lời.

Khi mở lại dự án, chọn **Tiếp tục phiên trước** để xem chặng đang làm và các chặng còn chờ. Worktree riêng giữ bản sửa qua lần đóng app. Trong CLI, dùng **Chạy tiếp** để tiếp tục hàng đợi. Khi Agent hoàn thành chặng có sửa mã, thẻ kết quả liệt kê các lệnh kiểm tra đã đạt. Với JavaScript và TypeScript, Agent có thể tìm định nghĩa và các nơi sử dụng ký hiệu theo vị trí dòng, cột.

Khi Gemini, Agent hoặc CLI đang làm việc, bạn vẫn gửi được tin nhắn: **Gửi ngay** ngắt việc đang chạy để gửi liền, **Xếp hàng** chờ việc hiện tại xong rồi tự gửi. `Ctrl+Enter` gửi theo cách còn lại.

Chọn **Tiếng Việt hoặc English** cho giao diện desktop chính và đặt ngôn ngữ Gemini trả lời riêng trong **Cài đặt → Ngôn ngữ**. Một số nhãn trong bảng Agent, Git, Terminal, CLI, Hướng dẫn và giao diện điện thoại vẫn dùng tiếng Việt.

Vào **Cài đặt → Lối tắt** để gán lại phím hoặc bấm **Ctrl+/** để xem các phím đang dùng. Mặc định **Ctrl+K** tìm file, **Ctrl+N** mở chat mới và **Ctrl+Shift+A** chuyển giữa Chat và Agent.

Mở mục **Dự án** ở thanh bên để gom các thư mục và chat, chọn thư mục chính, tìm file trong nhiều thư mục, ghim hoặc lưu trữ chat. Bạn có thể ghim dự án, xếp vào nhóm có tên và đổi thứ tự trong nhóm. Lệnh lưu sẵn chạy ở thư mục chính khi bấm **Chạy**. Amee tự mở lại thư mục dùng gần nhất ở lần khởi động sau.

**Chuyển dự án khi công việc đang chạy.** Bắt đầu một tác vụ rồi mở dự án khác ở thanh bên. Khi Amee vẫn mở, các tác vụ Chat, Agent, CLI, Terminal và Studio tiếp tục chạy trong thư mục ban đầu. Vòng xoay cạnh tên dự án cho biết dự án đang có việc. Chọn lại dự án để xem tiến độ. Hãy dừng các tác vụ trước khi gỡ thư mục.

**Dùng nhiều thư mục trong cùng một dự án.** Trong **Dự án → Thư mục**, bấm **Thêm thư mục** và tích các thư mục cần dùng (tối đa 8, gồm cả thư mục chính). Chat, Agent và CLI đọc, tìm và sửa được file trong mọi thư mục đang bật. File ở thư mục mở kèm có dạng `api:/src/server.ts`, ghim bằng `@api:/src/server.ts`. Bảng Git và Terminal có ô chọn thư mục. Phiên Agent chạy trong worktree riêng chỉ đọc được các thư mục mở kèm.

Trong **Agent → Lịch sử lỗi build**, mỗi lần kiểm tra hiện lệnh đã chạy, file Agent vừa sửa và lỗi còn lặp. Amee lấy mã lỗi, đường dẫn và dòng khi trình biên dịch cung cấp. Bấm **Xem điểm hoàn tác** để xem lại các bản sửa.

Trong **Agent → Xem trước**, mở trang localhost, chọn ảnh mẫu PNG, JPEG hoặc WebP rồi bấm **Chụp localhost và so sánh**. Amee đặt hai ảnh cạnh nhau, tô hồng điểm ảnh khác và báo kích thước từng ảnh. Hai ảnh được căn ở góc trên bên trái, theo kích thước gốc. Bấm **Đính kèm cặp ảnh cho Agent** nếu muốn hỏi Gemini về khác biệt ở lượt kế tiếp.

**Amee Studio** mở bằng nút **Làm việc / Studio** ở thanh trên cùng. Trình dựng mô hình 3D cần cài [Blender](https://www.blender.org/download/), phần 2D thì không. Studio hỗ trợ hoàn tác, chỉ đưa file vào dự án khi bạn bấm Xuất và có thể kiểm tra file xuất bằng Godot nếu máy có cài. FBX cho Unity và Unreal mới được kiểm tra bằng cách đọc lại trong Blender, chưa mở trong hai engine đó. Để dựng mô hình từ bản vẽ, vào **Vẽ cùng Amee → 3D**. Chức năng chuyển ảnh bằng TripoSG hiện không khả dụng.

**Studio → Map Studio** có 26 thể loại, gồm cả Thung lũng tu tiên, 5 phong cách đồ họa, 10 môi trường, 3 chế độ ánh sáng và 53 mẫu địa hình, vật thể. Vẽ từ trên xuống, đẳng cự, góc xiên hoặc nhìn ngang. Thử cảnh 3D, khóa các lựa chọn muốn giữ khi dùng AI và duyệt bản nháp trước khi xuất PNG, Tiled và JSON. Tải [bộ map mẫu](https://github.com/doubleD1302/Gemini-Amee/releases/download/v1.13.0/Map-Studio-25-mau.zip), giải nén và chọn **Studio → Nhập tệp** để mở một tệp `.ameeasset`. Xem [hướng dẫn Map Studio](docs/STUDIO-1.0.md#map-studio-cho-nhiều-game).

Chọn **Chơi thử** ngay trên bản nháp rồi nhấn **Esc** để quay lại chỉnh sửa. CLI agent có thể thiết kế cả bố cục, nhân vật và bộ vật thể. Tải [Linh Hồ để chơi ngoại tuyến](https://github.com/doubleD1302/Gemini-Amee/releases/download/v1.14.0/Linh-Ho.html) hoặc [bản đồ và bộ asset để chỉnh sửa](https://github.com/doubleD1302/Gemini-Amee/releases/download/v1.14.0/Linh-Ho.zip).

**Studio → Tạo bằng AI** đưa yêu cầu vào **Hàng chờ** để bạn tiếp tục làm việc. Theo dõi tiến trình rồi bấm **Xem mẫu** khi ba ảnh đã sẵn sàng. Chọn một ảnh, mô tả điều cần sửa rồi bấm **Chỉnh mẫu**. Bạn có thể so lại với bản cũ, sửa tiếp hoặc bấm **Chốt mẫu và tạo asset**. Hủy ở bước chọn mẫu sẽ giữ nguyên thư viện. Mỗi lần nhờ AI vẽ mẫu hoặc chỉnh mẫu đều dùng lượt CLI.

Mở **Nhịp nhạc → Cảnh và nhạc** trên thanh trên cùng để xem thử 20 chủ đề gồm **Cực quang**, **Ngân hà**, **Thủy triều**, **Hoàng hôn**, **Hoa đào**, **Phố neon**, **Đom đóm**, **Tuyết rơi**, **Biển sâu**, **Sa mạc**, **Bình minh**, **Mạch điện**, **Đèn trời**, **Trăng tre**, **Sao băng**, **Pha lê**, **Cối xay**, **Đường đua**, **Rừng nấm** và **Pháo hoa**. Bấm **Phóng to cảnh** ở góc phải khung xem thử để xem trong toàn bộ cửa sổ. Di chuột để thay đổi góc nhìn, dùng **←** và **→** để chuyển cảnh, nhấn **Esc** để thu nhỏ. Bạn có thể đổi cảnh khi đang nghe nhạc.

Chọn **Tự chạy → Bật hiệu ứng** để có chuyển động liên tục mà không cần phát nhạc. Chọn **Theo nhạc → Bật hiệu ứng** để đồng bộ với âm thanh trên Windows, kể cả YouTube. Amee phân tích âm thanh trên máy, không dùng mic hay lưu bản ghi. Ứng dụng ghi nhớ chủ đề, chế độ, mức **Thấp**, **Cao** hoặc **Max** và cường độ. Khi mở lại Amee, bạn chủ động bật hiệu ứng.

Khi bật hiệu ứng, cả cửa sổ dùng chung một cảnh nền như bản xem thử. Trong chế độ **Theo nhạc**, tiếng trống trầm làm sóng biển dâng hoặc dải cực quang chuyển động, âm trung làm đèn sáng lên và âm cao làm lấp lánh mặt nước hoặc bầu trời. Cảnh xem thử đứng yên khi chờ âm thanh.

Dải sóng dưới ô nhập và ở cuối cả bốn tab bên phải kết hợp dạng sóng âm với 48 dải tần. Mỗi chủ đề có cách thể hiện riêng, từ các mặt pha lê đến cặp đèn hậu trên đường đua. Ở mức **Cao** hoặc **Max**, nhịp trống tạo hai điểm sáng chạy dọc đường sóng. Bấm **Phóng to cảnh** khi đang nghe nhạc để xem dải sóng lớn hơn.

**Nhịp nhạc → Hiệu ứng làm việc** cho phép bật riêng hiệu ứng gõ phím, thư mục, bấm chuột và tác vụ. Nhấn **Enter** trong ô gõ thử để xem vệt sáng chạy dọc mép ô. Thư mục vừa mở hoặc vừa thêm sẽ sáng lên. Nếu tạo thư mục bên ngoài Amee, bấm **Làm mới danh sách file** trong tab **File** để cập nhật cả thư mục trống. Chọn một trong 20 chủ đề ở đây để đổi cả cảnh nhạc lẫn kiểu chuyển động khi làm việc. Gõ thử ngay trong bảng để xem hiệu ứng. Amee mặc định dùng mức **Nhẹ**. Chọn **Rực rỡ** để chuyển động rõ hơn hoặc **Tắt** để tắt tất cả. Dải sáng dưới thanh trên cùng chạy khi có việc đang xử lý ở bất kỳ dự án nào, chuyển vàng khi chỉ còn việc chờ duyệt và mờ đi khi không còn việc. Các hiệu ứng này hoạt động cả khi không phát nhạc. Nếu Windows bật giảm chuyển động, Amee chỉ hiện dải màu tĩnh cho tác vụ.

### Vẽ cùng Amee

Chọn **Studio → Vẽ cùng Amee** để phác thảo, nhận gợi ý nét, khoanh vùng nhờ AI sửa và tạo chuyển động. **Chuyên sâu** mở cùng bản vẽ với đầy đủ công cụ. Chọn profile CLI, model, ngữ cảnh và giới hạn lượt rồi bấm **Giao máy**. Muốn vẽ bằng điện thoại Android, bật Gỡ lỗi USB và mở **Bàn vẽ → Tìm thiết bị USB** trên máy có ADB. Tác vụ AI của Studio chỉ chạy qua CLI đã chọn. Xem [hướng dẫn từng bước](docs/STUDIO-1.0.md#vẽ-cùng-amee).

### Hoạt ảnh game 2D

Trong **Studio → Tạo mới → 2D**, chọn kích thước **48** rồi bấm **Tạo ảnh**. Để thử nhân vật 7 lớp với 24 khung chia thành Idle, Run và Jump, mở **Studio Ops**, nhập [Mochi-48.json](docs/Mochi-48.json) rồi chọn **Chạy thử → Giữ**.

1. Chọn đoạn trên timeline. Nhấn **Enter** để phát hoặc dừng, **,** và **.** để lùi hoặc tiến một khung. Mục **FPS** đổi thời lượng thực của các khung. Tốc độ xem thử và chế độ qua lại chỉ áp dụng khi xem.
2. Chọn lớp có xương, nhấn **K** rồi kéo để dời lớp hoặc **Shift + kéo** để xoay. Kéo tâm khớp để đổi điểm xoay cho toàn bộ động tác. Trong **Mốc theo lớp**, bấm đúp một ô để thêm hoặc bỏ mốc, kéo mốc sang ô trống để đổi thời điểm. **Kiểu chuyển** điều khiển nội suy từ mốc này đến mốc kế tiếp.
3. Trong **Game**, nhập tên sự kiện như `step` hoặc `land`. Chọn **Vẽ vùng chọn**, kéo một hình chữ nhật rồi bấm **Dùng vùng chọn** để đặt vùng va chạm.
4. Chọn **Xuất → Sprite sheet + JSON**. Trong JSON, `animations[].from` và `to` tính từ 0 và bao gồm cả hai đầu. Từng khung có thời lượng `ms`, có thể kèm một `event` và một `hitbox`. Toạ độ `hitbox.x` và `hitbox.y` tính bằng pixel từ góc trên trái của riêng khung hình, `w` và `h` là chiều rộng và chiều cao.

## Chạy Amee

Tải `Gemini.Project.Studio.Setup.X.Y.Z.exe` từ [GitHub Releases](https://github.com/doubleD1302/Gemini-Amee/releases/latest) rồi chạy. Bản đã cài tự kiểm tra bản mới và hiện nút **Khởi động lại để cập nhật** khi sẵn sàng (Cài đặt → Cập nhật).

Chạy từ mã nguồn (cần Node.js 22 trở lên):

```sh
git clone https://github.com/doubleD1302/Gemini-Amee.git
cd Gemini-Amee
npm ci
npm run dev
```

Trên Windows có thể nhấp đúp `scripts\windows\start-windows.bat`. `npm run package:win` tạo bộ cài và bản chạy thẳng trong thư mục `release/`. Xem [hướng dẫn đóng gói](docs/PACKAGING.md) để biết tên file và cách ký số.

### Kết nối Gemini Web

1. Mở `chrome://extensions` hoặc `edge://extensions` và bật **Chế độ dành cho nhà phát triển**.
2. Chọn **Tải tiện ích đã giải nén** rồi chọn [thư mục `extension/`](extension/).
3. Đăng nhập [Gemini Web](https://gemini.google.com/app), mở hoặc tải lại tab, rồi bấm **Cho phép** khi Amee hỏi ghép nối.

Khi Gemini đổi giao diện, vào **Kết nối → Sửa kết nối Gemini Web → Kiểm tra tab**. Dán hoặc nạp JSON với bộ chọn CSS cho phần tử cần thay, chẳng hạn `{"composer":"textarea.new-prompt"}` nếu ô nhập mới khớp CSS đó. Các khóa hỗ trợ là `composer`, `sendButton`, `response` và `responseContent`. Mở một chat có câu trả lời để thử hai khóa cuối. Chọn **Thử bộ chọn**, rồi **Áp dụng bộ chọn**. Cấu hình nằm trong hồ sơ extension và vẫn dùng được khi tải lại tab. **Hoàn tác bộ chọn** khôi phục cấu hình trước lần áp dụng gần nhất. Thử và áp dụng `{}` để trở về mặc định.

Amee cũng có thể chép prompt đã chuẩn bị vào bộ nhớ tạm để bạn dán câu hỏi và đưa câu trả lời về thủ công.

## Dữ liệu dự án và quyền

- Amee Bridge kết nối với ứng dụng qua loopback. Tiện ích gửi prompt và các file đi kèm tới Gemini Web trong trình duyệt đã đăng nhập. Không cần API key Gemini.
- Agent có thể ghi file và chạy lệnh theo cài đặt của bạn. Kiểm tra **Tự ghi file** và **Tự chạy lệnh** trước khi giao việc. Lệnh phá huỷ, commit Git và xem trước web vẫn cần duyệt.
- Tiện ích đọc giao diện Gemini Web trực tiếp. Nếu Gemini đổi giao diện và làm gián đoạn kết nối, hãy tải lại tiện ích hoặc dùng cách sao chép và dán. Công cụ Gemini và tải tệp tạo ra đang ở giai đoạn thử nghiệm.

## Phát triển

```sh
npm test
npm run typecheck
npm run build
```

[Kiến trúc và quy ước đóng góp](CLAUDE.md) · [Giấy phép MIT](LICENSE)
