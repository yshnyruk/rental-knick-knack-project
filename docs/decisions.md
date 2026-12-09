# Decisions

Choices made with the user that the other documents don't carry, newest facts included. Where one differs from another document, this one applies.

## Decisions made with the user (not in the docs)

- Stack: React, Node.js, Postgres; the rest was my choice.
- Integrations: mocks for development. Real plata by mono and SMTP adapters exist; Nova Post is still a mock.
- Payments are **plata by mono** (monobank acquiring), not LiqPay (decided 2026-12-07). No ПРРО is connected, so no basket/fiscal data is sent. C-06 has one «Сплатити» button instead of the design's Apple Pay / Google Pay / card buttons: monobank's hosted page offers all methods and can't be limited to one; card details are never entered on our site. A payment keeps one payable invoice (`Payment.providerRef`). The customer returns with `?returned=1`, and the page polls `GET /payments/:id?sync=1`, which asks monobank for the status if the callback hasn't arrived. The invoice `validity` ends with the hold (BR-28).
- Sign-in (customer and owner) is by a 6-digit code sent by **email only** (free via Gmail SMTP), not Viber/SMS. The owner signs in with `OWNER_EMAIL`. An account is keyed by the verified, lowercase email, which can't be changed. Limits (`services/auth.ts`): customers 10 codes per hour, 10 guesses per code, code valid 10 min, resend after 30 s; the owner 20 codes per hour, 10 guesses, 15 min, 15 s.
- **Contact details belong to each booking and order** (`services/customers.ts`, 2026-12-08; replaces matching guest records by phone and email). Name, phone and email are stored as given and a later booking or profile edit never changes them. Guests have no record. A booking entered without an email sends nothing, even if that phone gave one before. An account shows every booking and order carrying its email, including ones made while signed out or entered by the owner; a phone proves nothing and claims nothing. A signed-in customer books with their sign-in email; their profile name and phone only prefill forms. The migration left the email blank on bookings the owner had entered, since it might not have been typed by them (no real customers yet).
- **Guest links** (2026-12-08): the link alone is still enough to see and change a booking or order. No email code before cancelling and no expiry. Instead: link, payment and return-photo addresses are redacted from API and Caddy logs (`lib/privacy.ts`, `deploy/Caddyfile`); API answers are `no-store`; guest pages get no name or phone (delivery recipient included) and a masked email; the owner's return screen says to confirm a refund card by phone, since anyone holding the link can file the return.
- **Misuse of checkout without sign-in** (2026-12-08): names are restricted (BR-55), unpaid holds are canceled silently (FR-59), cash on pickup is capped (BR-56), and one IP may place 15 bookings and orders per hour. No CAPTCHA and no email code before ordering; add a CAPTCHA only if abuse happens. Return photos are accepted only while the order can be returned. Every public write names its guard in `routes/limits.ts`, or the API doesn't start.
- **Sessions** (`services/sessions.ts`, 2026-12-08): a session stores the proved email and the role is decided on each request, so changing `OWNER_EMAIL` ends the old owner's access. Sessions last 60 days; the owner's also ends after 14 days unused, and the owner can sign out everywhere (O-16). Only the newest sign-in code works. A customer signing out also forgets the contact details kept on the device for prefilling.
- **Return photos** (BR-57, 2026-12-08): deleted by the hourly job, from the disk and the request. Nightly backups still hold them until they expire (14 days by default, `deploy/backup.sh`).
- Sign-in brute force: per-IP limits (60 codes and 60 guesses per hour, in memory) on top of the per-address limits. No daily lockout per email: anyone knowing `OWNER_EMAIL` could use it to lock the owner out, and every attempt mails the owner a code anyway.
- Refunds (`services/refunds.ts`, 2026-12-07): code that owes money only calls `createRefund`; the scheduled job is the single sender (up to 15 s later). The provider adapter looks a refund up by our id before sending, so a failed or unknown attempt can be retried (BR-30); a refund still processing is rechecked without using up an attempt.
- The payment of a hold (`services/payments.ts`, 2026-12-07): an unpaid booking or order can only be paid or canceled whole (BR-54; the per-costume cancel button is hidden). Before a hold expires the shop asks monobank: paid within the hold (by the invoice's time, even if the callback comes later) confirms it; still processing or unreachable keeps the hold for up to an hour. Invoices of canceled payments are withdrawn by the job.
- **Messages are email only** (2026-12-03): no automatic Viber/SMS (TurboSMS was removed: it costs money). Customers and the owner (`OWNER_EMAIL`) get every MT by email. Email is required on website checkouts; the owner may enter a booking without one, and that customer gets no messages. The shop's Viber/Telegram contact links (O-16, contact sheet) stay: customers write to the owner by hand.
- Kept the design extras the docs lack: planned arrival time slots (C-06·1), extra filters and sorting, return reason/comment/photos and return method, contact sheet.
- Card-transfer refunds for cash-paid returns: the card number is AES-GCM encrypted (`CARD_ENCRYPTION_KEY`), shown only to the owner, and erased when the money is marked returned or the request is rejected.
- COD TBD (BR-53): on a partial cancel the prepayment is kept as paid, but capped at the new total and the excess refunded; the prepayment is never more than the order total.
- Pickup orders expire at the end of (order day + 3 days), Kyiv time.
- FR-50 (owner cancels because the stock count was wrong): refund, and set the canceled items' stock to **0** rather than restoring it.
- Knick-knack editor: it sends the count it was opened with. An untouched count is left alone, and a changed one is refused if orders moved the stock meanwhile, because only the owner knows whether they meant "add" or "there are this many".

## Defaults chosen during the build (change if the user disagrees)

- New pickup/return times apply to existing bookings too (UC-08); only amounts are snapshotted per booking (BR-18).
- MT-05 is not sent when an unpaid website hold expires; it is sent for owner-entered bookings, which already got MT-01.
- Owner-entered bookings don't send MT-04 to the owner.
- A refund of a fee the owner marked as paid can't go through the provider: it becomes a "manual" refund shown in O-10.
- The site sends a Content-Security-Policy (deploy/Caddyfile): its own files and Google Fonts only. Anything loaded from elsewhere must be added there. The browser tests send the same policy (they read it from the Caddyfile); `npm run dev` doesn't.
- Order numbers start at 1001. "Busy" costume tiles stay clickable, so a customer can pick another day.
- The pickup button (Видано) appears only from the booked day onward.

## Not done yet

- Production with mock providers can't take online payments or deliver sign-in codes without SMTP (`/api/dev` is off in prod).
- Nova Post API, and the branch/city lookup from the post service API.
- plata was checked against the live API with a test token (2026-12-07): invoice create/status/remove, a card payment, partial refunds. Learned: a repeated refund `extRef` **pays again**; an invoice reads `reversed` after any refund; a removed invoice reads `expired`. On evvv.store (test token, 2026-12-08) the signed callback and a refund worked; a declined card and the retry worked locally. Not yet checked: Apple Pay / Google Pay (not offered with a test token).
- Photo storage beyond local disk; image resizing.
- Business name is "Evvv" (was the placeholder "НАЗВА"; the design CSS file keeps the name nazva.css). Address and contacts are placeholders, editable in O-16.
