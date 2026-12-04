# Tương thích ứng dụng và tài liệu

Release và build trong mục phiên bản ứng dụng chỉ phục vụ hiển thị và chẩn đoán. Hai build khác nhau vẫn cộng tác nếu cùng hợp đồng protocol/schema được hỗ trợ. Hợp đồng hiện tại trong `shared/compatibility.ts` là:

```json
{ "protocolVersion": 2, "schemaVersion": 1 }
```

Protocol 2 bổ sung hàng rào mốc restore cho giao thức Hocuspocus/Yjs. Schema 1 vẫn là schema Tiptap, định dạng, font và các map đang dùng. Không có migration nội dung hoặc hỗ trợ schema 2.

## Kiểm tra tại server

Client phải gửi `protocolVersion=2&schemaVersion=1&restoreGeneration=<mốc đã biết>` trong tham số WebSocket. Mốc restore là số nguyên an toàn không âm, dạng thập phân chuẩn. Client chỉ được gửi `restoreGeneration=new` với một Y.Doc local mới, trống; sau xác nhận phải lưu mốc server cấp và dùng lại mốc đó khi reconnect. Không gán mốc mới cho nội dung đã hydrate. Metadata thiếu/sai không được suy ra là baseline. Server kiểm tra contract và mốc trước khi tải tài liệu, trước mọi incoming message và outgoing message, kể cả phiên đã mở.

Server thông báo chấp nhận bằng stateless message:

```json
{ "type": "compatibility", "contract": { "protocolVersion": 2, "schemaVersion": 1 }, "restoreGeneration": 0 }
```

Kết nối bị từ chối đóng với mã `4409`. Lý do ổn định gồm `missing-or-invalid-contract` và `incompatible-contract`. Metadata tài liệu không hợp lệ cũng chặn truy cập; không tự sửa bằng baseline. Client khai báo đúng metadata chưa phải client đã được xác thực: xác thực/phân quyền thuộc issue #12.

Hợp đồng tài liệu nằm trong file `<sha256(tên tài liệu)>.contract.json` bên cạnh file `.yjs`, do server quản lý. Client không thể thay đổi hợp đồng này bằng map trong CRDT. Dữ liệu trước cơ chế restore có baseline bất biến 1/1. Server nâng sidecar 1/1 hoặc chưa có sidecar thành 2/1, chấp nhận snapshot lịch sử 1/1 trong protocol 2 vì schema nội dung vẫn là 1; contract khác không tự nâng. Snapshot mới ghi rõ contract 2/1.

File `.yjs` raw cũ được đọc ở mốc 0. Khi lưu, server ghi atomically một file có header `CRDT-STATE-1\n` và JSON `{restoreGeneration, update}` với update Yjs base64. Mốc và nội dung cùng một lần rename, tránh lưu mốc mới với nội dung cũ hoặc ngược lại. Các công cụ đọc trực tiếp file cần dùng `FileDocumentPersistence.load/loadRecord`, không đưa envelope vào `Y.applyUpdate`.

API `GET /api/history/preview?doc=demo&id=snapshot-id` trả thêm `precondition` gắn với trạng thái live tại lúc mở preview. `POST /api/history/restore` yêu cầu giữ nguyên mốc này và `contract` trong JSON body:

```json
{ "docName": "demo", "id": "snapshot-id", "userId": "alice", "contract": { "protocolVersion": 2, "schemaVersion": 1 }, "precondition": "token-from-preview" }
```

Caller hoặc snapshot không tương thích nhận HTTP `409`, ví dụ `{ "ok": false, "error": "incompatible-contract" }`, trước khi thay đổi nội dung. Kiểm tra áp dụng cả khi tài liệu chưa được tải. Xem [chính sách khôi phục an toàn](restore-safety.md) về conflict, lỗi lưu và các phiên quanh ranh giới restore.

## Bản nháp trên trình duyệt

