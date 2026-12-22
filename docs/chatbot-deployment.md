# Chatbot: vận hành, deploy và các phần còn thiếu

Cập nhật 2026-12-22. Đã triển khai chia tải/fallback, cảnh báo ngữ cảnh hội thoại,
xác nhận xóa/bắt đầu lại hội thoại và CI/CD AI qua GHCR đến Render Free. Xác nhận thay đổi tài liệu
và quản lý collaborator bên dưới vẫn là hướng dẫn, chưa triển khai thêm.

## Lựa chọn kiến trúc

Giữ Python AI service riêng, chạy local hoặc hosting Free; gateway cùng origin với web,
Gemini key chỉ ở server. Dùng một Uvicorn worker vì approval store, bộ giới hạn
request và model router còn nằm trong bộ nhớ tiến trình. Redis chỉ cần khi muốn
lịch sử tạm sống qua lần restart Python; chưa cần thêm database cho chat archive.
Không đổi topology một backend writer đã quyết định trong ADR 0001.

Hiện có chat/streaming/ảnh/lịch sử tạm, draft và API proposal/confirm phía Python.
Backend ứng dụng **đã có Better Auth và phân quyền tài liệu**, nhưng chưa có adapter
`/api/ai/*` theo [hợp đồng AI](../ai/BACKEND.md). Python hiện yêu cầu Bearer,
trong khi ứng dụng dùng session cookie; panel vẫn tạo local session. Đây là phần
tích hợp còn thiếu, không phải yêu cầu xây lại đăng nhập.

Panel chưa render `pending_actions` thành preview và nút duyệt. Vì vậy chưa thể
coi tính năng sửa trực tiếp tài liệu bằng chatbot là hoàn thiện.

## Chọn model, tiết kiệm token và chịu lỗi quota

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

- Không gọi song song nhiều model cho cùng câu hỏi; mỗi model tối đa một lần trong
  một lần failover. SDK vẫn tắt retry, continuation và tự chạy function.
- Fallback khi 429, quota bằng 0, model 404, lỗi server 500/502/503/504, timeout
  hoặc lỗi kết nối. 400/401/403 và câu trả lời bị chặn/cắt không được thử vòng model.
- Model lỗi được cooldown tối thiểu 60 giây, tôn trọng thời gian dài hơn trong
  structured `RetryInfo` của Google. Hết model khả dụng thì trả mã lỗi có kiểm soát,
  không đợi vô hạn hoặc làm dừng service. Không tự sửa key/billing.
- Streaming chỉ failover **trước delta đầu tiên**. Lỗi sau đó kết thúc stream bằng
  error; câu trả lời dở không được lưu thành lượt hoàn chỉnh. Không nối hai câu trả
  lời khác nhau. Stop đóng upstream và không gọi model dự phòng.
- Chuỗi gọi tool giữ nguyên model và thought signature. Nếu model đó lỗi giữa
  chuỗi, kết thúc lượt; không phát lại tool hoặc chuyển signature sang model khác.
- Lượt chat tiếp theo có thể sang model khác vì history chỉ giữ text đã hoàn tất.
- Router/cooldown là process-local. Khởi động lại sẽ reset; chưa hỗ trợ điều phối
  nhiều worker. Request đã bắt đầu đồng thời có thể vẫn gặp 429 trước khi cooldown
  được cập nhật.

Quota áp dụng theo **project**, không phải key; một số hạn mức khác nhau theo model.
Chia tải tận dụng quota còn lại nhưng không tạo thêm quota, không bảo đảm không có
429 khi chạm RPD/TPM hoặc giới hạn chung. Nguồn:
[Google rate limits](https://aistudio.google.com/docs/rate-limits).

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
Vite đã proxy `/ai-api` đến Python. `ACCESS_MODE=local` chỉ dành cho localhost,
không có quyền đọc/sửa tài liệu editor. Kiểm tra session qua Network:
`model_routing=round_robin`, `model_name` liệt kê primary và `fallback_model` đúng ID.

## Deploy AI

AI có image riêng với Node. Sau khi publish GHCR, workflow tự deploy đúng digest
đến Render khi đã cấu hình service ID/API key, kiểm tra Free plan và đợi trạng thái
live. Không tạo hosting mới hoặc đổi plan qua CI; không deploy AI lên VM.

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
Thêm collaborator qua chatbot chưa có tool. Theo ADR 0001, quyền là **theo tài liệu**,
không tạo mô hình “thêm người vào personal workspace”.

## Danh sách hoàn thiện

- [x] Round-robin primary, fallback cuối, cooldown, xử lý lỗi streaming và pin tool continuation.
- [x] Cấu hình mẫu, diagnostic toàn pool và test không dùng key thật.
- [ ] Adapter session Better Auth ↔ AI: ưu tiên gateway cùng origin kiểm tra session,
  cấp identity nội bộ đáng tin; chọn cách nối với Bearer contract hiện tại và chống CSRF.
- [ ] Triển khai `/api/ai/*` dựa trên application services sẵn có; kiểm tra
  Owner/Editor/Commenter/Viewer, kể cả list/search và history. Commenter không có quyền sửa nội dung.
- [ ] Revision capture, exact-span mapping và commit CRDT; conflict/Restore fencing;
  idempotency bền vững gắn với mutation, không dùng quyền system admin thay user.
- [ ] UI giữ `pending_actions`, preview/diff, approve/cancel, stale/expired/replay/error states;
  AI insert và rename cũng đi qua flow này.
- [x] Cảnh báo thiếu ngữ cảnh, tiếp tục/tạo mới và xác nhận xóa hội thoại.
- [ ] Rà các entry point xóa tài liệu tay còn lại; giữ dialog admin đang có.
- [ ] Thiết kế tool mời/thu hồi/đổi quyền theo tài liệu với approval tương tự; audit ai làm gì.
- [ ] Đồng bộ Python contract/docs với Better Auth và đủ 4 document roles hiện có.
- [ ] Đánh giá chất lượng theo tác vụ/ngôn ngữ để chọn model mạnh; thêm task routing
  nếu đem lại lợi ích đo được. RAG hiện mới lexical trên trang tối đa 20 doc, chưa là
  tìm kiếm toàn bộ kho tài liệu.
- [ ] Ngân sách token/tiền theo user/ngày, metrics và cảnh báo; xử lý UI tất cả model
  bận bằng thử lại có kiểm soát; không retry tự động thao tác ghi đã có thể commit.
- [ ] Kiểm thử E2E auth/ACL/approve/CRDT, giả lập 429/5xx/partial stream và quota cạn;
  live smoke có chủ đích trên project thật trước release.
- [x] Image AI riêng, kiểm tra container, CI build/scan/publish/attest lên GHCR và tự deploy Render Free khi đã cấu hình.
- [ ] Tạo hosting Free, nối auth/proxy và xử lý cold start trước khi bật feature flag public;
  dùng history memory tạm, chưa cần Redis/database trả phí.
- [ ] Nếu scale nhiều worker: dùng shared approval store, quota limiter và router state;
  Redis history đơn thuần chưa đủ.

Chưa triển khai hay phát hành các mục chưa đánh dấu. Không tạo tài nguyên cloud,
thay billing hoặc gọi generation thật trong thay đổi này.
