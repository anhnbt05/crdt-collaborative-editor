/** Vietnamese UI copy. Internal prompts and contributor documentation remain English. */
export const assistantMessages = {
  title: 'Trợ lý soạn thảo',
  webSources: 'Nguồn tra cứu web',
  sources: 'Nguồn',
  subtitle: 'Viết, chỉnh sửa và lên ý tưởng',
  emptyDescription:
    'Một bản nháp, một câu văn hay một ý tưởng. Bắt đầu từ điều bạn đang nghĩ.',
  latest: 'Tin mới nhất',
  scrollToLatest: 'Xuống tin nhắn mới nhất',
  thinking: 'Đang soạn câu trả lời…',
  inputHelp: 'Enter để gửi · Shift+Enter để xuống dòng',
  open: 'Mở trợ lý',
  hide: 'Thu gọn trợ lý',
  close: 'Đóng trợ lý',
  clear: 'Xóa hội thoại',
  contextNotice:
    'Cuộc hội thoại đã dài. Trợ lý chỉ ghi nhớ phần trao đổi gần nhất nên có thể bỏ sót thông tin trước đó.',
  contextNoticeLabel: 'Ngữ cảnh hội thoại',
  continueConversation: 'Tiếp tục hội thoại',
  continueAction: 'Tiếp tục',
  newConversationAction: 'Hội thoại mới',
  newConversation: 'Bắt đầu hội thoại mới',
  resetTitle: 'Bắt đầu hội thoại mới?',
  resetDescription:
    'Lịch sử tạm của hội thoại hiện tại sẽ bị xóa và không thể mở lại. Trợ lý sẽ không mang ngữ cảnh cũ sang hội thoại mới.',
  resetConfirm: 'Xóa và bắt đầu mới',
  resetting: 'Đang bắt đầu lại…',
  cancel: 'Hủy',
  conversation: 'Hội thoại',
  loading: 'Đang tải hội thoại…',
  loadFailed: 'Không tải được trợ lý. Hãy kiểm tra kết nối.',
  empty: 'Bạn muốn viết gì?',
  user: 'Bạn',
  assistant: 'Trợ lý',
  stopped: 'Đã dừng trả lời.',
  interrupted: 'Trả lời bị gián đoạn.',
  retry: 'Kết nối lại',
  notConfigured: 'Dịch vụ AI chưa được cấu hình.',
  inputLabel: 'Nhắn tin cho trợ lý',
  placeholder: 'Nhập câu hỏi, dán ảnh hoặc bảng…',
  attach: 'Đính kèm ảnh',
  attachment: 'Ảnh đính kèm',
  sentImage: 'Ảnh đã gửi',
  removeImage: 'Gỡ ảnh',
  imageHelp: 'PNG, JPEG hoặc WebP, tối đa 5 MiB',
  imagePrivacy: 'Chỉ gửi ảnh trong lượt này',
  describeImage: 'Hãy mô tả ảnh này.',
  readFailed: 'Không đọc được ảnh.',
  insertTable: 'Chèn bảng vào tin nhắn',
  tableHelp: 'Chèn bảng Markdown',
  tableTooLarge: 'Bảng và tin nhắn vượt quá 8.000 ký tự.',
  tableTemplate: [
    ['Cột 1', 'Cột 2'],
    ['A', 'B'],
  ],
  temporaryHistory: 'Lịch sử tạm thời',
  notConnected: 'chưa kết nối',
  retention: (hours: number) => `lưu ${hours} giờ`,
  stop: 'Dừng',
  stopLabel: 'Dừng trả lời',
  send: 'Gửi',
} as const;

