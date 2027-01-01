# ShiftCare Bình Mỹ — V12 R13 (12.0.13)
Bản nâng cấp source ngày 01/01/2027. React/Vite + Node.js/Express + PostgreSQL.

## Triển khai trên máy hiện hữu
Đây là **full source**, không phải bản dump dữ liệu. ZIP loại trừ server/data/*.json, .env, node_modules, dist để tránh ghi đè dữ liệu và cấu hình đang vận hành.
1. Sao lưu thư mục ứng dụng và PostgreSQL theo quy trình nội bộ; hoàn tất các form đang nhập.
2. Giải nén vào thư mục staging; chép source vào /opt/shiftcare, **giữ nguyên** file .env, server/.env, server/data và client/dist đang có. Không dùng rsync --delete. Hai file mồ côi server/src/routes/store.service.js, server/src/routes/fast-query.service.js không còn được sử dụng; có thể xóa sau khi đối chiếu source.
3. Tại máy chủ:
   ```bash
   cd /opt/shiftcare
   bash deploy/deploy-r13-care-workflow.sh
   ```
   Script chạy các test độc lập, đọc schema PostgreSQL, build frontend vào staging, restart shiftcare.service, kiểm tra health release R13, rồi publish frontend. Nếu schema không đúng hoặc build lỗi, dừng. Không chạy migration mới, không tự khôi phục bảng archive. Dữ liệu thật không được đổi bởi script.
4. Sau khi thành công, reload Safari/iPad và kiểm tra ca đang trực, tài khoản CSKH, danh sách nhân sự.

## V12 R13 — Dashboard và CSKH
- Dashboard phân biệt phát sinh ngày chọn, xác nhận xử lý trong ngày theo thời điểm thực tế, và cảnh báo còn mở từ bất kỳ ngày/ca nào. Ví dụ 11 NCT tồn ngày trước, 0 phát sinh hôm nay: 11 đang theo dõi, 0 phát sinh, không phải mất dữ liệu. Không coi “đang theo dõi” là “đã xử lý”.
- Bảng biến động theo nhóm có lượt phát sinh ngày, số NCT ưu tiên đỏ, vàng cần xử lý, đang theo dõi; biểu đồ cột thu nhỏ. NCT có nhiều nhóm có thể xuất hiện ở nhiều nhóm nhưng tổng toàn hệ thống đếm một lần theo cơ sở + NCT.
- Danh sách việc cần xử lý theo 5 NCT/trang (server chọn trang); CSKH 10 NCT/trang. Bộ lọc tự cập nhật URL, debounce, hủy request cũ. CSKH lấy dữ liệu chăm sóc hiện hành, không phụ thuộc bảng Operations đã archive.
- CSKH xếp theo đỏ → vàng cần xử lý → đang theo dõi → ghi nhận ngày chọn; lọc khu/tầng theo ghi nhận ưu tiên; danh sách có ảnh, tên, vị trí, nội dung. Panel chi tiết mở ghi nhận gốc, chọn các ghi nhận còn mở/ngày đã chọn cùng phạm vi, lịch sử NCT và tin nhắn nháp có thể sửa/sao chép. Nút Sao chép nhanh dùng bản nháp ghi nhận ưu tiên; không gửi tin và không đánh dấu đã liên hệ.
- **Settings → AI · CSKH**: quyền Admin, cấu hình bật/tắt, quy tắc văn phong và ví dụ giả lập. Đây là prompt cấu hình, không fine-tune mô hình. Tính năng AI tắt mặc định. Cần Gemini key đã cấu hình và đơn vị cho phép gửi thông tin; người dùng xác nhận mỗi lần, nên bỏ mọi thông tin định danh không cần thiết. AI chỉ nhận bản nháp và hướng dẫn, không tự truy vấn NCT, không cập nhật hồ sơ. Có hoàn tác, không retry nhiều model, lỗi giữ nguyên nháp. Đầu ra AI có thể diễn đạt sai, phải đối chiếu trước khi liên hệ gia đình.
- Không thêm migration. Không sửa/xóa dữ liệu chăm sóc trong khi cập nhật. API cũ /cskh/daily vẫn tồn tại để tương thích; giao diện mới dùng /api/cskh/focus.
- Kiểm tra production: đăng nhập Admin/CSKH đúng phạm vi, chọn ngày không phát sinh nhưng còn cảnh báo, lọc khu, phân trang 5/10, mở chi tiết, sao chép, kiểm tra AI bật/tắt và lỗi provider. Kiểm tra iPad dọc, ngang và split view. Các test HTTP, build Vite và schema PostgreSQL phải chạy trên máy đã cài dependencies, script deploy tự kiểm tra trước khi publish.

## Các thay đổi R12
- Responsive: bảng lớn cuộn ngang trong container, danh sách NCT dùng thẻ ở <=1024px, ca trực và các nút xuống hàng tự nhiên, menu mobile một nút; không ép chữ từng ký tự.
- Trang ca: tìm NCT ngay bên dưới ô search; lịch đường huyết, tồn ca và nhật ký nằm dưới roster. Báo cáo liên kết trực tiếp ca hiện tại và ca trước cùng phạm vi.
- Tồn ca: chọn từng ghi nhận hoặc tất cả kết quả hiển thị, ghi kết quả thực tế chung, xác nhận. Một POST /api/change-logs/resolve-batch, transactional, audit từng ghi nhận, kiểm tra quyền/roster/ca mở. Không tự đánh dấu hoàn tất vì đã xem hay ký ca.
- Báo cáo ca mặc định hiển thị 12 ca gần nhất khi không chọn ngày; khi chọn ngày lọc tại server. Ca trước phải cùng cơ sở, khu/phòng với ca hiện tại (không tự ghép dữ liệu khác khu).
- Báo cáo nhân viên, biến động: biểu đồ cột (sinh hiệu vẫn đường theo thời gian), trục hiển thị có giới hạn, trạng thái không phát sinh rõ ràng.
- CSKH: bỏ redirect/ẩn menu, giữ quyền chỉ đọc và phạm vi cơ sở; nếu migration 006 đã archive prototype, báo cáo dùng dữ liệu chăm sóc hiện hành. Không gộp prototype archive hay ghi vào archive; nếu cả bảng public và archive tồn tại, preflight dừng.
- URL query: dashboard, báo cáo từng ca, báo cáo biến động, báo cáo nhân viên, CSKH tự cập nhật sau debounce 350ms; không có nút Áp dụng. Server xử lý bộ lọc báo cáo. Roster đã tải trong ca lọc cục bộ để không gọi API mỗi lần gõ và giữ lịch sử/đếm toàn ca chính xác.
- Báo cáo nhân viên hợp nhất calendar + staff vào một HTTP request; GET trùng đang chạy dùng single-flight theo token/URL (không gộp các request có AbortSignal riêng); operations router xác thực đúng route, tránh chạy middleware hai lần.
- Chuông cảnh báo: cập nhật nhẹ qua alert-counts mỗi 15 giây lúc tab mở và có mạng, không reload dashboard, ngừng khi ẩn tab. Đây là near-real-time, không phải WebSocket.
- getStore: gộp các lượt đọc đang chạy, invalidation khi ghi; các endpoint nhanh SQL cũ giữ nguyên. Chưa thay toàn bộ getStore bằng SQL riêng cho từng module; cần EXPLAIN/benchmark với DB thật.
- Version 12.0.12, health/release + service worker R12, changelog này thay README cũ. Tài liệu lịch sử trong docs/archive/ và các handover cũ chỉ tham khảo.

## Kiểm tra
- 107 file JS/JSX parse thành công (parser Babel).
- 37 unit/regression test chạy được đạt; HTTP tests và build Vite chưa chạy được tại môi trường đóng gói (thiếu dependencies npm, không có cache phù hợp).
- Mới thêm HTTP regression kiểm tra batch atomic, không xác nhận thì từ chối, retry idempotent, audit và báo cáo ca trước. Script deploy sẽ chạy trên fixture JSON tạm, không đụng dữ liệu production.
- Chưa thử thiết bị iPad thật hoặc PostgreSQL production. Kiểm tra thêm: Safari portrait/landscape, split view, kích thước 375/768/820/1024, CSKH đúng cơ sở, tick từng/all và thử tài khoản chỉ xem, chuyển ngày/search kiểm tra Network, đối chiếu báo cáo ca gần nhất.

## API mẫu
- GET /api/shift-history?from=2026-12-30&to=2027-01-01&shiftType=NIGHT
- GET /api/shift-history (12 ca gần nhất)
- GET /api/reports?from=2026-12-30&to=2027-01-01&q=ten&risk=YELLOW
- GET /api/reports/staff/calendar?from=2027-01-01&to=2027-01-31&includeStaff=1
- POST /api/change-logs/resolve-batch: {"ids":["id1","id2"],"targetShiftId":"current","note":"Kết quả xử lý thực tế","confirm":true}

Các tài liệu R3–R11 giữ để xem lịch sử; lệnh deploy của release hiện tại là deploy-r12-care-workflow.sh.
