# ShiftCare V12 R8 — Giọng nói & đồng bộ BCare nhiều cơ sở

## Điều kiện
Patch này đặt trên bản V12 R7 đã triển khai. Chỉ chứa file thay đổi/bổ sung, không chứa .env, database, dữ liệu chăm sóc, node_modules hay dist. Không cần migration mới; nhật ký sử dụng bảng integration_sync_logs đã có trong middleware schema R7.

## Triển khai
1. Sao lưu các file đang chạy (và commit/stash thay đổi riêng nếu có) trước khi giải nén patch vào thư mục gốc repo. Giữ nguyên cấu trúc client/, server/, deploy/.
2. Commit/push thay đổi lên GitHub nếu triển khai bằng Git.
3. AWS: `cd /opt/shiftcare && git pull --ff-only && bash deploy/deploy-v12.sh`
   Nếu các file đã hiện diện trực tiếp trên AWS, bỏ git pull: `cd /opt/shiftcare && bash deploy/deploy-v12.sh`
   Script cài dependencies theo lockfile, build frontend, restart shiftcare.service, kiểm tra /api/health/ready, /api/settings và database. Đăng nhập lại / tải mới PWA.
4. Readiness cần trả release shiftcare-v12-voice-bcare-r8; features aiVoice=true và bcareRosterBatch=true.
5. Không restart khi một phiên đồng bộ đang chạy; chờ hoàn tất trong Settings.

## Giọng nói
Settings → Giọng nói (Admin): Bật nhập giọng nói, chọn browser hoặc STT máy chủ, bật Micro hỏi đáp trợ lý, bật đọc câu trả lời. Tùy chỉnh tốc độ/cao độ; nghe thử. Bật tự đọc nếu muốn (mặc định Tắt). Nếu chọn STT máy chủ, URL trong allowlist, model và key phải đúng; chỉ sử dụng dịch vụ được tổ chức cấp phép xử lý dữ liệu. Không cần key TTS: đọc bằng giọng Tiếng Việt cục bộ của thiết bị. Nếu ứng dụng báo chưa có giọng, tải giọng Tiếng Việt trong cài đặt thiết bị và thử lại; thiết bị/trình duyệt phải cung cấp giọng localService. Không âm thầm dùng TTS bên ngoài.
- Chat: bấm micro, nói, bấm dừng, kiểm tra câu chữ trong ô nhập, Gửi. Mỗi câu trả lời có nút Nghe; có thể bật Tự đọc theo phiên. Safari có thể yêu cầu thao tác chạm trước khi phát.
- Ghi nhận: dùng cùng bộ điều khiển micro theo từng phiên. Vẫn giữ hộp kiểm tra bản gốc/làm sạch và chỉ số; hủy và ghi lại không cần thoát form. Không ghi tự động, không tự gửi khi đang nói.
- Dữ liệu âm thanh không được lưu riêng ở ShiftCare. Browser STT có thể sử dụng dịch vụ thiết bị; external STT gửi đoạn ghi âm đến nhà cung cấp đã cấu hình. Kiểm tra quy định xử lý dữ liệu trước khi dùng. 
- Khi rời trợ lý, đổi phạm vi hoặc tab bị ẩn, dừng micro và đọc.

## BCare
Settings → BCare cũ: Bật tự động đồng bộ 18:00 (mặc định Bật). Nút Đồng bộ tất cả ca mở, chọn riêng một ca nếu cần. Admin xem tiến độ và kết quả từng cơ sở/ca. Không tạo ca mới. Lấy dữ liệu thật đầy đủ từng cơ sở một lần rồi áp dụng cho từng ca OPEN chưa ký, theo khu/phòng; lỗi cơ sở khác không làm hỏng ca đã đồng bộ. Không ghi ngược BCare, không thay đổi dữ liệu ghi nhận hoặc báo cáo đã ký. Giữ hàng có lịch sử khi NCT ra khỏi phạm vi.
- Scheduler chạy trong tiến trình production Node.js với PostgreSQL, kiểm tra mỗi phút theo Asia/Ho_Chi_Minh. Dùng 18:00 mỗi ngày; nếu dịch vụ khởi động sau 18:00 thì chạy bù trong cùng ngày, không chạy bù ngày cũ. Không cần cài crontab riêng.
- Khóa phiên PostgreSQL tránh chồng đồng bộ đơn, hàng loạt, theo lịch; có thể rời trang sau khi API trả 202. Nếu ca khóa/đổi phạm vi trong khi tải thì bỏ qua. Nếu dịch vụ chết giữa phiên, trạng thái gián đoạn và Admin chạy lại thủ công; không tự retry vô hạn hoặc tự xóa lịch sử. Nếu đã ghi START cho ngày đó, không tự chạy lần thứ hai.
- Điều kiện: service account BCare có quyền đọc tất cả cơ sở cần đồng bộ. Chỉ các cơ sở có ca đủ điều kiện được đồng bộ; chi nhánh không có ca mở không phát sinh phiên cho ca đó. Tại 18:00 không tự tạo/chốt ca.
- Không có cơ chế BCare legacy → ShiftCare thời gian thực liên tục; đồng bộ khi yêu cầu / mỗi ngày 18:00, giữ adapter hiện hữu và BCare New chưa kích hoạt.

## Kiểm tra
28 bài test đơn vị/hồi quy đã chạy (giả lập provider, microphone, thiết bị đọc). Kiểm tra cú pháp JS/JSX thành công. Chưa chạy được PostgreSQL thật, BCare production, Gemini/STT thật hoặc iPad thật trong môi trường xây patch; chưa npm build toàn dự án do không có dependencies. Script deploy thực hiện build và kiểm tra backend thật.
