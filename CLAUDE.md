# CLAUDE.md

Costume rental + handmade knick-knack shop (Ukraine). Customer site (mobile-first) and an owner admin, one monorepo.

## Sources of truth

1. **[docs/](docs/README.md) win.** IDs: BP (processes), BR (rules), UC, FR, MT (message texts), E (entities). Cite them in code comments when a rule comes from them.
2. **[design/](design/) is reference only and has known problems.** Match its look; don't copy its mistakes. Screens: customer C-01…C-20, owner O-01…O-16. Its CSS lives in `web/src/styles/nazva.css`; app fixes go in `web/src/styles/app.css`, not in nazva.css.
3. When docs and design disagree, or a doc says TBD, ask the user one question at a time. Don't guess.

## Layout

```
server/                 Fastify API (TypeScript, ESM, Prisma 6)
  prisma/schema.prisma  data model (E-01…E-11); money in kopecks (Int); booking days are "YYYY-MM-DD" strings in Kyiv time
  prisma/seed.ts        demo data from the design; exports seed() for tests
  src/domain/           pure rules, no I/O (orderMoney.ts: cancellations, COD prepayment, refunds)
  src/services/         business logic: bookings, orders, returns, payments, refunds, messages (MT texts), auth, history
  src/integrations/     ports, mocks and real adapters: payments (plata by mono), messaging (email only: SMTP), post (Nova Post-shaped mock), storage (local disk). Picked by PAYMENT_PROVIDER / EMAIL_PROVIDER
  src/routes/           public.ts (catalog), customer.ts (token links), auth.ts, admin.ts (owner only), dev.ts (mock bank, outbox, parcels; not in prod)
  src/jobs/scheduler.ts in-process, idempotent: hold expiry, refund retries, no-shows, 3-day pickup expiry, tracking poll
  test/*.test.ts        unit; test/*.int.test.ts integration (real DB "nazva_test")
shared/wire.d.ts        types of what the API sends and the web reads; add response fields and statuses here
deploy/                 production: compose (Caddy + api + Postgres), deploy/backup/restore scripts, VPS bootstrap; see deploy/README.md
Dockerfile              targets `api` (migrates on start) and `web` (Caddy + static build)
.github/workflows/ci.yml  typecheck, unit + integration + browser tests, migration drift check, GHCR images, ssh deploy
web/                    React 19 + Vite + React Router 7 + TanStack Query
  src/customer/         C-xx screens;  src/admin/  O-xx screens (lazy chunk);  src/dev/  outbox page
  src/components/       ui.tsx (Sheet, Field, Toast, Countdown…), Icon.tsx (icons from the design), Calendar.tsx
  src/lib/              format.ts (money, Ukrainian dates), store.ts (basket/cart in localStorage)
```

## Commands

```bash
npm run db:up && npm run db:migrate && npm run db:seed   # Postgres in Docker, schema, demo data
npm run dev                  # API :3100 + web :5173 (Vite proxies /api and /uploads)
npm test                     # unit
npm run test:int -w server   # integration; needs DB nazva_test migrated
npm run typecheck            # server + web
npm run e2e                  # browser tests of checkout (e2e/); own DB nazva_e2e; once: npx playwright install chromium; stop `npm run dev` first
```

- The API runs on **3100**, because port 3000 is taken by VS Code Live Preview on this machine.
- Prisma is pinned to **6.x** (classic client, no driver adapters); TypeScript to 5.9. Web and root must share one Vite major version, or the plugin types clash.
- npm 11 blocks install scripts; Prisma engines download on `prisma generate` anyway.
- Production: one VPS, Docker Compose, deploy on push to `main` (deploy/README.md). Exactly one API instance (in-process jobs, local uploads). The API creates the Settings row on start (`ensureSettings`); the seed refuses `NODE_ENV=production`. `config.ts` refuses to start in production with `DEV_SHOW_OTP=true`, a zero card key, or a non-https `PUBLIC_URL`.
- Schema change: edit `schema.prisma`, run `npx prisma migrate dev --name <what>` in `server/`, then `migrate deploy` for `nazva_test`.

## Conventions

- UI text is Ukrainian; code and comments are English. Prices are shown in UAH; amounts travel as kopecks end to end.
- All cut-offs use Kyiv time via `server/src/lib/time.ts`. Never compare raw UTC dates for business rules.
- Messages are queued in an `Outbox` and flushed **after** the DB transaction commits. MT texts are verbatim from docs/08 in `services/messages.ts`.
- Every change to bookings, orders and return requests writes `ChangeLog` (FR-49) via `services/history.ts`.
- Change an existing booking, order or return request only through `changeBooking` / `changeOrder` (`services/changes.ts`): they lock the row, hand over the record read under the lock, and send queued messages after commit. Jobs re-check their own condition inside.
- Double booking is prevented by the `CostumeDayLock` unique index (costumeId, date), not by checks in code. Release the lock on cancel, swap, expiry and no-show.
- Knick-knack stock changes only through `services/stock.ts` (conditional decrement, no overselling). The owner's editor sends the count it was opened with: an untouched count is left alone, and a changed one is refused if orders moved the stock meanwhile.
- Customer pages are reached by unguessable access tokens (`/b/:token`, `/o/:token`), which serve as the guest link. Admin routes require the OWNER session; the owner signs in with `OWNER_EMAIL` + one-time code.
- New business rule → put the pure part in `src/domain/`, unit-test it, and cover the flow in `test/flows.int.test.ts`.

