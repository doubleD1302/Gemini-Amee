# Làm game trong Amee Studio 1.1

## Làm việc trong Studio

Mở thư mục game trong Amee rồi chọn **Studio**. Khi dự án đã có asset, Studio mở **Thư viện asset** và ghi nhớ cách hiển thị, thứ tự sắp xếp. Khi quay lại từ trình chỉnh sửa, bạn có thể tiếp tục ở vị trí và bộ lọc cũ.

- **Tạo mới → 2D** mở khung ảnh. Nhập kích thước hoặc kéo góc dưới bên phải. Giữ **Shift** khi kéo để giữ tỉ lệ. Chọn nền rồi bấm **Tạo ảnh**.
- **Vẽ cùng Amee** mở ngay một khung vẽ trống. Với ảnh đã có, mở ảnh rồi chọn **Vẽ cùng Amee** trên thanh công cụ.
- **Tạo mới → 3D** cho phép bắt đầu từ cảnh trống hoặc một hình khối. Kéo ngang để xoay góc nhìn trước khi tạo.
- **Tạo bằng AI** nhận mô tả và ảnh tham chiếu. Dùng **Nhập tệp** để đưa tài nguyên có sẵn vào thư viện.
- **Game Kit** có 12 loại nội dung có thể chỉnh sửa và chơi thử. Mở **Dự án game** để xem tài nguyên, đổi giới hạn hoặc kiểm tra trước khi xuất.

| Thao tác | Cách dùng |
| --- | --- |
| Tìm trong thư viện | **Ctrl+F** rồi gõ tên. Có thể gõ không dấu. **Esc** xoá từ khoá. |
| Tập trung vào vùng vẽ hoặc mô hình | **F8** ẩn hai bảng bên và thanh dự án. Nhấn lần nữa để khôi phục. |
| Đổi kích thước bảng | Kéo vạch ngăn, hoặc dùng **Tab** chọn vạch rồi nhấn phím mũi tên. **Home** hoặc nhấp đúp đặt lại kích thước. |
| Vẽ bản đồ | Chọn loại ô rồi kéo trên lưới. **Ctrl+Z** lùi một nét, **Ctrl+Y** làm lại. |
| Xem từng khung trong Game Kit | Kéo thanh thời gian để dừng tại khung mong muốn. Chọn **Phát** để xem tiếp. |

## Chọn mẫu trước khi tạo bằng AI

1. Vào **Tạo bằng AI**, chọn **Một asset** hoặc **Cả bộ**, nhập mô tả và thêm ảnh tham khảo nếu có. Chọn tài khoản CLI rồi bấm nút gửi. Studio thêm yêu cầu vào **Hàng chờ**. Bạn có thể tiếp tục gửi việc khác, chuyển không gian làm việc hoặc đổi dự án.
2. Mở **Hàng chờ** ở góc dưới bên phải để xem thứ tự, thời gian và bước đang xử lý. Nếu CLI gửi kết quả từng phần, bảng cho biết số mẫu đã nhận. Một số CLI chỉ gửi dữ liệu khi hoàn tất.
3. Bấm **Xem mẫu** để so sánh ba ảnh. Với mô hình 3D, ảnh mẫu là bản phác thảo 2D. Muốn sửa, chọn ảnh, nhập yêu cầu như “Giữ nguyên dáng nhà, đổi mái sang xanh lam” rồi bấm **Chỉnh mẫu**. Khi bản sửa hoàn tất, bấm **Xem mẫu** để so với các bản trước.
4. Chọn **Chốt mẫu và tạo asset** để AI nhận đúng ảnh và yêu cầu đã duyệt. Với cả bộ, chọn **Chốt mẫu và lập danh sách**. Khi danh sách sẵn sàng, bấm **Xem danh sách**, sửa từng mục rồi bấm nút làm cả bộ.

Nhấn **Esc** để thu gọn bảng chọn mẫu. Bấm **Hủy** hoặc dấu **×** của từng yêu cầu để bỏ việc đó. Hàng chờ chạy lần lượt theo từng dự án và giữ mẫu chưa chốt trong phiên mở Amee. Thoát hẳn ứng dụng sẽ xóa hàng chờ. Mỗi lần tạo ba mẫu, chỉnh mẫu và dựng asset đều dùng lượt AI. Khi sửa vùng đã chọn trên một bản vẽ có sẵn, bạn vẫn có thể nhờ AI sửa trực tiếp.

## Vẽ cùng Amee

### Thử vẽ một chú mèo

