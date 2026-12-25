import { createTransport } from 'nodemailer';
import type { Env } from '../env';

export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>;
}

/** Any mail service speaks SMTP, so changing it is a change of settings and not of code. */
class SmtpMailer implements Mailer {
  private readonly smtp;
  constructor(
    url: string,
    private readonly from: string,
  ) {
    const { protocol, hostname } = new URL(url);
    const here = hostname === 'localhost' || hostname === '127.0.0.1';
    this.smtp = createTransport({
      url,
      // A link in one of these opens an account, so it never travels in the clear.
      requireTLS: protocol === 'smtp:' && !here,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }
  async send(to: string, subject: string, text: string): Promise<void> {
    await this.smtp.sendMail({ from: this.from, to, subject, text });
  }
}

export const createMail = (env: Env): Mailer | null =>
  env.SMTP_URL && env.MAIL_FROM && env.ADMIN_URL ? new SmtpMailer(env.SMTP_URL, env.MAIL_FROM) : null;
