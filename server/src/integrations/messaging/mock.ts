import { randomUUID } from 'node:crypto';
import { config } from '../../config.js';
import type { EmailProvider, ViberSmsProvider } from './types.js';

/** Mock TurboSMS: "delivers" by Viber unless the phone is listed in MOCK_SMS_ONLY_PHONES. The outbox table records it. */
export const mockTurboSms: ViberSmsProvider = {
  name: 'mock-turbosms',
  async send(phone) {
    const channel = config.mockSmsOnlyPhones.includes(phone) ? 'SMS' : 'VIBER';
    return { channel, providerRef: randomUUID() };
  },
};

export const mockEmail: EmailProvider = {
  name: 'mock-email',
  async send() {
    return { providerRef: randomUUID() };
  },
};
