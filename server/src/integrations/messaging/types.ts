/**
 * Messaging port: the shop messages customers and the owner by email only (decided with the owner,
 * 2026-12-03: automatic Viber/SMS costs money). Any SMTP service fits; production uses Gmail.
 */
export interface EmailProvider {
  name: string;
  send(to: string, subject: string, text: string): Promise<{ providerRef: string }>;
}
