import { config } from '../../config.js';
import type { ViberSmsProvider } from './types.js';

/**
 * Real TurboSMS (https://turbosms.ua/api.html), POST message/send.json with a Bearer token.
 * - With a Viber sender: hybrid sending. TurboSMS tries Viber first and sends the SMS itself when Viber
 *   isn't delivered (no Viber, blocked…). Which leg delivered is only known later (message/status), so the
 *   Message row records VIBER, the channel tried first.
 * - Without one: SMS only. Ukrainian Viber needs an approved business sender and message templates,
 *   so SMS-only is the safe start.
 */
const SEND_URL = 'https://api.turbosms.ua/message/send.json';

interface SendResponse {
  response_code: number;
  response_status: string;
  response_result?: { phone: string; response_code: number; message_id: string | null; response_status: string }[] | null;
}

/** "+380501234567" → "380501234567" (TurboSMS wants no plus). */
export const turboPhone = (phone: string) => phone.replace(/\D/g, '');

export function sendPayload(phone: string, text: string, senders: { sms: string; viber?: string }) {
  const body: Record<string, unknown> = { recipients: [turboPhone(phone)], sms: { sender: senders.sms, text } };
  if (senders.viber) body.viber = { sender: senders.viber, text };
  return body;
}

export function createTurboSms(opts: { token: string; smsSender: string; viberSender?: string; fetch?: typeof fetch }): ViberSmsProvider {
  const http = opts.fetch ?? fetch;
  return {
    name: 'turbosms',
    async send(phone, text) {
      const res = await http(SEND_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${opts.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(sendPayload(phone, text, { sms: opts.smsSender, viber: opts.viberSender })),
        // TurboSMS asks for no client timeout (it finishes anyway and a retry would duplicate);
        // a generous one still keeps a hung connection from blocking the outbox forever.
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) throw new Error(`TurboSMS HTTP ${res.status}`);
      const r = (await res.json()) as SendResponse;
      const one = r.response_result?.[0];
      if (!one?.message_id) {
        throw new Error(`TurboSMS ${one?.response_status ?? r.response_status} (${one?.response_code ?? r.response_code})`);
      }
      return { channel: opts.viberSender ? 'VIBER' : 'SMS', providerRef: one.message_id };
    },
  };
}

export const turboSms = (): ViberSmsProvider =>
  createTurboSms({ token: config.turbosms.token, smsSender: config.turbosms.smsSender, viberSender: config.turbosms.viberSender || undefined });
