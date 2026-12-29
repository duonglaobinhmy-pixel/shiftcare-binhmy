# ShiftCare v12 — Settings / AI voice / Integration readiness

## Phạm vi
Nền: ZIP shiftcare-binhmy-main(6).zip. Chỉ nâng cấp quản trị, báo cáo kỹ thuật và luồng nhập câu chữ. Giữ nguyên nghiệp vụ ca, hồ sơ NCT, phân quyền báo cáo chăm sóc, SQL schema hiện có. BCare Legacy vẫn chỉ đọc; không có API ghi BCare New.

## Kiến trúc bàn giao
- client/src/pages/System.jsx: trang Settings theo nhóm, chỉ ADMIN.
- client/src/pages/TechnicalReports.jsx: báo cáo kỹ thuật độc lập (30 ngày), từ nhật ký đã có.
- client/src/styles/settings.css: style riêng, responsive; icon thân thiện, không sao chép giao diện TMA.
- client/src/utils/voice-recording.js: thu audio, chuẩn hóa payload, giải phóng mic.
- client/src/pages/ShiftDetail.jsx: điều phối phiên thu âm, duyệt bản gốc/bản đề xuất; nút chỉnh câu từ cho ghi nhận và xử lý.
- server/src/routes/settings.routes.js: quyền ADMIN phía server, cấu hình, kiểm tra kết nối, báo cáo.
- server/src/services/settings.service.js: danh mục trường cho phép, mã hóa AES-256-GCM, file atomic 0600, không trả secret cho UI.
- server/src/services/bcare.service.js: facade tích hợp; bcare-legacy.service.js là adapter hiện hành. Adapter BCare New chỉ bổ sung sau khi có đặc tả.
- server/src/services/ai.service.js: đọc cấu hình, Gemini chỉnh câu từ có kiểm tra chữ số, STT tương thích OpenAI; có chế độ làm sạch nội bộ khi Gemini lỗi.
- server/test/settings*.test.js: quyền HTTP và bảo mật cấu hình.
- Không thêm dependency hay migration.

## Dữ liệu cấu hình, bảo mật và backup
1. Mặc định đọc .env đang có. Sau khi ADMIN nhấn Lưu, override được mã hóa tại server/.shiftcare-settings.json, bị loại khỏi Git. Chỉ một service Node đang chạy (không hỗ trợ đồng bộ runtime multi-instance trong bản này).
2. Ưu tiên đặt SETTINGS_ENCRYPTION_KEY riêng, ổn định, tối thiểu 32 ký tự trong .env trước lần lưu đầu. Nếu không đặt, dẫn xuất từ JWT_SECRET. Không đổi khóa đã dùng tùy tiện. Backup cả file mã hóa và khóa riêng ở kho bí mật an toàn. Nếu giải mã lỗi, API dùng .env cũ và khóa thao tác ghi Settings để tránh mất cấu hình.
3. Không đưa .env, secret hoặc dữ liệu thật lên Git. File JSON mẫu từ ZIP nguồn là demo, không được nhập đè PostgreSQL production.
4. STT endpoint chỉ cho phép endpoint OpenAI định sẵn hoặc endpoint đã khai báo bởi kỹ thuật trong .env. Bật gửi STT/Gemini/Telegram chỉ khi đã được phép xử lý dữ liệu chăm sóc với nhà cung cấp.
5. Audit thay đổi Settings chỉ ghi tên trường, không ghi giá trị bí mật; nếu DB audit lỗi, backend ghi cảnh báo, cấu hình đã lưu không bị rollback.
6. Báo cáo AI là số lần được audit thành công, không phải tổng số lần thử, token hoặc chi phí. Báo cáo BCare đọc integration_sync_logs trong 30 ngày.
7. Avatar trợ lý chọn biểu tượng có sẵn; chưa có tải ảnh riêng. Chưa có quota per-user cho AI. Telegram chỉ thiết lập token/chat ID/bật-tắt; chưa có nút gửi thử.

## Triển khai AWS
1. Backup PostgreSQL và sao lưu .env/config mã hóa nếu có. Giữ commit trước nâng cấp.
2. Push bản code đã review lên GitHub, không commit file node_modules, dist, .env hay .shiftcare-settings.json.
3. Trên production, trong thời gian bảo trì: 
   cd /opt/shiftcare && git pull --ff-only && npm --prefix client run build && sudo systemctl restart shiftcare.service
4. Kiểm tra curl -fsS http://127.0.0.1:8788/api/health và /api/health/database, sudo journalctl -u shiftcare.service -n 50 --no-pager.
5. Kiểm tra giao diện ẩn danh: login, báo cáo nghiệp vụ, Settings Admin/đường dẫn trực tiếp của non-admin (403), kiểm tra BCare, AI, micro trên Chrome và thiết bị iPad/Safari.
6. Bản này có Backend mới nên cần restart service ShiftCare; không restart Ubuntu, không cần db:migrate nếu schema hiện hành đã có audit_logs và integration_sync_logs.
7. Rollback code: revert commit trên GitHub, pull/build/restart; file Settings đã mã hóa giữ riêng. Không restore data DB cũ đè hồ sơ mới.

## Ghi âm và AI
- Browser (mặc định): HTTPS, cho phép Microphone, SpeechRecognition tiếng Việt. Không cam kết mọi browser có dịch vụ nhận dạng. Nếu mạng/khả năng trình duyệt lỗi, Admin có thể chọn ghi âm STT.
- STT: cấu hình endpoint/model/key được phép, chọn chế độ Ghi âm qua STT máy chủ, lưu. Người dùng xác nhận trước khi gửi, ghi tối đa 30 giây, tối đa 6 MB. Không tự lưu file audio trên máy chủ.
- Gemini: lưu model và key, bấm Kiểm tra kết nối đã lưu. Nếu nhà cung cấp từ chối thì kiểm tra quyền project; không giả lập Gemini thành công.
- AI chỉnh câu từ: nhập tay hoặc nhận giọng nói, xem nội dung đề xuất, sửa trực tiếp/apply. Không tự lưu hồ sơ. Không tự sửa chỉ định/chẩn đoán; nhân viên xác nhận. Khi Gemini chưa khả dụng có thể dùng chuẩn hóa nội bộ (hiển thị mode/cảnh báo).

## Kiểm thử
- Build Vite (production): đạt tại môi trường thực hiện.
- Hai test Settings mới: HTTP role Admin / 401, 403, encryption, mask, kiểm tra giá trị.
- Bản nguồn có 5 test nghiệp vụ thất bại sẵn: 4 test attribution/business-date/floor trong operations.test.js và 1 test phân trang roster. Đã chạy đối chứng ZIP gốc; chưa sửa ngoài phạm vi.
- Chưa kiểm thử mic vật lý, API thật, DB production hoặc triển khai AWS.