1. Vào **Studio → Vẽ cùng Amee**. Bấm vào tên **Phác thảo** ở trên để đặt tên. Studio lưu vào thư viện trên máy. Bản mới có kích thước 768 × 768 px. Muốn chọn kích thước khác, tạo ảnh ở **Tạo mới → 2D** rồi chuyển sang **Vẽ cùng Amee**.
2. Chọn **Mẫu khuôn mặt** dưới tranh. Dùng cọ vẽ một tai ở nửa trái. Chọn **Gợi ý đối xứng** trước khi vẽ nếu muốn thấy tai còn lại bằng nét mờ. Bấm **Tab** hoặc **Nhận nét** để dùng, **Esc** để bỏ. Nút **Đối xứng** bên trái vẽ ngay cả hai bên. **Mượt nét** áp dụng cho cọ và tẩy trên ảnh thường.
3. Chọn **Vẽ tiếp**, nhập “Mèo mướp đội mũ tím, giữ đôi tai mình vẽ” rồi bấm **Xem 3 mẫu**. Chọn và chỉnh mẫu đến khi ưng ý rồi bấm **Chốt mẫu và tạo asset**. Sau khi AI vẽ xong, chọn **Trước** và **Sau** để so sánh. Bấm **Giữ** hoặc **Bỏ**. Nếu chỉ sửa vùng khoanh, bấm **Nhờ AI vẽ** để thử tối đa ba phương án trên vùng đó.
4. Chọn **Khoanh** rồi vẽ vòng quanh mũ. Nhập “Thêm một ngôi sao ở đây”. Chế độ này giới hạn thao tác sửa điểm ảnh vào vùng chọn trên lớp và khung hiện tại. Bấm **Bỏ vùng chọn** trước khi vẽ chỗ khác. Nếu khớp đã làm xoay hoặc dịch chuyển lớp, hãy quay lại tư thế gốc hoặc vẽ trên một lớp mới.
5. Chọn **Góp ý** để hỏi cách sửa tỉ lệ, màu hoặc ánh sáng. AI có thể đưa ra một nét mờ để bạn nhận hoặc bỏ. Nếu chỉ muốn tập vẽ, dùng các đường hướng dẫn, gợi ý nối nét và dải màu từ bóng đến sáng ngay trên máy.
6. Kéo xuống **Khóa thiết kế**, ghi “Tai trái cụp, mắt xanh” rồi chọn **Dùng khung này làm mẫu**. Studio lưu ảnh, đặc điểm và bảng màu. Các lượt vẽ tiếp sử dụng mẫu này để giữ nhân vật nhất quán. Kết quả có thể khác mẫu, nhất là khi đổi góc nhìn. Dùng **Tạo bản sao để vẽ tiếp** khi muốn thử phương án khác.

**Giấy trắng** chỉ đổi cách xem nền trong suốt. Mẫu hướng dẫn và nét mờ chưa nhận không xuất hiện trong ảnh xuất. Chọn **Thêm ảnh**, kéo thả hoặc dán ảnh để đưa ảnh có sẵn vào một lớp riêng. **Chuyên sâu** mở các công cụ đầy đủ trên cùng tài liệu.

Khi bấm **Góp ý** hoặc yêu cầu AI xử lý, Studio gửi yêu cầu và hình tham chiếu cần thiết cho AI đã chọn. Mọi tác vụ AI đi qua CLI đã chọn. Bấm tên tài khoản để đổi profile, model, mức suy nghĩ hoặc làm mới hạn mức. Khi hết hạn mức, Studio dừng yêu cầu và giữ nguyên profile. Chọn model có khả năng xem hình và gọi công cụ để xử lý bản phác. Mức sáng tạo và giữ nét gốc là hướng dẫn dành cho AI.

### Tạo chuyển động và mô hình

- Trong **Chuyển động**, chọn **Nhảy → Tạo bản xem trước → Phát**. **Giữ** thêm đoạn mới ở cuối. Một hình phẳng chuyển động cả khối. Muốn tay chân chuyển động độc lập, mở **Tách bộ phận và gắn xương** hoặc nhờ AI tách.
- Chọn **Vẽ đường đi** và kéo trên tranh. Chuyển động tính từ điểm đầu, nên hãy bắt đầu ở vị trí hiện tại của nhân vật. Điều chỉnh số khung và tốc độ trước khi xem thử.
- Chọn **Khung trống** để vẽ tư thế thứ hai. Quay về tư thế đầu, chọn khung đích rồi bấm **AI vẽ khung trung gian**. Nhân vật đã có xương có thể dùng **Nội suy tư thế xương** ngay trên máy với cùng hình nguồn.
- Trong **3D**, chọn **AI vẽ góc nghiêng và mặt sau** để tạo thêm các khung tham khảo. Chọn khung muốn dùng, nhập mô tả rồi bấm **Dựng mô hình bằng AI**. Khi mở mô hình, có thể chọn bộ phận và dùng khung chat để nhờ AI sửa.
- Để tạo khối từ đường viền, khoanh một hình kín không tự cắt, chọn màu cọ và độ dày rồi bấm **Tạo khối theo vùng khoanh**. Tính năng 3D cần Blender.

### Cùng vẽ trên một máy

1. Mở dòng model và số lượt. Giới hạn áp dụng cho mọi lượt CLI của Studio trong dự án đang mở, gồm góp ý, chỉnh sửa và kiểm tra. Đặt 0 để bỏ giới hạn này. **Bắt đầu buổi mới** đặt lại bộ đếm, không thay đổi hạn mức nhà cung cấp.
2. Chế độ tiếp nối dùng phiên CLI của từng tranh. Khi CLI báo đã dùng ít nhất 85% ngữ cảnh, yêu cầu tiếp theo mở phiên mới kèm tối đa 10 tin gần đây. **Quên hội thoại, giữ tranh** bỏ qua các tin cũ. **Mỗi yêu cầu độc lập** mở phiên riêng cho mỗi yêu cầu. Studio nhớ chế độ và mốc quên hội thoại khi mở lại tranh. Lịch sử vẫn có thể xem trong khung chat. Ảnh, mô tả và mẫu đã ghim vẫn là dữ liệu của tranh.
3. Nếu muốn giữ bản gốc, chọn **Tạo bản sao để vẽ tiếp**. Nhấn **Giao máy → Bắt đầu vẽ**. Các điều khiển dự án, tệp và tài khoản được ẩn. Người vẽ có thể hoàn tác và dùng AI trên tranh. Nhấn **Kết thúc giao máy → Trả máy** để tiếp tục quản lý. Đây là giao diện thu gọn, không khóa Windows.
4. Nếu dùng Android, cắm cáp truyền dữ liệu, bật Gỡ lỗi USB và xác nhận quyền cho máy tính tin cậy. Máy tính cần có Android SDK Platform-Tools (ADB). Trước khi giao máy chọn **Bàn vẽ → Tìm thiết bị USB** rồi chọn điện thoại. Mở trình duyệt khi được hỏi. Chỉ khung tranh được gửi qua kết nối cục bộ. Chọn bút hoặc tẩy và nhấc bút để ghi từng nét. Bản nháp, lớp khóa và chế độ phát sẽ tạm dừng nhận nét. Khi xong, chọn **Ngắt kết nối** và tắt Gỡ lỗi USB.

