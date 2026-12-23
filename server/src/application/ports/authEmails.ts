import type { MailMessage } from './mail';

export interface SignInMethods {
  google: boolean;
  password: boolean;
}

export interface AuthEmailLimits {
  readonly cooldownSeconds: number;
  readonly maxPerDay: number;
}

export interface AuthEmailQueue {
  readonly configured: boolean;
  enqueueAuthentication(message: MailMessage, limits: AuthEmailLimits): Promise<void>;
}

export interface AuthEmailAccounts {
  signInMethods(userId: string): Promise<SignInMethods>;
}

export interface AuthEmailMessages {
  verification(recipient: string, url: string): MailMessage;
  signInGuide(recipient: string, url: string, methods: SignInMethods): MailMessage;
}

export interface AuthenticationEmailService {
  readonly configured: boolean;
  verification(recipient: string, url: string): Promise<void>;
  signInGuide(userId: string, recipient: string, url: string): Promise<void>;
}
