# Dựng nhân vật game trong Amee Studio 1.0

## Thử một vòng từ ảnh đến game

1. Mở **Studio → 2D → Nhân vật mẫu**. Chọn đoạn **Run** rồi nhấn **Enter**. Đường phân cách giữa các bảng kéo được. Bấm đúp để đặt lại kích thước.
2. Chọn lớp và mở **Rig & Mesh → Khớp** để đặt xương cha, tâm X và Y. Đường màu nối các khớp. Đổi tâm hoặc xương cha sẽ ảnh hưởng mọi tư thế của lớp.
3. Mở **AI Director** để xem trước một mẫu, thay đổi FPS, biên độ và số khung. **Thêm đoạn từ mẫu** nối chuyển động vào cuối tài liệu. **Tạo bản nháp game** bổ sung các đoạn còn thiếu trong Idle, Walk, Run, Jump, Land và gán trạng thái. So sánh **Trước** và **Sau** rồi **Giữ** hoặc **Bỏ**.
4. Trong **Game Preview**, bấm vào sân chơi, dùng A/D để đi, Shift để chạy và Space để nhảy. Chọn đoạn cho từng trạng thái rồi lưu. Tốc độ, trọng lực và lực nhảy là thông số thử tại chỗ.
5. Đặt sự kiện và vùng va chạm bằng **Game** trên timeline. Xuất **Sprite sheet + JSON** để lấy thời lượng, trạng thái, sự kiện và vùng va chạm cùng ảnh.

Các mẫu, lệnh JSON, vật lý, bản đồ thủ công và VFX chạy tại máy. Khi bấm tạo bản nháp bằng AI, yêu cầu và ảnh tham chiếu đã chọn sẽ được chuyển đến AI đang dùng. Kiểm tra bản nháp để phát hiện sai màu, chi tiết hoặc tư thế.

## Sắp xếp skeleton

Dùng một lớp cho mỗi khúc tay, chân hoặc phụ kiện. Nếu ảnh chỉ có một lớp, chọn vùng bằng M hoặc Q rồi dùng **Tách vùng thành lớp có khớp**. Lệnh tách tác động lên khung hiện tại. Giữ một bản gốc trước khi chỉnh hàng loạt.

- Đặt tên lớp theo vai trò. Ví dụ gồm Body, Head, Upper Arm L, Forearm L, Hand L, Thigh R, Shin R, Foot R. Auto Rig dò tên và giới hạn vùng có màu. Nó giữ các khớp đã có. Chỉnh khớp thủ công khi nhân vật có tỷ lệ khác thường.
- Để ghim tay, chọn Forearm L có cha là Upper Arm L. Trong **IK**, đặt Tip X/Y tại cổ tay theo ảnh gốc rồi kéo đích. Đảo hướng gập nếu khuỷu tay quay sai. **Đặt mốc IK** chỉ sửa tư thế đang xem. **Ghim đầu mút cả đoạn** ghi khóa trên từng khung trong đoạn. Nếu đích quá xa, tay duỗi đến giới hạn chiều dài.
- Chọn tóc hoặc khăn có khớp rồi mở **Vật lý** để thử tần số, giảm chấn và gió. Ghi chuyển động sẽ tạo mốc chỉnh được. **Mesh** dùng lưới 5 × 5 để biến dạng điểm ảnh. Nội suy lưới ghi vào các ô có ảnh của lớp trong đoạn. Có thể hoàn tác.
- Trong **Graph**, chọn góc, X hoặc Y. Kéo điểm để chỉnh giá trị tại khung tương ứng và chọn kiểu nội suy. Đổi thời điểm bằng cách kéo mốc trong bảng mốc theo lớp.
- **Skins** lưu bộ lớp đang hiện. Đặt tên trang phục, lưu rồi chọn tên đó để khôi phục các lớp. Các lớp khóa giữ trạng thái riêng.

## Tự động hóa và vibe coding

Mở **Studio Ops** trong tài liệu trống và bấm **Chạy thử**. Ví dụ đi kèm tạo nhân vật có các bộ phận riêng, tự nối khớp và thêm đoạn đi bộ. Có thể nhập tệp JSON, sửa lệnh và lưu quy trình trên máy. Mỗi lượt nhận 1–400 lệnh. Studio kiểm tra cả danh sách trước khi tạo bản nháp. Lỗi ở một lệnh sẽ không thay đổi tài liệu chính.

Ví dụ dưới đây dùng một ảnh có lớp thân, tay và chân đã vẽ tại f1. Đổi mã khung và lớp theo bảng bên phải. Chỉ số khung bắt đầu bằng 0 và tính cả hai đầu đoạn.

