# Production deployment (one VPS, Docker Compose)

Decided 2 Dec 2026: everything runs on the existing VPS (`/opt/shikkhaai`, deploy user over SSH),
in one Compose project (`docker-compose.prod.yml`):

| Service | Image | Reached at |
| --- | --- | --- |
| `nginx` | nginx:1.27 | host port `${NGINX_PORT:-8080}` → `/api/` to `api`, everything else to `web` |
| `api` | `ghcr.io/amitavrchy/education-backend` | `http://api:4000` (internal) |
| `ai` | `ghcr.io/amitavrchy/education-ai` | `http://ai:8100` (internal; outbound to Gemini) |
| `web` | `ghcr.io/amitavrchy/education-frontend` | `http://web:3000` (internal) |
| `postgres` | postgres:17 (volume `postgres_data`) | internal only |
| `redis` | redis:7 (volume `redis_data`) | internal only |

Ports 80/443 on this VPS belong to the CodeSaucer portfolio's Caddy, so HTTPS is added there
(see "HTTPS" below). Browsers need HTTPS for the microphone (pronunciation, speaking exam) and
for push notifications.

## Releases

Each repo deploys itself on a push to `main` (feature branches never deploy):

- `education-backend` → `deploy/deploy.sh`: API image + migrations, then the whole stack.
- `education-ai` → `deploy/deploy-service.sh ai <sha>`
- `education-frontend` → `deploy/deploy-service.sh web <sha>` (the `NEXT_PUBLIC_*` values are
  baked into the image at build time from the repo's Actions **variables**).

The pinned images live in `/opt/shikkhaai/.deploy.env` (`API_IMAGE`, `AI_IMAGE`, `WEB_IMAGE`).
A release that fails its health check is rolled back automatically.

## One-time setup

1. **GitHub** (all three repos): secrets `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`
   (copy the backend's), and an environment named `production`.
   `education-frontend` also needs the variables `NEXT_PUBLIC_APP_URL` and `NEXT_PUBLIC_API_URL`.
2. **GHCR access:** in each package's settings (`education-ai`, `education-frontend`) give the
   `education-backend` repository read access (or make the packages public), so a backend release
   can pull them.
3. **First release order:** merge/push `education-ai` and `education-frontend` first (so their
   images exist), then `education-backend`.
4. **Server files** in `/opt/shikkhaai` (mode 600, owned by the deploy user): `.env`, `ai.env`,
   optionally `web.env`, and `secrets/fcm-service-account.json`. Templates below.
5. **Backups:** add a nightly `pg_dump` cron (below) and copy the dumps off the server.

## Env checklist

### `/opt/shikkhaai/.env` (API + Compose)

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` (also forced by Compose) |
| `FRONTEND_URL` | `https://<domain>` |
| `CORS_ORIGINS` | `https://<domain>` |
| `TRUST_PROXY` | `true` |
| `SWAGGER_ENABLED` | `false` (or protect `/api/docs`) |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | strong random password |
| `DATABASE_URL` | `postgresql://<user>:<password>@postgres:5432/<db>?schema=public` |
| `REDIS_HOST` / `REDIS_PASSWORD` | `redis` / strong random password |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | two different 48-byte random strings |
| `AUTH_DEMO_MODE` | `false` (enforced) |
| `SEED_ON_EMPTY` / `SEED_MODE` | `true` / `catalog` (demo is refused in production) |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | the owner's login; 12+ chars; change after first sign-in |
| `AI_PROVIDER` / `AI_SERVICE_URL` | `service` / `http://ai:8100` |
| `AI_SERVICE_KEY` | 32+ random chars, **same** as in `ai.env` |
| `EMAIL_PROVIDER` / `RESEND_API_KEY` / `EMAIL_FROM` | `resend` / key / an address on a domain verified in Resend |
| `SMS_PROVIDER` | needs a Bangladeshi SMS gateway adapter before phone sign-up works (`console` is refused) |
| `PUSH_PROVIDER` / `FCM_SERVICE_ACCOUNT` | `fcm` / the service-account JSON (or base64 of it) |
| `STORAGE_PROVIDER` | `s3` with R2/S3 (`STORAGE_ENDPOINT`, `STORAGE_BUCKET`, keys); `local` only keeps files in the `storage_data` volume |
| `PAYMENT_PROVIDER` | `manual`; add the bKash/Nagad numbers in Admin → Subscriptions |
| `NGINX_PORT` | `8080` (Caddy proxies to it) |

### `/opt/shikkhaai/ai.env` (AI service)

| Variable | Value |
| --- | --- |
| `AI_LLM` | `gemini` |
| `GEMINI_API_KEY` | key of a **billed** Google AI Studio / Vertex project (the free tier runs out daily) |
| `GEMINI_MODEL`, `GEMINI_FAST_MODEL`, `GEMINI_EMBEDDING_MODEL`, `GEMINI_TTS_MODELS`, `GEMINI_FALLBACK_MODELS` | as in `education-ai/.env.example` |
| `AI_SERVICE_KEY` | same value as the API's |

### `education-frontend` build (GitHub Actions variables)

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | `https://<domain>` |
| `NEXT_PUBLIC_API_URL` | `https://<domain>/api/v1` |
| `NEXT_PUBLIC_SUPPORT_EMAIL`, `NEXT_PUBLIC_SUPPORT_PHONE` | optional |

`NEXT_PUBLIC_USE_MOCK_API` is fixed to `false` in the Dockerfile.

### Flutter release

`education-flutter/scripts/build-release.sh` with `API_BASE_URL=https://<domain>/api/v1`.

## HTTPS (Caddy on the same VPS)

Point the domain's DNS A record at the VPS and add to the existing Caddyfile:

```caddy
shikkha.example.com {
    encode gzip zstd
    reverse_proxy 127.0.0.1:8080
}
```

`caddy reload` fetches the certificate. Then set the URLs above to `https://shikkha.example.com`.

## Backups

```cron
# /etc/cron.d/shikkhaai-backup — nightly at 03:30 Dhaka, keep 14 days
30 3 * * * deploy cd /opt/shikkhaai && docker compose --project-name shikkhaai -f docker-compose.prod.yml exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > backups/db-$(date +\%F).dump && find backups -name 'db-*.dump' -mtime +14 -delete
```

Copy `backups/` off the server (R2 bucket, rclone) — a dump on the same disk is not a backup.

## First start

1. `docker compose … up -d` (done by the backend release). On the empty database the API loads the
   catalog and the super admin.
2. Sign in as `SEED_ADMIN_EMAIL`, change the password, turn on 2FA.
3. Load real content from a machine that can reach the API:
   `API=https://<domain>/api/v1 PASSWORD=… scripts/ingest-nctb.sh` then approve the review step in
   Admin → Books, then `scripts/ingest-nctb-questions.sh` (needs `DATABASE_URL` too, e.g. through
   an SSH tunnel to the server's Postgres).
