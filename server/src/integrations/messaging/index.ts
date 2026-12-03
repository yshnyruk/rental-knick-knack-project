import { config } from '../../config.js';
import { mockEmail } from './mock.js';
import { smtp } from './smtp.js';
import type { EmailProvider } from './types.js';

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

export const email = pickEmail();
