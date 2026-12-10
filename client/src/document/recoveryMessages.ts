import type { CollaborationProblem } from '../hooks/useCollaboration';

const DEFAULT_MESSAGE = 'Bản nháp cũ chưa được nhập vào tài liệu chung. Bạn có thể tải bản sao lưu đầy đủ để phục hồi sau.';
const messages: Partial<Record<CollaborationProblem, { title: string; body: string }>> = {
  deleted: {
    title: 'Tài liệu đã bị xóa',
    body: 'Quản trị viên đã xóa tài liệu này khỏi máy chủ. Chỉnh sửa và đồng bộ đã dừng. Bản nháp trên thiết bị vẫn được giữ riêng; bạn có thể tải bản sao lưu bên dưới.',
  },
  restore: {
    title: 'Tài liệu đã được khôi phục',
    body: 'Bản nháp này thuộc mốc trước khi tài liệu được khôi phục. Đồng bộ đã dừng để giữ nội dung của bạn. Hãy tải sao lưu hoặc mở bản hiện tại trên máy chủ; bản nháp cũ vẫn được giữ riêng.',
  },
  server: {
    title: 'Cần cập nhật để tiếp tục',
    body: 'Bản ứng dụng này không còn phù hợp với tài liệu. Chỉnh sửa và đồng bộ đã dừng. Hãy cập nhật ứng dụng; bản nháp của bạn được giữ riêng.',
  },
};

export function recoveryMessage(problem: CollaborationProblem | null, blocked: boolean) {
  const message = problem ? messages[problem] : undefined;
  return { title: blocked ? message?.title || 'Bản nháp cần được giữ riêng' : 'Bản nháp cũ vẫn được giữ',
    body: message?.body || DEFAULT_MESSAGE };
}
