# CLAUDE.md

Costume rental + handmade knick-knack shop (Ukraine). Customer site (mobile-first) and an owner admin, one monorepo.

## Sources of truth

1. **[docs/](docs/README.md) win.** IDs: BP (processes), BR (rules), UC, FR, MT (message texts), E (entities). Cite them in code comments when a rule comes from them. The glossary is `docs/glossary.md` and decisions go in `docs/decisions.md` (no `GLOSSARY.md`, no `docs/adr/`).
2. **[design/](design/) is reference only and has known problems.** Match its look; don't copy its mistakes. Screens: customer C-01…C-20, owner O-01…O-16. Its CSS lives in `web/src/styles/nazva.css`; app fixes go in `web/src/styles/app.css`, not in nazva.css.
3. When docs and design disagree, or a doc says TBD, ask the user one question at a time. Don't guess.

## Layout

```
server/                 Fastify API (TypeScript, ESM, Prisma 6)
  prisma/schema.prisma  data model (E-01…E-11); money in kopecks (Int); booking days are "YYYY-MM-DD" strings in Kyiv time
  prisma/seed.ts        demo data from the design; exports seed() for tests
  src/domain/           pure rules, no I/O (orderMoney.ts: cancellations, COD prepayment, refunds)
  src/services/         business logic: bookings, orders, holds (what payments sees of a booking or order), returns, payments, refunds, messages (MT texts), auth, history
  src/integrations/     ports, mocks and real adapters: payments (plata by mono; the mock is the real adapter on a fake bank, `fakeBank.ts`, page at /dev/bank), messaging (email only: SMTP), storage (local disk). Picked by PAYMENT_PROVIDER / EMAIL_PROVIDER. No post-service integration: the owner ships by hand and the delivery charge is her price table (`domain/deliveryRates.ts`)
  src/routes/           public.ts (catalog), customer.ts (token links), auth.ts, admin.ts (owner only), dev.ts (mock bank, outbox, parcels; not in prod)
  src/jobs/scheduler.ts in-process, idempotent: hold expiry, refund retries, no-shows, 3-day pickup expiry
  test/*.test.ts        unit; test/*.int.test.ts integration, one file per flow on test/harness.ts (real DB "nazva_test")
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
npm run test:plata -w server # payment contract against real monobank: needs MONO_TEST_TOKEN (a TEST token), you pay one invoice by hand. The same contract runs against the fake bank in `npm test`
npm run test:int -w server   # integration; creates and migrates DB nazva_test itself (needs db:up)
npm run typecheck            # server + web
npm run e2e                  # browser tests (e2e/): checkout, and every page opened directly; own DB nazva_e2e; Playwright's headless Chromium (chromium-headless-shell); stop `npm run dev` first
npm run e2e:serve            # that same app, for looking at by hand; then `npm run e2e:walk` opens every page in Playwright's headless Chromium (see e2e/walk-pages.mjs)
```

- Env files (`server/.env`, `deploy/.env*`) hold secrets: list keys with `cut -d= -f1 server/.env` and leave values unprinted. `.env.example` is safe to read. Docker Desktop must be running for `db:up`.
- Run `npm ci` before anything: without `node_modules`, `npx prisma` downloads another major version.
- The API runs on **3100**, because port 3000 is taken by VS Code Live Preview on this machine.
- Browser checks use Playwright's own headless Chromium (`chromium-headless-shell`; if missing, `npx playwright install chromium-headless-shell`). Never start Dia or any other /Applications app as a browser or test target, headless included: no `executablePath` to it, no `puppeteer.launch`, no attach mode. Never open pages or HTML files with `open` or `open -g`.
- Prisma is pinned to **6.x** (classic client, no driver adapters); TypeScript to 5.9. Web and root must share one Vite major version, or the plugin types clash.
- npm 11 blocks install scripts; Prisma engines download on `prisma generate` anyway.
- Production: one VPS, Docker Compose, deploy on push to `main` (deploy/README.md). Exactly one API instance (in-process jobs, local uploads). The API creates the Settings row on start (`ensureSettings`); the seed refuses `NODE_ENV=production`. `config.ts` refuses to start in production with `DEV_SHOW_OTP=true`, a zero card key, or a non-https `PUBLIC_URL`.
- Schema change: edit `schema.prisma`, run `npx prisma migrate dev --name <what>` in `server/`.

## Conventions

- UI text is Ukrainian; code and comments are English. Prices are shown in UAH; amounts travel as kopecks end to end.
- All cut-offs use Kyiv time via `server/src/lib/time.ts`. Never compare raw UTC dates for business rules.
- Messages are queued in an `Outbox` and flushed **after** the DB transaction commits. MT texts are verbatim from docs/08 in `services/messages.ts`.
- Every change to bookings, orders and return requests writes `ChangeLog` (FR-49) via `services/history.ts`.
- Change an existing booking, order or return request through `changeBooking` / `changeOrder` (`services/changes.ts`). Jobs re-check their own condition inside.
- Double booking is prevented by the `CostumeDayLock` unique index (costumeId, date), not by checks in code. Release the lock on cancel, swap, expiry and no-show.
- Some writes are allowed in one module only (locked changes, stock, refunds, invoices): `server/test/architecture.test.ts` says which and why.
- Customer pages are reached by unguessable access tokens (`/b/:token`, `/o/:token`), which serve as the guest link. Admin routes require the OWNER session; the owner signs in with `OWNER_EMAIL` + one-time code.
- **The GitHub repository is public.** In commits, pull requests, test names and docs, describe a fix for a live security or money flaw without a recipe for exploiting it.
- New business rule → put the pure part in `src/domain/`, unit-test it, and cover the flow in the `test/<flow>.int.test.ts` it belongs to (bookings, orders, payments, refunds, access, returns, screens, concurrency); they share `test/harness.ts` (`setupFlows()`, `call`, `book`, `pay`, `ownerCookie`).

## Decisions already made

[docs/decisions.md](docs/decisions.md) records what was decided with the user where the other docs are silent, TBD or overridden, the defaults chosen during the build, and what is not done yet. **Read it before changing** payments, refunds, holds, sign-in, messages, cash on delivery, stock or pickup expiry, and before calling anything missing or wrong. Record new decisions there.
