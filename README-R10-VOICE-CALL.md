# ShiftCare v12 · R10 — One-shot alerts & hands-free assistant

Bản vá nối tiếp **R9 frontend + R8 backend**. Chỉ ghi đè các file có trong ZIP, không thay cả project. Không thay cơ sở dữ liệu, phân quyền backend, cấu hình Gemini, BCare hay cron 18:00.

## Triển khai

1. Sau khi lưu xong ghi nhận đang nhập, giải nén ZIP vào root source (giữ nguyên thư mục client/, server/, deploy/). Commit/push như quy trình hiện tại nếu quản lý bằng Git.
2. Trên AWS, khi source đã nằm ở /opt/shiftcare:

    cd /opt/shiftcare && bash deploy/deploy-r10-frontend.sh

   Nếu chỉ push GitHub mà chưa cập nhật source AWS, dùng:

    cd /opt/shiftcare && git pull --ff-only && bash deploy/deploy-r10-frontend.sh

Script kiểm tra đúng backend R8 và route bảo vệ, chạy test, build vào staging, kiểm tra marker SW R10 rồi mới cập nhật dist. Không restart Node. Giữ các chunk hash cũ để giảm lỗi tab còn mở. Sau khi lưu xong các bản nháp, tải lại trang hoặc đóng/mở ứng dụng iPad. Không cần xóa DB, không cần xóa dữ liệu trình duyệt.

## Hành vi API

- Dashboard: tải một lần khi vào trang / chọn ngày / bấm Làm mới. Không polling.
- Chuông: nếu mở Dashboard đầu tiên, lấy luôn openRed/openYellow từ response đó (0 request riêng alert-counts); nếu vào trang khác trước, alert-counts gọi một lần cho phiên tài khoản. Dùng cùng snapshot trong bộ nhớ giữa các màn hình; không ghi dữ liệu chăm sóc ra localStorage.
- Nếu có thay đổi ghi nhận từ máy hiện tại, đánh dấu snapshot cần làm mới (?) thay vì thêm request tự động; bấm chuông để mở dashboard hoặc tải lại dashboard. Tooltip có thời điểm đếm. Khi đổi tài khoản / phạm vi quyền, reset snapshot.
- Không tự cập nhật cảnh báo phát sinh trên thiết bị khác nếu không mở lại/làm mới dashboard. Không dùng nút chuông này thay cho kênh báo động khẩn hiện hành. Nếu cần nhận thông báo real-time sau này, thiết kế SSE/push theo quyền, không quay về polling.
- Cấu hình trợ lý chỉ tải khi layout mở và khi Admin lưu cấu hình; đóng/mở hộp chat không gọi lại status. Báo cáo vận hành chỉ theo bộ lọc/nút tải lại. Trạng thái đồng bộ BCare chỉ kiểm tra 3 giây/lần trong phiên đồng bộ đang chạy; không polling lúc rảnh. Không thay chế độ cron ở server.

## Hội thoại bằng giọng nói

Admin giữ cấu hình cũ: Cài đặt > Giọng nói, bật Nhập giọng nói trợ lý và Giọng đọc trả lời; chọn STT máy chủ (nếu đã cấu hình) hoặc nhận dạng trình duyệt; sử dụng giọng Tiếng Việt cục bộ trên thiết bị.

Bấm “Gọi trợ lý” một lần, xác nhận quyền/giới hạn xử lý dữ liệu khi được hỏi:
- Nói câu hỏi và dừng nói (không bấm nút Dừng/Gửi).
- STT máy chủ: phát hiện tiếng nói qua biên độ âm thanh cục bộ; tự chốt sau khoảng 1,5 giây im lặng. Browser STT: sử dụng kết quả cuối từ bộ nhận dạng.
- Mỗi lượt hợp lệ chỉ chép lời một lần (nếu dùng dịch vụ STT), gọi một POST /api/ai/chat; AI tự đọc hết trả lời rồi mic tự mở lại. Mic đóng trong thời gian xử lý/phát tiếng.
- Bấm “Kết thúc” bất kỳ lúc nào, hoặc đóng cửa sổ / chuyển tuyến / đưa tab xuống nền để dừng và hủy yêu cầu trình duyệt đang chờ. Không gửi lại tự động. Yêu cầu đã đến máy chủ có thể vẫn kết thúc trên máy chủ.
- Tự kết thúc nếu không có lời nói sau khoảng 12 giây hoặc dịch vụ gặp lỗi. Sử dụng giới hạn 30s ghi âm/lượt cũ. Trợ lý chỉ đọc dữ liệu theo phạm vi và quyền cũ, không sửa hồ sơ. Chế độ hội thoại luân phiên, chưa phải full duplex/Gemini Live; ngữ cảnh câu hỏi vẫn theo API R8 (chưa thêm lịch sử vào model).
- Không có giọng Việt cục bộ hoặc trình duyệt chặn mic/đọc tự động sẽ báo lỗi rõ; văn bản vẫn sử dụng được. Không gửi văn bản trả lời qua dịch vụ giọng đọc bên ngoài. Máy ồn có thể ảnh hưởng đến thời điểm tự chốt; cần thử trên iPad thực tế.

## Kiểm tra tại cơ sở

1. DevTools Network/FETCH, lọc alert-counts. Đăng nhập, vào Dashboard và đợi 60 giây: không có cuộc gọi lặp. Khi bắt đầu ở một trang khác, có tối đa một lần tải riêng, trừ thay đổi quyền/đăng nhập lại.
2. Mở, đóng trợ lý: không tạo vòng lặp ai/status. Gọi trợ lý, hỏi “Tóm tắt ca hôm nay”, đợi trả lời bằng giọng rồi hỏi “Có bao nhiêu cảnh báo vàng?”; không phải bấm dừng/gửi giữa câu. Kiểm tra hai POST ai/chat cho hai câu, không lặp.
3. Bấm Kết thúc lúc đang đọc hoặc đang xử lý: mic không tự mở lại. Gọi lại, kiểm tra ghi nhận bằng mic trong form của cùng NCT vẫn hoạt động.
4. Mở Settings > BCare không có phiên đồng bộ: không gọi lặp roster-sync-status. Trong phiên đang chạy, vẫn cập nhật trạng thái tới khi xong.
5. Kiểm tra chế độ iPad dọc/ngang, split view, giọng Việt và cấp quyền micro.

Kiểm tra tự động: 21 test Node gồm bộ đếm, chu kỳ hai lượt, hủy, xử lý kết quả đến muộn, nhận dạng trình duyệt, STT ngoài mô phỏng, đọc hết câu trả lời, ghi âm lại form. Kiểm tra bundling JSX bằng esbuild và cú pháp script deploy. Chưa chạy Vite production build đầy đủ tại workspace (thiếu dependencies client) và chưa test trên Safari/iPad thật hoặc AWS; script sẽ chạy build production trên AWS trước khi thay dist.
