# R13 Followup Journal Patch
Áp dụng sau R13 Staff Calendar Patch và Night Shift Report Hotfix.
Chỉ 3 file source sửa, 1 file test mới, tài liệu. Không migration, không đổi dữ liệu hoặc sửa form nhập liệu.
Báo cáo chi tiết mặc định nhật ký theo NCT (cơ sở + mã NCT) và có nút Chi tiết từng ca. Mỗi ghi nhận độc lập giữ đúng shift_id; thứ tự theo thời điểm thật. Cùng NCT không có nghĩa cùng vấn đề. Kết quả xử lý được hiển thị vào ca resolvedInShiftId với thông tin nguồn, không cộng thành ghi nhận mới. Chỉ dùng trạng thái đã hoàn tất và timestamp thật đã lưu; không suy đoán ca xử lý nếu thiếu dữ liệu. Mục còn tồn không tự được đóng khi nhập ghi nhận mới. Dùng nút Cập nhật kết quả hoặc checkbox trong ca chăm sóc khi đã xử lý thực tế. Báo cáo vẫn chỉ đọc. 
Một HTTP request cho chi tiết ngày, dùng cùng truy vấn care với điều kiện bổ sung theo mã ca xác nhận; không gọi API riêng từng NCT.
Sau sao lưu và giải nén đúng đường dẫn:
cd /opt/shiftcare
node --test server/test/staff-followup-journal.test.js server/test/staff-day-shift.test.js server/test/staff-roster-month.test.js server/test/care-focus-r13.test.js
npm --prefix client run build
sudo systemctl restart shiftcare.service
curl -fsS http://127.0.0.1:8788/api/health/ready
Chỉ tiếp tục khi lệnh trước thành công. Kiểm thử 18/18 test logic, JSX và JS syntax OK. Chưa xác minh PostgreSQL production, Vite build và Safari iPad. Cần kiểm tra ca sáng có ghi nhận, ca tối thêm ghi nhận và xác nhận kết quả mục tồn, báo cáo không đếm đôi.
