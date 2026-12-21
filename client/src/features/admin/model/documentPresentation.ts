import type { AdminDocument } from '../../../../../shared/documentAdmin';

export function adminDocumentTitle(document: AdminDocument): string {
  return document.deletedAt !== null
    ? 'Tài liệu đã xóa'
    : document.title || document.docId || 'Tài liệu cũ chưa rõ ID';
}
