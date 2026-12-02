import { config } from '../../config.js';
import { liqpay } from './liqpay.js';
import { mockLiqpay } from './mockLiqpay.js';
import type { PaymentProvider } from './types.js';

function pick(): PaymentProvider {
  switch (config.paymentProvider) {
    case 'liqpay':
      return liqpay();
    case 'mock-liqpay':
      return mockLiqpay;
    default:
      throw new Error(`Unknown PAYMENT_PROVIDER ${config.paymentProvider}`);
  }
}

export const payments: PaymentProvider = pick();
