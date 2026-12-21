import { beforeEach, expect, it, vi } from 'vitest';
import nodemailer from 'nodemailer';
import { lookup } from 'node:dns/promises';
import { createSmtpSender } from '../../server/src/infrastructure/mail/smtpSender';

vi.mock('nodemailer', () => ({ default: { createTransport: vi.fn() } }));
vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }));

const settings = {
  host: 'smtp.example.invalid',
  port: 465,
  user: 'synthetic-user',
  pass: 'synthetic-password',
  from: 'SyncWrite <sender@example.invalid>',
};
const message = {
  to: 'recipient@example.invalid',
  subject: 'Test',
  html: '<p>Test</p>',
  text: 'Test',
};
const transport = () => ({
  sendMail: vi.fn().mockResolvedValue({}),
  verify: vi.fn().mockResolvedValue(true),
  close: vi.fn(),
});

beforeEach(() => vi.resetAllMocks());

it('reuses the primary transport for successful deliveries and closes it on shutdown', async () => {
  const primary = transport();
  vi.mocked(nodemailer.createTransport).mockReturnValue(primary as never);
  const sender = createSmtpSender(settings);
  await sender.send(message);
  await sender.send(message);
  expect(primary.sendMail).toHaveBeenCalledTimes(2);
  expect(primary.sendMail).toHaveBeenCalledWith({ ...message, from: settings.from });
  expect(nodemailer.createTransport).toHaveBeenCalledOnce();
  expect(lookup).not.toHaveBeenCalled();
  sender.close?.();
  expect(primary.close).toHaveBeenCalledOnce();
});

it('uses the system resolver for a pre-connection DNS failure and retains TLS hostname validation', async () => {
  const primary = transport();
  primary.verify.mockRejectedValue(Object.assign(new Error('DNS failed'), { code: 'EDNS' }));
  const fallback = transport();
  vi.mocked(nodemailer.createTransport)
    .mockReturnValueOnce(primary as never)
    .mockReturnValueOnce(fallback as never);
  vi.mocked(lookup).mockResolvedValue({ address: '203.0.113.1', family: 4 });
  await createSmtpSender(settings).verify?.();
  expect(lookup).toHaveBeenCalledWith(settings.host);
  expect(nodemailer.createTransport).toHaveBeenLastCalledWith(
    expect.objectContaining({
      host: '203.0.113.1',
      secure: true,
      tls: { servername: settings.host, rejectUnauthorized: true },
    }),
  );
  expect(fallback.verify).toHaveBeenCalledOnce();
  expect(fallback.sendMail).not.toHaveBeenCalled();
  expect(fallback.close).toHaveBeenCalledOnce();
});

it.each(['EAUTH', 'ETLS', 'ESOCKET'])(
  'does not retry a %s failure as a DNS problem',
  async (code) => {
    const primary = transport();
    const error = Object.assign(new Error('Transport failed'), { code });
    primary.sendMail.mockRejectedValue(error);
    vi.mocked(nodemailer.createTransport).mockReturnValue(primary as never);
    await expect(createSmtpSender(settings).send(message)).rejects.toBe(error);
    expect(lookup).not.toHaveBeenCalled();
    expect(nodemailer.createTransport).toHaveBeenCalledOnce();
  },
);

it('closes a failed fallback and leaves delivery retry to the outbox', async () => {
  const primary = transport();
  primary.sendMail.mockRejectedValue(Object.assign(new Error('DNS failed'), { code: 'EDNS' }));
  const fallback = transport();
  const error = new Error('SMTP unavailable');
  fallback.sendMail.mockRejectedValue(error);
  vi.mocked(nodemailer.createTransport)
    .mockReturnValueOnce(primary as never)
    .mockReturnValueOnce(fallback as never);
  vi.mocked(lookup).mockResolvedValue({ address: '203.0.113.1', family: 4 });
  await expect(createSmtpSender(settings).send(message)).rejects.toBe(error);
  expect(fallback.sendMail).toHaveBeenCalledOnce();
  expect(fallback.close).toHaveBeenCalledOnce();
});
