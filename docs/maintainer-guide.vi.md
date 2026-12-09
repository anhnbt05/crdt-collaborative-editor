# Hướng dẫn PR, Dependabot và tag

Hướng dẫn này dành cho thành viên phát triển repo. Cách dùng trình soạn thảo nằm ở [hướng dẫn người dùng](user-guide.vi.md); chi tiết hạ tầng ở [runbook CI/CD](ci-cd.md).

## Vì sao PR template nằm trong `.github`?

`.github/pull_request_template.md` là mẫu nội dung GitHub tự điền khi tạo pull request. Nó viết bằng Markdown nhưng phục vụ quy trình của GitHub, nên để cùng workflows, issue templates và cấu hình bot trong `.github` là hợp lý.

GitHub cũng hỗ trợ template ở thư mục gốc hoặc `docs/`; không cần chuyển file để nó hợp lệ. Repo giữ một bản ở `.github` để tránh trùng mẫu. Tài liệu giải thích cách sử dụng đặt trong `docs/`. Xem [quy ước chính thức](https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/creating-a-pull-request-template-for-your-repository).

## Quy trình thay đổi và deploy

1. Cập nhật `main`, tạo nhánh riêng và sửa một vấn đề có phạm vi rõ:

   ```bash
   git switch main
   git pull --ff-only
   git switch -c fix/ten-van-de
   pnpm install --frozen-lockfile
   pnpm dev
   ```

   Repo dùng Node 22 theo `.nvmrc`, pnpm 10.34.1 theo `packageManager` trong `package.json`. Chạy các kiểm tra phù hợp trong [CONTRIBUTING](../CONTRIBUTING.md), cập nhật `pnpm-lock.yaml` và notices khi đổi dependency. Không đưa `.env`, cấu hình Azure cá nhân hoặc khóa vào commit.
2. Commit, push nhánh rồi mở PR vào `main`. Điền ba mục trong template: **Change** (vấn đề và hành vi sau sửa), **Validation** (kiểm tra đã chạy), **Risks** (ảnh hưởng dữ liệu, bảo mật, deploy/rollback nếu có).
3. Chờ năm job xanh: build/unit, browser/PWA, secret scan, infrastructure, container security/persistence. Trong PR, **Publish** và **Deploy** được skip có chủ đích vì chỉ chạy trên `main`; dấu đỏ failure mới cần xử lý. Bot cũng phải qua review và cùng các kiểm tra này.
4. Khi đã review, merge PR. CI trên `main` kiểm tra lại, publish image đã kiểm thử lên GHCR, xác minh provenance rồi deploy đúng digest qua Azure OIDC khi `DEPLOY_ENABLED=true`. Không cần tạo Git tag để deploy mỗi lần.
5. Kiểm tra job **Deploy immutable image to Azure** thành công, mở `/release.json` trên domain và đối chiếu `buildId` với commit merge. Bấm logo trong ứng dụng để xem mã build của tab đang mở; tab PWA cũ có thể chưa cập nhật.

Nếu CI đỏ, mở **Details → job thất bại → step lỗi**. Với browser test, tải artifact `browser-reports` để xem screenshot/trace. Đọc nguyên nhân trước khi rerun; không bỏ assertion, tắt scan hoặc tăng retry toàn bộ để che lỗi. Chưa có bản `main` đạt các gate thì pipeline không publish/deploy bản đó.

## Vì sao Dependabot ghi `npm` khi repo dùng pnpm?

`package-ecosystem: npm` là tên cấu hình Dependabot cho hệ sinh thái JavaScript gồm npm, Yarn và pnpm. Với repo này, manifest là `package.json`, lockfile là **`pnpm-lock.yaml`**, và CI chạy **`pnpm install --frozen-lockfile`**. Đổi giá trị thành `pnpm` sẽ không đúng schema của Dependabot. Xem [bảng hỗ trợ của GitHub](https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories).

Một GitHub Action bên ngoài có thể dùng npm để build mã riêng của nó. Đó là công cụ của upstream; không làm workspace này chuyển sang npm. Khi cập nhật dependency của SyncWrite, dùng pnpm và không thêm `package-lock.json` hay `yarn.lock`.

## Vì sao bot tạo PR và cách xử lý?

