# SyncWrite

Trình soạn thảo văn bản cộng tác thời gian thực, hỗ trợ chỉnh sửa offline và đồng bộ khi kết nối trở lại. Dự án sử dụng Yjs CRDT để nghiên cứu tính hội tụ và chi phí đồng bộ khi nhiều người cùng chỉnh sửa tài liệu.

## Chức năng

- Soạn thảo rich text: tiêu đề, danh sách, căn lề, phông chữ và cỡ chữ.
- Cộng tác qua WebSocket, hiển thị con trỏ và trạng thái người tham gia.
- Lưu nội dung vào IndexedDB, tiếp tục chỉnh sửa khi mất kết nối.
- Hoàn tác thao tác cá nhân; xem trước và khôi phục lịch sử phiên bản.
- So sánh chỉ đọc theo khối giữa hai phiên bản hoặc với live trên server; giữ kết quả cố định và báo khi có thay đổi mới. Xem [hợp đồng so sánh](docs/history-comparison.md).
- Mục lục tài liệu, xuất Markdown, giao diện responsive và PWA hỗ trợ tải lại offline.
- Kiểm tra tương thích protocol/schema; cách ly và sao lưu đầy đủ bản nháp không tương thích.
- Khôi phục có xác nhận và kiểm tra thay đổi đồng thời; giữ riêng bản nháp offline thuộc mốc trước restore.

## Chạy dự án

Sử dụng Node.js 22 và pnpm 10.34.1. Phiên bản pnpm được khai báo trong `package.json`.

```bash
pnpm install
pnpm dev
```

Client chạy tại `http://127.0.0.1:5173`, server tại `127.0.0.1:1234`. Vite chuyển tiếp các request `/api` đến server.

Đặt cấu hình OIDC bên dưới trước khi sử dụng tài liệu. Khi thiếu cấu hình, máy chủ yêu cầu đăng nhập và chặn truy cập tài liệu. Đăng nhập, tạo tài liệu ở trang bắt đầu và dùng mục Quyền truy cập để mời cộng tác viên. Mở hai tab với cùng tham số `doc` để thử cộng tác sau khi tài khoản đã được cấp quyền. Tham số `user` chỉ đổi tên hiển thị.

```text
http://127.0.0.1:5173/?user=Alice&doc=demo
http://127.0.0.1:5173/?user=Bob&doc=demo
```

Có thể chạy riêng từng dịch vụ bằng `pnpm dev:client` và `pnpm dev:server`.

## Kiến trúc

Client dùng React và Tiptap/ProseMirror để soạn thảo trên một bản sao `Y.Doc`. Thay đổi được lưu cục bộ qua `y-indexeddb` và trao đổi với các client khác qua Hocuspocus. Server lưu trạng thái Yjs và lịch sử phiên bản xuống hệ thống tệp.

```text
client/     Giao diện, editor, hooks, theme và cấu hình PWA
server/     Đồng bộ WebSocket, lưu trữ tài liệu và API lịch sử
shared/     Hợp đồng tương thích dùng chung giữa client và server
tests/      Unit tests, property-based tests, E2E và benchmark
```

Mặc định, dữ liệu server nằm trong `server/data/`; lịch sử nằm trong thư mục `history/` bên dưới và giữ tối đa 200 phiên bản không ghim cùng 20 bản ghim cho mỗi tài liệu. Có thể [đặt tên và ghim phiên bản](docs/history-metadata.md) để tìm lại bản quan trọng; đặt tên đơn thuần không bảo vệ bản khỏi dọn lịch sử.

## Kiểm thử

Cài Chromium cho bộ test E2E:

```bash
pnpm --filter tests exec playwright install chromium
```

| Lệnh | Mục đích |
| --- | --- |
| `pnpm test:unit` | Kiểm tra hội tụ CRDT, lưu trữ, lịch sử và các trường hợp sinh ngẫu nhiên |
| `pnpm test:e2e` | Kiểm tra cộng tác nhiều tab, offline, định dạng, lịch sử và responsive |
| `pnpm test:e2e:pwa` | Build hai bản production và kiểm tra cập nhật PWA, offline và nhiều tab với service worker thật |
| `pnpm test:benchmark` | Đo độ trễ, lưu lượng đồng bộ và khả năng hội tụ qua WebSocket |
| `pnpm test:benchmark:scale` | Đo tải với 10, 50 và 100 client đồng thời |

Benchmark xuất báo cáo JSON và Markdown vào `tests/reports/`. Kết quả phản ánh môi trường chạy thử, không bao gồm chi phí render trình duyệt hoặc mạng phân tán theo địa lý.

## Cấu hình

| Biến môi trường | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `CRDT_ADDRESS` | `127.0.0.1` | Địa chỉ server lắng nghe |
| `CRDT_PORT` | `1234` | Cổng HTTP và WebSocket |
| `CRDT_DATA_DIR` | `data` | Thư mục dữ liệu, tương đối với thư mục chạy server |
| `CRDT_OIDC_ISSUER` | Bắt buộc | Issuer OIDC chính xác của môi trường triển khai |
| `CRDT_OIDC_CLIENT_ID` | Bắt buộc | Client ID đã đăng ký với IdP |
| `CRDT_OIDC_CLIENT_SECRET` | Trống | Client secret nếu IdP yêu cầu client confidential |
| `CRDT_OIDC_REDIRECT_URI` | Bắt buộc | URL callback công khai, ví dụ `https://editor.example/api/auth/callback` |
| `VITE_COLLABORATION_URL` | `ws(s)://<client-host>:1234` | Địa chỉ WebSocket dùng bởi client |

