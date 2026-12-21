import type { SharedRole } from '../../../../shared/access';
import type { MailMessage } from '../../application/ports/mail';
import { actionEmail } from './templates';

const invitationRoleLabels: Record<SharedRole, string> = {
  viewer: 'Người xem',
  commenter: 'Người nhận xét',
  editor: 'Người chỉnh sửa',
};

export function verificationEmail(recipient: string, url: string): MailMessage {
  return {
    to: recipient,
    subject: 'Xác nhận email của bạn trên SyncWrite',
    ...actionEmail(
      'Xác nhận email của bạn',
      'Xác nhận địa chỉ email để hoàn tất đăng ký và bắt đầu sử dụng workspace của bạn.',
      'Xác nhận email',
      url,
      {
        details: [
          { label: 'Email', value: recipient },
          { label: 'Hiệu lực', value: '1 giờ' },
        ],
        note: 'Nhấn “Xác nhận email” để hoàn tất. Nếu bạn không tạo tài khoản SyncWrite, hãy bỏ qua email này.',
      },
    ),
  };
}

export function invitationEmail({
  recipient,
  inviterName,
  documentTitle,
  role,
  url,
}: {
  recipient: string;
  inviterName: string;
  documentTitle: string;
  role: SharedRole;
  url: string;
}): MailMessage {
  return {
    to: recipient,
    subject: `${inviterName} mời bạn cộng tác trên SyncWrite`,
    ...actionEmail(
      'Bạn nhận được lời mời cộng tác',
      `${inviterName} mời bạn cùng làm việc trên một tài liệu.`,
      'Mở lời mời',
      url,
      {
        details: [
          { label: 'Tài liệu', value: documentTitle },
          { label: 'Quyền', value: invitationRoleLabels[role] },
          { label: 'Gửi đến', value: recipient },
        ],
        note: 'Lời mời có hiệu lực trong 7 ngày. Hãy đăng nhập bằng đúng email nhận lời mời và xác minh email để tiếp tục.',
      },
    ),
  };
}
