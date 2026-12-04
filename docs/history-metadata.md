# Nhu cầu đặt tên và ghim phiên bản

Trong lịch sử, chọn snapshot rồi bấm **Đặt tên và ghim**. Tên và trạng thái ghim dùng chung giữa các cộng tác viên, vẫn còn sau restart server. **Chỉ hiện bản ghim** giúp tìm lại các bản quan trọng. Tên/ghim cũng xuất hiện khi xem trước hoặc chọn nguồn so sánh; snapshot luôn được nhận diện bằng ID, không bằng tên.

Tên là văn bản một dòng, trim đầu/cuối, tối đa **80 Unicode code point**; cho phép trùng tên và để trống để bỏ tên. Một emoji ghép có thể gồm nhiều code point. Đặt tên không tự ghim hoặc bảo đảm giữ bản khỏi dọn lịch sử.

Mỗi tài liệu giữ tối đa **200 snapshot không ghim và 20 snapshot ghim**, tổng tối đa 220 bản. Bản ghim không chiếm suất của 200 bản thường. Đủ 20 ghim thì server từ chối ghim thêm; không tự bỏ ghim bản khác. Quota theo số lượng không phải trần dung lượng byte; các snapshot lớn vẫn tốn nhiều bộ nhớ đĩa.

Bỏ ghim đưa snapshot về thứ tự lịch sử gốc. Nếu còn trong 200 bản thường mới nhất thì giữ nguyên tên/nội dung. Nếu quá cũ, UI yêu cầu xác nhận **Bỏ ghim và dọn** trước khi xóa khỏi lịch sử. Hủy giữ nguyên bản ghim. Server kiểm tra lại ngay khi xử lý, kể cả nếu bản mới vừa xuất hiện; không nhận yêu cầu chưa có xác nhận khi nó đã trở thành thao tác dọn bản.

Metadata có mốc riêng. Hai người sửa từ cùng mốc không thể ghi đè nhau âm thầm: người đến sau nhận conflict. **Tải lại metadata** cập nhật mốc và giữ bản nhập chưa lưu để xem lại; người dùng tự quyết định lưu tiếp. Mốc này độc lập với revision nội dung, mốc kiểm tra restore và mốc restore. Thao tác metadata không sửa Yjs, sinh snapshot, làm cũ kết quả so sánh hoặc gia hạn phê duyệt restore.

Client khác nhận cập nhật khi làm mới hoặc qua polling lịch sử hiện có. Chưa có lưu metadata offline: lỗi mạng giữ bản nhập và không hiện thành công. Nếu mất response sau khi server đã lưu, tải lại metadata trước khi thử lại để biết kết quả thực tế.

## HTTP

Danh sách lịch sử trả thêm `name`, `pinned`, `metadataVersion`. Entry cũ thiếu các field được đọc mặc định thành tên rỗng, không ghim, mốc 0.

`POST /api/history/metadata` nhận:

```json
{
  "docName": "demo",
  "id": "snapshot-id",
  "metadataVersion": 0,
  "name": "Bản gửi khách",
  "pinned": true
}
```

Chỉ các thuộc tính có trong request được đổi. `name` hoặc `pinned` phải có ít nhất một; `metadataVersion` bắt buộc là số nguyên an toàn không âm. `confirmRemoval: true` chỉ dùng khi người dùng đã xác nhận dọn do bỏ ghim. Server không tự nâng mốc rồi thử lại request cũ.

Thành công trả `{ "applied": true, "entry": { "id": "…", "name": "…", "pinned": true, "metadataVersion": 1 } }`. `entry: null` nghĩa là snapshot đã bị dọn sau lần bỏ ghim được xác nhận. Nếu index đã commit nhưng dọn file thất bại, response vẫn báo `applied: true`, có `cleanupFailed: true`; bản đã hết retention không còn được phục vụ qua API dù file có thể chưa xóa được. Không lặp lại thao tác phá hủy để xử lý cảnh báo đó.

Lỗi trả `{ "applied": false, "error": "…" }`:

| HTTP | Reason | Ý nghĩa |
| --- | --- | --- |
| 400 | `invalid-metadata` | Dữ liệu/mốc thiếu hoặc sai kiểu, tên quá dài/nhiều dòng/ký tự điều khiển |
| 404 | `snapshot-not-found` | Snapshot mất, hết hạn hoặc không thuộc tài liệu |
| 409 | `metadata-conflict` | Mốc đã cũ; tải lại để xem xét |
| 409 | `pin-limit-reached` | Đã đủ 20 ghim |
| 409 | `unpin-confirmation-required` | Bỏ ghim sẽ dọn snapshot, cần xác nhận |
| 409 | `metadata-version-exhausted` | Không thể tăng mốc metadata an toàn |
| 503 | `metadata-save-failed` | Chưa commit metadata; snapshot và index trước đó được giữ |

Các response có `Cache-Control: no-store`. Metadata và retention được tuần tự hóa theo tài liệu trong cùng server process. Index được thay trước khi dọn file; lỗi trước commit không xóa snapshot. Chỉ hỗ trợ một process dùng kho dữ liệu này. Việc dọn orphan tổng quát, quota byte và kênh WebSocket metadata riêng nằm ngoài phạm vi.

Quyền truy cập vẫn theo cơ chế hiện tại; userId/presence chưa phải xác thực hay quyền sở hữu. Auth/phân quyền được theo dõi riêng ở #12. Preview/so sánh/restore tiếp tục tuân theo hợp đồng tương thích và các kiểm tra trong [restore safety](restore-safety.md).
