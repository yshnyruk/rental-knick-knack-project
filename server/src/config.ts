function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing env ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.PORT ?? 3100),
  publicUrl: req('PUBLIC_URL', 'http://localhost:5173').replace(/\/$/, ''),
  ownerPhone: req('OWNER_PHONE', '+380500000000'),
  ownerEmail: process.env.OWNER_EMAIL ?? '',
  cardKeyHex: req('CARD_ENCRYPTION_KEY', '0'.repeat(64)),
  paymentProvider: process.env.PAYMENT_PROVIDER ?? 'mock-liqpay',
  messagingProvider: process.env.MESSAGING_PROVIDER ?? 'mock-turbosms',
  postProvider: process.env.POST_PROVIDER ?? 'mock',
  mockRefundFail: process.env.MOCK_REFUND_FAIL === 'true',
  mockSmsOnlyPhones: (process.env.MOCK_SMS_ONLY_PHONES ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  devShowOtp: process.env.DEV_SHOW_OTP === 'true',
  isProd: process.env.NODE_ENV === 'production',
  uploadsDir: process.env.UPLOADS_DIR ?? new URL('../uploads/', import.meta.url).pathname,
  jobsEnabled: process.env.JOBS_ENABLED !== 'false',
};
