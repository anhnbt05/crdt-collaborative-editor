import { expect, it } from 'vitest';
import { actionEmail } from '../../server/src/infrastructure/mail/templates';

it('renders invitation details as escaped HTML with a readable plain-text message', () => {
  const mail = actionEmail(
    'Lời mời <script>',
    'An & Bình mời bạn cộng tác.',
    'Mở lời mời',
    'https://syncwrite.invalid/?doc=one&from=email',
    {
      details: [
        { label: 'Tài liệu', value: '<img src=x onerror=alert(1)>' },
        { label: 'Quyền', value: 'Người xem' },
      ],
      note: 'Có hiệu lực trong 7 ngày.',
    },
  );
  expect(mail.html).not.toContain('<script>');
  expect(mail.html).not.toContain('<img');
  expect(mail.html).toContain('&lt;img');
  expect(mail.html).toContain('An &amp; Bình');
  expect(mail.html).toContain('doc=one&amp;from=email');
  expect(mail.html).toContain('role="presentation"');
  expect(mail.text).toContain('Quyền\nNgười xem');
  expect(mail.text).toContain('Có hiệu lực trong 7 ngày.');
});

it('retains the verification action as the first link and explains the default email action', () => {
  const url = 'https://syncwrite.invalid/#verify=synthetic-token';
  const mail = actionEmail('Xác nhận email', 'Nhấn nút để xác nhận.', 'Xác nhận email', url);
  expect(mail.html.match(/href="([^"]+)"/)?.[1]).toBe(url);
  expect(mail.html).toContain('>Xác nhận email</a>');
  expect(mail.text).toContain(url);
  expect(mail.text).toContain('Nếu bạn không yêu cầu');
});
