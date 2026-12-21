import { AccessError } from '../../../shared/access/session';
import type { SharedRole } from '../../../../../shared/access';

const errorMessages: Record<string, string> = {
  INVALID_USERNAME_OR_PASSWORD: 'Tên đăng nhập hoặc mật khẩu không chính xác.',
  INVALID_USERNAME: 'Tên đăng nhập chỉ gồm chữ, số, dấu gạch dưới và dấu chấm.',
  USERNAME_TOO_SHORT: 'Tên đăng nhập cần ít nhất 3 ký tự.',
  USERNAME_TOO_LONG: 'Tên đăng nhập tối đa 30 ký tự.',
  'username-managed': 'Tên đăng nhập quản trị được tạo bởi người vận hành hệ thống.',
  'username-recovery-required':
    'Tài khoản này không dùng email khôi phục. Hãy liên hệ người vận hành để đặt lại mật khẩu.',
  'origin-not-allowed':
    'Địa chỉ trang hiện tại không khớp cấu hình đăng nhập. Khi chạy local, hãy mở http://127.0.0.1:5173 rồi thử lại.',
  INVALID_ORIGIN:
    'Địa chỉ trang hiện tại không được phép đăng nhập. Hãy mở lại ứng dụng từ địa chỉ chính thức.',
  INVALID_CALLBACK_URL:
    'Địa chỉ quay lại sau đăng nhập chưa được cấu hình. Hãy mở lại trang đăng nhập từ địa chỉ chính thức.',
  PROVIDER_NOT_FOUND:
    'Đăng nhập Google chưa được cấu hình trên máy chủ này. Bạn vẫn có thể đăng nhập bằng email.',
  'google-unavailable': 'Chưa thể mở đăng nhập Google. Hãy thử lại hoặc đăng nhập bằng email.',
  state_mismatch:
    'Phiên đăng nhập Google đã hết hạn hoặc cookie bị chặn. Hãy thử lại trên cùng một tab.',
  state_not_found:
    'Phiên đăng nhập Google đã hết hạn. Hãy nhấn tiếp tục với Google để bắt đầu lại.',
  invalid_code: 'Không hoàn tất được xác nhận từ Google. Hãy bắt đầu đăng nhập lại.',
  invalid_client:
    'Cấu hình Google trên máy chủ chưa hợp lệ. Bạn có thể đăng nhập bằng email trong lúc chờ cập nhật.',
  unable_to_get_user_info:
    'Chưa nhận được thông tin tài khoản từ Google. Hãy thử lại hoặc dùng email.',
  oauth_provider_not_found: 'Đăng nhập Google chưa được cấu hình trên máy chủ này.',
  invalid_callback_request: 'Lần đăng nhập Google này không còn hợp lệ. Hãy bắt đầu lại.',
  no_code: 'Google chưa hoàn tất xác nhận tài khoản. Hãy nhấn tiếp tục với Google để thử lại.',
  email_not_found:
    'Google chưa cung cấp địa chỉ email. Hãy cho phép chia sẻ email hoặc dùng email và mật khẩu.',
  issuer_mismatch: 'Không xác nhận được lần đăng nhập Google này. Hãy bắt đầu lại.',
  nonce_binding_missing: 'Phiên đăng nhập Google đã thay đổi. Hãy bắt đầu lại trên cùng một tab.',
  failed_to_get_user_info: 'Chưa nhận được thông tin tài khoản từ Google. Hãy thử lại.',
  unable_to_create_user: 'Chưa thể hoàn tất tài khoản Google. Hãy thử lại sau hoặc dùng email.',
  signup_disabled: 'Máy chủ hiện chưa cho phép tạo tài khoản mới bằng Google.',
  'cross-site-request':
    'Trình duyệt đã chặn yêu cầu từ trang khác. Hãy mở trực tiếp trang đăng nhập rồi thử lại.',
  'invalid-pagination': 'Danh sách đã thay đổi hoặc liên kết phân trang không hợp lệ. Hãy tải lại.',
  EMAIL_NOT_VERIFIED: 'Bạn cần xác nhận email trước khi đăng nhập.',
  INVALID_EMAIL_OR_PASSWORD: 'Email hoặc mật khẩu không chính xác.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
    'Email này đã được đăng ký. Hãy đăng nhập hoặc đặt lại mật khẩu.',
  PASSWORD_TOO_SHORT: 'Mật khẩu cần ít nhất 8 ký tự.',
  PASSWORD_TOO_LONG: 'Mật khẩu tối đa 256 ký tự.',
  INVALID_TOKEN: 'Liên kết không hợp lệ hoặc đã hết hạn. Hãy yêu cầu một email mới.',
  TOKEN_EXPIRED: 'Liên kết đã hết hạn. Hãy yêu cầu một email mới.',
  account_not_linked:
    'Email này đã có tài khoản. Hãy xác nhận email đã đăng ký trước khi tiếp tục với Google.',
  unable_to_link_account:
    'Email này đã có tài khoản. Hãy đăng nhập bằng email và mật khẩu hoặc đặt lại mật khẩu.',
  email_not_verified: 'Bạn cần xác nhận email trước khi đăng nhập.',
  access_denied: 'Bạn đã hủy đăng nhập Google. Bạn có thể thử lại hoặc dùng email.',
  TOO_MANY_REQUESTS: 'Bạn thao tác quá nhanh. Vui lòng đợi một chút rồi thử lại.',
  'verification-expired':
    'Liên kết xác nhận không hợp lệ hoặc đã hết hạn. Hãy yêu cầu gửi lại email xác nhận.',
  'email-not-configured': 'Dịch vụ gửi email chưa sẵn sàng. Vui lòng thử lại sau.',
  'workspace-changed': 'Cài đặt đã được thay đổi ở nơi khác. Hãy tải lại trước khi lưu.',
  'invalid-workspace': 'Cài đặt workspace không hợp lệ.',
  'invalid-background': 'Hãy chọn ảnh PNG, JPEG, WebP hoặc GIF tối đa 5 MiB.',
  'document-renamed-refresh-pending':
    'Tên tài liệu đã đổi nhưng danh sách chưa cập nhật. Hãy tải lại sau.',
  'invalid-email': 'Địa chỉ email không hợp lệ.',
  'email-in-use': 'Email này đã được đăng ký.',
  'invalid-name': 'Tên hiển thị không hợp lệ.',
  'invalid-password': 'Mật khẩu không được để trống và tối đa 256 ký tự.',
  'invalid-credentials': 'Email hoặc mật khẩu không chính xác.',
  'password-changed': 'Mật khẩu đã thay đổi. Hãy thử lại.',
  'access-denied': 'Bạn không có quyền thực hiện thao tác này.',
  'login-required': 'Vui lòng đăng nhập để tiếp tục.',
  'authentication-rate-exceeded': 'Có quá nhiều lần thử. Hãy thử lại sau một phút.',
  'invalid-collaborator': 'Không thể cấp quyền cho chủ sở hữu.',
  'invalid-role': 'Quyền truy cập không hợp lệ.',
  'invalid-comment': 'Nhận xét cần có từ 1 đến 4000 ký tự.',
};
export function errorMessage(error: unknown): string {
  return error instanceof AccessError
    ? (errorMessages[error.message] ?? 'Không thể thực hiện thao tác.')
    : 'Không kết nối được máy chủ. Hãy thử lại.';
}
export const roles: SharedRole[] = ['viewer', 'commenter', 'editor'];
export const labels = {
  viewer: 'Người xem',
  commenter: 'Người nhận xét',
  editor: 'Người chỉnh sửa',
  owner: 'Chủ sở hữu',
};
export const docPath = (doc: string, resource: string) =>
  `documents/${resource}?doc=${encodeURIComponent(doc)}`;
