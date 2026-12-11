function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing env ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.PORT ?? 3100),
  publicUrl: req('PUBLIC_URL', 'http://localhost:5173').replace(/\/$/, ''),
  ownerEmail: req('OWNER_EMAIL', 'owner@example.com').trim().toLowerCase(), // owner sign-in + notifications
  cardKeyHex: req('CARD_ENCRYPTION_KEY', '0'.repeat(64)),
  // 'mock-liqpay' is what existing .env files call the mock from before the switch to plata.
  paymentProvider: (process.env.PAYMENT_PROVIDER ?? 'mock-plata').replace(/^mock-liqpay$/, 'mock-plata'),
  emailProvider: process.env.EMAIL_PROVIDER ?? 'mock',
  monoToken: process.env.MONO_TOKEN ?? '', // plata by mono merchant token
  // Test and live tokens look alike, so the one who sets the token says which it is: 'test' moves no money.
  monoMode: process.env.MONO_MODE ?? '',
  smtp: {
    host: process.env.SMTP_HOST ?? '',
    port: Number(process.env.SMTP_PORT ?? 587),
    user: process.env.SMTP_USER ?? '',
    pass: process.env.SMTP_PASS ?? '',
    from: process.env.SMTP_FROM ?? '',
  },
  mockRefundFail: process.env.MOCK_REFUND_FAIL === 'true',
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
need(config.paymentProvider === 'plata', ['MONO_TOKEN', 'MONO_MODE']);
if (config.paymentProvider === 'plata' && config.monoMode !== 'test' && config.monoMode !== 'live') {
  throw new Error('MONO_MODE must be test or live: say whether MONO_TOKEN can move real money');
}
// A live token needs monobank to reach the callback, so a local address would take money and never hear back.
if (config.paymentProvider === 'plata' && config.monoMode === 'live' && !config.publicUrl.startsWith('https://')) {
  throw new Error('MONO_MODE=live needs an https:// PUBLIC_URL that monobank can reach');
}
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
  if (config.paymentProvider === 'plata' && config.monoMode === 'test') console.warn('WARNING: production with a test MONO_TOKEN: no payment moves real money');
  const mocks = [config.paymentProvider, config.emailProvider].filter((p) => p.startsWith('mock'));
  if (mocks.length) console.warn(`WARNING: running in production with mock providers: ${mocks.join(', ')}`);
}

/** What the instance would do with money, for the line printed at startup. */
export const paymentsDescription = () =>
  config.paymentProvider === 'plata' ? `plata by mono, ${config.monoMode === 'live' ? 'LIVE token: real money moves' : 'test token: no money moves'}` : `${config.paymentProvider} (no money)`;
