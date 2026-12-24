# Deployment

Three things run: the **API** (one Node process), the **console and public site** (one Next.js process) and
**PostgreSQL**. Files go to an S3-compatible bucket. The mobile app is built by EAS; see [RELEASE.md](RELEASE.md).

| Address             | Goes to                                                                           |
| ------------------- | --------------------------------------------------------------------------------- |
| `api.your-domain`   | API, port 8787. Must allow WebSockets                                             |
| `admin.your-domain` | Console, port 3000. Consider limiting it to office addresses or a VPN             |
| `your-domain`       | The same Next.js process. Any host other than `ADMIN_HOST` gets only public pages |

## Settings

Every setting, where to get it and which file it goes in: [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md). Both programs
refuse to start, naming what is missing or wrong, if a production setting is absent.

## Three environments

| Environment | Where                                  | M-Pesa         | Data                                        |
| ----------- | -------------------------------------- | -------------- | ------------------------------------------- |
| Development | Your computer                          | Simulated      | `npm run seed`                              |
| Staging     | Its own server, `KIOSK_ENV=staging`    | Daraja sandbox | Made-up people only                         |
| Production  | Its own server, `KIOSK_ENV=production` | Daraja live    | Real customers. Never copy it anywhere else |

Each has its own database, bucket, keys and secrets. Staging accepts the test code, so don't put real people in it.

## Set up a server

For each of staging and production you need an Ubuntu 24.04 server with 2 GB of memory (4 GB if the database runs on it
too), and three DNS **A** records pointing at it: `api.`, `admin.` and the site itself. HTTPS certificates are fetched
and renewed by themselves once those names work.

For production, use a managed PostgreSQL, on a paid plan with point-in-time recovery, that accepts only this server's
address. The database in `compose.yml` is one machine: fine for staging, a single point of failure for real money.

1. Install Docker and open only the web and SSH ports:

```bash
curl -fsSL https://get.docker.com | sh
```

```bash
ufw allow OpenSSH && ufw allow 80,443/tcp && ufw allow 443/udp && ufw --force enable
```

2. Copy the `deploy` folder to `/srv/kiosk` on the server, and make the four settings files there:

```bash
rsync -a infrastructure/ root@your-server:/srv/kiosk/
```

```bash
cd /srv/kiosk && cp deploy.env.example deploy.env && cp backup.env.example backup.env && cp api.production.env.example api.env && cp console.production.env.example console.env && chmod 600 *.env
```

On staging, copy the two `staging` examples instead. Fill them in with
[ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md). Once a version is on the server, check `api.env` with:

```bash
cd /srv/kiosk && docker compose --env-file deploy.env run --rm --no-deps api node dist/check-env.js
```

3. Put a version on it, one of the two ways below. The first run starts everything and prepares the database.
4. Create the first super admin. The password is shown once. Within 24 hours, choose “First time here?” on the
   sign-in page and scan the code with an authenticator app:

```bash
cd /srv/kiosk && docker compose --env-file deploy.env exec api node dist/create-admin.js --email you@example.com --name "Your Name" --role super_admin
```

5. Turn on backups, and practise a restore ([RUNBOOK.md](RUNBOOK.md)). Keep `backup.env` and `api.env` in a password
   manager too: without the passphrase no backup opens, and without `SESSION_PEPPER` staff can't sign in.

```bash
(crontab -l 2>/dev/null; echo '0 */6 * * * /srv/kiosk/backup.sh >> /var/log/kiosk-backup.log 2>&1') | crontab -
```

6. Sign in to the console, open System health, and draw the real delivery zones.
7. Work through [LAUNCH_READINESS.md](LAUNCH_READINESS.md).

Never run `npm run seed` in production. It refuses.

## Put a version live

`deploy.sh` backs up, brings the database up to date, starts the new version and waits until it is healthy. If it
isn't, it goes back to the old one by itself.

**From GitHub:** Actions → Deploy → Run workflow. It runs every check, builds the images and deploys them. Once, in
Settings → Environments, make `staging` and `production`, each with the variable `SSH_TARGET` (`root@your-server`) and
the secrets `SSH_KEY` and `SSH_KNOWN_HOST`. Give `production` a required reviewer. The server must also be able to read
the images: `docker login ghcr.io` there with a token that has only `read:packages`.

**By hand**, on the server, from a clone of the repository:

```bash
V=$(git rev-parse --short=12 HEAD) && docker build --target api --build-arg RELEASE=$V -t kiosk-api:$V . && docker build --target console -t kiosk-console:$V .
```

```bash
V=$(git rev-parse --short=12 HEAD) && SKIP_PULL=1 /srv/kiosk/deploy.sh kiosk-api:$V kiosk-console:$V
```

Go back one version:

```bash
/srv/kiosk/deploy.sh --back
```

Migrations only add, are recorded, and are skipped when already done. A database from before commission rules existed
takes the new launch rates; to keep each business's old rate, run `dist/migrate.js --keep-rates` first.

## Moving from the single app and single country

The old combined app was never in a store, so nothing on a phone has to move. On a server or computer that already ran it:

1. `npm run env:setup` copies `backend/.env`, `admin-web/.env` and `mobile/.env` to their new places. It never overwrites.
2. Take a backup, then run `npm run migrate` (`deploy.sh` does it for you). It marks existing records as Kenya's (history stays exactly as written and counts as Kenya's), gives the
   Mombasa estates their city and county, and adds the new indexes. Amounts, orders and ledger entries aren't changed.
3. Deploy the API and console first, then the apps. The old web and app addresses for a role no longer exist.

Going back: the older API ignores the new fields, so `deploy.sh --back` works as long as no second country has been opened.

## Limits to know about

- **Run one API process.** Live tracking keeps its connections in memory. Scheduled work and payments are safe with
  several, but live updates would reach only some people until a shared adapter for Socket.IO is added.
- The API sends money only after a person approves it, but scheduled batches are prepared by the running process. If it
  is down at 21:00, they are prepared when it starts again the same day.
- Set a lifecycle rule on the bucket only if it never touches `document/` or `proof/`.
