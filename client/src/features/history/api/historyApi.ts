import type { HistoryComparison } from '../../../../../shared/historyComparison';
import { MAX_HISTORY_NAME_LENGTH, MAX_PINNED_SNAPSHOTS, type HistoryMetadataUpdate } from '../../../../../shared/historyMetadata';
import { resolveEditorFontId } from '../../../shared/document/fonts';
import type { HistoryEntry } from '../model/historyModel';

export class HistoryApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason?: string,
    readonly applied = false,
  ) {
    super(message);
  }
}

export const MISSING_SNAPSHOT_MESSAGE = 'Phiên bản này đã hết hạn hoặc không còn tồn tại.';
const restoreErrors: Record<string, string> = {
  'stale-preview': 'Tài liệu chung có thay đổi mới. Hãy xem lại trước khi xác nhận khôi phục lần nữa.',
  'snapshot-not-found': MISSING_SNAPSHOT_MESSAGE,
  'document-deleted': 'Tài liệu này đã bị xóa nên không thể khôi phục phiên bản.',
  'incompatible-contract': 'Phiên bản này không tương thích với định dạng tài liệu hiện tại.',
  'restore-save-failed': 'Máy chủ chưa lưu được bản khôi phục. Hãy kiểm tra nội dung hiện tại trước khi thử lại.',
};

const metadataErrors: Record<string, string> = {
  'invalid-metadata': `Tên phải là một dòng, tối đa ${MAX_HISTORY_NAME_LENGTH} ký tự Unicode. Hãy kiểm tra và thử lại.`,
  'metadata-conflict':
    'Thông tin phiên bản đã được người khác thay đổi. Hãy tải lại metadata và xem lại trước khi lưu.',
  'metadata-version-exhausted': 'Không thể cập nhật phiên bản này. Hãy tải lại lịch sử.',
  'pin-limit-reached': `Đã đủ ${MAX_PINNED_SNAPSHOTS} bản ghim trong tài liệu. Hãy bỏ ghim một bản khác trước.`,
  'snapshot-not-found': MISSING_SNAPSHOT_MESSAGE,
};

function historyUrl(route: string, docName: string, query: Record<string, string> = {}) {
  return `/api/history${route}?${new URLSearchParams({ doc: docName, ...query })}`;
}

export async function listHistory(
  docName: string,
  signal: AbortSignal,
  failureMessage = 'Không tải được lịch sử phiên bản',
): Promise<HistoryEntry[]> {
  const response = await fetch(historyUrl('', docName), { signal });
  if (!response.ok) throw new Error(failureMessage);
  return response.json();
}

export async function previewHistory(docName: string, id: string, signal: AbortSignal) {
  const response = await fetch(historyUrl('/preview', docName, { id }), { signal });
  if (!response.ok) throw new Error('Không tải được bản xem trước');
  const result = (await response.json()) as { found: boolean; html?: string; fontId?: string; precondition?: string };
  if (!result.found || !result.precondition) throw new Error('Phiên bản này không còn tồn tại');
  return { id, html: result.html ?? '', fontId: resolveEditorFontId(result.fontId), precondition: result.precondition };
}

export async function restoreHistory(docName: string, id: string, userId: string, precondition: string): Promise<void> {
  const response = await fetch('/api/history/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docName, id, userId, contract: __COLLABORATION_CONTRACT__, precondition }),
  });
  const result = (await response.json()) as { applied?: boolean; error?: string };
  if (!response.ok || !result.applied) {
    throw new HistoryApiError(
      result.applied
        ? 'Nội dung đã được khôi phục, nhưng chưa ghi được dấu lịch sử. Hãy kiểm tra bản trên máy chủ trước khi thử lại.'
        : restoreErrors[result.error ?? ''] ?? 'Không thể khôi phục phiên bản đã chọn. Hãy tải lại lịch sử và thử lại.',
      response.status,
      result.error,
      result.applied === true,
    );
  }
}

export async function compareHistory(
  docName: string,
  from: string,
  to: string,
  signal: AbortSignal,
): Promise<HistoryComparison> {
  const response = await fetch(historyUrl('/compare', docName, { from, to }), { signal });
  if (!response.ok) {
    if (response.status === 404)
      throw new Error('Phiên bản đã hết hạn hoặc không còn tồn tại. Hãy chọn lại nguồn hoặc thử lại.');
    if (response.status === 413)
      throw new Error('Tài liệu quá lớn để so sánh theo khối. Hãy xem trước từng phiên bản.');
    if (response.status === 409 || response.status === 422)
      throw new Error('Phiên bản này có cấu trúc chưa được hỗ trợ để so sánh.');
    throw new Error('Không tải được so sánh từ máy chủ. Hãy kiểm tra kết nối và thử lại.');
  }
  return response.json();
}

export async function historyRevision(docName: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(historyUrl('/revision', docName), { signal });
  if (!response.ok) throw new Error('revision-unavailable');
  const data = (await response.json()) as { revision?: unknown };
  if (typeof data.revision !== 'string') throw new Error('revision-unavailable');
  return data.revision;
}

export interface HistoryMetadataPatch {
  name?: string;
  pinned?: boolean;
  confirmRemoval?: boolean;
}

export async function updateHistoryMetadata(
  docName: string,
  id: string,
  metadataVersion: number,
  patch: HistoryMetadataPatch,
  signal: AbortSignal,
): Promise<HistoryMetadataUpdate> {
  const response = await fetch('/api/history/metadata', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ docName, id, metadataVersion, ...patch }),
  });
  const data = (await response.json()) as Partial<HistoryMetadataUpdate> & { applied?: boolean; error?: string };
  if (!response.ok || !data.applied || data.entry === undefined) {
    throw new HistoryApiError(
      metadataErrors[data.error ?? ''] ??
        'Không lưu được thông tin phiên bản. Hãy kiểm tra kết nối và thử lại; nếu chưa rõ kết quả, hãy tải lại metadata.',
      response.status,
      data.error,
    );
  }
  return { entry: data.entry, cleanupFailed: data.cleanupFailed };
}
