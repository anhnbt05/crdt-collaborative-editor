# Chatbot: vận hành, deploy và các phần còn thiếu

Cập nhật 2026-12-24. Đã triển khai gateway đăng nhập, công cụ đọc/sửa/tạo/xóa tài
liệu và chia sẻ theo email, cùng preview Chấp nhận/Hủy trên website. AI tiếp tục
chạy riêng trên Render Free; cấu hình kích hoạt production nằm bên dưới.

## Lựa chọn kiến trúc

Giữ Python AI service riêng, chạy local hoặc hosting Free; gateway cùng origin với web,
Gemini key chỉ ở server. Dùng một Uvicorn worker vì approval store, bộ giới hạn
request và model router còn nằm trong bộ nhớ tiến trình. Redis chỉ cần khi muốn
lịch sử tạm sống qua lần restart Python; chưa cần thêm database cho chat archive.
Không đổi topology một backend writer đã quyết định trong ADR 0001.

Gateway `/ai-api/*` dùng cookie Better Auth hiện có, cấp delegation ngắn hạn
cho từng request tới Python. Cookie gốc chỉ ở Node, không chuyển tới Render hay
Gemini. Chat được đọc; chỉ request confirm từ người dùng mới có quyền thực thi
đúng action ID. `/api/ai/*` kiểm tra lại session, ACL và revision khi commit.
Chi tiết giao thức và giới hạn ở [hợp đồng AI](../ai/BACKEND.md).

## RAG tài liệu với PostgreSQL và pgvector

Backend có tìm kiếm kết hợp full-text và vector trên các tài liệu được sở hữu/chia sẻ,
không còn giới hạn phạm vi tìm kiếm ở trang 20 tài liệu đầu. Yjs vẫn là nguồn Live state;
PostgreSQL chỉ giữ bản chiếu tìm kiếm. Worker cập nhật nền, kiểm tra quyền và bỏ kết quả
cũ trước khi gửi đoạn văn sang AI.

Chạy migration `0007_hybrid_document_search.sql`, cấu hình `DOCUMENT_SEARCH_ENABLED=true`,
`SEARCH_EMBEDDING_API_KEY` và `SEARCH_EMBEDDING_MODEL` ở **Node backend**, rồi restart
cả Node/Python cùng phiên bản. Không đặt các biến này trong client. Hướng dẫn vận hành,
giới hạn, chế độ lexical khi embedding lỗi và kiểm thử ở [document search](document-search.md).

## Chọn model, tiết kiệm token và chịu lỗi quota

### Tra cứu web miễn phí, tách khỏi RAG tài liệu

Câu hỏi kiến thức chung không cần tìm trong tài liệu riêng. Chatbot dùng công cụ
RAG khi yêu cầu liên quan tài liệu của bạn; công cụ `search_web` chỉ dùng khi bạn
yêu cầu tra cứu/xác minh trên web. Model không có sẵn toàn bộ internet và không
được nói đã kiểm chứng trực tuyến nếu chưa có kết quả tìm kiếm thành công.

