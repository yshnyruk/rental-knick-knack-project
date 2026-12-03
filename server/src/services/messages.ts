import { prisma, type Db } from '../db.js';
import { config } from '../config.js';
import { formatUah } from '../lib/money.js';
import { email, viberSms } from '../integrations/messaging/index.js';

/**
 * Message texts — verbatim from docs/08-functional-requirements.md (MT-01 … MT-08).
 * Customers: Viber, or SMS without Viber, plus an email copy if they gave an email (FR-21).
 * Owner: Viber plus an email copy (FR-18).
 */
export const T = {
  mt01: (p: { name: string; costumes: string; date: string; pickupTime: string; address: string; returnTime: string; rest: number; deposit: number; link: string }) =>
    `Вітаємо, ${p.name}! Бронювання підтверджено: ${p.costumes} на ${p.date}. Забрати можна після ${p.pickupTime} за адресою ${p.address}, повернути — наступного дня до ${p.returnTime}. При отриманні: решта вартості ${formatUah(p.rest)} грн і застава ${formatUah(p.deposit)} грн. Переглянути чи змінити бронювання: ${p.link}`,
  mt02: (p: { name: string; costume: string; date: string; link: string }) =>
    `Вітаємо, ${p.name}! На жаль, костюм «${p.costume}» на ${p.date} недоступний. Оберіть інший вільний костюм на цей день за посиланням або напишіть нам: ${p.link}. Якщо заміна не підійде, ми повернемо плату за бронювання цього костюма.`,
  mt03: (p: { name: string; number: number; items: string; total: number; paymentMethod: string; pickup?: { address: string }; post?: { service: string; branch: string }; link: string }) =>
    `Вітаємо, ${p.name}! Замовлення №${p.number} прийнято: ${p.items}, разом ${formatUah(p.total)} грн (${p.paymentMethod}). ` +
    (p.pickup
      ? `Самовивіз: забрати протягом 3 днів за адресою ${p.pickup.address}.`
      : `Доставка: ${p.post!.service}, ${p.post!.branch}; номер для відстеження надішле служба доставки.`) +
    ` Переглянути чи змінити замовлення: ${p.link}`,
  mt04Booking: (p: { costumes: string; date: string; name: string; phone: string }) =>
    `Нове бронювання: ${p.costumes} на ${p.date} — ${p.name}, ${p.phone}`,
  mt04Order: (p: { number: number; items: string; mode: string; name: string; phone: string }) =>
    `Нове замовлення №${p.number}: ${p.items}, ${p.mode} — ${p.name}, ${p.phone}`,
  mt05: (p: { name: string; what: string; refund: number; link: string }) =>
    `Вітаємо, ${p.name}! Скасування підтверджено: ${p.what}. ` +
    (p.refund > 0 ? `Повернемо ${formatUah(p.refund)} грн на вашу картку.` : 'Повернення коштів не передбачено.') +
    ` Переглянути: ${p.link}`,
  mt06: (p: { name: string; number: number; approved: boolean; address: string; reason?: string }) =>
    `Вітаємо, ${p.name}! Запит на повернення за замовленням №${p.number} ` +
    (p.approved
      ? `схвалено: надішліть товари поштою за свій рахунок або принесіть за адресою ${p.address}; гроші повернемо, щойно вони надійдуть.`
      : `відхилено: ${p.reason}.`),
  mt07: (p: { amount: number; name: string; phone: string; what: string }) =>
    `Оплата ${formatUah(p.amount)} грн від ${p.name}, ${p.phone} надійшла після скасування (${p.what}) і повернута автоматично.`,
  mt08: (p: { amount: number; name: string; phone: string; what: string }) =>
    `Не вдалося повернути ${formatUah(p.amount)} грн для ${p.name}, ${p.phone} (${p.what}) після 4 спроб. Поверніть кошти вручну.`,
  otp: (code: string) => `Код для входу: ${code}. Нікому його не повідомляйте.`,
};

const SUBJECTS: Record<string, string> = {
  'MT-01': 'Бронювання підтверджено',
  'MT-02': 'Костюм недоступний',
  'MT-03': 'Замовлення прийнято',
  'MT-04': 'Нове бронювання або замовлення',
  'MT-05': 'Скасування підтверджено',
  'MT-06': 'Запит на повернення',
  'MT-07': 'Пізня оплата повернута',
  'MT-08': 'Не вдалося повернути кошти',
  OTP: 'Код для входу',
};

/**
 * Messages are sent after the database transaction commits, so a rolled-back action never messages anyone.
 * Services collect them in an Outbox and call flush() after commit.
 */
export interface PendingMessage {
  template: string;
  phone?: string | null; // empty = email only (sign-in codes)
  email?: string | null;
  text: string;
  toOwner?: boolean;
}

export class Outbox {
  items: PendingMessage[] = [];
  customer(template: string, c: { phone: string; email?: string | null }, text: string) {
    this.items.push({ template, phone: c.phone, email: c.email, text });
  }
  owner(template: string, text: string) {
    this.items.push({ template, phone: config.ownerPhone, email: config.ownerEmail || null, text, toOwner: true });
  }
  async flush(db: Db = prisma) {
    const items = this.items.splice(0);
    for (const m of items) {
      try {
        await deliver(db, m);
      } catch (e) {
        // A failed message must not undo a committed booking; the owner handles anything the shop can't (BR-12).
        console.error('message delivery failed', m.template, e);
      }
    }
  }
}

/** Sends right away and throws on failure: for sign-in codes, where the person waits for the message. */
export async function sendNow(m: PendingMessage, db: Db = prisma) {
  await deliver(db, m);
}

async function deliver(db: Db, m: PendingMessage) {
  if (m.phone) {
    const r = await viberSms.send(m.phone, m.text);
    await db.message.create({
      data: { template: m.template, channel: r.channel, recipient: m.phone, body: m.text, toOwner: !!m.toOwner, providerRef: r.providerRef },
    });
  }
  if (m.email) {
    const subject = SUBJECTS[m.template] ?? 'Повідомлення';
    const e = await email.send(m.email, subject, m.text);
    await db.message.create({
      data: { template: m.template, channel: 'EMAIL', recipient: m.email, subject, body: m.text, toOwner: !!m.toOwner, providerRef: e.providerRef },
    });
  }
}

export const bookingLink = (token: string) => `${config.publicUrl}/b/${token}`;
export const orderLink = (token: string) => `${config.publicUrl}/o/${token}`;
