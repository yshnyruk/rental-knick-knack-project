/**
 * Guest links and payment pages open with no sign-in: whoever has the address gets in (FR-26).
 * So the address stays out of logs, and the page behind it says no more than it needs to.
 */

// Link tokens, payment IDs and uploaded return photos are all 32+ URL-safe characters; nothing else we serve is.
// Matching by shape also covers routes added later. deploy/Caddyfile applies the same pattern.
const SECRET = /[A-Za-z0-9_-]{32,}/g;

export const redactUrl = (url: string) => url.replace(SECRET, '…');

/** "olena@example.com" → "o•••@example.com": enough to know which inbox to look in. */
export const maskEmail = (email: string) => email.replace(/^(.)[^@]*/, '$1•••');
