/**
 * Where certain writes may live. Each rule keeps something in one module, so its safeguards can't be skipped.
 * A failure means: call that module, rather than adding your file to the list.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RULES: { rule: string; pattern: RegExp; only: string[] }[] = [
  {
    rule: 'Existing bookings, orders and return requests are changed by their lifecycle files, through changeBooking / changeOrder (row lock, messages after commit)',
    pattern: /\.(booking|bookingCostume|order|orderLine|returnRequest)\.(update|updateMany|upsert|delete|deleteMany)\(/,
    only: ['services/bookings.ts', 'services/orders.ts', 'services/returns.ts', 'services/refunds.ts'],
  },
  { rule: 'Row locks are taken by services/changes.ts', pattern: /FOR UPDATE/, only: ['services/changes.ts'] },
  {
    rule: 'Knick-knack stock changes through services/stock.ts (no overselling, no overwriting)',
    // a write to an item whose arguments, up to the end of the statement, mention stock
    pattern: /\.item\.(update|updateMany|upsert)\([^;]*\bstock\b/,
    only: ['services/stock.ts'],
  },
  {
    rule: 'Accounts are made and changed by services/customers.ts (only a verified email makes one)',
    pattern: /\.customer\.(create|createMany|update|updateMany|upsert)\(/,
    only: ['services/customers.ts'],
  },
  {
    rule: 'Sessions are started, changed and ended by services/sessions.ts',
    pattern: /\.session\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/,
    only: ['services/sessions.ts'],
  },
  {
    rule: 'Refunds are recorded with createRefund and sent only by the refund job',
    pattern: /payments\.refund\(|\.refund\.(create|createMany|upsert)\(/,
    only: ['services/refunds.ts'],
  },
  {
    rule: 'Invoices are made and withdrawn by services/payments.ts (one payable invoice per payment)',
    pattern: /payments\.(createCheckout|withdrawCheckout)\(/,
    only: ['services/payments.ts'],
  },
];

const violations = (files: Record<string, string>) =>
  RULES.flatMap(({ rule, pattern, only }) =>
    Object.entries(files)
      .filter(([file, source]) => !only.includes(file) && pattern.test(source))
      .map(([file]) => `${file}: ${rule}`),
  );

const src = fileURLToPath(new URL('../src/', import.meta.url));
const sources = Object.fromEntries(
  (readdirSync(src, { recursive: true }) as string[])
    .filter((f) => f.endsWith('.ts'))
    .map((f) => [relative(src, src + f).split(sep).join('/'), readFileSync(src + f, 'utf8')]),
);

describe('architecture', () => {
  it('keeps each guarded write in its module', () => {
    expect(violations(sources)).toEqual([]);
  });

  it('would notice a write that moved elsewhere', () => {
    const stray = {
      'routes/a.ts': "await prisma.order.update({ where: { id }, data: { status: 'SENT' } });",
      'routes/b.ts': 'await tx.item.update({ where: { id }, data: { stock: 3 } });',
      'routes/c.ts': 'await payments.refund(ref, 100, id);',
    };
    expect(violations(stray).map((v) => v.split(':')[0])).toEqual(['routes/a.ts', 'routes/b.ts', 'routes/c.ts']);
  });
});
