import type {
  AuthEmailAccounts,
  AuthEmailLimits,
  AuthEmailMessages,
  AuthEmailQueue,
  AuthenticationEmailService,
} from '../ports/authEmails';

const deliveryLimits: AuthEmailLimits = { cooldownSeconds: 600, maxPerDay: 5 };

export class AuthenticationEmails implements AuthenticationEmailService {
  constructor(
    private readonly queue: AuthEmailQueue,
    private readonly accounts: AuthEmailAccounts,
    private readonly messages: AuthEmailMessages,
  ) {}

  get configured() {
    return this.queue.configured;
  }

  async verification(recipient: string, url: string) {
    await this.queue.enqueueAuthentication(
      this.messages.verification(recipient, url),
      deliveryLimits,
    );
  }

  async signInGuide(userId: string, recipient: string, url: string) {
    const methods = await this.accounts.signInMethods(userId);
    await this.queue.enqueueAuthentication(
      this.messages.signInGuide(recipient, url, methods),
      deliveryLimits,
    );
  }
}