### Chuyển bản sao sang máy khác

Chọn **Bàn vẽ → Tệp và ghi chú**, viết ghi chú rồi bấm **Lưu gói Amee**. Chuyển tệp `.ameeasset` cho bạn cùng làm. Người nhận dùng **Nhập tệp** để mở một bản riêng có các lớp, khung, xương, mẫu đã khóa và ghi chú. Mỗi người sửa bản của mình rồi chuyển lại gói mới. Các bản không tự đồng bộ. Khi đã duyệt tranh, dùng **Xuất** để lấy tài nguyên cho game.

## Map Studio cho nhiều game

Mở một thư mục dự án trong Amee, vào **Studio → Map Studio** rồi chọn game ở đầu cửa sổ. Bạn có thể làm map 2D ngay cả khi chưa kết nối AI.

Chọn **Chơi thử** cạnh tên map để vào ngay bản đang sửa hoặc bản nháp chưa lưu. Dùng WASD, các phím mũi tên hoặc nhấp vào nơi muốn đi. Với màn đi cảnh, dùng A/D và Space để nhảy. Đi theo mũi tên vàng, nhặt vật phẩm và tránh quái, tia laser hoặc chông. Nhấn P để tạm dừng, R để chơi lại, Esc để quay về chỉnh sửa. Lượt chơi dùng bản sao riêng nên vật phẩm vẫn còn trên bản đồ sau khi thử. Để tự vẽ toàn bộ, chọn **Vẽ từ nền trống**. Có thể hoàn tác bằng Ctrl+Z.

1. Mở danh sách **Thể loại** bên trái hoặc tìm tên tiếng Việt hay tiếng Anh rồi chọn một trong 26 thể loại. Có 10 môi trường và năm cỡ từ 24 × 16 tới 80 × 48 ô. Mỗi ô có cạnh 24 px. Khi đổi thể loại, Studio dựng ngay bố cục mới với góc nhìn và môi trường phù hợp. Sau đó bạn có thể đổi góc nhìn hoặc môi trường mà vẫn giữ lưới.
2. Đặt tên, chọn kích thước và mật độ rồi thử **Đổi bố cục**. Đổi thể loại, kích thước, mật độ hoặc hạt giống sẽ dựng lại địa hình và vật thể. Các ảnh đã gắn vẫn được giữ. Nhấn **Ctrl+Z** để quay lại bản vừa sửa.
3. Vào **Asset → Bộ ô** để duyệt 8 ô địa hình và 45 vật thể trong 7 bộ. Thử tìm `cong nghe`, `bí ngô` hoặc `pumpkin`. Chọn một mẫu để bật cọ ở đúng lớp rồi nhấp hoặc kéo trên bản đồ. Nếu đang xem 3D, Studio sẽ quay lại góc 2D vừa dùng. Bạn cũng có thể chọn từ thanh **Địa hình** hoặc **Đặt vật thể** dưới map. Hai cờ xuất phát và đích nằm trong bộ **Cơ bản**. Dùng **Alt + nhấp** để lấy loại ô dưới con trỏ, kể cả khi nó thuộc bộ khác trên cùng lớp.
4. Trong **Asset**, chọn một ảnh từ **Thư viện** hoặc **PNG · Game**. Với ảnh nhiều khung trong thư viện, Studio lấy khung đầu. Với sprite sheet, chọn **Cắt ô** rồi nhấp vào ô cần dùng. Bật **Xem từng ô** để phóng to các ô nhỏ và cuộn tới vị trí cần cắt. Chọn một loại ô dưới map và bấm **Gắn vào** để đổi hình của mọi ô cùng loại. **Trả về mẫu gốc** khôi phục hình mặc định. Map lưu một bản riêng của mẫu đã chọn.
5. Bật **Va chạm** để xem các ô chặn và **Đường đi** để xem tuyến từ điểm đầu đến đích. Thủ thành đi theo đường và cầu. Đường đua đi qua các viên pha lê trên đường hoặc cầu theo chiều kim đồng hồ quanh tâm bản đồ, tối đa 64 mốc. Với đi cảnh, hãy kiểm tra tầm nhảy và trọng lực trong game.

### Chọn phong cách và ánh sáng

Chọn **Tranh vẽ**, **Đa giác**, **Bản khắc**, **Điện tử** hoặc **Pixel** rồi thử **Ban ngày**, **Hoàng hôn** và **Ánh trăng**. Đổi phong cách, ánh sáng hay môi trường giữ nguyên lưới, vị trí và ảnh tự gắn. Để có thêm chỗ vẽ, bấm **Toàn khung** bên cạnh tên map. Bấm lần nữa để mở lại hai bảng bên.

Ví dụ, chọn **Thành trì → Tranh vẽ → Hoàng hôn → Góc xiên** để dựng sân trong bao quanh bởi hào nước. Với màn đối kháng, thử **Đấu trùm → Điện tử → Ánh trăng**. Mở **Sa bàn** để xem khối nhà, cây cối và bóng đổ.

### Chọn thể loại và asset

