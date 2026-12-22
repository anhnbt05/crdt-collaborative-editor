import type { MailSender } from '../../application/ports/mail';
import { createSmtpSender } from './smtpSender';

export function configuredMailSender(env: NodeJS.ProcessEnv = process.env): MailSender | undefined {
  const from = env.MAIL_FROM || env.SMTP_USER;
  if (env.SMTP_USER && env.SMTP_PASS && from)
    return createSmtpSender({
      host: env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(env.SMTP_PORT || 465),
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
      from,
    });
  if (env.RESEND_API_KEY && from)
    return {
      async send(message) {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ from, ...message }),
          signal: AbortSignal.timeout(20_000),
        });
        if (!response.ok) throw new Error('email-provider-unavailable');
      },
    };
  return undefined;
}