Google Search Grounding của Gemini 3 không có trên API Free Tier. Để giữ cấu hình
không bật Google billing, tính năng này dùng Tavily Researcher Free: hiện có 1.000
credit/tháng, không cần thẻ, dừng khi hết credit nếu không bật pay-as-you-go.
Nguồn: [Google pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite),
[Tavily Free limits](https://help.tavily.com/articles/8298987937-billing-credits-usage-limits).

Sau khi có bản code hỗ trợ, trên Render AI service → Environment thêm:

```dotenv
WEB_SEARCH_ENABLED=true
TAVILY_API_KEY=your-free-plan-key
```

Lấy key trực tiếp trong tài khoản Tavily Free, không nhập thẻ, không bật
pay-as-you-go và không đưa key vào chat, GitHub hay biến `VITE_*`. Save để Render
khởi động lại service. Không cần server mới hay bật tính năng trả phí của Gemini.
Thiếu một trong hai biến thì web search vẫn tắt; chat thông thường vẫn hoạt động.
Session đã đăng nhập báo `web_search: true` khi tính năng thực sự được cấu hình.

Mỗi yêu cầu chỉ một lượt tìm `basic`, tối đa năm đoạn ngắn kèm URL; không tải toàn
trang hay crawl website. Nguồn thật hiển thị riêng dưới câu trả lời và trong lịch sử
tạm. Hết quota tìm kiếm được báo riêng, không đồng nghĩa hết quota chat Gemini.
Không dùng công cụ để lấy nguyên lời bài hát có bản quyền; nội dung do bạn cung cấp
vẫn có thể được xử lý và đưa vào đề xuất để bạn duyệt.

Best practice cho sản phẩm hoàn chỉnh: **chọn nhóm model theo độ khó trước, chia
tải trong nhóm sau**. Không thể suy ra model nào thông minh hơn chỉ từ số phiên bản.

| Công việc | Chính sách đề xuất |
| --- | --- |
| Chào hỏi, FAQ, phân loại, dịch, tóm tắt ngắn, sửa câu rõ yêu cầu | Flash-Lite, giới hạn đầu ra thấp |
| Viết lại đoạn dài, yêu cầu mơ hồ, suy luận nhiều bước, tổng hợp nhiều tài liệu | Model đã đạt eval chất lượng cao hơn; nâng nhóm khi có căn cứ |
| Đọc danh sách/quyền/trạng thái | Gọi backend xác định khi UI đã biết thao tác; tránh thêm lượt LLM không cần thiết |
| Thay đổi tài liệu, chia sẻ, xóa | Model chỉ đề xuất; backend kiểm tra quyền và người dùng duyệt payload |

Phần tự chọn nhóm theo độ khó **chưa triển khai**. Hiện router chia đều theo lượt
gọi mới giữa các primary khỏe, rồi thử primary khác khi lỗi, cuối cùng fallback.
Model mạnh dùng để dự phòng khả dụng không đồng nghĩa nó sẽ tự động được chọn
cho bài khó. Không âm thầm thêm một model khác ngoài danh sách người dùng yêu cầu.

Cấu hình đã triển khai (JSON array trong `ai/.env`):

```dotenv
GEMINI_MODELS=["gemini-3.5-flash-lite","gemini-3.1-flash-lite"]
GEMINI_FALLBACK_MODEL=gemini-3-flash-preview
MODEL_COOLDOWN_SECONDS=60
```

Hai primary khỏe nhận khoảng 50/50 số lượt khởi đầu; thêm một **text model ID hợp lệ**
vào array sẽ thành khoảng 1/3 mỗi model. Đây không phải chia đều token hoặc chi phí.
Không đưa Flash fallback vào array nếu muốn nó chỉ là phương án cuối.
`GEMINI_MODELS` có ưu tiên hơn biến cũ `GEMINI_MODEL`; dùng `GEMINI_MODELS=[]` và
`GEMINI_FALLBACK_MODEL=` để trở lại cấu hình một model hoàn toàn.

“Gemini 3 Flash Live” không được đưa vào pool: model Live được công bố là
`gemini-3.1-flash-live-preview`, dành cho API hội thoại âm thanh thời gian thực,
không thay thế trực tiếp GenerateContent của chatbot này. Nếu làm voice chat,
cần adapter Live riêng. ID và khả năng dùng thực tế phải kiểm tra theo project.
Nguồn: [catalog model](https://aistudio.google.com/docs/models),
[Flash Live](https://aistudio.google.com/docs/models/gemini-3.1-flash-live-preview).

Kiểm tra metadata bằng key đang cấu hình ngày 2026-12-22: cả hai primary và
`gemini-3-flash-preview` đều truy cập được và khai báo hỗ trợ `generateContent`.
Chưa chạy generation probe để xác nhận quota thực tế.

Các bảo đảm của router:

- Không gọi song song nhiều model cho cùng câu hỏi. Mỗi operation có tối đa hai
  vòng chọn model, ngăn bởi tối đa một lần chờ cooldown ngắn. SDK vẫn tắt retry,
  continuation và tự chạy function.
- Fallback khi 429, quota bằng 0, model 404, lỗi server 500/502/503/504, timeout
  hoặc lỗi kết nối. 400/401/403 và câu trả lời bị chặn/cắt không được thử vòng model.
- Model lỗi dùng thời gian trong structured `RetryInfo` của Google; chỉ dùng
  mặc định 60 giây khi Google không gửi thời gian chờ. Router có thể đợi một lần
  nếu cooldown ngắn hơn `MODEL_QUEUE_SECONDS` (mặc định 5 giây), kèm jitter nhỏ.
  Hết thời gian chờ thì trả thông tin retry, không tự sửa key/billing.
- Streaming chỉ failover **trước delta đầu tiên**. Lỗi sau đó kết thúc stream bằng
  error; câu trả lời dở không được lưu thành lượt hoàn chỉnh. Không nối hai câu trả
  lời khác nhau. Stop đóng upstream và không gọi model dự phòng.
- Chuỗi chỉ gồm tool đọc có thể chuyển model bằng yêu cầu ban đầu và kết quả đọc
  đã có. Không phát lại tool hoặc chuyển thought signature sang model khác; các
  vòng tiếp theo giữ đúng ngữ cảnh của model mới. Lịch sử có tool ghi hoặc tool
  chưa được khai báo read-only vẫn giữ nguyên model.
- Lượt chat tiếp theo có thể sang model khác vì history chỉ giữ text đã hoàn tất.
- Router/cooldown là process-local. Khởi động lại sẽ reset; chưa hỗ trợ điều phối
  nhiều worker. Request đã bắt đầu đồng thời có thể vẫn gặp 429 trước khi cooldown
  được cập nhật.

Quota áp dụng theo **project**, không phải key; một số hạn mức khác nhau theo model.
Chia tải tận dụng quota còn lại nhưng không tạo thêm quota, không bảo đảm không có
429 khi chạm RPD/TPM hoặc giới hạn chung. Nguồn:
[Google rate limits](https://aistudio.google.com/docs/rate-limits).

Ứng dụng không đặt hạn mức tổng số tin nhắn hoặc 20 request/phút/người. Khi bận,
process xử lý tối đa 4 tác vụ và giữ tối đa 8 tác vụ chờ (tối đa 2/người), chờ
tối đa 10 giây. Hàng đầy hoặc chờ quá lâu báo dịch vụ bận 503; quota Google là
lỗi 429 riêng. Giới hạn bước trong một yêu cầu và timeout vẫn bảo vệ vòng tool.

Để giảm token/chi phí:

- Đã có: history tối đa 20 tin; context tối đa 14 tin cũ và 24K ký tự; đầu ra mặc
  định 2.048 token; giới hạn tool/model vòng; tối đa 4 request đồng thời mỗi process.
- Tiếp theo: token budget theo tác vụ (chat ngắn khác draft dài); chỉ lấy đoạn
  tài liệu liên quan, không gửi toàn bộ doc mỗi lượt; cache read theo user/quyền và
  revision; tóm tắt lịch sử dài có budget riêng. Đo chi phí trước khi thêm lượt
  phân loại yêu cầu bằng một LLM khác.
- Cache context/history không tự giảm token Gemini. Provider prompt caching là
  cơ chế riêng, cần đo độ lặp và chi phí trước khi bật.
- `MAX_MODEL_CALLS` đếm vòng agent thành công, không đếm mọi HTTP attempt failover.
  Pool ví dụ có tối đa 3 attempt/vòng; cấu hình tối đa 5 primary + 1 fallback.
  Mỗi attempt dùng `MODEL_TIMEOUT_SECONDS`; conversation streaming còn có timeout
  toàn lượt `TURN_TIMEOUT_SECONDS=90`. Chưa có ngân sách tiền theo user/ngày.
- Timeout/đứt kết nối không bảo đảm provider ngừng tính phí; failover có thể phát
  sinh thêm chi phí. Usage trả về hiện chỉ gồm response thành công đã nhận được,
  chưa đủ làm sổ tính tiền cho các attempt lỗi.
- Bổ sung metric model được chọn, số attempt, 429, cooldown, latency, token và chi phí;
  cảnh báo quota/budget. Log hiện tại chỉ ghi lỗi đã làm sạch, không ghi prompt/key.

## Chạy ngay trên máy phát triển

Routing trong `ai/.env` hiện có đã được cập nhật, giữ nguyên credential. Máy khác
copy `ai/.env.example` rồi điền key. Không ghi đè `.env` đang có.

```powershell
cd ai
.\.venv\Scripts\python.exe -m pip install -c requirements.lock -e ".[dev,redis]"
.\.venv\Scripts\python.exe scripts/check_gemini.py
# Tùy chọn: --probe gọi sinh nội dung ngắn một lần CHO MỖI model, có dùng quota.
.\.venv\Scripts\python.exe -m uvicorn syncwrite_ai.main:app --host 127.0.0.1 --port 8001 --workers 1
```

Nếu service đang chạy phải restart để nhận cấu hình. `check_gemini.py` mặc định
chỉ kiểm tra metadata tất cả primary/fallback, không sinh nội dung. Một model
không tồn tại/không hỗ trợ GenerateContent làm lệnh exit 1; metadata thành công
chưa chứng minh có quota generation. Không tự động chạy live probe khi test CI.

Ở terminal khác, từ root chạy `pnpm dev`, mở `http://127.0.0.1:5173`.
Vite proxy `/ai-api` đến Node. Đặt `AI_SERVICE_URL=http://127.0.0.1:8001` trong
`server/.env`, `ACCESS_MODE=backend` và `BACKEND_URL=http://127.0.0.1:1234` trong
`ai/.env`; restart cả hai rồi đăng nhập. `ACCESS_MODE=local` chỉ dành cho API thử
nghiệm độc lập, không có quyền đọc/sửa tài liệu editor. Kiểm tra session qua Network:
`model_routing=round_robin`, `model_name` liệt kê primary và `fallback_model` đúng ID.

## Deploy AI

AI có image riêng với Node. Sau khi publish GHCR, workflow tự deploy đúng digest
đến Render khi đã cấu hình service ID/API key, kiểm tra Free plan và đợi trạng thái
live. Không tạo hosting mới hoặc đổi plan qua CI; không deploy AI lên VM.

Sau khi merge và CI thành công, cần cấu hình **một lần**:

1. Render → Environment: `ACCESS_MODE=backend`,
   `BACKEND_URL=https://crdt.ngocanh2005it.site`, `HISTORY_STORE=memory`.
   Giữ Gemini key/model pool đang có, một worker và cổng 8001.
2. Trên VM backend hiện tại, `sudoedit /etc/syncwrite/server.env`, thêm
   `AI_SERVICE_URL=https://syncwrite-ai.onrender.com`. Đây chỉ là URL gateway,
   không chạy thêm tiến trình AI trên VM và không sao chép Gemini key lên đó.
3. Bổ sung block `location /ai-api/` từ `infra/nginx/syncwrite.conf` vào HTTPS site
   đang dùng: proxy Node 1234, giới hạn body 8m, timeout 190s, tắt buffering/cache.
   Giữ cấu hình domain/TLS hiện tại. Chạy `sudo nginx -t` rồi mới
   `sudo systemctl reload nginx`. CI kiểm tra template; deployment chủ động giữ
   nguyên Nginx và `server.env` trên VM, nên không tự ghi đè hai cấu hình này.
4. `sudo systemctl restart syncwrite` sau khi image mới đã deploy. Migration
   `0004_ai_sharing_receipts` được deployment chạy trước khi đổi image.
   Không cần bật `VITE_AI_ENABLED`: backend trả `features.ai=true` khi có URL.
5. Đăng nhập website: mở trợ lý, hỏi danh sách tài liệu, đề xuất thêm một câu,
   kiểm tra Live state chưa đổi, bấm Hủy; đề xuất lại và Chấp nhận. Thử tài khoản
   Viewer/Commenter để xác nhận đọc được nhưng không sửa được. Chỉ dùng tài liệu
   thử nghiệm. Đây là smoke generation có dùng quota; test tự động dùng model giả.

Render Free có thể cần thời gian khởi động sau khi ngủ; gateway chờ tối đa 180s,
hiển thị lỗi và nút kết nối lại khi không tải được. Không tự retry thao tác ghi.
Các lần cập nhật code tiếp theo vẫn dùng CI/CD GHCR → Render/Azure đã thiết lập;
không dán lại digest. Nếu tạm ngừng chatbot, bỏ `AI_SERVICE_URL` và restart Node.

## Lịch sử hội thoại hiện tại

Giữ một hội thoại tạm đang dùng, không thêm danh sách archive. Backend báo
`context_limited` theo cửa sổ thực tế, gồm giới hạn 14 tin cũ, 24K ký tự, cắt một
tin quá dài hoặc history đã bị lược bớt. Vì vậy cảnh báo có thể xuất hiện trước
20 tin nhắn lưu trữ. Cảnh báo không chặn người dùng gửi tiếp.

**Tiếp tục hội thoại** ẩn cảnh báo trong panel đang mở; mở lại/reload có thể hiện
lại. **Bắt đầu hội thoại mới** và nút thùng rác đều mở xác nhận trước khi xóa
history cũ. Hủy không gọi DELETE và giữ draft. Xác nhận xóa xong sẽ tạo hội thoại
rỗng, không mang ngữ cảnh/draft cũ sang. Không tự động gọi model để tóm tắt.

## Chính sách xác nhận các thao tác

| Thao tác | Cần duyệt? | Preview trước khi duyệt |
| --- | --- | --- |
| Hỏi đáp, giải thích, GET/list/read/search được phép | Không | Trả kết quả trực tiếp; vẫn kiểm tra ACL |
| AI viết nội dung vào khung chat | Không | Chưa thay đổi Live state |
| AI chèn/thay/xóa đoạn trong doc, tạo doc có nội dung | Có | Nội dung mới, vị trí, diff trước/sau và tài liệu đích |
| AI đổi tên tài liệu | Có | Tên cũ → tên mới |
| Xóa tài liệu bằng chatbot hoặc bấm tay | Có | Tên tài liệu, tác động, khả năng khôi phục |
| Xóa hội thoại bằng nút thùng rác | Có | Lịch sử nào sẽ bị xóa |
| Mời/thêm/xóa collaborator, đổi role, link access | Có | Email, tài liệu, role cũ/mới, quyền truy cập sẽ thay đổi |
| Quản trị tài khoản, thao tác hàng loạt, Restore | Có | Đúng phạm vi và tác động; quyền admin/owner kiểm tra riêng |

Việc người dùng tự gõ từng ký tự trong editor có thể dùng hành vi soạn thảo thông
thường; yêu cầu duyệt ở đây áp dụng khi **AI áp nội dung**, hoặc khi người dùng
chủ động gọi thao tác quan trọng. Không bật modal cho mỗi lần gõ/xóa ký tự.

Luồng nên là `đề xuất → preview → Chấp nhận/Hủy → backend kiểm tra lại → áp dụng`.
Không dựa vào một câu “đồng ý” do model tự suy ra. Duyệt gắn với action ID, user,
payload bất biến, revision và hạn dùng; payload thay đổi thì phải duyệt lại.
Chatbot không có tool tự confirm. Việc user yêu cầu “xóa doc” vẫn cần bước preview.

Python đã có pending action theo user, TTL 5 phút, single-use và confirm API riêng.
Backend phải kiểm tra lại ACL/revision và idempotency khi commit. Doc thay đổi trong
lúc người dùng xem preview: báo conflict, tạo preview mới; không ghi đè Live state.
Áp thay đổi qua transaction Yjs/Hocuspocus, giữ formatting ngoài vùng chỉnh sửa;
không ghi plaintext thẳng xuống file khi collaborators đang làm việc.

Admin đã có dialog xác nhận xóa tài liệu/tài khoản; cần giữ và rà soát tính nhất quán
các entry point. Nút xóa hội thoại AI đã có dialog xác nhận, hỗ trợ Escape/Hủy và
quản lý focus bàn phím.
Chatbot đã có tool mời/thu hồi/đổi role theo email, chỉ Owner được dùng và phải
duyệt. Theo ADR 0001, quyền là **theo tài liệu**, không thêm người vào personal
workspace. Chưa có tool quản trị tài khoản, hàng loạt hoặc đổi link access.

Preview hết hạn sau 5 phút. Đóng/mở lại hoặc reload panel khôi phục phần chữ
hội thoại, không khôi phục nút duyệt cũ; yêu cầu đề xuất mới để kiểm tra trạng thái
hiện tại. Thay đoạn văn hỗ trợ một paragraph; thay qua nhiều block bị từ chối.
Receipt chống lặp lưu tối đa 24 giờ; đây chưa phải audit log cho người quản trị.

## Danh sách hoàn thiện

- [x] Round-robin primary, fallback cuối, cooldown, xử lý lỗi streaming và pin tool continuation.
- [x] Cấu hình mẫu, diagnostic toàn pool và test không dùng key thật.
- [x] Adapter session Better Auth ↔ AI: gateway cùng origin kiểm tra session,
  cấp identity nội bộ đáng tin; chọn cách nối với Bearer contract hiện tại và chống CSRF.
- [x] Triển khai `/api/ai/*` dựa trên application services sẵn có; kiểm tra
  Owner/Editor/Commenter/Viewer, kể cả list/search và history. Commenter không có quyền sửa nội dung.
- [x] Revision capture, exact-span mapping và commit CRDT; conflict/Restore fencing;
  idempotency bền vững gắn với mutation, không dùng quyền system admin thay user.
- [x] UI giữ `pending_actions` trong panel, preview trước/sau, approve/cancel, stale/expired/error states;
  AI insert và rename cũng đi qua flow này.
- [x] Tìm theo từ khóa trong mọi tài liệu có quyền xem; tự lập chỉ mục khi tìm, không cần
  chạy script. Chưa tìm theo ngữ nghĩa hoặc không dấu.
- [x] Cảnh báo thiếu ngữ cảnh, tiếp tục/tạo mới và xác nhận xóa hội thoại.
- [x] Xóa tài liệu từ workspace/admin và xóa hội thoại đều có xác nhận.
- [x] Tool mời/thu hồi/đổi quyền theo tài liệu với approval và receipt chống lặp.
- [x] Đồng bộ Python contract/docs với Better Auth và đủ 4 document roles hiện có.
- [ ] Audit log tra cứu theo actor/thao tác/kết quả, không lưu nội dung nhạy cảm.
- [ ] Đánh giá chất lượng theo tác vụ/ngôn ngữ để chọn model mạnh; thêm task routing
  nếu đem lại lợi ích đo được. Đánh giá Recall@5/độ trễ của RAG hybrid bằng câu hỏi
  Việt/Anh có đoạn nguồn chuẩn trước khi khẳng định chất lượng model embedding.
- [ ] Ngân sách token/tiền theo user/ngày, metrics và cảnh báo; xử lý UI tất cả model
  bận bằng thử lại có kiểm soát; không retry tự động thao tác ghi đã có thể commit.
- [x] Test auth/ACL/approve/CRDT và model giả lập 429/5xx/partial stream/quota cạn.
- [ ] Live smoke có chủ đích trên project thật sau khi kích hoạt gateway.
- [x] Image AI riêng, kiểm tra container, CI build/scan/publish/attest lên GHCR và tự deploy Render Free khi đã cấu hình.
- [x] Render Free và CI/CD đã kiểm tra; gateway hỗ trợ streaming/cold start.
- [ ] Áp dụng URL gateway/Nginx trên VM backend và smoke website; history memory tạm.
- [ ] Nếu scale nhiều worker: dùng shared approval store, quota limiter và router state;
  Redis history đơn thuần chưa đủ.

Chưa triển khai hay phát hành các mục chưa đánh dấu. Không tạo tài nguyên cloud,
thay billing hoặc gọi generation thật trong thay đổi này.
