# ShiftCare V12 R4 — chỉ các file thay đổi so với R3
Release: shiftcare-v12-ipad-settings-r4.

## Triển khai
Giải nén vào gốc repo đang ở V12 R3, review git diff và commit/push.
Trên AWS sau khi push:
```bash
cd /opt/shiftcare && git pull --ff-only && bash deploy/deploy-v12.sh
```
Nếu đã chuyển code mới trực tiếp vào AWS:
```bash
cd /opt/shiftcare && bash deploy/deploy-v12.sh
```
Script cài dependencies theo lockfile, build frontend, restart shiftcare.service, kiểm tra readiness release R4, Settings router và DB. Không chạy migration, không sửa mật khẩu hoặc import dữ liệu. Không ghi đè server/.env, server/data, file Settings mã hóa hoặc PostgreSQL. File Settings server phải có quyền ghi và khóa mã hóa tương tự R3. Nếu đã push GitHub nhưng repo AWS chưa cập nhật thì vẫn cần git pull (hoặc pipeline deploy).

## Cách kiểm tra roster
- Tình huống có 1 ghi nhận tồn từ ca trước và không có ghi nhận mới: danh sách hiển thị 0 lượt mới + 1 tồn ca trước, trạng thái cần bàn giao nếu record đánh dấu handover; icon đúng loại ghi nhận và mở drawer của đúng record.
- Nhiều bản ghi cùng loại: hiển thị một icon đại diện mỗi loại ở từng nhóm (ưu tiên cảnh báo chưa xử lý, rồi mới nhất); số lượt vẫn tính đầy đủ tất cả bản ghi.
- Tìm theo tên có/không dấu, mã NCT, khu/phòng/giường: roster, việc tồn và nhật ký được lọc cùng ID; không ảnh hưởng KPI toàn ca. Số tìm kiếm không phụ thuộc số trang bảng.
- Các chỉ số báo cáo/ca, trạng thái xử lý, phân quyền và dữ liệu cũ không thay đổi. Phiếu tồn không tự được tính là phiếu mới. Khi xử lý tồn, UI đọc lại danh sách từ API theo quy trình hiện có.

## Avatar AI
Admin > Settings > Trợ lý AI > Ảnh đại diện. Chọn PNG/JPEG/WebP tối đa 10 MB (tối đa 40 megapixel), cắt vuông ở giữa và nén JPEG tới tối đa 512 × 512, tối đa 256 KiB trước khi gửi. Preview, kích cỡ/KB, Lưu ảnh, Xóa ảnh, Hủy. Cấu hình AI khác lưu bằng nút riêng, không phải lưu lại Gemini key khi đổi avatar. Sau khi lưu, nút bot và header dùng ảnh mới; tất cả người dùng đã đăng nhập được đọc avatar, chỉ Admin được thay đổi. Emoji mặc định khi chưa có ảnh/ảnh lỗi. Avatar dùng file Settings mã hóa hiện tại, không lưu vào client source, Base64 không xuất hiện trong response Settings/status, chỉ trong API avatar chuyên biệt có xác thực. Không gửi ảnh lên Gemini.
API thêm: PUT/DELETE /api/settings/assistant-avatar (ADMIN); GET /api/ai/avatar (authenticated).
Không yêu cầu thêm dependency hoặc migration.

## Kiểm thử
Production Vite build thành công; SSR smoke test kiểm tra form, thẻ ghi nhận và trạng thái roster.
6/6 test đích danh: API chạy thật, quyền Admin/nhân viên, lưu/xóa/avatar đọc có xác thực và profile metadata; size/type/header và encrypted persistence; tìm kiếm và đếm mới/tồn.
Full suite: 73/78 passed, giữ nguyên 5 lỗi tồn tại từ R3 (business date ca đêm, attribution 2 trường hợp, floor thiếu và phân trang BCare 21/22). Không sửa các nghiệp vụ này trong patch.
Chưa thử trực tiếp trên iPad/Safari thật, thao tác canvas upload qua trình duyệt thật hoặc AWS production. Sau khi triển khai, nên kiểm tra trên iPad và tải lại PWA. Không cần đưa dữ liệu NCT thật vào môi trường test.
