import { config } from '../../config.js';
import { mockPlata } from './mockPlata.js';
import { plata } from './plata.js';
import type { PaymentProvider } from './types.js';

function pick(): PaymentProvider {
  switch (config.paymentProvider) {
    case 'plata':
      return plata();
    case 'mock-plata':
      return mockPlata;
    default:
      throw new Error(`Unknown PAYMENT_PROVIDER ${config.paymentProvider} (use plata or mock-plata)`);
  }
}

export const payments: PaymentProvider = pick();