const errorMessages: Record<string, string> = {
  web_search_not_configured: 'Tra cứu web chưa được cấu hình. Bạn vẫn có thể hỏi kiến thức chung.',
  web_search_quota_exhausted: 'Đã hết hạn mức tra cứu web. Chức năng chat thông thường vẫn dùng được.',
  web_search_rate_limited: 'Dịch vụ tra cứu web đang giới hạn lưu lượng. Vui lòng thử lại sau.',
  web_search_unavailable: 'Chưa tra cứu được nguồn web. Vui lòng thử lại sau.',
  invalid_image: 'Ảnh không hợp lệ. Hãy chọn ảnh PNG, JPEG hoặc WebP.',
  body_too_large: 'Ảnh quá lớn. Hãy chọn ảnh tối đa 5 MiB.',
  authentication_required: 'Vui lòng đăng nhập.',
  document_changed:
    'Tài liệu đã thay đổi. Hãy yêu cầu trợ lý đọc lại và đề xuất mới.',
  document_access_denied: 'Bạn không có quyền thực hiện thao tác này.',
  document_not_found: 'Tài liệu không còn khả dụng.',
  document_too_large:
    'Tài liệu quá dài để xử lý trong một lượt. Hãy dùng một đoạn ngắn hơn.',
  action_missing_or_expired: 'Đề xuất đã hết hạn. Hãy yêu cầu đề xuất mới.',
  action_approval_required: 'Thao tác này cần được bạn duyệt trước.',
  replacement_crosses_blocks:
    'Hãy đề xuất sửa từng đoạn văn để giữ nguyên định dạng tài liệu.',
  local_session_expired: 'Phiên đã hết hạn. Hãy mở lại trợ lý.',
  conversation_not_found: 'Hội thoại đã hết hạn hoặc bị xóa.',
  conversation_busy: 'Trợ lý đang trả lời. Vui lòng chờ.',
  gemini_not_configured: 'Dịch vụ AI chưa được cấu hình.',
  gemini_rate_limited:
    'Google đang tạm giới hạn lưu lượng AI (429). Yêu cầu chưa hoàn tất; vui lòng thử lại sau.',
  gemini_quota_unavailable:
    'Model này có hạn mức bằng 0. Hãy kiểm tra model và project.',
  gemini_model_not_found: 'Không tìm thấy model. Hãy kiểm tra cấu hình.',
  gemini_invalid_api_key: 'API key không hợp lệ.',
  gemini_access_denied: 'Project chưa được phép dùng model này.',
  gemini_invalid_request: 'Cấu hình gửi đến Gemini chưa hợp lệ.',
  gemini_response_incomplete_or_blocked:
    'Chưa nhận đủ câu trả lời. Hãy thử yêu cầu ngắn hơn.',
  history_store_unavailable: 'Chưa tải được lịch sử. Vui lòng thử lại.',
  agent_rate_limited: 'Trợ lý đang bận xử lý các yêu cầu khác. Vui lòng chờ một chút.',
  agent_busy: 'Hàng chờ của trợ lý đang đầy. Vui lòng thử lại sau ít giây.',
  document_tools_require_backend_auth:
    'Vui lòng đăng nhập để truy cập tài liệu.',
  backend_auth_contract_not_implemented: 'Backend chưa hỗ trợ đăng nhập.',
  turn_timeout: 'Hết thời gian chờ. Vui lòng thử lại.',
  service_unavailable: 'Chưa kết nối được dịch vụ AI.',
  gemini_unavailable: 'Chưa kết nối được Gemini.',
  gemini_failed: 'Gemini chưa thể trả lời. Vui lòng thử lại.',
  gemini_overloaded: 'Gemini đang bận. Vui lòng thử lại sau.',
  stream_incomplete: 'Kết nối bị ngắt khi đang trả lời.',
};

export function aiErrorMessage(code: string): string {
  return errorMessages[code] || 'Chưa thể trả lời. Vui lòng thử lại.';
}

export function aiReplyText(text: string, hasActions = false): string {
  if (text === '[confirmation_required]' || (!text && hasActions)) {
    return hasActions
      ? 'Mình đã chuẩn bị đề xuất bên dưới. Bạn kiểm tra và duyệt trước khi áp dụng nhé.'
      : 'Lượt này đã tạo đề xuất thay đổi. Nếu chưa duyệt, hãy yêu cầu đề xuất mới để kiểm tra lại.';
  }
  const messages: Record<string, string> = {
    '[tool_results_ready]':
      'Đã đọc thông tin. Bạn có thể hỏi tiếp để mình giải thích hoặc đề xuất thay đổi.',
    '[model_call_limit]':
      'Mình chưa hoàn tất yêu cầu trong lượt này. Đây không phải giới hạn số tin nhắn; chưa có thay đổi nào được áp dụng trong lượt này.',
    '[tool_call_limit]':
      'Mình đã dừng vì lượt này cần thêm thao tác đọc hoặc chuẩn bị thay đổi. Chưa có thay đổi nào được áp dụng trong lượt này.',
    '[tool_loop_detected]':
      'Mình đã dừng một chuỗi thao tác bị lặp. Chưa có thay đổi nào được áp dụng trong lượt này. Bạn có thể thử lại yêu cầu.',
  };
  return messages[text] ?? text;
}
