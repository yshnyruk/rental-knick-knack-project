/**
 * Messaging port. Shaped after TurboSMS hybrid sending (https://turbosms.ua/api.html):
 * one call sends a Viber message and falls back to SMS when the phone has no Viber.
 * Email copies go through a separate mail port.
 */
export interface ViberSmsProvider {
  name: string;
  send(phone: string, text: string): Promise<{ channel: 'VIBER' | 'SMS'; providerRef: string }>;
}

export interface EmailProvider {
  name: string;
  send(to: string, subject: string, text: string): Promise<{ providerRef: string }>;
}
