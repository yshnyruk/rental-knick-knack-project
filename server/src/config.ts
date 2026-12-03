function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing env ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.PORT ?? 3100),
  publicUrl: req('PUBLIC_URL', 'http://localhost:5173').replace(/\/$/, ''),
  ownerPhone: req('OWNER_PHONE', '+380500000000'), // owner notifications by Viber/SMS
  ownerEmail: req('OWNER_EMAIL', 'owner@example.com').trim().toLowerCase(), // owner sign-in + email copies
  cardKeyHex: req('CARD_ENCRYPTION_KEY', '0'.repeat(64)),
  paymentProvider: process.env.PAYMENT_PROVIDER ?? 'mock-liqpay',
  messagingProvider: process.env.MESSAGING_PROVIDER ?? 'mock-turbosms',
  emailProvider: process.env.EMAIL_PROVIDER ?? 'mock',
  liqpay: {
    publicKey: process.env.LIQPAY_PUBLIC_KEY ?? '',
    privateKey: process.env.LIQPAY_PRIVATE_KEY ?? '',
    signAlgo: (process.env.LIQPAY_SIGNATURE === 'sha3-256' ? 'sha3-256' : 'sha1') as 'sha1' | 'sha3-256',
  },
  turbosms: {
    token: process.env.TURBOSMS_TOKEN ?? '',
    smsSender: process.env.TURBOSMS_SMS_SENDER ?? '',
    viberSender: process.env.TURBOSMS_VIBER_SENDER ?? '', // empty = SMS only
  },
  smtp: {
    host: process.env.SMTP_HOST ?? '',
    port: Number(process.env.SMTP_PORT ?? 587),
    user: process.env.SMTP_USER ?? '',
    pass: process.env.SMTP_PASS ?? '',
    from: process.env.SMTP_FROM ?? '',
  },
  postProvider: process.env.POST_PROVIDER ?? 'mock',
  mockRefundFail: process.env.MOCK_REFUND_FAIL === 'true',
  mockSmsOnlyPhones: (process.env.MOCK_SMS_ONLY_PHONES ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  devShowOtp: process.env.DEV_SHOW_OTP === 'true',
  isProd: process.env.NODE_ENV === 'production',
  uploadsDir: process.env.UPLOADS_DIR ?? new URL('../uploads/', import.meta.url).pathname,
  jobsEnabled: process.env.JOBS_ENABLED !== 'false',
};

// A real provider without its credentials fails at startup, not at the first payment or message.
function need(when: boolean, names: string[]) {
  if (!when) return;
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) throw new Error(`Missing env ${missing.join(', ')}`);
}
need(config.paymentProvider === 'liqpay', ['LIQPAY_PUBLIC_KEY', 'LIQPAY_PRIVATE_KEY']);
need(config.messagingProvider === 'turbosms', ['TURBOSMS_TOKEN', 'TURBOSMS_SMS_SENDER']);
need(config.emailProvider === 'smtp', ['SMTP_HOST', 'SMTP_FROM']);
// The owner signs in with a code sent to OWNER_EMAIL: production must name a real mailbox.
need(config.isProd, ['OWNER_EMAIL']);

// Dev conveniences must never reach production: fail at startup instead.
if (config.isProd) {
  if (config.devShowOtp) throw new Error('DEV_SHOW_OTP must be false in production');
  if (!/^[0-9a-f]{64}$/i.test(config.cardKeyHex) || /^0+$/.test(config.cardKeyHex)) {
    throw new Error('CARD_ENCRYPTION_KEY must be a real 32-byte hex key in production (openssl rand -hex 32)');
  }
  if (!config.publicUrl.startsWith('https://')) throw new Error('PUBLIC_URL must be https:// in production');
  const mocks = [config.paymentProvider, config.messagingProvider, config.emailProvider].filter((p) => p.startsWith('mock'));
  if (mocks.length) console.warn(`WARNING: running in production with mock providers: ${mocks.join(', ')}`);
  if (config.liqpay.publicKey.startsWith('sandbox_')) console.warn('WARNING: LiqPay sandbox keys: no real money moves');
}
