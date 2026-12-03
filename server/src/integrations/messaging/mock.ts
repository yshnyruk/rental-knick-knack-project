import { randomUUID } from 'node:crypto';
import type { EmailProvider } from './types.js';

/** Mock email: "delivers" nothing; the Message table (dev outbox page) records what would have been sent. */
export const mockEmail: EmailProvider = {
  name: 'mock-email',
  async send() {
    return { providerRef: randomUUID() };
  },
};
