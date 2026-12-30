# ShiftCare V12 R7 — BCare → ShiftCare & Nhật ký biến động

Bản vá dựa trên V12 R6 (AI Personality). Chỉ chép các file trong ZIP, giữ nguyên .env, database, dữ liệu ảnh, mật khẩu, và các bản vá đã cài R4/R5/R6. Không chạy lệnh xóa DB, seed, import hoặc migration. Không đụng các chức năng AI/ghi âm hiện có trong bản này.

## 1. Đồng bộ

- BCare Legacy là nguồn hồ sơ gốc. ShiftCare gọi API đọc BCare, không ghi ngược.
- Trong **Cài đặt → BCare cũ → Đồng bộ hồ sơ NCT**, Admin chọn ca đang mở và bấm **Đồng bộ lại từ BCare**. Cũng có nút trong danh sách ca và đầu trang chi tiết ca, theo quyền SHIFT.UPDATE.
- Mỗi lần đồng bộ gọi API trực tiếp và đọc đủ trang; không dùng mock. Lỗi, thiếu trang, số lượng sai, hồ sơ thiếu thông tin nhận dạng hoặc không có NCT đúng phạm vi sẽ dừng trước khi thay roster. Chống bấm trùng theo ca trong cùng tiến trình backend.
- Cập nhật hồ sơ khớp theo mã NCT bất biến, không đổi ID roster, trạng thái ghi nhận hoặc lịch sử chăm sóc. Mọi thay đổi roster PostgreSQL nằm trong một transaction, kiểm tra khóa/chữ ký lại ngay trước khi ghi.
- NCT không còn thuộc phạm vi ca: bỏ khỏi roster nếu chưa từng ghi chăm sóc/tiêu tiểu; giữ và gắn nhãn lịch sử nếu đã có bản ghi, kể cả đã xóa mềm. Không cho ghi mới đối với dòng chỉ giữ lịch sử. Khi NCT xuất hiện lại ở BCare, bỏ nhãn và cập nhật thông tin mới.
- Sửa lỗi dữ liệu lịch sử ghi đè bảng tham chiếu hồ sơ gốc khi lưu chăm sóc.
- Không tự chạy polling hay webhook; đồng bộ theo yêu cầu và nạp BCare khi tạo ca. Để triển khai realtime tự động cần đặc tả/tần suất API BCare.
- Ca đã chốt/đã khóa không đổi. Local PostgreSQL vẫn cần để lưu ca và hồ sơ chăm sóc.

## 2. Nhật ký biến động

Di chuyển lên ngay sau thanh tìm kiếm, trước các khối lịch theo dõi, tồn ca trước và danh sách NCT. Khung cuộn dọc độc lập, cao tối đa khoảng 400px (giới hạn theo viewport), giữ đầy đủ avatar, icon, sinh hiệu, trạng thái và popup xem chi tiết. Hiện số lượt phù hợp tìm kiếm. Không thay đổi dữ liệu hay tính toán báo cáo.

## 3. Triển khai

Chép đè đúng đường dẫn vào source đã có R6, commit/push GitHub, sau đó vào AWS:

    cd /opt/shiftcare && git pull --ff-only && npm --prefix client run build && sudo systemctl restart shiftcare.service && curl --retry 20 --retry-connrefused --retry-delay 1 -fsS http://127.0.0.1:8788/api/health/ready

Nếu mã đã nằm trên AWS, bỏ git pull. Không cần đổi SSH key khi đã có quyền truy cập repo. Nếu Git yêu cầu passphrase, dùng key đã cấu hình được hoặc quy trình thay deploy key riêng.

Kiểm tra health trả release "shiftcare-v12-bcare-roster-r7" và features.bcareRosterSync=true. Cần restart backend, không chỉ build frontend. Nếu PWA dùng bản cũ thì đóng mở lại và tải lại trang sau deploy.

Hoặc chạy script deploy/deploy-v12.sh đã cập nhật, script này chạy kiểm tra R7, cài deps theo lockfile, build, restart và xác minh release.

## 4. Kiểm tra

    cd /opt/shiftcare && node --test server/test/roster-sync.test.js

    cd /opt/shiftcare/server && node --test test/shift-roster-resolution.test.js

Test thứ hai cần node_modules. Môi trường tạo bản vá đã chạy 20 test độc lập (gồm mock/validation, UI source, regression các utilities); SQL được kiểm tra cấu trúc chứ chưa được chạy trực tiếp với PostgreSQL/BCare production. Cần xác nhận trên AWS và iPad:
1. Đổi phòng/giường NCT thử được phép ở BCare, đồng bộ ca mở: ID giữ nguyên, vị trí mới hiển thị, ghi nhận cũ vẫn nguyên.
2. NCT đã chuyển cơ sở nhưng có lịch sử: ca cũ giữ dòng có nhãn lịch sử, ca cơ sở mới cập nhật theo BCare.
3. Ca đã ký: không cho đồng bộ; khi BCare lỗi không sửa roster.
4. Nhiều ghi nhận: nhật ký hiện trước danh sách NCT, cuộn bên trong, popup mở đúng bản ghi.
5. Không lộ tài khoản/mật khẩu/khoá API trong phần báo cáo.
