# Quản trị tài liệu

Trang riêng **`/admin`** hiển thị tổng số tài liệu đã ghi nhận, số đang còn, số đã xóa, tìm theo tên/ID, lọc trạng thái và phân trang. Tài liệu trùng tên có các hàng riêng theo ID. Thống kê bao gồm dữ liệu đã lưu và tài liệu vừa được mở tạo trên máy chủ; không chỉ đếm các phòng đang có kết nối.

## Bật trang quản trị

Chưa triển khai tài khoản người dùng hay chia role. Quyền quản trị tạm thời được kiểm tra bằng khóa **`CRDT_ADMIN_TOKEN`** cấu hình riêng trên backend. Khi chưa cấu hình, API quản trị bị tắt và trả HTTP 404; việc biết URL `/admin` không cho phép xem danh sách hoặc xóa tài liệu.

1. Tạo khóa ngẫu nhiên, chẳng hạn chạy `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` trên máy quản trị.
2. Đặt giá trị đó vào biến môi trường `CRDT_ADMIN_TOKEN` của server, tối thiểu 32 ký tự. Khi triển khai bằng systemd/container trong repo, cập nhật `/etc/syncwrite/server.env` rồi restart dịch vụ. Không commit khóa và không đặt tên biến bắt đầu bằng `VITE_`.
3. Mở `https://<tên-miền>/admin`, nhập khóa vào ô **Khóa quản trị**, chọn **Mở trang quản trị**. Local development dùng `http://127.0.0.1:5173/admin`; export biến cho tiến trình backend trước khi chạy `pnpm dev`.
4. Khóa chỉ tồn tại trong bộ nhớ của tab, không lưu vào localStorage/sessionStorage, cookie hay URL. **Khóa trang quản trị** hoặc tải lại trang sẽ yêu cầu nhập lại. Đổi khóa trên server và restart sẽ vô hiệu hóa khóa cũ cho các yêu cầu tiếp theo.

Trang quản trị dùng `noindex`, không nằm trong sitemap và được tải riêng khi mở `/admin`. Cần áp dụng cấu hình Nginx mới để header `X-Robots-Tag` có hiệu lực cả trước khi JavaScript chạy. Dùng HTTPS theo cấu hình triển khai hiện có.

## Đọc danh sách và xóa

- **Tổng đã tạo** giữ nguyên sau khi xóa; **Đang còn** và **Đã xóa** thể hiện trạng thái hiện tại. **Người đang mở** là số kết nối đang có, không phải số tài khoản. **Nội dung đã lưu** là kích thước trạng thái Yjs đã ghi, không bao gồm ảnh, lịch sử hay bản sao trên thiết bị.
- Chọn **Xóa tài liệu**, kiểm tra tên/ID, nhập lại đúng ID rồi xác nhận. Với dữ liệu cũ chưa tìm lại được ID gốc, dùng mã lưu trữ hiển thị. Hủy hoặc Escape không xóa dữ liệu.
- Sau xác nhận, máy chủ ghi dấu đã xóa bền vững, chặn kết nối/REST cũ và đóng các phiên đang mở. Các lần lưu đang chạy được chờ hoàn tất trước khi dọn file; lần lưu chờ phía sau không được tạo lại tài liệu.
- Xóa trên máy chủ bao gồm nội dung `.yjs`, sidecar contract, toàn bộ snapshot lịch sử và ảnh của tài liệu. Dấu đã xóa và các mốc quản lý tối thiểu vẫn nằm trong `document-catalog.json`, giúp giữ thống kê và ngăn tái tạo ID cũ, kể cả sau restart.
- Nếu có file chưa dọn được, tài liệu vẫn bị chặn. Bộ lọc **Đã xóa** hiển thị **Chờ dọn file**, có nút **Dọn file còn lại** để thử lại. Lặp lại thao tác không làm tăng số tài liệu đã xóa.
- Bản nháp trên thiết bị và các bản sao lưu ngoài máy chủ không bị xóa từ xa. Người đang mở sẽ thấy **Tài liệu đã bị xóa** và có thể tải bản sao lưu local; app không tự nhập bản đó về ID đã xóa. Muốn dùng lại nội dung cần tạo tài liệu mới với ID mới và nhập lại có chủ đích.
  Sao lưu Yjs chứa đường dẫn ảnh, không chứa bytes ảnh; cần bản backup máy chủ có thư mục `images/` để phục hồi ảnh đã bị xóa khỏi máy chủ.

## Dữ liệu cũ và sao lưu

Lần chạy đầu tiên, catalog nhập các file `.yjs` đang tồn tại. ID cũ được đối chiếu từ chỉ mục lịch sử khi có; không suy ngược hay đoán ID từ hash. Tài liệu chưa biết ID vẫn đếm và xóa được bằng mã lưu trữ. Không có nguồn đáng tin cho ngày tạo cũ thì hiển thị **Không rõ (tài liệu cũ)**. Không thể suy ra số tài liệu đã bị xóa trước khi có catalog.

Sao lưu toàn bộ `CRDT_DATA_DIR`, bao gồm **`document-catalog.json`**, `history/` và `images/`. Các script backup hiện có sao lưu cả thư mục. Không xóa hoặc khôi phục riêng catalog về thời điểm cũ trong lúc giữ dữ liệu/client mới: dấu xóa là nguồn xác nhận để chặn ID đã bị xóa. Catalog bị hỏng sẽ chặn truy cập thay vì âm thầm bỏ qua dấu xóa. Kho dữ liệu tùy biến chưa có adapter purge sẽ trả 501 cho thao tác xóa, thay vì báo thành công khi chưa dọn được dữ liệu.
