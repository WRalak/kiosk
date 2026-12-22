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
| `EXPO_PUBLIC_KIOSK_ENV`       | Set by each EAS profile                                                 |
| `EAS_PROJECT_ID`              | From `eas init`. Push notifications need it                             |
| `GOOGLE_MAPS_ANDROID_API_KEY` | Optional. Restrict it to `co.ke.kiosk.app` and your signing certificate |

`EXPO_PUBLIC_` values are inside the app and readable by anyone. Never put a secret there.

## First deployment

1. Create the database, bucket and domains, and fill in the settings.
2. Build on a machine with Node 22.18 or newer:

```bash
npm ci && npm run build -w @kiosk/api -w @kiosk/admin
```

3. Prepare the database. This adds the delivery zones and is safe to repeat:

```bash
cd apps/api && node --env-file=.env dist/migrate.js && node --env-file=.env dist/setup.js
```

4. Create the first super admin. The password and authenticator key are shown once:

```bash
cd apps/api && node --env-file=.env dist/create-admin.js --email you@example.com --name "Your Name" --role super_admin
```

5. Start the API, then the console:

```bash
cd apps/api && node --env-file=.env dist/server.js
```

```bash
cd apps/admin && npm start
```

6. Check `https://api.your-domain/health/ready`, sign in to the console, and draw the real delivery zones.
7. Work through [GO_LIVE_FINANCE.md](GO_LIVE_FINANCE.md).

Do not run `npm run seed` in production. It refuses.

## Updates

Back up, deploy, run `node dist/migrate.js`, then restart the API and the console. Migrations are recorded and skipped
when already done. A database from before commission rules existed takes the new launch rates; run the migration with
`--keep-rates` to keep each business's old rate.

## Limits to know about

- **Run one API process.** Live tracking keeps its connections in memory. Scheduled work and payments are safe with
  several, but live updates would reach only some people until a shared adapter for Socket.IO is added.
- The API sends money only after a person approves it, but scheduled batches are prepared by the running process. If it
  is down at 21:00, they are prepared when it starts again the same day.
- Set a lifecycle rule on the bucket only if it never touches `document/` or `proof/`.
