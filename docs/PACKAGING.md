# Đóng gói, ký và phát hành

## Build
```bash
npm test && npx tsc --noEmit
npm run package:win        # vite build + electron-builder --win → release/
```
Kết quả trong `release/` (đã nằm trong `.gitignore`):
- `Gemini Project Studio Setup <version>.exe` — bộ cài NSIS (tên lấy từ `package.json`; `scripts/windows/cap-nhat-extension.bat` cũng đọc phiên bản từ đó).
  Bộ cài có các trang: chọn thư mục cài → **Lối tắt** (ô chọn "Tạo lối tắt trên màn hình Desktop" / "Tạo lối tắt trong menu Start", mặc định chọn cả hai) → cài → chạy Amee. Trang lối tắt nằm ở `build/installer.nsh` (lưu UTF-8 có BOM; các hàm trang phải ở trong macro `customPageAfterChangeDir` vì file được nạp trước MUI2). electron-builder không tự tạo lối tắt (`createDesktopShortcut`/`createStartMenuShortcut` = false); lối tắt do script tạo, gắn AppUserModelID (`${APP_ID}`) để thông báo Windows hiện đúng tên, và chỉ bị xoá khi gỡ cài thật (không xoá khi cập nhật). Cài im lặng `/S` bỏ qua trang và tạo cả hai. Giao diện bộ cài tiếng Việt (`language: 1066`).
- `Gemini Project Studio <version> Portable.exe` — bản chạy thẳng.
- `release/win-unpacked/` — dùng để kiểm tra nhanh nội dung đóng gói.

Quy tắc đóng gói (bất biến an toàn): chỉ `dist/`, `desktop/`, `public/`, `package.json` vào `app.asar`; **không** đóng gói `node_modules` runtime (ứng dụng không có dependency runtime ngoài Electron), không đóng gói `tests/`, `docs/`, file `.env`/khoá. `extension/` và `docs/HUONG_DAN_NHANH.html` được chép vào `resources/` (extraResources) để người dùng nạp vào Chrome/Edge.

`build.publish` đặt `null` có chủ đích: `npm run package:win` **không bao giờ tự đăng** bản phát hành lên GitHub.

## Ký mã (code signing) — chưa thực hiện được trong repo này
Bộ cài chưa ký sẽ bị Windows SmartScreen cảnh báo. Để ký bạn cần chứng chỉ ký mã (OV/EV) của chính bạn; **không** commit chứng chỉ hay mật khẩu. electron-builder tự đọc biến môi trường:
```powershell
$env:CSC_LINK = "C:\secure\codesign.pfx"        # đường dẫn hoặc base64 của .pfx
$env:CSC_KEY_PASSWORD = "<mật khẩu>"             # chỉ đặt trong phiên shell / secret của CI
npm run package:win
```
Kiểm tra sau khi ký: `Get-AuthenticodeSignature "release\Gemini Project Studio Setup <version>.exe"` phải có `Status = Valid`.

## Cập nhật ứng dụng
- **Tự cập nhật qua GitHub Releases** (`desktop/updater.cjs`, quyết định của người dùng 2026-12-10). Bản đã cài bằng bộ cài NSIS tự hỏi `releases/latest` của `doubleD1302/Gemini-Amee` lúc mở và mỗi 6 giờ (tắt được: Cài đặt → Cập nhật). Có bản mới ⇒ tải ngầm bộ cài vào `userData/updates/`, kiểm tra SHA-256 với `digest` mà GitHub tính cho tệp, rồi hiện nút **"Khởi động lại để cập nhật"** trên thanh trên cùng (kèm thông báo trong chuông). Chỉ khi người dùng bấm, app mới chạy bộ cài ở chế độ cập nhật im lặng (`--updated /S --force-run`: giữ lối tắt, cài xong tự mở lại) và thoát.
- Bản chạy thẳng (Portable), `win-unpacked` hay chạy từ mã nguồn không tự cài được: chỉ báo có bản mới và mở trang phát hành.
- Bộ cài **chưa ký mã**: digest chỉ bảo đảm tệp không hỏng/bị tráo trên đường; tính xác thực dựa vào tài khoản GitHub của repo. Bảo vệ tài khoản bằng 2FA; khi có chứng chỉ ký mã thì ký bộ cài (xem trên).
- **Phát hành một bản mới** (để các máy đã cài tự cập nhật):
  1. Tăng `version` trong `package.json` + lockfile (`npm version X.Y.Z --no-git-tag-version`), commit, push.
  2. `npm run package:win` (hoặc chỉ `npx electron-builder --win nsis`).
  3. Tạo Release có tag `vX.Y.Z` (không phải draft/pre-release) và đính kèm **đúng** tệp `Gemini Project Studio Setup X.Y.Z.exe`:
     ```powershell
     gh release create vX.Y.Z "release\Gemini Project Studio Setup X.Y.Z.exe" --title "Amee X.Y.Z" --notes "Ghi chú thay đổi"
     ```
     GitHub đổi dấu cách trong tên tệp thành dấu chấm và tự tính `digest` sha256 — updater chấp nhận cả hai dạng tên và từ chối tệp không có digest.
- Kiểm tra thủ công cũ (`app:check-update`, `desktop/update-check.cjs`) vẫn còn cho tương thích.
- Extension (thư mục `extension/`) cập nhật bằng cách chép lại thư mục (hoặc chạy `scripts\windows\cap-nhat-extension.bat`) rồi bấm Reload ở `chrome://extensions`. Tab Bridge cho biết extension có khớp phiên bản/giao thức với Studio hay không.

## Danh sách kiểm tra phát hành
1. `npm test` xanh, `npx tsc --noEmit` exit 0, `npx vite build` OK.
2. Tăng phiên bản trong `package.json` và lockfile. Bridge đọc phiên bản trực tiếp từ package. Khi đổi giao thức, cập nhật `PROTOCOL`, `GPS_PROTOCOL` và phiên bản extension.
3. `npm run package:win`; mở `release/win-unpacked/Gemini Project Studio.exe` kiểm tra thủ công (giao diện Electron thật chưa được chạy trong CI).
4. Ký (nếu có chứng chỉ), tạo release trên GitHub, đính kèm bộ cài, ghi chú thay đổi.
