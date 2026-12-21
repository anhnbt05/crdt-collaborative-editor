import type { Options } from 'ky';
import { httpClient } from '../../../shared/http/httpClient';
import type {
  AdminDocument,
  AdminDocumentList,
  AdminUser,
  AdminUserList,
  DeleteDocumentResult,
  DeleteUserResult,
  RevokeUserSessionsResult,
  UpdateAdminUserResult,
} from '../../../../../shared/documentAdmin';

export interface AdminFilters {
  q: string;
  status: 'active' | 'deleted' | 'all';
  page: number;
}
export interface AdminUserFilters {
  q: string;
  page: number;
}

export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    reason?: string,
  ) {
    super(
      reason === 'admin-disabled'
        ? 'Trang quản trị chưa được bật trên máy chủ.'
        : status === 401
          ? 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.'
          : status === 403
            ? 'Tài khoản của bạn không có quyền quản trị.'
            : reason === 'admin-self-delete'
              ? 'Bạn không thể xóa tài khoản quản trị đang sử dụng.'
              : reason === 'delete-confirmation-required'
                ? 'Mã xác nhận không khớp. Hãy tải lại danh sách và thử lại.'
                : reason === 'admin-storage-not-supported'
                  ? 'Máy chủ chưa hỗ trợ xóa với nơi lưu dữ liệu hiện tại.'
                  : reason === 'user-not-found'
                    ? 'Không tìm thấy người dùng này.'
                    : reason === 'user-has-active-documents'
                      ? 'Người dùng vẫn đang sở hữu tài liệu đang hoạt động. Hãy xóa các tài liệu đó trước.'
                      : reason === 'invalid-name'
                        ? 'Tên hiển thị không hợp lệ (1–80 ký tự).'
                        : reason === 'invalid-password'
                          ? 'Mật khẩu mới không hợp lệ (1–256 ký tự).'
                          : 'Không thực hiện được yêu cầu. Hãy kiểm tra kết nối và thử lại.',
    );
  }
}

async function request<T>(path: string, signal: AbortSignal, init?: Options): Promise<T> {
  let response: Response;
  try {
    response = await httpClient(path, { ...init, signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new AdminApiError(0);
  }
  const result = (await response.json().catch(() => {
    throw new AdminApiError(response.ok ? 502 : response.status);
  })) as T & { error?: string };
  if (!response.ok) throw new AdminApiError(response.status, result.error);
  return result;
}

export function listAdminDocuments(filters: AdminFilters, signal: AbortSignal) {
  const parameters = new URLSearchParams({
    q: filters.q,
    status: filters.status,
    page: String(filters.page),
    pageSize: '25',
  });
  return request<AdminDocumentList>('/api/admin/documents?' + parameters, signal);
}

export function deleteAdminDocument(
  document: AdminDocument,
  confirmation: string,
  signal: AbortSignal,
) {
  return request<DeleteDocumentResult>('/api/admin/documents/' + document.storageKey, signal, {
    method: 'DELETE',
    json: { confirmation },
  });
}

export function listAdminUsers(filters: AdminUserFilters, signal: AbortSignal) {
  const parameters = new URLSearchParams({
    q: filters.q,
    page: String(filters.page),
    pageSize: '25',
  });
  return request<AdminUserList>('/api/admin/users?' + parameters, signal);
}

export function updateAdminUser(
  user: AdminUser,
  body: { name?: string; newPassword?: string },
  signal: AbortSignal,
) {
  return request<UpdateAdminUserResult>('/api/admin/users/' + user.id, signal, {
    method: 'PATCH',
    json: body,
  });
}

export function revokeAdminUserSessions(user: AdminUser, signal: AbortSignal) {
  return request<RevokeUserSessionsResult>(
    '/api/admin/users/' + user.id + '/revoke-sessions',
    signal,
    { method: 'POST' },
  );
}

export function deleteAdminUser(user: AdminUser, confirmation: string, signal: AbortSignal) {
  return request<DeleteUserResult>('/api/admin/users/' + user.id, signal, {
    method: 'DELETE',
    json: { confirmation },
  });
}
