import nodemailer from 'nodemailer';
import { config } from '../../config.js';
import type { EmailProvider } from './types.js';

/** Plain SMTP: works with any mail service (Google Workspace, Brevo, Mailgun, a hosting mailbox…). */
export function smtp(): EmailProvider {
  const s = config.smtp;
  const transport = nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.port === 465, // 465 = TLS from the start; 587/25 upgrade with STARTTLS
    auth: s.user ? { user: s.user, pass: s.pass } : undefined,
    connectionTimeout: 15_000,
    socketTimeout: 30_000,
  });
  return {
    name: 'smtp',
    async send(to, subject, text) {
      const info = await transport.sendMail({ from: s.from, to, subject, text });
      return { providerRef: info.messageId };
    },
  };
}
