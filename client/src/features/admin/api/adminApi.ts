import type { AdminDocument, AdminDocumentList, DeleteDocumentResult } from '../../../../../shared/documentAdmin';

export interface AdminFilters { q: string; status: 'active' | 'deleted' | 'all'; page: number }

export class AdminApiError extends Error {
  constructor(readonly status: number, reason?: string) {
    super(reason === 'admin-disabled' ? 'Trang quản trị chưa được bật trên máy chủ.'
      : status === 401 ? 'Khóa quản trị không đúng hoặc đã được thay đổi.'
      : reason === 'delete-confirmation-required' ? 'Mã xác nhận không khớp. Hãy tải lại danh sách và thử lại.'
      : reason === 'admin-storage-not-supported' ? 'Máy chủ chưa hỗ trợ xóa với nơi lưu dữ liệu hiện tại.'
      : 'Không thực hiện được yêu cầu. Hãy kiểm tra kết nối và thử lại.');
  }
}

async function request<T>(key: string, path: string, signal: AbortSignal, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, signal, cache: 'no-store',
      headers: { Authorization: `Bearer ${key}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) } });
  } catch (error) { if (signal.aborted) throw error; throw new AdminApiError(0); }
  const result = await response.json().catch(() => { throw new AdminApiError(response.ok ? 502 : response.status); }) as T & { error?: string };
  if (!response.ok) throw new AdminApiError(response.status, result.error);
  return result;
}

export function listAdminDocuments(key: string, filters: AdminFilters, signal: AbortSignal) {
  const parameters = new URLSearchParams({ q: filters.q, status: filters.status, page: String(filters.page), pageSize: '25' });
  return request<AdminDocumentList>(key, '/api/admin/documents?' + parameters, signal);
}

export function deleteAdminDocument(key: string, document: AdminDocument, confirmation: string, signal: AbortSignal) {
  return request<DeleteDocumentResult>(key, '/api/admin/documents/' + document.storageKey, signal,
    { method: 'DELETE', body: JSON.stringify({ confirmation }) });
}
