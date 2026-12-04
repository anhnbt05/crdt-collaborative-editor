# CRDT Collaborative Editor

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

Mở hai tab với cùng tham số `doc` để thử cộng tác:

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
| `VITE_COLLABORATION_URL` | `ws(s)://<client-host>:1234` | Địa chỉ WebSocket dùng bởi client |

Biến `VITE_COLLABORATION_URL` được đọc khi khởi động Vite hoặc build client. Khi đổi cổng server, cần cập nhật cả địa chỉ WebSocket và đích proxy `/api` trong `client/vite.config.ts` khi chạy development.

## Build và triển khai

```bash
pnpm build
pnpm --filter server start
```

Lệnh build kiểm tra TypeScript và tạo ứng dụng web trong `client/dist/`. Phục vụ thư mục này qua HTTPS, chuyển tiếp `/api` đến server và cấu hình địa chỉ WebSocket phù hợp. Service worker precache ứng dụng và font để hỗ trợ tải lại offline sau lần truy cập đầu tiên.

Font `.woff` và `.woff2` cần header `Access-Control-Allow-Origin: *` để tải trong iframe xem trước lịch sử. Vite dev và preview đã cấu hình header này.

Nhấn logo để xem và sao chép phiên bản ứng dụng. Release lấy từ `client/package.json`; mã build lấy từ Git commit khi build (thêm `-dirty` nếu còn thay đổi chưa commit), hoặc biến `APP_BUILD_ID` do CI cung cấp. Nếu build từ source không có Git và không cung cấp mã build, giao diện ghi `Không xác định`. Development được đánh dấu riêng. Thông tin này nằm trong artifact, khác với phiên bản nội dung trong lịch sử tài liệu.

PWA thông báo khi có bản mới và chỉ tải lại sau khi người dùng chọn **Cập nhật** và bản nháp đã được ghi vào IndexedDB. **Để sau** giữ phiên hiện tại; có thể mở lại từ logo có chấm thông báo. Một tab cập nhật không tự tải lại các tab khác. Kiểm tra bản mới diễn ra mỗi phút và khi cửa sổ được focus/kết nối lại. Server phục vụ `sw.js` nên dùng `Cache-Control: no-cache` để trình duyệt phát hiện bản mới; giữ các asset có hash của bản cũ trong lúc còn tab cũ đang mở.

Server kiểm tra protocol/schema và mốc restore trước khi nhận thay đổi, độc lập với release/build của ứng dụng. Protocol 2 yêu cầu app mới; bản nháp cũ chưa biết mốc được giữ riêng và có thể tải sao lưu Yjs đầy đủ. Xem [hợp đồng tương thích và rollout](docs/compatibility.md) và [chính sách khôi phục an toàn](docs/restore-safety.md) trước khi triển khai.

Tên người tham gia phục vụ hiển thị và ghi nhận tác giả, chưa phải cơ chế xác thực. Định dạng căn lề được giữ trong tài liệu và lịch sử nhưng không được xuất sang Markdown.
