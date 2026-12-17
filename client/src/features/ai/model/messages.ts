/** Vietnamese UI copy. Internal prompts and contributor documentation remain English. */
export const assistantMessages = {
  title: 'Trợ lý soạn thảo',
  open: 'Mở trợ lý',
  hide: 'Thu gọn trợ lý',
  close: 'Đóng trợ lý',
  clear: 'Xóa hội thoại',
  conversation: 'Hội thoại',
  loading: 'Đang tải hội thoại…',
  empty: 'Bạn muốn viết gì?',
  user: 'Bạn',
  assistant: 'Trợ lý',
  stopped: 'Đã dừng trả lời.',
  interrupted: 'Trả lời bị gián đoạn.',
  retry: 'Kết nối lại',
  notConfigured: 'Dịch vụ AI chưa được cấu hình.',
  inputLabel: 'Nhắn tin cho trợ lý',
  placeholder: 'Nhập câu hỏi hoặc nội dung…',
  temporaryHistory: 'Lịch sử tạm thời',
  notConnected: 'chưa kết nối',
  retention: (hours: number) => `lưu ${hours} giờ`,
  stop: 'Dừng',
  stopLabel: 'Dừng trả lời',
  send: 'Gửi',
} as const;

const errorMessages: Record<string, string> = {
  authentication_required: 'Vui lòng đăng nhập.',
  local_session_expired: 'Phiên đã hết hạn. Hãy mở lại trợ lý.',
  conversation_not_found: 'Hội thoại đã hết hạn hoặc bị xóa.',
  conversation_busy: 'Trợ lý đang trả lời. Vui lòng chờ.',
  gemini_not_configured: 'Dịch vụ AI chưa được cấu hình.',
  gemini_rate_limited: 'Gemini đang giới hạn truy cập (429). Vui lòng thử lại sau.',
  gemini_quota_unavailable: 'Model này có hạn mức bằng 0. Hãy kiểm tra model và project.',
  gemini_model_not_found: 'Không tìm thấy model. Hãy kiểm tra cấu hình.',
  gemini_invalid_api_key: 'API key không hợp lệ.',
  gemini_access_denied: 'Project chưa được phép dùng model này.',
  gemini_invalid_request: 'Cấu hình gửi đến Gemini chưa hợp lệ.',
  gemini_response_incomplete_or_blocked: 'Chưa nhận đủ câu trả lời. Hãy thử yêu cầu ngắn hơn.',
  history_store_unavailable: 'Chưa tải được lịch sử. Vui lòng thử lại.',
  agent_rate_limited: 'Bạn gửi quá nhanh. Vui lòng chờ một chút.',
  document_tools_require_backend_auth: 'Vui lòng đăng nhập để truy cập tài liệu.',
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
