# Hướng dẫn sử dụng SyncWrite

Mở **https://crdt.ngocanh2005it.site/**. Đây là demo công khai, chỉ dùng dữ liệu mẫu. Người biết liên kết tài liệu có thể đọc, sửa và khôi phục nội dung; tên hiển thị không phải tài khoản đăng nhập.

## Tạo, mở và chia sẻ tài liệu

1. Nhập **Tên tài liệu mới**, bấm **Tạo tài liệu**. Mỗi lần tạo có mã riêng, kể cả khi trùng tên.
2. Bấm tên người dùng trên thanh đầu trang để đổi tên hiển thị.
3. Bấm **Sao chép liên kết cộng tác** rồi gửi liên kết cho người cùng viết. Có thể thử bằng hai trình duyệt hoặc hai tab.
4. Lưu liên kết để mở lại đúng tài liệu. Tại trang đầu, chọn **Mở tài liệu** rồi dán liên kết hoặc mã đầy đủ. Chỉ nhập tên hiển thị không bảo đảm mở đúng tài liệu mới đã tạo.

Hai người mở cùng liên kết sẽ thấy nội dung và con trỏ của nhau. Bấm tên tài liệu trên thanh đầu trang để mở menu chuyển hoặc tạo tài liệu. Trên màn hình nhỏ, một số công cụ nằm trong **Công cụ khác**.

## Soạn thảo và trạng thái lưu

Thanh công cụ có in đậm/nghiêng, tiêu đề, danh sách, căn lề, phông và cỡ chữ. **Markdown** tải một bản nội dung về máy; định dạng này không giữ toàn bộ định dạng, chẳng hạn căn lề đoạn văn.

Đọc ba trạng thái ở cuối trang riêng biệt:

| Trạng thái | Ý nghĩa |
| --- | --- |
| Đã kết nối | Trình duyệt có kết nối tới máy chủ; chưa chứng minh mọi sửa đổi đã đồng bộ |
| Đã lưu trên thiết bị | Bản nháp đã lưu trong bộ nhớ của trình duyệt trên thiết bị này |
| Đã đồng bộ | Các sửa đổi hiện tại đã được xác nhận qua cơ chế đồng bộ; không phải cam kết sao lưu bền vững cho từng phím gõ |
| Chờ đồng bộ lên máy chủ | Có thay đổi local chưa được xác nhận trên máy chủ |

Không xóa dữ liệu website nếu còn bản nháp cần giữ. Dữ liệu local thuộc từng trình duyệt và từng hostname; đổi máy, đổi trình duyệt hoặc mở hostname khác không tự mang bản nháp theo. Markdown là bản xuất nội dung, còn bản sao lưu Yjs khi ứng dụng cảnh báo giữ riêng mới chứa trạng thái CRDT để phục hồi có chủ đích.

## Làm việc khi mất mạng

1. Mở tài liệu khi còn mạng và chờ ứng dụng tải xong. Lần đầu mở cần mạng; khả năng tải lại offline phụ thuộc tài nguyên đã được PWA lưu.
2. Tiếp tục viết khi mất mạng; chờ **Đã lưu trên thiết bị**. Bản nháp vẫn thuộc trình duyệt hiện tại.
3. Khi có mạng, ứng dụng tự thử kết nối và đồng bộ lại. Nếu đã bấm **Tạm ngắt đồng bộ**, phải bấm nút kết nối lại.
4. Nếu báo không lưu được trên thiết bị, tải Markdown để giữ nội dung trước khi rời trang.

Nếu trong lúc bạn offline có người khôi phục tài liệu hoặc đổi schema, ứng dụng có thể giữ bản nháp cũ riêng để tránh nhập lại nội dung đã bị thay thế. Hãy tải các bản sao lưu được cung cấp trước khi chọn **Mở bản trên máy chủ**. Việc mở bản trên máy chủ không tự nhập bản nháp cũ vào nội dung chung.

## Lịch sử, so sánh và khôi phục

1. Mở **Lịch sử phiên bản**, chọn snapshot; mở nhóm thời gian nếu đang thu gọn. Máy chủ tạo snapshot theo chu kỳ lưu, không phải mỗi phím gõ.
2. **Xem toàn trang** chỉ đọc; **Đặt tên và ghim** giúp nhận diện và giữ snapshot khỏi lượt dọn thông thường. Tên và trạng thái ghim được dùng chung giữa những người cộng tác.
3. **So sánh phiên bản** cho biết các khối nội dung thêm/xóa giữa hai nguồn. Bản live dùng để so sánh là nội dung máy chủ đã xác nhận tại thời điểm lấy dữ liệu; không gồm bản nháp chưa gửi của bạn. So sánh không sửa tài liệu và chưa hiển thị mọi khác biệt định dạng.
4. **Khôi phục phiên bản này** rồi xác nhận sẽ thay đổi nội dung chung cho cả nhóm. Nếu có người sửa sau khi bạn mở preview, ứng dụng yêu cầu **Xem lại thay đổi** thay vì dùng xác nhận cũ.
5. Muốn quay lại nội dung trước một lần restore, chọn đúng snapshot chứa nội dung đó và khôi phục có chủ đích. Nút undo khi soạn thảo không thay thế quy trình restore cho cả nhóm.

Máy chủ giữ tối đa 200 snapshot không ghim và 20 snapshot ghim mỗi tài liệu. Bản nháp local và lịch sử trên cùng máy chủ đều không thay thế bản backup ngoài máy chủ.

## Phiên bản ứng dụng và cập nhật

Bấm logo SyncWrite ở góc trên để xem **Phiên bản ứng dụng** và **Mã build**. Khi báo lỗi, dùng **Sao chép phiên bản** kèm mô tả thao tác; chỉ gửi tài liệu mẫu.

Khi có thông báo **Có bản cập nhật**, chọn **Cập nhật** để ứng dụng lưu bản nháp trước khi tải lại tab, hoặc **Để sau**. Nếu lưu thất bại, giữ tab và sao lưu nội dung trước. Các tab khác không tự tải lại theo tab này.

Số phiên bản ứng dụng, mã build, Git tag và snapshot lịch sử là các khái niệm khác nhau. Xem [hướng dẫn PR, bot và tag](maintainer-guide.vi.md) nếu bạn phát triển hoặc vận hành repo.