| Kiểu màn chơi | Mẫu bản đồ | Bộ vật thể gợi ý |
| --- | --- | --- |
| Khám phá | Phiêu lưu, Thung lũng tu tiên, Hầm ngục, Quần đảo, Mê cung, Hầm mỏ, Hẻm núi, Đền nổi | Cơ bản và Sinh tồn có rương, NPC, đuốc, chìa khóa, quặng |
| Xây dựng và đời sống | Nông trại, Sinh tồn, Thị trấn, Bến cảng, Đô thị | Nông trại, Đô thị & cảng có lúa, cối xay, giếng, thuyền, ô tô và cần cẩu |
| Đối kháng và chiến thuật | Đấu trường, MOBA, Chiến thuật, Thủ thành, Thành trì, Đấu trùm | Chiến thuật có tháp, cờ hiệu, rào chắn và cứu thương |
| Hành động | Đột nhập, Trạm vũ trụ, Đường đua | Công nghệ có máy tính, drone, tia laser, pin và cổng dịch chuyển |
| Nhìn ngang | Đi cảnh, Chạy vượt ải, Leo tầng, Đảo trên mây | Đi cảnh có xu, gai, lò xo, thang, cờ mốc và cửa |

Các ô có vai trò riêng ở trường `objects[].kind` trong tệp xuất. Studio lưu vị trí và va chạm. Game quyết định hành vi khi nhặt chìa khóa, chạm gai, leo thang hoặc kích hoạt cổng.

### Đổi góc nhìn

- **Từ trên**, **Đẳng cự**, **Góc xiên** và **Nhìn ngang** đều vẽ được. Ở góc xiên, các cạnh ngang giữ nguyên hướng, các hàng lùi chéo và vật thể đứng thẳng. Đổi góc bằng thanh dưới tên map. Đẳng cự dùng ô hình thoi, điểm đặt vật thể nằm ở chân hình. Nhìn ngang có phông nền theo môi trường và hạt giống. Gắn ảnh vào loại **Nền** để thay bầu trời. Đổi góc chỉ thay cách hiển thị. Kiểu di chuyển vẫn phụ thuộc thể loại.
- **Xoay 3D** dùng phối cảnh. **Sa bàn** dùng phép chiếu trực giao để các vật cùng cỡ ở xa và gần có kích thước giống nhau. Kéo để xoay, cuộn để phóng to, kéo chuột phải để di chuyển khung nhìn. Chọn **Đặt lại** để đưa camera về ban đầu.
- Với các map di chuyển trên mặt đất, chọn **Góc thứ nhất** hoặc **Góc thứ ba**, nhấp vào cảnh và dùng **WASD**. Kéo để nhìn quanh, phím mũi tên trái và phải để quay. Nhân vật bắt đầu ở cờ xuất phát và dừng trước ô chắn. Bốn thể loại nhìn ngang hỗ trợ **Xoay 3D** và **Sa bàn**.
- Cảnh 3D cần WebGL. Trên map di chuyển trên mặt đất, cả 17 loại vật thể chắn đường có hình khối riêng, từ cối xay, lều, tháp đến ô tô và lò năng lượng. Ảnh tự gắn được hiển thị dạng tấm và giữ nguyên quy tắc va chạm của vật thể. Bạn có thể lưu và xuất ngay khi đang xem 3D. Gói xuất dùng góc 2D đã chọn gần nhất.

### Dùng bộ 25 map mẫu

Mở `Map-Studio-25.html` bằng trình duyệt để so sánh góc đẳng cự hoặc góc xiên với lưới vuông, bật **Đường đi** hoặc **Va chạm** và tải từng mẫu. Để sửa trong Studio, dùng **Nhập tệp** rồi chọn tệp `.ameeasset`. Vào **Map Studio → Mở bản đồ**, chọn tên mẫu rồi bấm **Lưu cho game này** nếu bản đồ chưa liên kết với game.

Trong gói ZIP, mỗi thư mục đánh số chứa một bản đồ cùng hình ảnh, dữ liệu và tệp Tiled của nó. Thư mục `Assets` có 53 ảnh PNG rời, mỗi ảnh 24 × 24 px. Tệp `Assets/index.json` ghi tên, mã ô và tọa độ của từng mẫu trong bộ ô. Màu của các PNG rời lấy từ môi trường Rừng xanh. Muốn dùng biến thể khác, hãy mở tệp `.tiles.png` của bản đồ tương ứng.

### Dựng hoặc sửa map cùng AI

**Dựng mới** dùng CLI agent đã chọn để thiết kế đường đi, vị trí xuất phát, đích và bộ hình riêng từ một nền trống. Điền **Chỉ dẫn mỹ thuật** để mô tả cách vẽ ngoài các phong cách dựng sẵn. Agent gửi bảng màu và từng lớp hình vector của nhân vật, công trình hoặc vật phẩm. Studio kiểm tra và vẽ các lớp này bằng mã đồ họa. Luồng này không có bước tải hay chạy mô hình AI cục bộ. Khi CLI chưa sẵn sàng hoặc trả về dữ liệu thiếu, bản gốc được giữ nguyên.

Trong **Asset → Asset của map**, chọn từng hình để xem và lưu riêng vào thư viện. Với hình do agent tạo, chỉnh màu từng lớp và kích thước trực tiếp. **Dùng lại mỹ thuật có sẵn** gỡ bộ mỹ thuật riêng nhưng giữ bố cục. Tệp `.ameeasset` giữ các lớp vector. Khi xuất map, mỗi hình vector có một ảnh PNG riêng 512 × 512 bên cạnh `.map.json` chứa dữ liệu thiết kế.

