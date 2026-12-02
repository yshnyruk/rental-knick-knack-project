import { config } from '../../config.js';
import { mockEmail, mockTurboSms } from './mock.js';
import { smtp } from './smtp.js';
import { turboSms } from './turbosms.js';
import type { EmailProvider, ViberSmsProvider } from './types.js';

function pickViberSms(): ViberSmsProvider {
  switch (config.messagingProvider) {
    case 'turbosms':
      return turboSms();
    case 'mock-turbosms':
      return mockTurboSms;
    default:
      throw new Error(`Unknown MESSAGING_PROVIDER ${config.messagingProvider}`);
  }
}

function pickEmail(): EmailProvider {
  switch (config.emailProvider) {
    case 'smtp':
      return smtp();
    case 'mock':
      return mockEmail;
    default:
      throw new Error(`Unknown EMAIL_PROVIDER ${config.emailProvider}`);
  }
}

export const viberSms = pickViberSms();
export const email = pickEmail();
