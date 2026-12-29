# ShiftCare V12 R3 – Ảnh NCT, icons và Settings
Release: shiftcare-v12-ipad-settings-r3.

## Cách cập nhật
Đây là patch cho bản V12 R2 (không phải full project). Ngoài file thay đổi R3, có kèm lại các file backend/config/API cần thiết của Settings R2 để tránh thiếu phụ thuộc khi triển khai. Giải nén vào đúng gốc repo, kiểm tra git diff, commit/push GitHub. Không ghi đè server/.env, server/data, cơ sở dữ liệu PostgreSQL hoặc file Settings mã hóa.

Trên EC2:
```bash
cd /opt/shiftcare && git pull --ff-only && bash deploy/deploy-v12.sh
```
Nếu source đã được chép trực tiếp lên AWS:
```bash
cd /opt/shiftcare && bash deploy/deploy-v12.sh
```
Có thể kiểm tra cả đường dẫn public (tùy cấu hình):
```bash
cd /opt/shiftcare && SHIFTCARE_PUBLIC_URL=https://shiftcare.duonglaobinhmy.com bash deploy/deploy-v12.sh
```
Script build, restart service, xác minh release và header X-ShiftCare-Settings v12-r3 ở endpoint Settings. HTTP 401 *kèm đúng header* chứng minh đúng router đang bảo vệ API. Khi đăng nhập Admin, GET/PUT Settings phải trả 200. Không chạy migration hoặc thay mật khẩu. Nếu public URL khác, thay URL cho đúng môi trường.

## Lỗi hiện tại
Ảnh minh họa cho thấy UI R2 đã lên nhưng GET /api/settings trả 404. R2 source đã có router; không thể xác nhận nguyên nhân trực tiếp trên máy chủ khi không có SSH. Khả năng backend chưa restart, chạy checkout khác hoặc reverse proxy trỏ dịch vụ khác. R3 hiển thị form bất kể lần GET có thành công hay không, có trạng thái kết nối riêng. Không giả lập dữ liệu đã lưu; trường bí mật chỉ cho nhập khi API đã xác thực và có thể lưu; không ghi vào localStorage. Tải cấu hình để reconnect. Thử nghiệm lưu bằng key giả trong môi trường riêng.

Nếu deploy lỗi, kiểm tra:
```bash
sudo systemctl show shiftcare.service -p ExecStart -p WorkingDirectory -p MainPID
curl -fsS http://127.0.0.1:8788/api/health/ready
curl -sS -i http://127.0.0.1:8788/api/settings
```
Kỳ vọng release R3, features.settings true, HTTP 401 và X-ShiftCare-Settings: v12-r3 từ request không đăng nhập. Không chia sẻ .env hoặc dữ liệu nhạy cảm. Nếu localhost đúng mà public sai, kiểm tra Nginx/upstream, source đang chạy và cache PWA. Không sửa phân quyền để bypass 404.

## UI
- Card và drawer có ảnh NCT thực tế từ snapshot hoặc roster đúng residentId. Thiếu/lỗi ảnh dùng chữ viết tắt, không dùng ảnh giả của người khác. Ảnh card 82px desktop, 70px tablet, 60px mobile; avatar ở form/drawer 96/82/66px. Ảnh trong danh sách NCT 66px.
- Bộ CareIcon vector cục bộ cho menu, tab Settings, nhóm ghi nhận, giọng nói, AI, chỉ số sinh tồn. Icon sáng và menu wrap tên, thao tác chạm dễ hơn.
- Card hiển thị ưu tiên riêng với trạng thái cảnh báo, tên, vị trí, giờ, nội dung, số liệu thực tế đã ghi, người thực hiện/người ghi và xử lý ban đầu. Không tạo thêm chẩn đoán/đổi ngưỡng; nếu bản ghi có vital alert đã lưu, dùng tiêu đề tương ứng.
- Vẫn dùng popup R2, giữ các handler, RBAC, khóa ca, chức năng báo cáo, BCare cũ một chiều. Không mở đồng bộ BCare New.
- Settings mặc định tab AI, có Gemini model/key, cấu hình AI, BCare, STT, Telegram. Form hiện kể cả API chưa load, nút lưu disabled nếu chưa có kết nối xác thực. Khóa lưu ở server như cũ (mã hóa và mask), không gửi raw secret về frontend. Không kiểm tra AI bằng dữ liệu NCT thật.

## Verification
- Vite production build passed; SSR smoke kiểm tra form ở trạng thái không kết nối, card có ảnh, ưu tiên, vitals, người thực hiện/người ghi. Chạy lại bằng `cd client && node scripts/test-r3-render.mjs`.
- 9 targeted tests passed, gồm actual app + role guard + PUT Settings với key giả, mã hóa/mask, fallback ảnh và dữ liệu form. Tổng 68/73 pass; 5 lỗi cũ nghiệp vụ date/performer/floor/roster pagination không thay đổi trong patch này.
- Không có SSH production hay kết nối Gemini thực tế; chưa thử giao diện trên iPad vật lý. Kiểm tra lại sau deploy bằng Admin và tài khoản không phải Admin.
