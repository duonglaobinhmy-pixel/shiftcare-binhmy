# PATCH ShiftCare V12 R13 — Lịch ca nhân viên
Chỉ áp dụng sau R13. Gồm 4 file sửa, 1 CSS mới và 1 test mới; không chứa dữ liệu, .env, node_modules, dist hoặc toàn bộ source.
Giữ release R13. Không có migration hoặc file runtime cần xóa.
Sao lưu các file hiện hữu trong patch trước khi ghi đè vào thư mục ứng dụng. Giữ nguyên các file khác.
Sau khi giải nén đúng thư mục /opt/shiftcare:
  cd /opt/shiftcare
  node --test server/test/staff-roster-month.test.js server/test/care-focus-r13.test.js
  npm --prefix client run build
  sudo systemctl restart shiftcare.service
  curl -fsS http://127.0.0.1:8788/api/health/ready
Chỉ chạy bước tiếp theo nếu bước trước thành công.
Kiểm tra /reports/staff?month=2026-12 rồi chọn 2027-01, tháng trước, tháng sau. Tháng không có ca thật sẽ hiện 0. Bộ lọc nhân viên bao gồm người đã nghỉ nếu có phân công trong tháng.
Lịch mới gọi /api/reports/staff/calendar?view=roster&from=2026-12-01&to=2026-12-31, thêm branchId/staffId nếu chọn. Một HTTP request, 2 truy vấn PostgreSQL phạm vi tháng/cơ sở, không đọc care records. JSON fallback dùng cùng logic. Lịch ca tính theo shift_date; chi tiết ngày vẫn có thể hiển thị phát sinh của ca nguồn hôm trước.
Số lượt phân công sáng/tối tính theo phân công mỗi ca; số người sáng/tối trong ô ngày đếm riêng biệt theo ngày và loại ca.
Kiểm thử đã chạy: 4 test mới và 8 test care-focus. JSX và JS syntax OK. Chưa xác minh PostgreSQL production hoặc build Vite/iPad thực tế vì môi trường thiếu dependencies. Không tự tạo ca lịch sử hay sửa/xóa phân công.
