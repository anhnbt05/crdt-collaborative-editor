import { httpClient } from '../../../shared/http/httpClient';
import { contractParameters } from '../../../../../shared/compatibility';
import { isDocumentImageSource } from '../../../../../shared/images';

export async function uploadDocumentImage(docId: string, generation: number | undefined, file: File, signal: AbortSignal): Promise<string> {
  if (generation === undefined || !navigator.onLine) throw new Error('Cần kết nối máy chủ để dán ảnh. Hãy kết nối rồi thử lại.');
  const parameters = new URLSearchParams({ doc: docId, ...contractParameters(__COLLABORATION_CONTRACT__), restoreGeneration: String(generation) });
  let response: Response;
  try {
    response = await httpClient('/api/images?' + parameters, { method: 'POST', headers: { 'Content-Type': file.type }, body: file, signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error('Không tải được ảnh lên máy chủ. Hãy kiểm tra kết nối và dán lại.');
  }
  const result = await response.json().catch(() => ({})) as { src?: unknown; error?: string };
  if (!response.ok) {
    if (result.error === 'document-image-limit') throw new Error('Tài liệu đã đạt giới hạn 100 ảnh hoặc 50 MiB ảnh.');
    if (response.status === 413) throw new Error('Mỗi ảnh tối đa 5 MiB.');
    if (response.status === 415) throw new Error('Ảnh không hợp lệ. Chỉ hỗ trợ PNG, JPEG, GIF hoặc WebP.');
    if (response.status === 409) throw new Error('Phiên tài liệu đã thay đổi. Hãy kết nối lại rồi dán ảnh.');
    throw new Error('Chưa lưu được ảnh. Hãy thử lại.');
  }
  if (!isDocumentImageSource(result.src)) throw new Error('Máy chủ trả về đường dẫn ảnh không hợp lệ.');
  return result.src;
}
