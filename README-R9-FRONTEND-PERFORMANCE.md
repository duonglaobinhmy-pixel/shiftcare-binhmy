# ShiftCare v12 R9 — Frontend performance & iPad assistant

## Phạm vi
Patch trên frontend R8. Không thay backend, DB, phân quyền, hồ sơ NCT, dữ liệu chăm sóc, hoặc scheduler BCare 18:00. Không restart dịch vụ. Dựa trên log 30/12/2026 (health ~1.9 ms, DB health ~16.7 ms, Dashboard ~13–24 ms; DevTools 112.73 ms), chưa có bằng chứng máy chủ quá tải.

## Thay đổi
- Chuông cảnh báo: Layout dùng components/AlertBell.jsx (không phải bản pages/AlertBell.jsx). API nhẹ /api/dashboard/alert-counts, kiểm tra sau 20 giây tính từ khi lượt trước kết thúc, không chạy chồng. Dấu ? nếu chưa cập nhật được. Giữ thông báo đỏ mới. Bản pages dùng lại cùng component.
- Coalesce request /auth/me và /ai/status đang chạy theo token; không cache phân quyền qua thời gian. Không đăng xuất chỉ vì lỗi mạng hoặc timeout. Ca chăm sóc tải thông tin tài khoản và ca song song.
- GET / HEAD tối đa 30 giây (riêng báo cáo AI 90 giây); không tự hủy hay tự gửi lại thao tác ghi. Dashboard giữ dữ liệu cùng ngày/phạm vi khi làm mới, hiển thị lỗi/thử lại thay vì số 0 giả. Báo cáo vận hành tự làm mới tuần tự, không bỏ lượt tải đầu bị chậm. Poll Settings nghỉ 15 giây khi không có phiên đồng bộ, 3 giây khi chạy.
- Lazy loading các module ngoài Login, Dashboard, Forbidden. Shell luôn hiện khi mở module, có nút tải lại nếu chunk lỗi. Avatar NCT đã có lazy loading; bổ sung lazy loading ảnh cảnh báo Dashboard.
- AI dùng portal bám visualViewport có safe area, launcher 48px trên iPad/viewport nhỏ (60px desktop); panel tối đa 330×500 trên tablet/viewport nhỏ (370×570 desktop); màn nhỏ tự co chiều rộng/cao. Thanh nút cuộn ngang, nội dung cuộn dọc, mic/gửi/đóng 44px. Khi mở panel ẩn launcher để không che thao tác. Khi bàn phím làm vùng nhìn thấp, thu gọn header, ẩn các gợi ý nhanh và giữ cửa sổ hội thoại.
- SW đổi cache release R9; không cache API và chỉ cache tài nguyên shell công khai. Giữ các asset hash cũ khi deploy để tab đang dùng R8 vẫn có thể lấy chunk cũ. Không tự xóa cache ứng dụng/ghi nhận ngoại tuyến của người dùng.

## Triển khai
1. Giải nén vào gốc project R8, thay đúng các file tương ứng; commit/push Github.
2. Trên AWS nếu máy chưa có code mới:
   ```bash
   cd /opt/shiftcare && git pull --ff-only && bash deploy/deploy-r9-frontend.sh
   ```
   Nếu đã copy source R9 trực tiếp vào AWS, bỏ git pull:
   ```bash
   cd /opt/shiftcare && bash deploy/deploy-r9-frontend.sh
   ```
   Script xác nhận backend R8 đang chạy, kiểm tra route alert-counts, chạy test, build frontend sang thư mục tạm và chỉ publish nếu build thành công. Không cài lại server, không migrate, không restart. Nếu không đủ dependencies client, script dùng npm ci. Không dùng deploy/deploy-v12.sh cho riêng patch này. Health API vẫn trả marker R8; service worker marker R9.
3. Lưu xong ghi nhận đang nhập trước khi reload. Trên Chrome hard refresh, trên iPad đóng rồi mở lại trang/PWA. Đừng Clear site data nếu còn ghi nhận ngoại tuyến chưa đồng bộ.

## Kiểm tra
- Chrome Network → Fetch/XHR. Đứng trang Ca chăm sóc 60 giây: chỉ thấy alert-counts định kỳ (khoảng 3 lượt/phút), không có dashboard định kỳ. Khi thực sự mở Dashboard hoặc bấm Làm mới vẫn gọi dashboard. Không tắt cảnh báo.
- iPad portrait/landscape/Split View, mở AI, thử micro, gõ khi bàn phím mở, cuộn tin nhắn, gửi và đóng; không che nút thao tác trang khi đóng.
- Đổi ngày Dashboard, làm mới, kiểm tra dữ liệu không bị lẫn ngày. Ngắt mạng lúc đang tải để kiểm tra thông báo (không thử bằng dữ liệu ghi đang nhập).
- Các lần tải thực tế R9 cần đo lại sau deploy. Kiểm thử ở môi trường hiện tại: 21 test Node pass; esbuild bundle toàn bộ module dự án, ngoại trừ các dependency React/router bên ngoài. Không có đủ dependency để chạy Vite build hoàn chỉnh offline, Chromium thực thi không có, chưa xác nhận trực tiếp trên Safari/iPad thật. Script trên AWS thực hiện Vite build trước khi publish.
- Dữ liệu network trong screenshot gồm cả extension/browser resources; content.css lớn có thể do extension. Test cửa sổ riêng tư không extension để đối chiếu; không kết luận tất cả 15MB do ShiftCare.

## Rollback
Revert commit R9 trên repo về R8 (không reset dữ liệu) rồi deploy frontend R8 theo quy trình đang dùng. Không xóa database.
