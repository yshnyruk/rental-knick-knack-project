/**
 * Access tokens in URLs (/api/bookings/<token>, /api/orders/<token>, /api/payments/<id>) are the
 * customer's guest link: keep them out of logs. Tokens are 32 base64url characters (randomToken(24));
 * database IDs (cuid, 25 characters) stay readable for debugging.
 */
export const redactTokens = (url: string) => url.replace(/[A-Za-z0-9_-]{32,}/g, '***');
