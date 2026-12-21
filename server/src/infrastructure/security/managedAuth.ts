import { randomUUID } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import type { Database } from '../database/connection';
import * as schema from '../database/schema';
import { actionEmail } from '../mail/templates';
import type { EmailOutbox } from '../mail/outbox';
import { hashPassword } from 'better-auth/crypto';
import { username, type UsernamePluginWithoutDisplayUsername } from 'better-auth/plugins/username';
import { credentialPolicy } from '../../../../shared/credentials';
const usernameProvider: UsernamePluginWithoutDisplayUsername = username({
  displayUsername: false,
  immutableUsername: true,
  minUsernameLength: credentialPolicy.username.minLength,
  maxUsernameLength: credentialPolicy.username.maxLength,
  usernameValidator: (value) => credentialPolicy.username.pattern.test(value),
});
import { verifyStoredPassword } from './passwordCompatibility';

export function createManagedAuth(
  db: Database,
  mail: EmailOutbox,
  env: NodeJS.ProcessEnv = process.env,
) {
  const baseURL = env.BETTER_AUTH_URL || 'http://127.0.0.1:5173';
  const origin = new URL(baseURL);
  if (
    origin.origin !== baseURL ||
    !['http:', 'https:'].includes(origin.protocol) ||
    (env.NODE_ENV === 'production' && origin.protocol !== 'https:')
  )
    throw new Error('BETTER_AUTH_URL must be an exact origin and use HTTPS in production');
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32)
    throw new Error('BETTER_AUTH_SECRET must contain at least 32 characters');
  const google = !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const auth = betterAuth({
    appName: 'SyncWrite',
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, { provider: 'pg', schema, transaction: true }),
    trustedOrigins: [baseURL, ...(env.CRDT_ALLOWED_ORIGINS || '').split(',').filter(Boolean)],
    logger: { disabled: true },
    telemetry: { enabled: false },
    plugins: [usernameProvider],
    onAPIError: { errorURL: baseURL },
    user: {
      additionalFields: { systemRole: { type: 'string', defaultValue: 'user', input: false } },
      validateUserInfo({ user, source }) {
        if (source.oauth?.providerId === 'google' && user.emailVerified !== true)
          return { error: 'email_not_verified', errorDescription: 'Google email must be verified' };
      },
    },
    databaseHooks: {
      user: {
        create: {
          async before(data) {
            if (data.username || data.email.toLowerCase().endsWith('@accounts.syncwrite.invalid'))
              throw new APIError('BAD_REQUEST', {
                message: 'Username accounts are provisioned by an operator',
                code: 'username-managed',
              });
            if (
              !data.name.trim() ||
              data.name.trim().length > credentialPolicy.name.maxLength ||
              data.email.length > credentialPolicy.email.maxLength
            )
              throw new APIError('BAD_REQUEST', {
                message: 'Invalid account details',
                code: 'invalid-name',
              });
            return {
              data: { ...data, name: data.name.trim(), email: data.email.trim().toLowerCase() },
            };
          },
        },
        update: {
          async before(data) {
            if (data.username !== undefined)
              throw new APIError('BAD_REQUEST', {
                message: 'Username is managed by an operator',
                code: 'username-managed',
              });
            if (
              data.name !== undefined &&
              (!data.name.trim() || data.name.trim().length > credentialPolicy.name.maxLength)
            )
              throw new APIError('BAD_REQUEST', {
                message: 'Invalid display name',
                code: 'invalid-name',
              });
            return {
              data: { ...data, ...(data.email ? { email: data.email.trim().toLowerCase() } : {}) },
            };
          },
        },
      },
      account: {
        create: {
          async before(data) {
            return { data: { ...data, idToken: null } };
          },
        },
        update: {
          async before(data) {
            return { data: { ...data, idToken: null } };
          },
        },
      },
    },
    advanced: {
      database: { generateId: () => randomUUID() },
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: baseURL.startsWith('https://'),
      },
    },
    session: { expiresIn: 7 * 24 * 60 * 60, cookieCache: { enabled: false } },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: credentialPolicy.password.minLength,
      maxPasswordLength: credentialPolicy.password.maxLength,
      password: {
        hash: async (password: string): Promise<string> => hashPassword(password),
        verify: verifyStoredPassword,
      },
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, token }) {
        if (user.email.endsWith('@accounts.syncwrite.invalid'))
          throw new APIError('BAD_REQUEST', {
            message: 'Use the administrator recovery tool',
            code: 'username-recovery-required',
          });
        const url = new URL(baseURL);
        url.hash = new URLSearchParams({ reset: token }).toString();
        await mail.enqueue({
          to: user.email,
          subject: 'Đặt lại mật khẩu SyncWrite',
          ...actionEmail(
            'Đặt lại mật khẩu',
            'Bạn vừa yêu cầu đặt lại mật khẩu. Liên kết này chỉ có hiệu lực trong thời gian ngắn.',
            'Đặt lại mật khẩu',
            url.toString(),
          ),
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: false,
      autoSignInAfterVerification: false,
      expiresIn: 3600,
      async sendVerificationEmail({ user, token }) {
        if (user.email.endsWith('@accounts.syncwrite.invalid'))
          throw new APIError('BAD_REQUEST', {
            message: 'This account does not use email verification',
            code: 'username-recovery-required',
          });
        const url = new URL(baseURL);
        url.hash = new URLSearchParams({ verify: token }).toString();
        await mail.enqueue({
          to: user.email,
          subject: 'Xác nhận email của bạn trên SyncWrite',
          ...actionEmail(
            'Xác nhận email của bạn',
            'Nhấn nút bên dưới để xác nhận địa chỉ email và bắt đầu workspace của bạn. Liên kết có hiệu lực trong 1 giờ.',
            'Xác nhận email',
            url.toString(),
          ),
        });
      },
    },
    account: {
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        requireLocalEmailVerified: true,
        allowDifferentEmails: false,
        trustedProviders: [],
        updateUserInfoOnLink: false,
      },
    },
    socialProviders: google
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID!,
            clientSecret: env.GOOGLE_CLIENT_SECRET!,
            requireEmailVerification: true,
            scope: ['openid', 'email', 'profile'],
          },
        }
      : {},
    rateLimit: { enabled: true, storage: 'memory' },
  });
  return { auth, google, baseURL, mailConfigured: !!mail.sender };
}
export type ManagedAuth = ReturnType<typeof createManagedAuth>;
