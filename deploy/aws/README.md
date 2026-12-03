# ShikkhaAI on AWS EC2 (eu-north-1)

Host: `ec2-user@16.192.185.86` (`ec2-16-192-185-86.eu-north-1.compute.amazonaws.com`). It runs Amazon Linux 2023 on a t3.small: 2 GB RAM, 2 GB swap and an 8 GB disk.
The whole stack runs with Docker Compose in `/opt/shikkhaai`.

| Service | Image | Reached at |
|---|---|---|
| caddy | `caddy:2-alpine`, HTTPS (Let's Encrypt) for `16-192-185-86.sslip.io` | ports 80, 443 |
| web | `ghcr.io/amitavrchy/education-frontend:<sha>` | `/` |
| api | `ghcr.io/amitavrchy/education-backend:<sha>` | `/api/v1/...`, docs at `/api/docs` |
| ai | `ghcr.io/amitavrchy/education-ai:<sha>` | internal `http://ai:8100`; public `/ai/health` only |
| postgres, redis | official images, data in Docker volumes | internal only |

**Public access needs the AWS security group (`launch-wizard-2`) to allow inbound TCP 80 and 443.**
Without them the site and the app cannot connect, and Caddy cannot get its certificate. SSH (22) must stay open for deploys.

## CI/CD (GitHub Actions, `.github/workflows/deploy.yml` in each repo)

- **Pull request:** checks only (typecheck/lint/tests).
- **Push to `main`:** checks, then the image `ghcr.io/amitavrchy/<repo>:<sha>`, then deploy over SSH:
  `deploy/deploy.sh <api|web|ai> <sha>` pulls the image and records it in `/opt/shikkhaai/.env`. It restarts only that service and waits for it to become healthy. If it does not, it rolls back to the previous image.
  After a successful release it removes unused images, because the disk is small.
- The backend workflow also uploads `docker-compose.yml`, `Caddyfile` and `deploy.sh` from this folder (the source of truth) and reloads Caddy.
- **Manual run** (Actions → deploy → Run workflow): deploys any branch.
- **Secrets** (in all three repos): `EC2_HOST`, `EC2_USER`, `EC2_SSH_KEY` and `EC2_KNOWN_HOSTS`.
  `EC2_SSH_KEY` is a dedicated deploy key (`github-actions-deploy@shikkhaai` in `~/.ssh/authorized_keys`), not the AWS `ai-tutor.pem`. Remove that line to revoke it.
- **Web build variables** (education-frontend → Settings → Variables): `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_APP_URL`.

## Server files (never committed)

- `env/api.env` (backend), `env/ai.env` (AI service) and `env/db.env` (Postgres/Redis passwords) are all chmod 600.
- `.env` holds the image tag per service, written by `deploy.sh`.
- `backup/` holds the hand-made setup from 30 Nov and `api.env` before 3 Dec.

Settings in use:
- Mail: Gmail SMTP, with `EMAIL_PROVIDER=smtp` and `SMTP_*`.
- Email verification: `AUTH_EMAIL_VERIFICATION=required`.
- Seeding: `SEED_ON_EMPTY=false`, because the database is live.
- AI: Gemini, with `GEMINI_BACKUP_API_KEY` as the backup key.

## Everyday commands

```bash
cd /opt/shikkhaai
sudo docker compose ps
sudo docker compose logs -f api               # api | web | ai | caddy | postgres | redis
sudo docker compose up -d --force-recreate api   # after editing env/api.env
curl -s localhost/api/v1/health/ready; curl -s localhost/ai/health
# roll back by hand: put an older tag in .env (API_IMAGE=...), then
sudo docker compose up -d --no-deps api
```

Migrations run when the api container starts (`prisma migrate deploy`).

Backup:
`sudo docker compose exec -T postgres sh -c 'pg_dump -U $POSTGRES_USER $POSTGRES_DB' | gzip > ~/shikkhaai-$(date +%F).sql.gz`
