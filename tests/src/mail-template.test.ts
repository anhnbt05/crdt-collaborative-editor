import { expect, it } from 'vitest';
import { actionEmail } from '../../server/src/infrastructure/mail/templates';
import { signInGuideEmail } from '../../server/src/infrastructure/mail/messages';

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

it.each([
  {
    methods: { google: true, password: false },
    expected: 'chọn “Tiếp tục với Google”',
    absent: 'mật khẩu hiện tại',
  },
  {
    methods: { google: false, password: true },
    expected: 'email và mật khẩu hiện tại',
    absent: 'Tiếp tục với Google',
  },
  {
    methods: { google: true, password: true },
    expected: 'Google” hoặc đăng nhập bằng mật khẩu hiện tại',
    absent: '#verify=',
  },
])(
  'guides an existing account to its established sign-in methods: $methods',
  ({ methods, expected, absent }) => {
    const mail = signInGuideEmail('owner@example.invalid', 'https://syncwrite.invalid', methods);
    expect(mail.text).toContain(expected);
    expect(mail.text).not.toContain(absent);
    expect(mail.text).toContain('không thay đổi mật khẩu');
    expect(mail.html.match(/href="([^"]+)"/)?.[1]).toBe('https://syncwrite.invalid');
    expect(mail.html).not.toContain('#verify=');
  },
);