Sau khi mở một map đã lưu, Studio chọn **Sửa map**. Để thử thể loại khác mà vẫn so sánh được với bản gốc, chọn **AI → Thể loại nháp**. Chọn một tên cụ thể để buộc bản nháp dùng thể loại đó, hoặc **Theo mô tả** để AI chọn. Studio tự chuyển sang **Dựng mới** khi bạn đổi thể loại nháp hoặc bắt đầu mô tả bằng “Tạo mới map…”. Bạn có thể chọn lại **Sửa map** trước khi gửi.

Thử **Thung lũng tu tiên** với **Tranh vẽ**, **Đẳng cự** và **Rừng xanh**. Mô tả kích thước mong muốn khi dựng mới, chẳng hạn “Tạo mới map 54 × 36 ô, có làng ven suối, người hướng dẫn ở đầu đường và rương cạnh đền”. Nếu muốn dựng trực tiếp không cần AI, chọn cùng thể loại ở bảng bên trái.

Trong **Asset**, bấm **Thêm mẫu cho AI** để đưa tối đa tám hình vào khay. Sang **AI**, chọn tài khoản hỗ trợ ảnh. Chế độ **Mỹ thuật** chỉ thay cách trình bày và mẫu gắn. Chọn các mục dưới **Giữ nguyên khi AI thiết kế** để khóa góc nhìn, môi trường, phong cách hoặc ánh sáng. Chọn **Thử ý tưởng mẫu** để điền một gợi ý vào ô mô tả. Ví dụ, với một mẫu cầu và một mẫu rương, hãy thử yêu cầu sau.

> Dựng quần đảo mùa thu, dùng mẫu 1 cho các cầu và mẫu 2 cho rương. Thêm một nhánh đường sang đảo phía đông có rương, giữ đường chính thông từ điểm đầu đến đích.

Khi bấm **Tạo bản nháp AI**, Studio gửi mô tả, ảnh map, thông số bố cục, tên engine và các mẫu đã chọn đến AI. Chế độ sửa gửi thêm hai lưới ô hiện tại. AI đề xuất cách gắn mẫu và các thao tác vẽ. Studio kiểm tra dữ liệu rồi dựng bản xem trước tại máy. Bấm **So với bản gốc** để đối chiếu, **Bỏ bản nháp** để huỷ hoặc **Dùng bản nháp** để nhận toàn bộ thay đổi trong một bước hoàn tác. Bản nháp cho biết số ô thay đổi và số hình được gắn. Khi AI đề xuất vật thể gần đầu, giữa hoặc cuối tuyến, Studio tìm ô trống có thể đi tới. Màn nhìn ngang dùng ô có bệ đỡ.

Nếu thiếu đường đi, chọn **Nối lại đường** để xem cách mở lối qua ít ô bị chặn. Thao tác này có thể thay vật cản bằng đường hoặc cầu. Với màn nhìn ngang, **Thêm bệ đỡ** sửa vị trí đứng của hai cờ. Hãy kiểm tra bước nhảy bằng vật lý của game. Khi đang vẽ tay, có thể lùi thao tác bằng **Ctrl+Z**.

### Lưu, chuyển game và xuất

- Bấm **Lưu bản đồ** để lưu vào thư viện và liên kết với game đang chọn. Để sửa tiếp, chọn map ở danh sách bên cạnh tên. **Mở ảnh 2D** cho phép vẽ lên ảnh kết quả. Nét vẽ trong trình sửa ảnh không cập nhật lưới ô. Hãy dùng **Tạo bản sao** trong Map Studio để giữ ảnh đã sửa tay.
- Khi nhiều game cùng nằm trong thư mục dự án, đổi game ở đầu cửa sổ rồi bấm **Lưu cho game này**. Studio tạo một bản riêng. Với hai thư mục dự án khác nhau, xuất **Gói Amee (.ameeasset)** từ ảnh 2D và nhập vào thư viện dự án đích. Mở lại trong Map Studio để dùng cả bố cục và bộ ô đã gắn.
- Chọn **Xuất → Kiểm tra gói xuất**, xem danh sách tệp và xử lý lỗi trước khi **Xuất vào game**. Nếu cần, dùng **Hoàn tác lần xuất**. Studio tạo tệp trong thư mục đích hiển thị ở thẻ Xuất. Bạn cần kết nối chúng với logic nhân vật, vật lý và nhiệm vụ của từng game.