[Cấu hình Dependabot](../.github/dependabot.yml) kiểm tra hàng tuần ba nhóm: dependency JavaScript, GitHub Actions và Docker image. Bot đề xuất thay đổi; nó không được tự merge vào `main`.

- Tiptap và Hocuspocus có nhóm cập nhật riêng để những package liên quan đi cùng nhau.
- Các cập nhật Actions minor/patch được nhóm để giảm số PR; nâng major được review riêng. Actions vẫn được ghim bằng commit SHA.
- Docker tiếp tục theo dõi cập nhật digest của dòng Node 22. Bot không đề xuất tự nâng major Node; container smoke kiểm tra Node thực chạy phải cùng major với `.nvmrc`. Nâng runtime cần review đồng thời `engines`, `.nvmrc`, Dockerfile, CI và kiểm thử tương thích.
- Một PR đỏ không chứng minh dependency được nâng bị lỗi. Đọc job lỗi và xem PR đã chứa các bản sửa ở `main` chưa. Ví dụ PR Node 26 từng đỏ ở bài undo chọn snapshot theo thời điểm; lỗi test đó đã được sửa trong PR #22, còn đề xuất Node 26 vẫn ngoài phạm vi runtime được hỗ trợ.

SHA của annotated tag và SHA commit mà tag trỏ đến có thể khác nhau. Khi bot chỉ thay SHA như vậy, phải xác minh object tag của upstream: hai chuỗi khác nhau chưa đủ để kết luận có mã mới. Các PR Actions #19/#21 là trường hợp này; cập nhật dùng trực tiếp commit được tag trỏ tới.

Khi xử lý bot PR: đọc diff và upstream, kiểm tra phạm vi phiên bản, chạy CI rồi mới merge. Có thể gom các cập nhật liên quan vào một PR kiểm thử chung và đóng PR cũ với lý do rõ ràng. Giữ nguyên cảnh báo bảo mật, kiểm tra image và lockfile; không tắt bot chỉ để hết thông báo.

## “Tag” là gì?

| Khái niệm | Ví dụ | Dùng để làm gì? |
| --- | --- | --- |
| Commit/build SHA | `fce74fc…` | Xác định source của một lần build; giá trị đầy đủ có trong `/release.json` |
| Git tag | `v0.1.0` | Đặt tên cho commit mà nhóm chốt làm mốc phiên bản |
| GitHub Release | Release gắn với Git tag | Ghi chú phát hành và tệp phân phối; draft chưa phải bản công bố |
| Docker image tag | `ghcr.io/anhnbt05/crdt-collaborative-editor:sha-<full-sha>` | Tên tra cứu image trên registry; tên này có thể trỏ digest khác khi chạy lại build |
| Image digest | `ghcr.io/anhnbt05/crdt-collaborative-editor@sha256:…` | Định danh chính xác nội dung image; CD dùng giá trị này để deploy |
| Docker base tag | `node:22-bookworm-slim` | Chọn dòng Node/OS cho runtime; repo ghim thêm digest |
| Snapshot tài liệu | ID trong Lịch sử phiên bản | Một bản nội dung tài liệu; không phải phiên bản ứng dụng |

[v0.1.0](https://github.com/anhnbt05/crdt-collaborative-editor/releases/tag/v0.1.0) là mốc phát hành OSS/demo đầu tiên. Trang release và các asset ghi nhận commit, CI, image digest và báo cáo kiểm chứng. Số phiên bản trong ứng dụng lấy từ package metadata; `/release.json` cho biết build đang chạy, có thể mới hơn mốc release vì demo tiếp tục theo main.

Để phát hành bản tiếp theo, chốt scope và known limitations, cập nhật version/changelog/release notes, merge rồi chờ đủ CI/CD. Giữ nguyên commit cuối, chạy benchmark từ checkout sạch trên môi trường local cách ly, xác minh image digest/provenance khớp source và chuẩn bị asset cùng checksum trong draft. Tạo annotated Git tag tại đúng commit đó, kiểm tra lại tag/asset rồi publish. Không dời tag của bản đã phát hành sang commit khác; dùng phiên bản mới cho thay đổi tiếp theo. Git tag không tự tạo Docker tag cùng tên: image digest trong release manifest là định danh container chính thức.