## Decisions made with the user (not in the docs)

- Stack: React, Node.js, Postgres; the rest was my choice.
- Integrations: mocks for development. Real plata by mono and SMTP adapters exist; Nova Post is still a mock.
- Payments are **plata by mono** (monobank acquiring), not LiqPay (decided 2026-12-07). No ПРРО is connected, so no basket/fiscal data is sent. C-06 has one «Сплатити» button instead of the design's Apple Pay / Google Pay / card buttons: monobank's hosted page offers all methods and can't be limited to one; card details are never entered on our site. A payment keeps one payable invoice (`Payment.providerRef`). The customer returns with `?returned=1`, and the page polls `GET /payments/:id?sync=1`, which asks monobank for the status if the callback hasn't arrived. The invoice `validity` ends with the hold (BR-28).
- Sign-in (customer and owner) is by a 6-digit code sent by **email only** (free via Gmail SMTP), not Viber/SMS. The owner signs in with `OWNER_EMAIL`. Accounts are keyed by the verified, lowercase email, which can't be changed; the phone is an editable contact detail and no longer unique. Signing in claims the latest guest record with that email; guest bookings match guest records by phone + email (phone alone only for owner-entered bookings without an email), never an account, and never overwrite a guest record's email (else knowing a phone would let anyone claim those bookings). Limits (`services/auth.ts`): customers 10 codes per hour, 10 guesses per code, code valid 10 min, resend after 30 s; the owner 20 codes per hour, 10 guesses, 15 min, 15 s.
- Sign-in brute force: per-IP limits (60 codes and 60 guesses per hour, in memory) on top of the per-address limits. No daily lockout per email: anyone knowing `OWNER_EMAIL` could use it to lock the owner out, and every attempt mails the owner a code anyway.
- Refunds (`services/refunds.ts`, 2026-12-07): code that owes money only calls `createRefund`; the scheduled job is the single sender (up to 15 s later). The provider adapter looks a refund up by our id before sending, so a failed or unknown attempt can be retried (BR-30); a refund still processing is rechecked without using up an attempt.
- The payment of a hold (`services/payments.ts`, 2026-12-07): an unpaid booking or order can only be paid or canceled whole (BR-54; the per-costume cancel button is hidden). Before a hold expires the shop asks monobank: paid within the hold (by the invoice's time, even if the callback comes later) confirms it; still processing or unreachable keeps the hold for up to an hour. Invoices of canceled payments are withdrawn by the job.
- **Messages are email only** (2026-12-03): no automatic Viber/SMS (TurboSMS was removed: it costs money). Customers and the owner (`OWNER_EMAIL`) get every MT by email. Email is required on website checkouts; the owner may enter a booking without one, and that customer gets no messages. The shop's Viber/Telegram contact links (O-16, contact sheet) stay: customers write to the owner by hand.
- Kept the design extras the docs lack: planned arrival time slots (C-06·1), extra filters and sorting, return reason/comment/photos and return method, contact sheet.
- Card-transfer refunds for cash-paid returns: the card number is AES-GCM encrypted (`CARD_ENCRYPTION_KEY`), shown only to the owner, and erased when the money is marked returned or the request is rejected.
- COD TBD (BR-53): on a partial cancel the prepayment is kept as paid, but capped at the new total and the excess refunded; the prepayment is never more than the order total.
- Pickup orders expire at the end of (order day + 3 days), Kyiv time.
- FR-50 (owner cancels because the stock count was wrong): refund, and set the canceled items' stock to **0** rather than restoring it.

## Defaults chosen during the build (change if the user disagrees)

- New pickup/return times apply to existing bookings too (UC-08); only amounts are snapshotted per booking (BR-18).
- MT-05 is not sent when an unpaid website hold expires; it is sent for owner-entered bookings, which already got MT-01.
- Owner-entered bookings don't send MT-04 to the owner.
- A refund of a fee the owner marked as paid can't go through the provider: it becomes a "manual" refund shown in O-10.
- Order numbers start at 1001. "Busy" costume tiles stay clickable, so a customer can pick another day.
- The pickup button (Видано) appears only from the booked day onward.

## Not done yet

- Production with mock providers can't take online payments or deliver sign-in codes without SMTP (`/api/dev` is off in prod).
- Nova Post API, and the branch/city lookup from the post service API.
- plata was checked against the live API with a test token (2026-12-07): invoice create/status/remove, a card payment, partial refunds. Learned: a repeated refund `extRef` **pays again**; an invoice reads `reversed` after any refund; a removed invoice reads `expired`. On evvv.store (test token, 2026-12-08) the signed callback and a refund worked; a declined card and the retry worked locally. Not yet checked: Apple Pay / Google Pay (not offered with a test token).
- Photo storage beyond local disk; image resizing.
- Business name is "Evvv" (was the placeholder "НАЗВА"; the design CSS file keeps the name nazva.css). Address and contacts are placeholders, editable in O-16.
