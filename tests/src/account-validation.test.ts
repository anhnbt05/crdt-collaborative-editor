import { describe, expect, it } from 'vitest';
import { credentialPolicy, isUsername } from '../../shared/credentials';
import {
  accountFieldErrors,
  emailError,
  identifierError,
  passwordError,
} from '../../client/src/features/access/model/accountValidation';

const registration = {
  mode: 'register' as const,
  signedIn: false,
  managed: true,
  identifier: 'writer@example.com',
  name: 'Người viết',
  password: 'Test1234',
  newPassword: '',
};

describe('shared account validation', () => {
  it('accepts normalized username input and rejects lengths or unsupported characters', () => {
    for (const value of ['admin', ' Admin_01. ', 'a'.repeat(30)])
      expect(identifierError(value)).toBe('');
    for (const value of ['', 'ab', 'a'.repeat(31), 'tên', 'with space', 'bad/name'])
      expect(identifierError(value)).not.toBe('');
    expect(isUsername('A_1.')).toBe(true);
    expect(credentialPolicy.username.maxLength).toBe(30);
  });
  it('checks email format without blocking plus-addressed or subdomain accounts', () => {
    expect(emailError(' writer+notes@sub.example.com ')).toBe('');
    for (const value of [
      '',
      'writer',
      'writer@',
      'two@@example.com',
      'space @example.com',
      `${'x'.repeat(250)}@example.com`,
    ])
      expect(emailError(value)).not.toBe('');
    expect(identifierError('writer@')).toBe(emailError('writer@'));
  });
  it('enforces new-password bounds without imposing composition requirements or trimming passwords', () => {
    expect(passwordError('12345678', true)).toBe('');
    expect(passwordError(' '.repeat(8), true)).toBe('');
    expect(passwordError('x'.repeat(256), true)).toBe('');
    for (const value of ['', '1234567', 'x'.repeat(257)])
      expect(passwordError(value, true)).not.toBe('');
  });
  it('keeps existing short passwords usable for sign-in and isolated legacy registration', () => {
    expect(accountFieldErrors({ ...registration, mode: 'login', password: 'a' }).password).toBe('');
    expect(accountFieldErrors({ ...registration, managed: false, password: 'a' }).password).toBe(
      '',
    );
    expect(accountFieldErrors({ ...registration, password: 'a' }).password).not.toBe('');
  });
  it('checks only fields used by registration, verification and recovery', () => {
    expect(Object.values(accountFieldErrors(registration)).filter(Boolean)).toEqual([]);
    expect(accountFieldErrors({ ...registration, identifier: 'admin' }).identifier).not.toBe('');
    expect(accountFieldErrors({ ...registration, name: ' ' }).name).not.toBe('');
    expect(
      accountFieldErrors({ ...registration, mode: 'verify', identifier: '', password: '' }),
    ).toEqual({});
    expect(accountFieldErrors({ ...registration, mode: 'forgot', identifier: 'writer@' })).toEqual({
      identifier: emailError('writer@'),
    });
    expect(
      accountFieldErrors({ ...registration, mode: 'reset', newPassword: 'short' }).newPassword,
    ).not.toBe('');
  });
  it('requires the current password only when an account changes its password', () => {
    const profile = { ...registration, signedIn: true, mode: 'login' as const, password: '' };
    expect(Object.values(accountFieldErrors(profile)).filter(Boolean)).toEqual([]);
    expect(accountFieldErrors({ ...profile, newPassword: 'Test5678' }).password).not.toBe('');
    expect(
      accountFieldErrors({ ...profile, newPassword: 'short', password: 'old' }).newPassword,
    ).not.toBe('');
  });
});