Biến `VITE_COLLABORATION_URL` được đọc khi khởi động Vite hoặc build client. Khi đổi cổng server, cần cập nhật cả địa chỉ WebSocket và đích proxy `/api` trong `client/vite.config.ts` khi chạy development.

## Build và triển khai

Đăng ký callback development `http://127.0.0.1:5173/api/auth/callback` tại IdP. Máy chủ dùng authorization code với PKCE và xác minh token ký RS256 hoặc ES256. Production cần HTTPS và WebSocket cùng hostname với ứng dụng để cookie phiên được gửi đến cả HTTP và WebSocket. Proxy phải giữ Host, chuyển `X-Forwarded-Proto` đúng với giao thức công khai và chuyển tiếp `/api`.

Session được giữ trong bộ nhớ, hết hạn sau 8 giờ và mất khi server khởi động lại. Triển khai một process server với một thư mục dữ liệu. Quyền nằm trong `document-access.json`, cần sao lưu cùng nội dung và lịch sử. Owner quản lý lời mời, thành viên, metadata và restore. Editor sửa tài liệu và xem lịch sử. Viewer đọc, preview và so sánh. Lời mời chỉ kích hoạt khi IdP trả email khớp cùng `email_verified=true`. Chuyển owner thực hiện qua lựa chọn Owner của một thành viên hiện có.

### Migration tài liệu cũ

Tài liệu cũ được khóa cho tới khi operator gán owner. Dừng server, sao lưu thư mục dữ liệu và chạy từ thư mục server. Lệnh kiểm kê xuất hash cùng tên khi lịch sử còn lưu tên tài liệu. Với file chỉ còn hash, operator cung cấp tên gốc từ hồ sơ triển khai.

```bash
pnpm exec tsx src/migrateAccess.ts inventory
pnpm exec tsx src/migrateAccess.ts mapping.json
pnpm exec tsx src/migrateAccess.ts mapping.json --apply
```

File mapping chứa mảng như sau. Lệnh thứ hai kiểm tra trước, lệnh thứ ba ghi quyền. Chạy lại cùng mapping giữ nguyên owner. Mapping xung đột bị từ chối trước khi ghi.

```json
[{ "docName": "demo", "owner": { "issuer": "https://sso.example", "subject": "stable-subject" } }]
```

Migration giữ nguyên file nội dung và lịch sử. Bản nháp trình duyệt được tách theo issuer, subject và tài liệu. Logout hoặc mất quyền giữ các thay đổi chưa được chấp nhận thành bản nháp riêng có thể sao lưu khi đăng nhập lại đúng tài khoản.

```bash
pnpm build
pnpm --filter server start
```

Lệnh build kiểm tra TypeScript và tạo ứng dụng web trong `client/dist/`. Phục vụ thư mục này qua HTTPS, chuyển tiếp `/api` đến server và cấu hình địa chỉ WebSocket phù hợp. Service worker precache ứng dụng và font để hỗ trợ tải lại offline sau lần truy cập đầu tiên.

Font `.woff` và `.woff2` cần header `Access-Control-Allow-Origin: *` để tải trong iframe xem trước lịch sử. Vite dev và preview đã cấu hình header này.

Nhấn logo để xem và sao chép phiên bản ứng dụng. Release lấy từ `client/package.json`; mã build lấy từ Git commit khi build (thêm `-dirty` nếu còn thay đổi chưa commit), hoặc biến `APP_BUILD_ID` do CI cung cấp. Nếu build từ source không có Git và không cung cấp mã build, giao diện ghi `Không xác định`. Development được đánh dấu riêng. Thông tin này nằm trong artifact, khác với phiên bản nội dung trong lịch sử tài liệu.

PWA thông báo khi có bản mới và chỉ tải lại sau khi người dùng chọn **Cập nhật** và bản nháp đã được ghi vào IndexedDB. **Để sau** giữ phiên hiện tại; có thể mở lại từ logo có chấm thông báo. Một tab cập nhật không tự tải lại các tab khác. Kiểm tra bản mới diễn ra mỗi phút và khi cửa sổ được focus/kết nối lại. Server phục vụ `sw.js` nên dùng `Cache-Control: no-cache` để trình duyệt phát hiện bản mới; giữ các asset có hash của bản cũ trong lúc còn tab cũ đang mở.

Server kiểm tra protocol/schema và mốc restore trước khi nhận thay đổi, độc lập với release/build của ứng dụng. Protocol 2 yêu cầu app mới; bản nháp cũ chưa biết mốc được giữ riêng và có thể tải sao lưu Yjs đầy đủ. Xem [hợp đồng tương thích và rollout](docs/compatibility.md) và [chính sách khôi phục an toàn](docs/restore-safety.md) trước khi triển khai.

Tên người tham gia phục vụ hiển thị. Quyền và tác giả được xác định từ danh tính máy chủ đã xác minh. Định dạng căn lề được giữ trong tài liệu và lịch sử nhưng không được xuất sang Markdown.
