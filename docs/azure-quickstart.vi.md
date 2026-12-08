# Bắt đầu triển khai SyncWrite trên Azure

SyncWrite đã được triển khai tại **East Asia**, với dự toán nền khoảng **15,91 USD/tháng** và cảnh báo ngân sách **20 USD/tháng** đã được bạn duyệt. IP tĩnh: **52.229.154.6**. [Demo dữ liệu mẫu](https://crdt.ngocanh2005it.site/) đã có domain riêng; hostname Azure vẫn được giữ cho bản nháp cũ. Xem [biên bản kiểm tra Azure](reports/2026-12-08-azure.md) và [CI/CD với GHCR](ci-cd.md). Các bước dưới đây là hướng dẫn tái triển khai; không chạy lại bước tạo tài nguyên chỉ để xem demo.

## 1. Tìm subscription và đặt ngân sách

1. Mở [Azure Portal](https://portal.azure.com), đăng nhập tài khoản của bạn.
2. Tìm **Subscriptions** bằng ô tìm kiếm. Nếu có nhiều subscription, chọn gói muốn dùng cho đồ án.
3. Ghi lại **Subscription name**, **Subscription ID**, loại gói (Students/Free/Pay-as-you-go) và trạng thái. Subscription ID là mã định danh, không phải API key; không gửi mật khẩu hoặc access token.
4. Nếu chưa có subscription, kiểm tra [Azure for Students](https://azure.microsoft.com/free/students/) nếu bạn có email sinh viên, hoặc các gói Azure hiện hành. Điều kiện và credit phụ thuộc tài khoản; không mặc định rằng VM sẽ miễn phí.
5. Chọn ngân sách tối đa mỗi tháng bằng VND hoặc USD. Gửi tên/loại subscription và ngân sách cho người triển khai; có thể giữ Subscription ID trong cấu hình local thay vì chat công khai.

Theo yêu cầu tiết kiệm với tổng credit $100, cấu hình basic hiện dùng Ubuntu 24.04, `Standard_B2ats_v2` (2 vCPU/1 GiB RAM), OS disk 32 GiB, data disk 4 GiB và 1 Static Public IPv4. Build/test chạy trên local hoặc CI; VM chỉ chạy bản đã build. Xem [dự toán Students và kết quả kiểm tra region/quota](azure-student-budget.md). Tổng credit $100 không phải ngân sách cho phép tiêu hết hoặc hạn mức mỗi tháng.

Trong **Cost Management → Budgets**, tạo ngân sách tháng và cảnh báo cho email của bạn, ví dụ ở các mức 50/80/100%. Budget alert là thông báo, **không tự chặn chi tiêu**. Giá cần gồm VM, cả hai disk, Public IP, backup và traffic. Dừng VM chưa chắc dừng mọi chi phí; disk/IP giữ lại vẫn có thể tính phí.

## 2. Đăng nhập công cụ

Nếu dùng Windows, cài Azure CLI theo [hướng dẫn Microsoft](https://learn.microsoft.com/cli/azure/install-azure-cli-windows), mở lại PowerShell rồi chạy:

```powershell
az login
az account show --output table
```

Hoàn thành đăng nhập trong trình duyệt. Không sao chép token vào chat. Nếu không muốn cài local, có thể mở Azure Cloud Shell trong Portal và dùng PowerShell; hãy kiểm tra tùy chọn lưu trữ/chi phí trước khi bật tính năng lưu trữ của Cloud Shell.

Tạo SSH key nếu chưa có:

```powershell
ssh-keygen -t ed25519
```

Đặt passphrase và giữ file private key trên thiết bị. Chỉ file kết thúc bằng `.pub` được đưa vào kế hoạch triển khai.

## 3. Cung cấp thông tin tối thiểu

Bạn có thể gửi mẫu này, bỏ trống mục chưa biết:

```text
Subscription name / loại gói:
Đã az login: có / chưa
Ngân sách tối đa mỗi tháng:
Region mong muốn (hoặc để khảo sát):
Đường dẫn SSH public key .pub trên máy:
Hostname dự kiến / người giữ domain:
```

IP quản trị dùng để giới hạn SSH phải là **public IPv4 hiện tại của bạn + /32**, không phải địa chỉ `192.168.x.x` trong Wi-Fi. IP có thể thay đổi khi đổi mạng; chỉ cập nhật rule SSH cho IP được phê duyệt. Không mở SSH cho toàn Internet để xử lý lỗi kết nối.

Mình/người triển khai sẽ kiểm tra quota và dự toán, chạy `what-if` từ [provision.ps1](../infra/azure/provision.ps1), đưa cấu hình và giá cụ thể để bạn duyệt **trước** khi tạo tài nguyên tính phí. Lệnh mặc định của script chỉ lập kế hoạch. Quy trình kỹ thuật sau đó nằm trong [deployment.md](deployment.md).

## 4. Sau khi VM có IP

Người triển khai sẽ lấy IP thật và kiểm tra `Standard` + `Static`, rồi gửi mẫu sau cho bạn hoặc người giữ domain:

```text
SyncWrite đã có VM Azure.
Static Public IPv4: <IP_THẬT_ĐÃ_XÁC_MINH>
Nhờ bạn tạo DNS A record cho hostname đã thống nhất, trỏ về IP này.
Xong gửi lại hostname để cấu hình HTTPS và WSS.
```

Chỉ thay bản ghi DNS liên quan tới SyncWrite. Không dùng IP ví dụ, không tự thay DNS dịch vụ khác. Sau khi DNS đúng, người triển khai cấu hình certificate, Nginx và WSS, kiểm tra lưu dữ liệu qua restart, backup/restore và cộng tác hai client rồi mới công bố URL.

Với lần triển khai hiện tại, tạo **A record cho subdomain SyncWrite → `52.229.154.6`**, rồi gửi lại hostname đầy đủ. Không cần mua Azure DNS zone. Mỗi hostname là một origin khác nhau: bản nháp IndexedDB/PWA ở URL Azure không tự chuyển sang domain mới; hãy giữ URL cũ trong thời gian chuyển và xuất Markdown cho bản nháp quan trọng.

Khi không cần demo chạy liên tục, vào **Azure Portal → Virtual machines → vm-syncwrite → Stop**, đợi trạng thái **Stopped (deallocated)**. Khi đó demo sẽ ngừng truy cập; disk và Static IP giữ lại vẫn có thể tính phí. Dùng **Start** để chạy lại. Không chọn **Delete** resource group hoặc disk để tiết kiệm khi chưa có kế hoạch khôi phục. Xem chi phí tại **Cost Management → Cost analysis**, lọc resource group `rg-syncwrite`; cảnh báo 20 USD/tháng không tự dừng VM.

## 5. Việc cần repo owner hỗ trợ

Tài khoản `wangming1389` hiện có quyền **Write**, đủ chuẩn bị code/PR nhưng lệnh cập nhật About và bật private vulnerability reporting đã bị GitHub từ chối. Nhờ owner `anhnbt05`:

- Vào trang repo → bánh răng **About**, đặt description/topics theo [roadmap](oss-roadmap.md). Chỉ thêm website sau khi demo được xác minh.
- Vào **Settings → Code security** (tên mục có thể thay đổi theo giao diện), bật **Private vulnerability reporting** và kiểm tra **Security → Advisories** có nơi báo cáo riêng.
- Sau lần CI đầu tiên chạy thành công, cấu hình ruleset/branch protection yêu cầu các job CI, review trước merge và quyền tối thiểu. Không bật tự deploy khi chưa có môi trường được bảo vệ.

Không cần gửi thêm token hoặc nâng quyền toàn bộ tài khoản để triển khai phần local. Auth đầy đủ cho tài liệu riêng đang được theo dõi tại [issue #12](https://github.com/anhnbt05/crdt-collaborative-editor/issues/12); sandbox dữ liệu mẫu không đáp ứng tiêu chí nghiệm thu của issue đó.
