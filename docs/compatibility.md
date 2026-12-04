# Tương thích ứng dụng và tài liệu

Release và build trong mục phiên bản ứng dụng chỉ phục vụ hiển thị và chẩn đoán. Hai build khác nhau vẫn cộng tác nếu cùng hợp đồng protocol/schema được hỗ trợ. Hợp đồng hiện tại trong `shared/compatibility.ts` là:

```json
{ "protocolVersion": 1, "schemaVersion": 1 }
```

Protocol 1 dùng giao thức đồng bộ Hocuspocus/Yjs hiện tại. Schema 1 là schema Tiptap, định dạng, font và các map đang dùng. Bản triển khai này không chuyển đổi hoặc viết lại nội dung cũ, không hỗ trợ schema 2, và chưa có migration engine.

## Kiểm tra tại server

Client phải gửi `protocolVersion=1&schemaVersion=1` trong tham số WebSocket. Giá trị phải là số nguyên dương ở dạng chuỗi thập phân; metadata thiếu/sai không được suy ra là baseline. Server kiểm tra cả hợp đồng mà server hỗ trợ lẫn hợp đồng của tài liệu trước khi tải tài liệu và trước mỗi message. Mỗi message gửi ra cũng được kiểm tra để ngăn editor cũ nhận nội dung thuộc schema mới khi phiên còn mở.

Server thông báo chấp nhận bằng stateless message:

```json
{ "type": "compatibility", "contract": { "protocolVersion": 1, "schemaVersion": 1 } }
```

Kết nối bị từ chối đóng với mã `4409`. Lý do ổn định gồm `missing-or-invalid-contract` và `incompatible-contract`. Metadata tài liệu không hợp lệ cũng chặn truy cập; không tự sửa bằng baseline. Client khai báo đúng metadata chưa phải client đã được xác thực: xác thực/phân quyền thuộc issue #12.

Hợp đồng tài liệu nằm trong file `<sha256(tên tài liệu)>.contract.json` bên cạnh file `.yjs`, do server quản lý. Client không thể thay đổi hợp đồng này bằng map trong CRDT. Tài liệu chưa có sidecar được ghi nhận là protocol 1/schema 1, kể cả khi phần mềm tương lai dùng baseline khác. Snapshot lịch sử chưa có metadata cũng được hiểu là baseline 1; snapshot mới ghi rõ contract.

API `POST /api/history/restore` yêu cầu thêm `contract` trong JSON body:

```json
{ "docName": "demo", "id": "snapshot-id", "userId": "alice", "contract": { "protocolVersion": 1, "schemaVersion": 1 } }
```

Caller hoặc snapshot không tương thích nhận HTTP `409`, ví dụ `{ "ok": false, "error": "incompatible-contract" }`, trước khi thay đổi nội dung. Kiểm tra áp dụng cả khi tài liệu chưa được tải. Chính sách giải quyết restore đồng thời với chỉnh sửa vẫn thuộc issue #9.

## Bản nháp trên trình duyệt

Registry IndexedDB `crdt-editor-draft-registry`, store `documents`, lưu tên tài liệu, database đang hoạt động, contract đã biết, trạng thái xác nhận/cách ly và các bản lưu riêng. Mỗi bản nháp dùng namespace `crdt-editor-document:<UUID>`. Database cũ mang tên tài liệu được đọc bằng Yjs thuần để sao lưu; nội dung chưa biết schema không được gắn vào Tiptap hoặc tự nhập vào tài liệu chung.

Lần mở đầu tiên cần kết nối và xác nhận tương thích trước khi gắn editor. Bản nháp đã được xác nhận với cùng contract có thể mở offline; khi reconnect server vẫn kiểm tra lại. BroadcastChannel của Hocuspocus bị tắt để các tab không truyền nội dung vòng qua kiểm tra phía server.

Nếu server từ chối, client dừng chỉnh sửa/đồng bộ và đánh dấu cách ly bản nháp. Tải lại cùng app hoặc cập nhật app không tự gửi lại bản đã cách ly. Nút **Mở bản trên máy chủ** tạo bản local mới, giữ bản cũ trong danh sách sao lưu; bản mới vẫn cần server chấp nhận. Không xóa hoặc tự merge bản cũ.

**Tải bản sao lưu** xuất JSON `crdt-editor-backup-v1`, chứa `docName`, `contract` (hoặc `null` khi chưa biết) và `update` là toàn bộ trạng thái Yjs mã hóa base64. Sao lưu bản đang mở lấy trực tiếp trạng thái trong bộ nhớ, gồm cả sửa đổi chưa ghi được xuống IndexedDB. Node/attribute lạ vẫn được giữ vì không đi qua Tiptap hay Markdown.

Để kiểm tra/phục hồi thủ công bằng Node.js và Yjs, đọc backup trong môi trường đáng tin cậy:

```js
import { readFile } from 'node:fs/promises';
import * as Y from 'yjs';

const backup = JSON.parse(await readFile('crdt-editor-draft-backup.json', 'utf8'));
if (backup.format !== 'crdt-editor-backup-v1') throw new Error('Unknown backup format');
const document = new Y.Doc();
Y.applyUpdate(document, Buffer.from(backup.update, 'base64'));
// Inspect using raw Yjs; choose an editor/migration that supports backup.contract.
```

Chưa có UI import backup. Chỉ nhập lại vào tài liệu sau khi đã xác minh contract và quyết định cách xử lý nội dung; không đưa update chưa rõ schema thẳng vào phiên cộng tác. File backup chứa nội dung tài liệu nên cần được giữ như dữ liệu gốc.

## Triển khai và giới hạn

- Khi triển khai lần đầu, server mới sẽ từ chối các tab trước issue #8 vì chúng chưa gửi metadata. Các tab đó cần tải bản app mới; không xóa IndexedDB để xử lý lỗi. Bản local cũ sẽ được giữ riêng để tải sao lưu.
- Cập nhật PWA tiếp tục do người dùng chọn. Chỉ reload sau khi đã lưu được bản nháp và metadata cách ly; lỗi lưu giữ nguyên trang. Khi chưa có bản mới hoặc mất mạng, UI giải thích và vẫn cho sao lưu. Cập nhật app không đồng nghĩa đã đồng bộ với server.
- Sidecar được cache trong một tiến trình server. `DocumentContracts.set()` là điểm tích hợp nội bộ cho operator/test, không phải API migration. Chỉnh file bên ngoài cần khởi động lại server; chưa hỗ trợ nhiều tiến trình cùng đổi contract. Không chỉ tăng số schema rồi coi nội dung đã được migrate.
- Khi có thay đổi schema thực tế, cần đặc tả migration, backup và thứ tự triển khai riêng. Không có bảo đảm tự chuyển đổi hoặc downgrade lossless giữa các schema.
- Dữ liệu local phụ thuộc dung lượng và chính sách lưu trữ của trình duyệt. Cần tải backup ra ngoài trước khi xóa site data; chế độ riêng tư hoặc trình duyệt thu hồi dữ liệu không được IndexedDB bảo đảm lưu lâu dài.

Các ca kiểm thử tại `tests/src/compatibility.test.ts`, `tests/src/local-draft.test.ts`, `tests/e2e/compatibility.spec.ts` và `tests/e2e/app-update.spec.ts` bao phủ kết nối trực tiếp, reconnect/restart, restore, node lạ, sao lưu, mobile và cập nhật service worker thật. Log mặc định không chứa nội dung tài liệu/bản nháp.
