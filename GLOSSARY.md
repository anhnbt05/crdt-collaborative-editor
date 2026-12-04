# CRDT Collaborative Editor

Các khái niệm về nội dung tài liệu, so sánh và khôi phục trong một phiên cộng tác.

## Language

**Trạng thái live**:
Nội dung và định dạng hiện tại được chấp nhận của tài liệu chung, bao gồm phông chữ tài liệu.
_Avoid_: Phiên bản mới, bản mới nhất khi không nói rõ là nội dung hay ứng dụng

**Snapshot lịch sử**:
Bản ghi nội dung và định dạng của tài liệu tại một thời điểm đã lưu; xem snapshot không thay đổi **Trạng thái live**.
_Avoid_: Bản live cũ

**Metadata phiên bản**:
Thông tin mô tả và quản lý một **Snapshot lịch sử**, gồm tên và trạng thái ghim, được dùng chung giữa các cộng tác viên. Thay đổi metadata không thay đổi nội dung snapshot hoặc **Trạng thái live**.
_Avoid_: Nội dung phiên bản, tùy chọn cá nhân

**Tên phiên bản**:
Nhãn tùy chọn do người dùng đặt cho một **Snapshot lịch sử** để dễ nhận ra; có thể trùng giữa các snapshot và độc lập với trạng thái ghim.
_Avoid_: Tên tài liệu, ID phiên bản

**Bản ghim**:
Một **Snapshot lịch sử** được người dùng chủ động giữ lại khỏi đợt dọn lịch sử thông thường. Bỏ ghim đưa snapshot về chính sách lưu giữ thông thường.
_Avoid_: Bản mới nhất, bản có tên

**Mốc metadata phiên bản**:
Mốc nhận diện trạng thái **Metadata phiên bản** mà một thao tác dựa vào, dùng để phát hiện cập nhật từ thông tin đã cũ; độc lập với **Mốc kiểm tra restore** và **Mốc restore**.
_Avoid_: Phiên bản ứng dụng, mốc nội dung live

**Bản chụp live để so sánh**:
Bản ghi cố định của **Trạng thái live** được máy chủ xác nhận tại thời điểm lấy dữ liệu so sánh; không bao gồm chỉnh sửa local chưa được xác nhận.
_Avoid_: Live đang cập nhật, bản nháp hiện tại

**Nguồn so sánh**:
Một **Snapshot lịch sử** hoặc **Bản chụp live để so sánh**, được chọn làm phía Từ hoặc Đến trong một lần so sánh.
_Avoid_: Bản cũ/bản mới khi không rõ chiều so sánh

**So sánh nội dung**:
Việc xem các khối nội dung được thêm hoặc xóa khi đi từ **Nguồn so sánh** Từ sang **Nguồn so sánh** Đến, không thay đổi **Trạng thái live**.
_Avoid_: Restore, theo dõi chỉnh sửa theo tác giả

**Restore**:
Thao tác có chủ đích đưa nội dung của một **Snapshot lịch sử** thành **Trạng thái live**, ảnh hưởng tới những người đang cộng tác.
_Avoid_: Mở bản cũ, đồng bộ lại

**Mốc kiểm tra restore**:
Mốc nhận diện **Trạng thái live** mà người dùng đã xem xét khi mở preview, dùng để xác định có thay đổi mới trước khi chấp nhận **Restore** hay không.
_Avoid_: Số phiên bản ứng dụng

**Mốc restore**:
Mốc phân biệt các giai đoạn cộng tác trước và sau mỗi lần **Restore** được chấp nhận; không thay đổi chỉ vì có chỉnh sửa thông thường.
_Avoid_: Phiên bản schema, mốc kiểm tra restore

**Bản nháp offline**:
Bản tài liệu trên thiết bị chứa những sửa đổi chưa được tài liệu chung xác nhận trong lúc mất hoặc ngắt kết nối.
_Avoid_: Snapshot lịch sử

**Bản nháp giữ riêng**:
Bản tài liệu trên thiết bị được bảo toàn để sao lưu hoặc phục hồi có chủ đích, chưa được tự nhập vào **Trạng thái live**.
_Avoid_: Bản nháp đã bỏ, bản đã đồng bộ