Registry IndexedDB `crdt-editor-draft-registry`, store `documents`, lưu tên tài liệu, database đang hoạt động, contract và `restoreGeneration` đã biết, trạng thái xác nhận/cách ly và các bản lưu riêng. Mỗi bản nháp dùng namespace `crdt-editor-document:<UUID>`. Database cũ mang tên tài liệu được đọc bằng Yjs thuần để sao lưu; nội dung chưa biết schema hoặc mốc restore không được gắn vào Tiptap hoặc tự nhập vào tài liệu chung.

Lần mở đầu tiên cần kết nối và xác nhận tương thích trước khi gắn editor. Bản nháp đã được xác nhận với cùng contract có thể mở offline; khi reconnect server vẫn kiểm tra lại. BroadcastChannel của Hocuspocus bị tắt để các tab không truyền nội dung vòng qua kiểm tra phía server.

Nếu server từ chối, client dừng chỉnh sửa/đồng bộ và đánh dấu cách ly bản nháp. Tải lại cùng app hoặc cập nhật app không tự gửi lại bản đã cách ly. Nút **Mở bản trên máy chủ** tạo bản local mới, giữ bản cũ trong danh sách sao lưu; bản mới vẫn cần server chấp nhận. Không xóa hoặc tự merge bản cũ.

**Tải bản sao lưu** xuất JSON `crdt-editor-backup-v1`, chứa `docName`, `contract`, `restoreGeneration` (hoặc `null` khi chưa biết) và `update` là toàn bộ trạng thái Yjs mã hóa base64. Sao lưu bản đang mở lấy trực tiếp trạng thái trong bộ nhớ, gồm cả sửa đổi chưa ghi được xuống IndexedDB. Node/attribute lạ vẫn được giữ vì không đi qua Tiptap hay Markdown.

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

- Triển khai server và client protocol 2 cùng đợt. Server mới từ chối cả client protocol 1 của #8 và client không gửi metadata; cần tải app mới. Các phiên đang mở bị ngắt khi server restart và kiểm tra lại trước sync. Không xóa IndexedDB: bản local cũ được giữ riêng để sao lưu, không tự gán mốc 0 hoặc mốc hiện tại. Giữ asset PWA cũ cho đến khi người dùng chọn cập nhật.
- Cập nhật PWA tiếp tục do người dùng chọn. Chỉ reload sau khi đã lưu được bản nháp và metadata cách ly; lỗi lưu giữ nguyên trang. Khi chưa có bản mới hoặc mất mạng, UI giải thích và vẫn cho sao lưu. Cập nhật app không đồng nghĩa đã đồng bộ với server.
- Sidecar được cache trong một tiến trình server. `DocumentContracts.set()` là điểm tích hợp nội bộ cho operator/test, không phải API migration. Chỉnh file bên ngoài cần khởi động lại server; chưa hỗ trợ nhiều tiến trình cùng đổi contract. Không chỉ tăng số schema rồi coi nội dung đã được migrate.
- Khi có thay đổi schema thực tế, cần đặc tả migration, backup và thứ tự triển khai riêng. Không có bảo đảm tự chuyển đổi hoặc downgrade lossless giữa các schema.
- Dữ liệu local phụ thuộc dung lượng và chính sách lưu trữ của trình duyệt. Cần tải backup ra ngoài trước khi xóa site data; chế độ riêng tư hoặc trình duyệt thu hồi dữ liệu không được IndexedDB bảo đảm lưu lâu dài.

Các ca kiểm thử tại `tests/src/compatibility.test.ts`, `tests/src/local-draft.test.ts`, `tests/e2e/compatibility.spec.ts` và `tests/e2e/app-update.spec.ts` bao phủ kết nối trực tiếp, reconnect/restart, restore, node lạ, sao lưu, mobile và cập nhật service worker thật. Log mặc định không chứa nội dung tài liệu/bản nháp.
