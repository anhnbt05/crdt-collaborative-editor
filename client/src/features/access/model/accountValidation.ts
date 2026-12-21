import { credentialPolicy, isUsername } from '../../../../../shared/credentials';

export type AccountMode = 'login' | 'register' | 'verify-sent' | 'verify' | 'forgot' | 'reset';
export type AccountField = 'identifier' | 'name' | 'password' | 'newPassword';

export const credentialHints = {
  identifier: `Username: ${credentialPolicy.username.minLength}–${credentialPolicy.username.maxLength} ký tự, gồm a–z, 0–9, _ hoặc .`,
  password: `Tối đa ${credentialPolicy.password.maxLength} ký tự; phân biệt hoa/thường.`,
  newPassword: `${credentialPolicy.password.minLength}–${credentialPolicy.password.maxLength} ký tự; không bắt buộc chữ hoa hay ký tự đặc biệt.`,
};

export function emailError(value: string): string {
  const email = value.trim();
  if (!email) return 'Vui lòng nhập email.';
  if (email.length > credentialPolicy.email.maxLength)
    return `Email tối đa ${credentialPolicy.email.maxLength} ký tự.`;
  return credentialPolicy.email.pattern.test(email)
    ? ''
    : 'Nhập email hợp lệ, ví dụ ten@example.com.';
}

export function identifierError(value: string): string {
  const identifier = value.trim();
  if (!identifier) return 'Vui lòng nhập email hoặc username.';
  if (identifier.includes('@')) return emailError(identifier);
  if (isUsername(identifier)) return '';
  if (identifier.length < credentialPolicy.username.minLength)
    return `Username cần ít nhất ${credentialPolicy.username.minLength} ký tự.`;
  if (identifier.length > credentialPolicy.username.maxLength)
    return `Username tối đa ${credentialPolicy.username.maxLength} ký tự.`;
  return 'Username chỉ gồm chữ không dấu, số, _ hoặc .';
}

export function passwordError(value: string, creating: boolean): string {
  if (!value) return 'Vui lòng nhập mật khẩu.';
  if (value.length > credentialPolicy.password.maxLength)
    return `Mật khẩu tối đa ${credentialPolicy.password.maxLength} ký tự.`;
  if (creating && value.length < credentialPolicy.password.minLength)
    return `Mật khẩu cần ít nhất ${credentialPolicy.password.minLength} ký tự.`;
  return '';
}

export function signInErrors(identifier: string, password: string) {
  return { identifier: identifierError(identifier), password: passwordError(password, false) };
}

export function accountFieldErrors(input: {
  mode: AccountMode;
  signedIn: boolean;
  managed: boolean;
  identifier: string;
  name: string;
  password: string;
  newPassword: string;
}): Partial<Record<AccountField, string>> {
  const { mode, signedIn, managed, identifier, name, password, newPassword } = input;
  if (mode === 'verify' || mode === 'verify-sent') return {};
  if (mode === 'forgot') return { identifier: emailError(identifier) };
  if (mode === 'reset') return { newPassword: passwordError(newPassword, managed) };
  if (mode === 'login' && !signedIn) return signInErrors(identifier, password);
  return {
    ...(!signedIn ? { identifier: emailError(identifier) } : {}),
    name: !name.trim()
      ? 'Vui lòng nhập tên hiển thị.'
      : name.trim().length > credentialPolicy.name.maxLength
        ? `Tên hiển thị tối đa ${credentialPolicy.name.maxLength} ký tự.`
        : '',
    ...(!signedIn || newPassword
      ? { password: passwordError(password, !signedIn && managed) }
      : {}),
    ...(signedIn && newPassword ? { newPassword: passwordError(newPassword, managed) } : {}),
  };
}
