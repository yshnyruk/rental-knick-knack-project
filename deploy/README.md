# Production deploy (one VPS + Docker Compose)

```
Internet ──► Caddy (web image: React build, HTTPS, /api + /uploads proxy)
                └─► api (Node, migrations on start, in-process jobs)  ── uploads volume
                       └─► db (Postgres 17, not exposed)               ── dbdata volume
GitHub Actions: test → build images → push to GHCR → ssh deploy.sh <sha>
```

**Exactly one API container.** The scheduler (hold expiry, refunds, no-shows) runs in-process, and photos live on a local volume. Do not scale `api`.

## Files

| File | Where it runs | Purpose |
|------|---------------|---------|
| `../Dockerfile` | CI | `--target api` and `--target web` images |
| `docker-compose.prod.yml` | VPS: `/opt/nazva/docker-compose.yml` | the stack |
| `Caddyfile` | baked into the web image | HTTPS, SPA fallback, caching, security headers |
| `.env.production.example` | VPS: `/opt/nazva/.env` | secrets and settings |
| `deploy.sh` | VPS | backup, pull a tag, up, health check; goes back to the previous tag by itself if that fails; `rollback` |
| `backup.sh` / `restore.sh` | VPS | `pg_dump` + uploads tarball, optional rclone off-site |
| `bootstrap-vps.sh` | VPS, once, as root | Docker, firewall, `deploy` user, SSH hardening, backup cron |
| `../.github/workflows/ci.yml` | GitHub | typecheck, unit + integration tests, migration drift check, images, deploy |

## First-time setup

1. **VPS**: Ubuntu 24.04 with 2 GB RAM. Point the domain's DNS A record at it, and `www` too (A record or CNAME to the domain): Caddy redirects `www` to the bare domain.
2. Make a deploy key on your machine: `ssh-keygen -t ed25519 -f nazva_deploy -N ""`
3. On the VPS, as root: `bash bootstrap-vps.sh "$(cat nazva_deploy.pub)"`
4. On the VPS, as `deploy`: copy `.env.production.example` to `/opt/nazva/.env`, fill it in, then run `chmod 600 /opt/nazva/.env`.
   - `openssl rand -hex 24` for `POSTGRES_PASSWORD`, and `openssl rand -hex 32` for `CARD_ENCRYPTION_KEY`.
   - **Keep a copy of `CARD_ENCRYPTION_KEY` outside the server** (a password manager). Backups can't decrypt stored card numbers without it.
5. **GitHub** → Settings:
   - Secrets: `VPS_HOST`, `VPS_USER` (= `deploy`), `VPS_SSH_KEY` (contents of `nazva_deploy`), and `VPS_KNOWN_HOSTS` (output of `ssh-keyscan <host>`).
   - Variables: `DOMAIN`, and `DEPLOY_ENABLED=true` when you're ready to deploy.
   - Environments → `production`: optionally add yourself as a required reviewer, so every deploy waits for a click.
6. Push to `main`. The pipeline tests, builds and deploys. Caddy gets the TLS certificate on the first request.

The app creates its Settings row on first start, with the placeholder values from O-16. **Never run `npm run db:seed` against production.** It wipes every table, and it refuses to run when `NODE_ENV=production`.

## Day to day

| Task | How |
|------|-----|
| Deploy | merge to `main`. If the new version doesn't come up healthy, the previous one is put back and the workflow fails (images only: a migration it applied stays) |
| Redeploy or roll back to a given build | Actions → CI/CD → Run workflow → `tag` = a commit SHA |
| Roll back fast, on the server | `/opt/nazva/deploy.sh rollback` (only the images; restore the DB too if a migration broke it) |
| Logs | `docker compose logs -f api` (JSON; Caddy access log in `web`) |
| DB shell | `docker compose exec db psql -U nazva` |
| Backup now | `/opt/nazva/backup.sh` (also runs nightly at 03:15, and before every deploy) |
| Restore | `/opt/nazva/restore.sh backups/db-<stamp>.dump backups/uploads-<stamp>.tar.gz` |

Migrations run automatically when the API starts (`prisma migrate deploy`). They are forward-only, which is why `deploy.sh` takes a backup first. CI fails if `schema.prisma` changed without a migration.

## Providers

Set them in `/opt/nazva/.env`, then run `docker compose up -d api`. If a key is missing, the API refuses to start and names it in `docker compose logs api`.

| Provider | What to get | Settings |
|----------|-------------|----------|
| **plata by mono** (payments, refunds) | monobank internet acquiring for the shop's account. Copy the merchant token from web.monobank.ua. | `PAYMENT_PROVIDER=plata`, `MONO_TOKEN`, `MONO_MODE` (`test` or `live`: the API won't start without it) |
| **SMTP** (every message: sign-in codes, customer messages, owner notifications) | Free: a Gmail account with 2-Step Verification and an [app password](https://myaccount.google.com/apppasswords); host `smtp.gmail.com`, port 587, user and From = that Gmail address (about 500 emails a day). With your own domain, any mail service works; set SPF/DKIM or mail lands in spam. | `EMAIL_PROVIDER=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, and `OWNER_EMAIL` (the owner's sign-in address) |

**Test plata before going live.**
1. Start with a test token from https://api.monobank.ua. It moves no money, and the payment page shows no Apple Pay or Google Pay.
2. Book a costume and pay with any card number that passes the Luhn check, such as `4242 4242 4242 4242`. The booking should be confirmed.
3. Cancel the booking before the day and check that the refund shows as done in O-10.
4. Swap in the merchant token.

The callback URL is `https://<domain>/api/payments/callback`. The app sends it with every invoice, so nothing needs to be set in the monobank cabinet. Fiscal receipts are not sent: if a ПРРО is ever connected to the account, monobank will require item lists the shop doesn't send yet.

## Before real customers

- Sign in to the admin once, to check that the sign-in code arrives on the owner's phone.
- Off-site backups: set `BACKUP_RCLONE_REMOTE` (run `rclone config` as `deploy` first). Local backups don't survive losing the VPS.
- Uptime monitoring: point an external checker (UptimeRobot, Better Stack) at `https://<domain>/api/health`. It returns 503 when the DB is unreachable.