| Tệp | Nội dung |
| --- | --- |
| `.png`, `.json` | Ảnh toàn cảnh và thông tin ảnh theo quy trình xuất của dự án. |
| `.tiles.png`, `.tmj` | Bộ ô và bản đồ [Tiled JSON](https://doc.mapeditor.org/en/stable/reference/json-map-format/) gồm hai lớp ô `terrain`, `objects` và hai nhóm ẩn `markers`, `collision`. Tọa độ trong nhóm tính theo pixel. Giữ hai tệp cùng thư mục. |
| `.iso.tmj`, `.iso.tiles.png`, `.iso.png` | Bản đẳng cự có thêm lưới 48 × 24 px, bộ ô 48 × 48 px có khoảng trống cho phần nhô cao và ảnh xem trước. Vị trí vật thể theo [quy ước của Tiled](https://doc.mapeditor.org/en/stable/manual/layers/) dùng 24 đơn vị mỗi ô trên cả hai trục. |
| `.oblique.png`, `.oblique.tiles.png` | Ảnh và bộ ô góc xiên. Trường `oblique` trong JSON chứa gốc và độ dịch theo hàng, cột. Tệp Tiled chính dùng lưới vuông. |
| `.light.png`, `.iso.light.png` | Lớp ánh sáng riêng trong Tiled cho bản đồ có hiệu ứng sáng theo vùng. Ảnh toàn cảnh đã có ánh sáng. |
| `.landscape.png`, `.iso.landscape.png` | Lớp `landscape` làm mềm bờ nước, đường và thảm cỏ ở phong cách Tranh vẽ. Trong Tiled, ẩn lớp này khi sửa ô bên dưới. Xuất lại từ Studio để cập nhật lớp ảnh. Khi đọc tệp, tìm các lớp theo tên thay vì dựa vào thứ tự. |
| `.scenery.png`, `.iso.scenery.png` | Lớp `scenery` chứa cây, công trình và nhân vật vẽ vượt khung ô. Trong Tiled, ẩn `scenery` và bật `objects` khi sửa vật thể theo ô. Lớp ảnh không tự cập nhật khi chỉnh lưới trong Tiled. |
| `.sky.png` | Nền rời cho góc nhìn ngang, được tham chiếu từ lớp `sky` trong Tiled khi chưa gắn ảnh nền riêng. |
| `.map.json` | Dữ liệu cho mã game. `terrain` và `collision` đi từ trái sang phải, trên xuống dưới, tại chỉ số `y * cols + x`. Giá trị va chạm 1 là ô chặn. `objects` và `route` dùng tọa độ ô tính từ (0, 0) ở góc trên trái. Đi cảnh có `route` rỗng. |

## Vẽ và sửa bản đồ

Chọn **Game Kit → Bản đồ** để làm màn chơi nhìn từ trên (20 × 12 ô). Chọn **World** để vẽ địa hình nhìn ngang (32 × 18 ô), xem các lớp cuộn bằng **Parallax** hoặc dựng cảnh 3D khi có Blender.

Chọn loại ô ở dưới bản đồ, sau đó chọn công cụ trên thanh phía trên. Giữ chuột để xem trước, thả để áp dụng. Khi đang kéo, nhấn **Esc** để huỷ nét mà vẫn giữ cửa sổ mở.

| Thao tác | Cách dùng |
| --- | --- |
| Cọ (**B**) và Đường thẳng (**L**) | Chọn cỡ 1 × 1, 3 × 3 hoặc 5 × 5 rồi kéo. |
| Hình chữ nhật (**R**) | Kéo từ một góc đến góc đối diện để tô kín vùng. |
| Tô vùng (**F**) | Nhấp vào ô để thay tất cả ô cùng loại nối với nó qua cạnh. Các ô chỉ chạm góc giữ nguyên. |
| Lấy mẫu (**I**) | Nhấp vào ô có sẵn hoặc dùng **Alt + nhấp** để lấy loại ô đó và trở về cọ. |
| Chọn nhanh, xoá | Nhấn số **0–9** trong Game Kit, **0–4** trong World. Kéo chuột phải để xoá. |
| Lưới (**G**) | Ẩn hoặc hiện lưới. Toạ độ X, Y tính từ 0 ở góc trên trái. |
| Lùi và làm lại | **Ctrl+Z** lùi một nét, **Ctrl+Y** hoặc **Ctrl+Shift+Z** làm lại. Lịch sử giữ tối đa 40 lần sửa trong phiên chỉnh map. |

Nhập **Hạt giống** từ 1 đến 999 rồi nhấn **Enter** hoặc rời ô nhập để tạo lại địa hình. **Xoá địa hình** trong Game Kit chỉ xoá đá và nước, giữ các vật thể. Trong World, thao tác này xoá toàn bộ ô vẽ và giữ các lớp nền. Có thể hoàn tác cả hai thao tác. Chọn **2D · Tạo bản đồ** trong World để lưu thành asset mới. Mở asset đó rồi chọn **World** để sửa tiếp.

## Chơi thử một màn trong Game Kit

1. Mở thư mục dự án trong Amee. Trong **Studio**, chọn game ở danh sách dự án rồi bấm **Game Kit**. Nếu một kho mã có nhiều game, kiểm tra tên engine và đường dẫn ở đầu hộp thoại.
2. Chọn **Bản đồ → Tạo bộ 12 asset** để tạo màn Starfall Vale kèm nhân vật, quái, vật phẩm, kỹ năng và nhiệm vụ. Bộ này lưu trong thư viện Studio. Bấm lại **Game Kit → Chơi thử map**.
3. Di chuyển bằng phím mũi tên hoặc WASD. Bấm **Space** dùng phép và **E** để chờ. Bước đi và lượt chờ giúp hồi năng lượng và giảm thời gian hồi chiêu. Bạn cũng có thể dùng các nút dưới bản đồ.
4. Thử đi sang phải năm ô để lấy bình và bảo vật. Bấm Space, đi tiếp ba ô sang phải rồi đi lên bảy ô qua vật phẩm thứ hai. Đi sang phải bảy ô đến cổng vàng. Bấm **Chơi lại** để thử cách khác.
5. Muốn thay phép, bấm **Dừng thử** rồi chọn kỹ năng đã lưu ở danh sách trên khung xem trước. Chỉnh sức mạnh và bấm **Lưu thay đổi**. Để dùng kỹ năng mới, tạo asset riêng, mở lại map trong danh sách, vào **Liên kết map**, chọn kỹ năng và lưu.
6. Mở map đã lưu rồi chọn **Dự án game → Kiểm thử & xuất → Kiểm thử asset**. Bấm **Lưu bản chơi thử HTML** để lưu một tệp chơi được ngay trong trình duyệt khi không có mạng. Chọn **Xuất vào game** để lưu dữ liệu vào thư mục dự án.

### Các mẫu Game Kit

| Nội dung | Có thể chỉnh |
| --- | --- |
| Bản đồ | Lưới 20 × 12 nhìn từ trên, địa hình theo hạt giống, bảng màu, điểm xuất phát, cổng và vật thể tương tác |
| Nhân vật | Mèo, cáo, thỏ, máu, năng lượng, hồi theo lượt |
| Kỹ năng | Sóng sao, hồi phục, kết giới, sức mạnh, chi phí, thời gian hồi, bán kính |
| Vật phẩm | Bình máu, bình năng lượng, ngọc vàng, độ hiếm và giới hạn xếp chồng |
| Vũ khí phép | Cầu sao, nguyệt ấn hoặc pha lê, độ hiếm và điểm cộng phép |
| Quái & boss | Thạch, u linh, vua thạch, máu, chi phí khi chạm và vàng thưởng |
| NPC & thoại | Hình nhân vật, lời thoại, quà gặp lần đầu |
| Nhiệm vụ | Nhặt vật phẩm, gặp NPC hoặc dẹp quái, số lượng, mô tả và vàng thưởng |
| Cửa hàng | Giá mua, loại hồi phục, số lượng, tồn kho |
| Hiệu ứng | Tia sao, cổng, hào quang, số hạt và số vòng |
| Giao diện | Thanh trạng thái chia đoạn hoặc nút có bốn trạng thái |
| Âm thanh | Chuông, nhặt đồ, dịch chuyển, cao độ, âm lượng và thời lượng, xuất WAV đơn kênh 22.05 kHz |

Chọn **Xuất phát** hoặc **Đích** rồi nhấp vào vị trí mới để di chuyển điểm đó. Hai điểm này được giữ nguyên khi vẽ hoặc xoá địa hình. Chọn **Lối đi** để dọn vật cản theo ý muốn.

Bật **Đường đi** để xem lối ngắn nhất tới cổng. Viền đỏ đánh dấu đích và vật thể không thể tiếp cận. Nếu đường tới cổng bị chặn, viền vàng đánh dấu các ô đá hoặc nước mà **Mở đường** sẽ dọn. Công cụ ưu tiên dọn ít ô nhất. Nhấn **Ctrl+Z** để khôi phục chúng. Đường gợi ý chưa tính các điểm phải ghé để hoàn thành nhiệm vụ. Hãy kiểm tra mục tiêu, năng lượng và loại phép rồi chơi thử để cân bằng độ khó.

**Sửa hình.** Game Kit xem trước hình sinh từ mẫu. Dùng **Mở trình sửa** để chỉnh lớp, khung và điểm ảnh. Gói xuất và bản HTML dùng hình đã lưu của các asset liên kết. Khi lớp gốc đã được vẽ tay, tạo bản sao nếu muốn đổi mẫu mà vẫn giữ bản vẽ. Độ hiếm và giới hạn xếp chồng là dữ liệu cho engine. Bản chơi thử dùng vật phẩm ngay khi nhặt và có giao diện trạng thái riêng.

**Dữ liệu xuất.** Tệp `*.level.json` có phiên bản, kích thước, loại ô, danh sách ô bị chặn, đường dẫn ảnh nền và các asset liên kết. Đọc ô tại `map.cells[y * cols + x]`, bắt đầu từ góc trên trái. Mỗi mục trong `assets` chứa thông số `kit`, tên ảnh, vùng và thời lượng từng khung. Mục âm thanh có thêm tên tệp WAV. Dữ liệu này cần được nối vào logic của game đích. Studio không tự sửa mã nguồn. Bản HTML chạy độc lập, dùng quy tắc theo lượt của Game Kit.

**Agent.** Với asset kỹ năng, thử yêu cầu “Đọc asset_read, đổi tiêu hao năng lượng thành 8 và hồi chiêu thành 3 lượt, sau đó chạy check_asset.” Lệnh tương ứng là `{"op":"tune_kit","stats":{"cost":8,"cooldown":3}}`. Agent có thể chỉnh chỉ số và lời thoại trên toàn asset. Dùng Game Kit cho tham số dựng hình, âm thanh và liên kết bản đồ.

## Làm việc với dự án có sẵn

1. Trong **Studio**, bấm **Mở dự án** để chọn thư mục đầu tiên. Khi đã có nhiều thư mục, dùng danh sách cạnh **Thư viện dự án** để chuyển nhanh giữa chúng. Mở **Dự án game** và chọn game theo đường dẫn nếu kho mã có nhiều game. Mỗi game có danh sách asset liên kết và hạn mức riêng lưu trên máy.
2. Trong **Phân tích**, tìm ảnh theo tên, lọc PNG trùng, lỗi hoặc quá lớn và xem các đường dẫn chưa tìm thấy. Bộ quét đọc đường dẫn tĩnh. Tài nguyên được nạp bằng tên ghép lúc chạy có thể không xuất hiện trong danh sách tham chiếu. Bấm **Quét lại** sau khi sửa tệp bên ngoài.
3. Đặt giới hạn cạnh dài của atlas, bộ nhớ ảnh RGBA8 và số tam giác mỗi model. Bấm **Lưu cấu hình**. Bộ nhớ RGBA8 tính theo kích thước toàn atlas nhân 4 byte mỗi pixel, chưa tính mipmap hay bản sao của engine.
4. Chọn **Dùng ảnh** để nhập bản sao PNG hoặc lấy màu cho Scout. Trong **Tạo & nhập**, chọn mẫu và bấm **Tạo và liên kết**. Với asset đã có trong Studio, mở asset rồi bấm **Liên kết asset đang mở**. Mỗi asset liên kết với một game. Agent nhận thông số của game và kiểm tra hạn mức khi sửa bản nháp.
5. **Kiểm tra cả bộ** đo các phiên bản đã giữ. Mở asset cần sửa, chọn **Kiểm thử & xuất → Kiểm thử asset**. Nếu vượt hạn mức, chọn **Tạo nháp tối ưu** khi có, xem thay đổi, bấm **Giữ** rồi kiểm thử lại. Lớp bị khóa, ảnh chia lưới, ảnh chín lát, bản đồ và model có rig hoặc clip cần chỉnh thủ công.
6. Với Godot, có thể kèm cảnh xương và bấm **Thử trong Godot**. Studio nhập gói vào dự án tạm để đo clip và khớp hoặc đối chiếu lưới 3D. Bước này không chạy mã game hay đo FPS trong màn chơi.
7. Kiểm tra thư mục đích và các tệp đánh dấu trước khi **Xuất vào game**. Chỉ cho phép thay thế khi đúng tên. Có thể hoàn tác lần xuất khi các tệp vẫn giữ nguyên nội dung Studio vừa ghi.

| Game | Gói 2D | Model 3D | Thư mục đích trong game |
| --- | --- | --- | --- |
| Godot | PNG, JSON, SpriteFrames và cảnh xương tùy chọn | GLB | `assets/amee` |
| Unity | PNG, JSON và mẫu trình nhập | FBX | `Assets/Amee` |
| Unreal | PNG, JSON và Paper2D | FBX | `Content/Amee` |
| Phaser, PixiJS, Three.js, Babylon.js, Web và thư mục khác | PNG và JSON | GLB | `assets/amee` |

Ví dụ, Scout với 17 khung 64 × 64 px tạo atlas 320 × 256 px. Nếu đổi hạn mức thành 128 px sau khi tạo, bản nháp giảm mỗi khung còn 25 × 25 px và atlas còn 125 × 100 px. Kiểm tra nét mặt và vùng va chạm trước khi giữ.

## Thử một vòng từ ảnh đến game

1. Vào **Tạo mới → 2D**, chọn **48** rồi bấm **Tạo ảnh**. Mở **Studio Ops**, nhập [Mochi-48.json](Mochi-48.json) và chọn **Chạy thử → Giữ**. Chọn đoạn **Run** rồi nhấn **Enter**. Đường phân cách giữa các bảng kéo được. Bấm đúp để đặt lại kích thước.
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

## Pose Studio

Mở **Pose Studio** bên cạnh **Rig & Mesh**. Thư viện lưu tối đa 32 tư thế trong từng tài liệu. Mỗi tư thế lưu góc và độ dời của các khớp, không kèm ảnh hay trang phục. Khi dùng lại tư thế, Studio giữ hình vẽ của khung nguồn.

1. Kéo **Khung nguồn** tới dáng cần lưu, nhập tên rồi bấm **Lưu khung nguồn**. Lặp lại ở khung khác. Chọn một hình thu nhỏ để đặt tư thế đích.
2. So sánh khung gốc bên trái và kết quả bên phải. Chọn một khớp trên hình bên phải để chỉ chỉnh khớp đó và các khớp con. Bấm lần nữa để trở lại toàn bộ nhân vật. Các khớp khóa và tổ tiên của chúng được giữ nguyên.
3. **Đổi trái / phải** ghép các lớp cùng tên có dấu bên như Arm L và Arm R, Tay trái và Tay phải. Tính năng này đổi góc và độ dời của xương, giữ nguyên nét vẽ. Dùng **Mức trộn** để điều chỉnh cường độ.
4. **Một khung** chỉ áp dụng tư thế ở khung nguồn. Studio có thể bổ sung các mốc trong khoảng nội suy để giữ nguyên các khung xung quanh.
5. **Đoạn mới** tạo chuyển động từ khung nguồn hoặc từ một tư thế đã lưu. Đặt tên đoạn, số khung, FPS và kiểu nội suy. Chọn **Vòng lặp đi và về** nếu muốn nhân vật trở về dáng ban đầu. Xem thử rồi bấm **Tạo đoạn chuyển động**. Mỗi khung mới sao chép hình vẽ và hitbox của khung nguồn. Gắn sự kiện sau khi tạo đoạn. Mở khóa các lớp trước khi thêm khung.

Trong **Studio Ops**, có thể thử chuỗi sau trên nhân vật mẫu còn nguyên. Hai khung đầu vào dùng chỉ số bắt đầu từ 0.

```json
[
  {"op":"save_pose","name":"Đứng","frame":0},
  {"op":"save_pose","name":"Bước","frame":10},
  {"op":"pose_clip","name":"Đổi chân","frame":0,"start":"Đứng","pose":"Bước","mirror":true,"mix":0.9,"count":16,"fps":16,"loop":true,"ease":"smooth"}
]
```

Lệnh `apply_pose` nhận `frame`, `pose` và các tùy chọn `root` (mã lớp đầu nhánh), `mirror` và `mix` từ 0 đến 1. `remove_pose` nhận `name`. Muốn ghi đè tư thế có sẵn bằng `save_pose`, đặt `replace` thành `true`. Lưu một gói Amee để mang thư viện theo tài liệu.

## Tự động hóa và vibe coding

Mở **Studio Ops**, nhập tệp JSON hoặc dán danh sách lệnh rồi bấm **Chạy thử**. Chọn **Giữ** để áp dụng hoặc **Bỏ** để quay lại. Bạn có thể sửa lệnh và lưu quy trình trên máy. Mỗi lượt nhận 1–400 lệnh. Studio kiểm tra cả danh sách trước khi tạo bản nháp. Lỗi ở một lệnh sẽ không thay đổi tài liệu chính.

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
