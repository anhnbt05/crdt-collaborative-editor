# SyncWrite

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

**Danh tính xác thực**:
Danh tính người dùng đã được nhà cung cấp danh tính của môi trường triển khai xác minh và được máy chủ tin cậy trong một **Phiên đăng nhập**.
_Avoid_: Tên hiển thị, userId từ URL, tài khoản local chưa xác minh

**Phiên đăng nhập**:
Trạng thái đăng nhập do máy chủ cấp cho một **Danh tính xác thực**, dùng để xác định người dùng qua các yêu cầu và kết nối cộng tác.
_Avoid_: userId trong sessionStorage, token trên URL

**Quyền tài liệu**:
Mối liên hệ giữa một **Danh tính xác thực** và tài liệu, xác định người đó là **Chủ sở hữu tài liệu**, **Cộng tác viên chỉnh sửa** hoặc **Người xem**.
_Avoid_: Quyền theo tên hiển thị, quyền theo link chia sẻ

**Chủ sở hữu tài liệu**:
Danh tính có toàn quyền đọc và sửa tài liệu, quản lý **Quyền tài liệu**, sửa **Metadata phiên bản** và thực hiện **Restore**.
_Avoid_: Người mở đầu tiên, người tạo tab

**Cộng tác viên chỉnh sửa**:
Danh tính có **Quyền tài liệu** cho phép đọc và sửa **Trạng thái live** cùng xem lịch sử tài liệu.
_Avoid_: Chủ sở hữu, người quản trị hệ thống

**Người xem**:
Danh tính có **Quyền tài liệu** chỉ cho phép đọc tài liệu và xem preview hoặc **So sánh nội dung**.
_Avoid_: Khách ẩn danh, editor chỉ bị ẩn nút

**Tài liệu chưa gán chủ sở hữu**:
Tài liệu tồn tại trước khi bật xác thực nhưng chưa liên kết với **Chủ sở hữu tài liệu**.
_Avoid_: Tài liệu của người mở đầu tiên, tài liệu công khai mặc định

**Cấp quyền tài liệu**:
Thao tác của **Chủ sở hữu tài liệu** liên kết một **Danh tính xác thực** với một vai trò trong **Quyền tài liệu**.
_Avoid_: Chia sẻ bằng bearer link, cấp quyền theo tên hiển thị

**Thu hồi quyền tài liệu**:
Thao tác của **Chủ sở hữu tài liệu** xóa một vai trò khỏi **Quyền tài liệu** và làm mất hiệu lực truy cập hiện tại lẫn các lần kết nối sau.
_Avoid_: Ẩn nút chỉnh sửa, chỉ chặn ở giao diện

**Chuyển giao chủ sở hữu**:
Thao tác gán **Chủ sở hữu tài liệu** mới trước khi bỏ owner cũ, bảo đảm tài liệu luôn có người quản trị.
_Avoid_: Tự nhận owner, owner cuối tự rời tài liệu

**Lời mời quyền tài liệu**:
Đề nghị đang chờ gắn với email đã xác minh, chỉ trở thành **Quyền tài liệu** sau khi người nhận đăng nhập đúng **Danh tính xác thực**.
_Avoid_: Link cấp quyền, lời mời ẩn danh

**Định danh nhà cung cấp**:
Cặp thông tin issuer và subject ổn định dùng để nhận diện một **Danh tính xác thực** qua các lần đăng nhập.
_Avoid_: Email làm khóa quyền, tên hiển thị làm định danh

**Migration quyền tài liệu**:
Quy trình operator gán **Chủ sở hữu tài liệu** cho **Tài liệu chưa gán chủ sở hữu** bằng mapping tường minh và có thể kiểm kê.
_Avoid_: Claim tài liệu, tự gán theo người mở đầu tiên

**Danh sách quyền tài liệu**:
Tập các **Quyền tài liệu** hiện có của một tài liệu, chỉ **Chủ sở hữu tài liệu** được xem và quản lý.
_Avoid_: Danh sách presence, danh sách người đang mở tab

**Khởi tạo tài liệu xác thực**:
Thao tác tạo một tài liệu mới bởi **Danh tính xác thực**, đồng thời gán danh tính đó làm **Chủ sở hữu tài liệu**.
_Avoid_: Mở tài liệu rồi tự nhận owner, tạo tài liệu ẩn danh

**Truy cập tài liệu công khai**:
Chế độ cho phép đọc tài liệu mà không cần **Quyền tài liệu**.
_Avoid_: Quyền mặc định, link công khai

**Hạ quyền đang hoạt động**:
Thay đổi **Quyền tài liệu** của một kết nối đang mở, có hiệu lực ngay và không cho phép các thay đổi chưa được chấp nhận tiếp tục nhập vào **Trạng thái live**.
_Avoid_: Chờ reconnect mới áp dụng, chỉ ẩn nút sửa

**Session hết hạn**:
Thời điểm **Phiên đăng nhập** không còn được máy chủ chấp nhận, sau đó không được gia hạn hoặc cấp mới nếu nhà cung cấp danh tính không xác minh lại.
_Avoid_: Session vô thời hạn, fallback userId
