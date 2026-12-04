# So sánh nội dung

Trong lịch sử, chọn một phiên bản rồi bấm **So sánh phiên bản**. Hai nguồn **Từ → Đến** có thể là hai snapshot (kể cả cùng snapshot), hoặc một snapshot và **Live trên máy chủ** ở một trong hai phía. Thời điểm, danh sách tác giả snapshot và thời điểm chụp live hiển thị riêng. Tác giả là metadata của phiên bản, không quy kết từng thay đổi.

Đây là diff văn bản theo khối: đoạn/tiêu đề cũ được đánh dấu **− Đã xóa**, nội dung mới có **+ Đã thêm**, kèm màu. Danh sách và danh sách lồng nhau giữ cấu trúc. Chưa có diff định dạng chi tiết; thông báo bằng nhau chỉ khẳng định văn bản giống nhau và nhắc định dạng có thể khác. Căn lề, dấu định dạng và font không tạo hunk riêng.

Dùng Tab để chuyển giữa các điều khiển và vùng kết quả; khi vùng kết quả có focus, dùng Page Up/Page Down để cuộn. Escape đóng so sánh và trả focus về nút mở.

Live được lấy từ Y.Doc server đang hoạt động, gồm chỉnh sửa đã nhận nhưng chưa flush xuống đĩa. Khi tài liệu chưa được tải, server đọc state persisted vào một Y.Doc tạm, rồi kiểm tra lại xem tài liệu có vừa được mở trong lúc đọc đĩa không. Nội dung, font, thời điểm và revision được chụp đồng bộ; không dùng bản nháp local làm nguồn thay thế.

Kết quả giữ nguyên sau khi tải. Client kiểm tra revision ngay sau response và mỗi 2 giây; thay đổi nội dung/cấu trúc/định dạng/font báo **Có thay đổi mới**. Presence hoặc đổi tên không thay revision. Nếu kiểm tra revision lỗi thì UI báo chưa kiểm tra được. **Làm mới so sánh** chụp lại theo đúng hai nguồn đã chọn, chỉ thay kết quả khi tải thành công; lỗi giữ rõ lựa chọn và cho thử lại. Đổi nguồn hủy request trước để response chậm không gắn vào lựa chọn mới.

## API chỉ đọc

`GET /api/history/compare?doc=demo&from=<snapshot-id>&to=live` trả:

```json
{
  "from": { "id": "snapshot-id", "timestamp": 1796342400000, "authors": ["Alice"], "fontId": "default" },
  "to": { "id": "live", "timestamp": 1796342410000, "authors": [], "fontId": "spectral" },
  "html": "<div class=\"comparison-block\" data-change=\"removed\">…</div>",
  "hasChanges": true,
  "liveRevision": "content-sha256"
}
```

`live` là nguồn dành riêng; không được chọn live ở cả hai phía. `liveRevision` là `null` nếu cả hai phía là snapshot. `GET /api/history/revision?doc=demo` trả `{ "revision": "content-sha256" }` của server hiện tại. Cả hai endpoint có `Cache-Control: no-store`, không mở kết nối trực tiếp, không sửa Yjs, không lưu state hoặc tạo snapshot.

Lỗi: 400 cho nguồn không hợp lệ, 404 cho snapshot mất/hết hạn, 409 cho hợp đồng không tương thích, 413 cho so sánh quá lớn, 422 cho nội dung không hỗ trợ và 503 cho lỗi đọc/giải mã dữ liệu. Lỗi không được coi là tài liệu trống hoặc văn bản bằng nhau. HTML dùng bộ render escape và whitelist hiện có, hiển thị trong iframe sandbox với CSP.

Diff bỏ qua đầu/cuối khớp nhau rồi dùng LCS ở các khối còn lại. Mỗi bảng LCS giới hạn 1.000.000 ô để chặn chi phí bậc hai; hai tài liệu dài nhưng thay đổi gần như toàn bộ có thể trả 413. Chưa đo tải nhiều người cùng so sánh hoặc giới hạn tài liệu cực lớn.

So sánh không trả hoặc gia hạn `precondition` restore. Muốn khôi phục, đóng so sánh rồi qua preview/xác nhận và kiểm tra stale của [luồng restore](restore-safety.md). Chỉnh sửa chưa đồng bộ tiếp tục được bảo vệ bởi cơ chế giữ riêng bản nháp.
