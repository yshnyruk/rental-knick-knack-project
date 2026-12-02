import { config } from '../../config.js';
import { mockLiqpay } from './mockLiqpay.js';
import type { PaymentProvider } from './types.js';

const providers: Record<string, PaymentProvider> = { 'mock-liqpay': mockLiqpay };

export const payments: PaymentProvider = providers[config.paymentProvider] ?? mockLiqpay;
