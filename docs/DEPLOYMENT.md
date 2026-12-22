# Deployment

Three things run: the **API** (one Node process), the **console and public site** (one Next.js process) and
**MongoDB**. Files go to an S3-compatible bucket. The mobile app is built by EAS; see [RELEASE.md](RELEASE.md).

| Address             | Goes to                                                                           |
| ------------------- | --------------------------------------------------------------------------------- |
| `api.your-domain`   | API, port 8787. Must allow WebSockets                                             |
| `admin.your-domain` | Console, port 3000. Consider limiting it to office addresses or a VPN             |
| `your-domain`       | The same Next.js process. Any host other than `ADMIN_HOST` gets only public pages |

## Settings

Copy each `.env.example`. Never commit a filled one. Both programs refuse to start, naming what is missing, if a
production setting is absent.

### API (`apps/api/.env`)

| Name                                                         | Production          | What it is                                                                                   |
| ------------------------------------------------------------ | ------------------- | -------------------------------------------------------------------------------------------- |
| `KIOSK_ENV`                                                  | `production`        | Turns off the test code, simulated payments and test buttons                                 |
| `PORT`, `LOG_LEVEL`                                          | optional            | 8787 and `info`                                                                              |
| `MONGODB_URI`                                                | required            | Must be a replica set (Atlas is). Orders and money use transactions                          |
| `CORS_ORIGINS`                                               | the console address | Needed for live deliveries in the console                                                    |
| `TRUST_PROXY_HOPS`                                           | usually 1           | Proxies in front of the API. Wrong values break rate limits                                  |
| `SESSION_PEPPER`                                             | required, 32+       | Protects sessions, codes and authenticator keys. **Back it up; changing it locks staff out** |
| `ADMIN_SERVICE_TOKEN`                                        | required, 32+       | Same value on the console                                                                    |
| `DARAJA_ENV`                                                 | `production`        |                                                                                              |
| `DARAJA_CONSUMER_KEY`, `DARAJA_CONSUMER_SECRET`              | required            | From your Daraja app                                                                         |
| `DARAJA_SHORTCODE`, `DARAJA_PASSKEY`                         | required            | The Paybill that collects                                                                    |
| `DARAJA_CALLBACK_BASE_URL`                                   | required, https     | The API's public address                                                                     |
| `MPESA_CALLBACK_SECRET`                                      | required, 32+       | Secret part of the callback addresses. Letters and digits only                               |
| `DARAJA_INITIATOR`, `DARAJA_SECURITY_CREDENTIAL`             | required            | The API operator that sends money                                                            |
| `DARAJA_PAYOUT_SHORTCODE`                                    | optional            | If payouts leave from another shortcode                                                      |
| `AT_API_KEY`, `AT_USERNAME`                                  | required            | Africa's Talking                                                                             |
| `AT_SENDER_ID`                                               | recommended         | A registered sender name                                                                     |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | required            | A **private** bucket                                                                         |
| `S3_REGION`                                                  | optional            | `auto` for R2, the real region for S3                                                        |
| `REVIEW_LOGINS`                                              | during review only  | See [APP_REVIEW.md](APP_REVIEW.md)                                                           |
| `ALERT_WEBHOOK_URL`, `ALERT_PHONES`                          | one is required     | Who hears about problems: a chat webhook, and phones for critical ones                       |
| `HEARTBEAT_URL`                                              | recommended         | Called every minute, so an outside service notices if the API is down                        |
| `RELEASE`                                                    | set by the image    | The version shown by `/health` and System health                                             |
| `UPLOAD_DIR`, `PUBLIC_API_URL`                               | not used            | Development without a bucket                                                                 |

Make a secret with:

```bash
openssl rand -hex 32
```

Make `DARAJA_SECURITY_CREDENTIAL` from the initiator's password and the production certificate that you download from the
Daraja portal. This asks for the password without saving it:

```bash
read -rs P && printf %s "$P" | openssl pkeyutl -encrypt -certin -inkey ProductionCertificate.cer -pkeyopt rsa_padding_mode:pkcs1 | base64 | tr -d '\n'
```

### Console (`apps/admin/.env`)

| Name                   | Production      | What it is                                                   |
| ---------------------- | --------------- | ------------------------------------------------------------ |
| `KIOSK_ENV`            | `production`    | Hides the test banner                                        |
| `API_URL`              | required        | Where this server reaches the API. A private address is fine |
| `LIVE_URL`             | required, https | The API's public address, for live deliveries                |
| `ADMIN_SESSION_SECRET` | required, 32+   | Seals the session cookie                                     |
| `ADMIN_SERVICE_TOKEN`  | required        | Same as the API                                              |
| `ADMIN_HOST`           | required        | For example `admin.kiosk.co.ke`                              |
| `TRUST_PROXY_HOPS`     | usually 1       |                                                              |
| `SUPPORT_EMAIL`        | recommended     | Shown on the support page. Google Play also asks for one     |

### Mobile build

| Name                          | What it is                                                              |
| ----------------------------- | ----------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_URL`         | The API's https address. A production build stops without it            |
| `EXPO_PUBLIC_SITE_URL`        | The public site's https address, for the privacy policy                 |
| `EXPO_PUBLIC_KIOSK_ENV`       | Set by each EAS profile                                                 |
| `EAS_PROJECT_ID`              | From `eas init`. Push notifications need it                             |
| `GOOGLE_MAPS_ANDROID_API_KEY` | Optional. Restrict it to `co.ke.kiosk.app` and your signing certificate |

`EXPO_PUBLIC_` values are inside the app and readable by anyone. Never put a secret there.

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

For production, use a managed MongoDB such as Atlas, in a paid tier with backups, that accepts only this server's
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
rsync -a deploy/ root@your-server:/srv/kiosk/
```

```bash
cd /srv/kiosk && cp deploy.env.example deploy.env && cp backup.env.example backup.env && touch api.env console.env && chmod 600 *.env
```

Fill `api.env` and `console.env` from the tables above, without quotes. `PORT`, `TRUST_PROXY_HOPS`, `API_URL`,
`LIVE_URL` and `ADMIN_HOST` are set for you.

3. Put a version on it, one of the two ways below. The first run starts everything and prepares the database.
4. Create the first super admin. The password and authenticator key are shown once:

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

## Limits to know about

- **Run one API process.** Live tracking keeps its connections in memory. Scheduled work and payments are safe with
  several, but live updates would reach only some people until a shared adapter for Socket.IO is added.
- The API sends money only after a person approves it, but scheduled batches are prepared by the running process. If it
  is down at 21:00, they are prepared when it starts again the same day.
- Set a lifecycle rule on the bucket only if it never touches `document/` or `proof/`.
