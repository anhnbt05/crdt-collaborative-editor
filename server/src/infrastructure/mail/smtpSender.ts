import { lookup } from 'node:dns/promises';
import nodemailer, { type Transporter } from 'nodemailer';
import type { MailSender } from '../../application/ports/mail';

interface SmtpSettings {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
}

/** SMTP delivery and connection verification share the same TLS and DNS policy. */
export function createSmtpSender(settings: SmtpSettings): MailSender {
  const options = {
    host: settings.host,
    port: settings.port,
    secure: settings.port === 465,
    requireTLS: settings.port !== 465,
    tls: { servername: settings.host, rejectUnauthorized: true },
    auth: { user: settings.user, pass: settings.pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  };
  const primary = nodemailer.createTransport({
    ...options,
    pool: true,
    maxConnections: 1,
    maxMessages: 20,
  });
  const withDnsFallback = async <T>(
    operation: (transport: Transporter) => Promise<T>,
  ): Promise<T> => {
    try {
      return await operation(primary);
    } catch (error) {
      // EDNS happens before an SMTP connection exists, so this cannot resend an accepted message.
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EDNS') throw error;
      const { address } = await lookup(settings.host);
      const fallback = nodemailer.createTransport({ ...options, host: address });
      try {
        return await operation(fallback);
      } finally {
        fallback.close();
      }
    }
  };
  return {
    async send(message) {
      await withDnsFallback((transport) => transport.sendMail({ ...message, from: settings.from }));
    },
    async verify() {
      await withDnsFallback((transport) => transport.verify());
    },
    close() {
      primary.close();
    },
  };
}
