export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}
export interface MailSender {
  send(message: MailMessage): Promise<void>;
  verify?(): Promise<void>;
  close?(): Promise<void> | void;
}