```json
[
  {"op":"auto_rig","frame":"f1"},
  {"op":"motion_2d","frame":"f1","motion":"Idle","count":12,"fps":12},
  {"op":"motion_2d","frame":"f1","motion":"Run","count":12,"fps":24},
  {"op":"set_game","states":{"idle":"Idle","run":"Run"}}
]
```

Nếu tài liệu đã có tên đoạn trùng, Studio sẽ thêm số vào tên đoạn mới. Kiểm tra lại ánh xạ trạng thái. Nên lưu các quy trình riêng theo bộ tên lớp để dùng lại.

Agent Studio dùng cùng bộ lệnh qua `apply_ops`. Có thể yêu cầu agent làm tuần tự như sau.

> Đọc lớp và khung bằng asset_read. Dùng cut_part với đa giác cho các bộ phận còn dính nhau. Chạy auto_rig, kiểm tra tâm khớp tại f1 bằng asset_read với frame. Tạo Walk 16 khung ở 20 FPS bằng motion_2d. Ghim chân ở nhịp tiếp đất bằng ik_2d với from và to, giữ nguyên các clip cũ. Xem render_view với clip Walk, chạy check_asset, sửa lệch chân và để bản nháp cho tôi duyệt.

| Lệnh | Dữ liệu chính |
| --- | --- |
| cut_part | layer, frame, id, name, points dạng mảng [x,y]. Dùng defer để nối khớp sau khi cắt |
| key_pose | layer, frame và giá trị cần thay đổi trong angle, dx, dy, ease |
| ik_2d | layer con, tip và target dạng {x,y}, flip, frame hoặc from và to |
| spring_2d | layer, from, to, loop, hz, damping, wind |
| mesh_2d | layer, frame, side từ 2 đến 9, points gồm side × side cặp [x,y] theo hàng |
| motion_2d | frame, motion, count từ 4 đến 32, fps từ 2 đến 60, strength từ 0.1 đến 1.5 |
| set_game | states gán tên đoạn, skins lưu danh sách lớp theo trang phục |

## Xuất và kiểm tra

- **Godot · SpriteFrames** tạo tệp .tres dùng cho AnimatedSprite2D. Giữ PNG cùng thư mục với tệp .tres. Tên động tác trong engine dùng trường id của JSON.
- **Godot · Rig + JSON** tạo cảnh .tscn với cây Node2D, Sprite2D và AnimationPlayer, các PNG riêng và .rig.json. Cảnh phát các giá trị theo từng khung. JSON giữ tâm, quan hệ cha con và mốc gốc. Cách hòa trộn lớp đặc biệt có thể khác Studio. Chọn SpriteFrames khi cần giữ hình ảnh đã ghép.
- **Unity** xuất PNG, JSON và mẫu mã nguồn. Đặt một bản AmeeSpriteImporter.cs.txt thành Assets/Editor/AmeeSpriteImporter.cs trong dự án có gói 2D Sprite. Chọn JSON trong Assets và chạy **Tools → Amee → Import sprite**. Công cụ thiết lập lại cách nhập PNG, tạo sprite và các AnimationClip. Thử trong bản sao dự án trước.
- **Unreal** xuất .paper2dsprites kèm PNG. Bật Paper2D và nhập mô tả cùng ảnh. Đọc JSON đi kèm để gắn thời lượng, sự kiện và hitbox vào logic game.
- **Unity và Unreal** đang ở mức thử nghiệm. Đã kiểm tra dữ liệu xuất, chưa chạy trong hai editor.
- **Gói Amee** giữ tài liệu để chỉnh tiếp. Lưu gói trước khi chuyển sang máy khác.

## Cảnh, hiệu ứng và 3D

**World** có 32 × 18 ô, mỗi ô 16 px. Kéo để vẽ, chuột phải để xóa. Thử parallax, chọn bảng màu và giờ trong ngày rồi tạo ảnh nhiều lớp hoặc cảnh khối 3D. Mỗi lần tạo cho ra asset mới cùng bộ. Mở World từ bản đồ 2D để dùng lại lưới đã lưu. Các nét chỉnh tay trên PNG nằm ngoài dữ liệu ô.

**VFX** cho phép chỉnh hạt, tốc độ, màu, FPS và số khung. Tạo sprite để xuất sheet hoặc chuỗi PNG. WebM ghi bản xem trước theo thời gian thực.

**3D** cần Blender. Chọn một bộ phận đang hiện và chưa khóa để điêu khắc, chỉnh UV, tạo chất liệu theo chuỗi Texture → Color → PBR hoặc ghi một tư thế vải. Trong Motion Lab, rà lại cặp xương trước khi chuyển clip. Cách chuyển dựa vào tên, ánh xạ thủ công và tỷ lệ chiều cao. Mắt và miệng cần là bộ phận riêng. Tính năng video theo dõi một dấu màu trên trục X/Z, tối đa 10 giây ở 12 FPS, xử lý tại máy.
