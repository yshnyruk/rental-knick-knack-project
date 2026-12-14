# Evvv — costume rental & knick-knacks

Mobile-first website for a one-person shop: customers book children's costumes for a day and order handmade knick-knacks; the owner manages everything from a phone-first admin.

- Requirements: [docs/](docs/README.md) (source of truth)
- Design: [design/](design/) (customer C-01…C-20, owner O-01…O-16)

## Stack

| Part | Tech |
|------|------|
| API | Node.js, Fastify 5, Prisma 6, PostgreSQL 17, Zod |
| Web | React 19, Vite, React Router 7, TanStack Query |
| Tests | Vitest (unit + integration against a real database) |

Outside services are mocks shaped like real providers and can be swapped by config: payments (plata by mono) and email (SMTP). There is no post-service integration: checkout offers Nova Post, and the owner ships every parcel herself and enters the tracking number by hand. The shop messages customers and the owner by email only.

## Run locally

```bash
npm install
cp .env.example server/.env          # adjust OWNER_EMAIL if you like
npm run db:up                        # Postgres in Docker
npm run db:migrate                   # create tables
npm run db:seed                      # demo catalog from the design
npm run dev                          # API on :3100, web on :5173
```

- Customer site: http://localhost:5173
- Owner admin: http://localhost:5173/admin (sign in with `OWNER_EMAIL`, default `owner@example.com`; the code is shown on screen in dev)
- Dev tools: http://localhost:5173/dev shows every message the shop "sent" (including sign-in codes) and lets you move mock parcels along

In development, sign-in codes are also shown on the sign-in screen (`DEV_SHOW_OTP=true`). On the mock payment page, card `4000 0000 0000 0002` is declined; any other 16 digits succeed.

## Tests

```bash
npm test                                   # unit tests (money rules, Kyiv time, crypto)
docker compose exec db createdb -U nazva nazva_test   # once
DATABASE_URL=postgresql://nazva:nazva@localhost:5432/nazva_test npx prisma migrate deploy --schema server/prisma/schema.prisma
npm run test:int -w server                 # end-to-end flows through the HTTP API
npm run typecheck
```

## Deploy

One VPS with Docker Compose, deployed from GitHub Actions on every push to `main`. Setup and runbook: [deploy/README.md](deploy/README.md).
