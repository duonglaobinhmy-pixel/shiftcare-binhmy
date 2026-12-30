# ShiftCare V12 R11 – trạng thái xử lý và theo dõi

Áp dụng lên project đã cập nhật R10 (backend R8). Chép đè các file trong ZIP theo đúng đường dẫn; không thay toàn bộ project, không chép file môi trường, không thay DB.

## Quy tắc
- Vàng, ô xử lý ban đầu rỗng/giữ chỗ (khoảng trắng, dấu chấm, N/A, Chưa xử lý...): **Cần xử lý**. Được lưu ghi nhận để không mất sự kiện. Nội dung ghi nhận vẫn bắt buộc.
- Vàng, có nội dung thực tế (ví dụ chữ viết tắt TD do nhân viên đã nhập): **Đang theo dõi**. Vẫn nằm trong cảnh báo OPEN, trong phần tồn việc, báo cáo và bàn giao theo nguyên tắc hiện hành.
- Đỏ: vẫn cần xử lý, bắt buộc nội dung xử lý khi thêm/sửa. Không tự chuyển đang theo dõi hoặc hạ mức. Backend kiểm tra lại mức dựa trên sự kiện, nhóm, ưu tiên và sinh hiệu đã chuẩn hóa; không tin mã trạng thái client gửi.
- Thấp/bình thường: giữ yêu cầu nội dung xử lý. Chỉ xác nhận kết quả xử lý hợp lệ bằng luồng hiện có mới chuyển RESOLVED; lưu người/thời gian xác nhận. Không thay khóa ca đã ký, quyền hoặc lịch sử.
- Không tự diễn giải TD thành tư vấn y khoa; validation kiểm tra nội dung văn bản, không xác nhận hành động thực tế đã diễn ra.

## DB
Giữ care_records.intervention, attention_level, attention_status (OPEN/RESOLVED/null) và các trường xác nhận cũ. Không có migration mới và không có UPDATE hàng loạt. attentionProgress là dữ liệu đọc/response, không phải trạng thái lưu thêm. Bản ghi Vàng cũ có TD được hiển thị đúng ngay sau khi deploy, kể cả ca đã ký; không chỉnh sửa lịch sử. Số Vàng chưa hoàn tất bao gồm cả hai trạng thái; quy tắc ưu tiên Đỏ và bản ghi mới nhất trên mỗi NCT ở Dashboard giữ như cũ.

Script kiểm tra schema và đếm bản ghi Vàng theo trạng thái từ DB mà app cấu hình, trong giao dịch READ ONLY, không in thông tin NCT. Kiểm tra backend health và schema trước/sau restart. Không chạy migration.

## Deploy
Đã chép đè hoặc git pull thành công vào /opt/shiftcare:
```bash
cd /opt/shiftcare && bash deploy/deploy-r11-care-workflow.sh
```
Script xác minh đúng systemd service, chạy unit test và HTTP test trên JSON fixture tạm (không dùng DB production), kiểm tra PostgreSQL chỉ đọc, build vào thư mục tạm, restart backend, xác nhận release R11 và giữ các assets cũ cho tab đang mở. Chỉ publish frontend mới khi backend sẵn sàng. Nếu bước nào thất bại, script dừng. Lưu công việc đang ghi trước khi deploy, sau deploy tải lại trang trên iPad.

## Kiểm tra
- Trong môi trường đóng gói: 34 test pure/regression đã pass, kiểm tra cú pháp backend, bundle JSX bằng esbuild (không có dependencies Vite/Express đầy đủ).
- HTTP test mới và kiểm tra PostgreSQL thật được chạy trong deploy trên AWS; chưa chạy ở môi trường đóng gói. Nếu deploy báo lỗi, gửi output đã bỏ thông tin nhạy cảm; chưa kết luận deploy thành công.
- Ví dụ hồ sơ cũ: Vàng + TD -> Vàng · Đang theo dõi. Vàng không xử lý -> Cần xử lý. Sau xác nhận kết quả hợp lệ -> Đã xử lý. Các ca đã khóa không mở lại.
