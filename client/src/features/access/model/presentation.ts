import { AccessError } from '../../../shared/access/session';
import type { SharedRole } from '../../../../../shared/access';

const errorMessages: Record<string, string> = {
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
export const labels = { viewer: 'Người xem', commenter: 'Người nhận xét', editor: 'Người chỉnh sửa', owner: 'Chủ sở hữu' };
export const docPath = (doc: string, resource: string) => `documents/${resource}?doc=${encodeURIComponent(doc)}`;
