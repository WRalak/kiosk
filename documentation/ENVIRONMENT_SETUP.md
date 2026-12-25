# Environment setup

Every key, secret, address and outside service KIOSK uses, and where to put it. A test fails if a setting is added to the
code without being added here and to the example files.

**Filling in a setting doesn't make a service work.** It must also be tried: see [LAUNCH_READINESS.md](LAUNCH_READINESS.md).

## Start here

1. Make the files. Files you already have are never changed:

```bash
npm run env:setup
```

2. On your own computer you may let KIOSK make its own random secrets. It fills only empty ones, only in development, and
   never makes up a key that belongs to another company:

```bash
npm run env:setup -- --secrets
```

3. Fill in what you have, then check. It prints names, never values:

```bash
npm run env:check
```

Write `NAME=value` with no spaces around `=`. Never paste a filled file into a chat, an email or GitHub.

## Which file

| Program                   | Development         | Staging                                                                     | Production                                                                     |
| ------------------------- | ------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Backend                   | `apps/backend/.env` | `/srv/kiosk/api.env`, from `infrastructure/api.staging.env.example`         | `/srv/kiosk/api.env`, from `infrastructure/api.production.env.example`         |
| Staff console and website | `apps/admin/.env`   | `/srv/kiosk/console.env`, from `infrastructure/console.staging.env.example` | `/srv/kiosk/console.env`, from `infrastructure/console.production.env.example` |
| Each phone app            | `apps/<app>/.env`   | Expo's `preview` environment, from `apps/<app>/.env.staging.example`        | Expo's `production` environment, from `apps/<app>/.env.production.example`     |
| Server and backups        | –                   | `/srv/kiosk/deploy.env` and `backup.env`                                    | The same two, on the production server                                         |

Staging and production are two servers. **Nothing is shared between them**: different database, bucket, M-Pesa app, SMS
key and secrets. KIOSK enforces two parts of this: live M-Pesa is refused outside production, and production refuses the
M-Pesa sandbox.

## What you must provide

| To                                     | You need                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------ |
| Run it on your computer                | `DATABASE_URL`, which `npm run db:up` fills in. KIOSK can make its own three secrets |
| Send real sign-in codes                | `AT_API_KEY`, `AT_USERNAME`                                                          |
| Take M-Pesa payments                   | The six `DARAJA_` and `MPESA_` settings marked "payments" below                      |
| Pay shops and riders, and refund       | `DARAJA_INITIATOR`, `DARAJA_SECURITY_CREDENTIAL`                                     |
| Keep photos and documents              | The four `S3_` settings                                                              |
| Send notifications                     | `EAS_PROJECT_ID`, and for Android `GOOGLE_SERVICES_JSON`                             |
| Show Google's map on Android           | `GOOGLE_MAPS_ANDROID_API_KEY`                                                        |
| Show streets on the console's live map | `GOOGLE_MAPS_BROWSER_KEY`                                                            |
| Hear about problems                    | `ALERT_WEBHOOK_URL` or `ALERT_PHONES`, and `HEARTBEAT_URL`                           |
| Launch                                 | All of these, `SUPPORT_PHONE`, `SUPPORT_EMAIL`, a domain and `BACKUP_` settings      |

## Backend

**Secret** means it must never leave the server. **Required** means production doesn't start without it.

| Name                         | Required                     | Secret | What it does                                                                                                                        | Where to get it                                            |
| ---------------------------- | ---------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `KIOSK_ENV`                  | Always                       | No     | `development`, `staging` or `production`. Production turns off the test code and simulated payments                                 | You choose                                                 |
| `PORT`                       | No, 8787                     | No     | Where the API listens. Set for you on a server                                                                                      | –                                                          |
| `LOG_LEVEL`                  | No, `info`                   | No     | `silent`, `error`, `warn`, `info` or `debug`                                                                                        | –                                                          |
| `DATABASE_URL`               | Always                       | Yes    | The PostgreSQL database, with its user and password. Must have `/kiosk` at the end, before any `?`                                  | [Database](#database-postgresql)                           |
| `CORS_ORIGINS`               | For live deliveries          | No     | Web pages allowed to call the API: the console's address                                                                            | Your domain                                                |
| `TRUST_PROXY_HOPS`           | No, 0. A server sets it to 1 | No     | Proxies in front of the API. A wrong number breaks the sign-in limits                                                               | –                                                          |
| `SESSION_PEPPER`             | Always                       | Yes    | Protects sessions, codes, PINs and staff authenticator keys. **Changing it locks every staff member out**                           | `openssl rand -hex 32`                                     |
| `ADMIN_SERVICE_TOKEN`        | Always                       | Yes    | Proves a request comes from the console. Must differ from `SESSION_PEPPER`                                                          | `openssl rand -hex 32`. The same value goes in the console |
| `ADMIN_SKIP_CODE`            | No. Development only         | No     | `true` lets staff sign in to the console without an authenticator code. Outside development the API won't start with it             | Leave empty                                                |
| `DARAJA_ENV`                 | Must be `production`         | No     | `sandbox` or `production` (real money)                                                                                              | –                                                          |
| `DARAJA_CONSUMER_KEY`        | Yes, payments                | Yes    | Signs in to Safaricom                                                                                                               | [M-Pesa](#m-pesa-safaricom-daraja)                         |
| `DARAJA_CONSUMER_SECRET`     | Yes, payments                | Yes    | The same                                                                                                                            | M-Pesa                                                     |
| `DARAJA_SHORTCODE`           | Yes, payments                | No     | The Paybill that collects. `174379` is Safaricom's public sandbox number                                                            | M-Pesa                                                     |
| `DARAJA_PASSKEY`             | Yes, payments                | Yes    | Signs each payment prompt                                                                                                           | M-Pesa                                                     |
| `DARAJA_CALLBACK_BASE_URL`   | Yes, payments                | No     | The API's public https address. Safaricom calls it. The callback, result and timeout paths are added                                | Your domain                                                |
| `MPESA_CALLBACK_SECRET`      | Yes, payments                | Yes    | A secret part of those addresses. Letters and digits only                                                                           | `openssl rand -hex 32`                                     |
| `DARAJA_INITIATOR`           | Yes, payouts                 | Yes    | The API operator that sends money                                                                                                   | M-Pesa                                                     |
| `DARAJA_SECURITY_CREDENTIAL` | Yes, payouts                 | Yes    | That operator's password, encrypted                                                                                                 | M-Pesa                                                     |
| `DARAJA_PAYOUT_SHORTCODE`    | No                           | No     | Only if money leaves from another shortcode                                                                                         | Safaricom                                                  |
| `AIRTEL_CLIENT_ID`           | No                           | Yes    | Airtel Money, one app for every country listed below                                                                                | [Other ways to pay](#other-ways-to-pay)                    |
| `AIRTEL_CLIENT_SECRET`       | No                           | Yes    | That app's secret                                                                                                                   | [Other ways to pay](#other-ways-to-pay)                    |
| `AIRTEL_COUNTRIES`           | No                           | No     | Where Airtel has approved the app, such as `KE,UG`                                                                                  | [Other ways to pay](#other-ways-to-pay)                    |
| `MTN_SUBSCRIPTION_KEY_UG`    | No                           | Yes    | MTN MoMo Collections in Uganda                                                                                                      | [Other ways to pay](#other-ways-to-pay)                    |
| `MTN_API_USER_UG`            | No                           | Yes    | The API user MTN gives you for Uganda                                                                                               | [Other ways to pay](#other-ways-to-pay)                    |
| `MTN_API_KEY_UG`             | No                           | Yes    | That user's key                                                                                                                     | [Other ways to pay](#other-ways-to-pay)                    |
| `MTN_SUBSCRIPTION_KEY_RW`    | No                           | Yes    | MTN MoMo Collections in Rwanda                                                                                                      | [Other ways to pay](#other-ways-to-pay)                    |
| `MTN_API_USER_RW`            | No                           | Yes    | The API user MTN gives you for Rwanda                                                                                               | [Other ways to pay](#other-ways-to-pay)                    |
| `MTN_API_KEY_RW`             | No                           | Yes    | That user's key                                                                                                                     | [Other ways to pay](#other-ways-to-pay)                    |
| `MTN_SUBSCRIPTION_KEY_GH`    | No                           | Yes    | MTN MoMo Collections in Ghana                                                                                                       | [Other ways to pay](#other-ways-to-pay)                    |
| `MTN_API_USER_GH`            | No                           | Yes    | The API user MTN gives you for Ghana                                                                                                | [Other ways to pay](#other-ways-to-pay)                    |
| `MTN_API_KEY_GH`             | No                           | Yes    | That user's key                                                                                                                     | [Other ways to pay](#other-ways-to-pay)                    |
| `PAYSTACK_SECRET_KEY_KE`     | No                           | Yes    | Cards in Kenya                                                                                                                      | [Other ways to pay](#other-ways-to-pay)                    |
| `PAYSTACK_SECRET_KEY_GH`     | No                           | Yes    | Cards and Telecel Cash in Ghana                                                                                                     | [Other ways to pay](#other-ways-to-pay)                    |
| `PAYSTACK_SECRET_KEY_NG`     | No                           | Yes    | Cards, bank transfers and USSD in Nigeria                                                                                           | [Other ways to pay](#other-ways-to-pay)                    |
| `AT_API_KEY`                 | Yes                          | Yes    | Sends SMS                                                                                                                           | [SMS](#sms-and-sign-in-codes-africas-talking)              |
| `AT_USERNAME`                | Yes                          | No     | Your Africa's Talking app's username. `sandbox` is refused in production                                                            | SMS                                                        |
| `AT_SENDER_ID`               | Recommended                  | No     | The name people see on the SMS                                                                                                      | SMS                                                        |
| `SMTP_URL`                   | No                           | Yes    | Sends email to staff: invitations, password links and warnings about odd sign-ins. Without it the console shows the link to pass on | [Email to staff](#email-to-staff)                          |
| `MAIL_FROM`                  | With the one above           | No     | Who the email comes from: `KIOSK <staff@your-domain>`                                                                               | Email to staff                                             |
| `ADMIN_URL`                  | With the one above           | No     | The console's address, used in the links: `https://<ADMIN_HOST>`                                                                    | Your domain                                                |
| `SITE_URL`                   | For links in recipients' SMS | No     | KIOSK's website, where someone who was sent an order follows it: `https://<SITE_HOST>`                                              | Your domain                                                |
| `S3_ENDPOINT`                | Yes                          | No     | The storage service's https address                                                                                                 | [Photos](#photos-and-documents-cloudflare-r2-or-s3)        |
| `S3_BUCKET`                  | Yes                          | No     | The **private** bucket                                                                                                              | Photos                                                     |
| `S3_ACCESS_KEY`              | Yes                          | Yes    | Opens the bucket                                                                                                                    | Photos                                                     |
| `S3_SECRET_KEY`              | Yes                          | Yes    | The same                                                                                                                            | Photos                                                     |
| `S3_REGION`                  | No, `auto`                   | No     | `auto` for R2; the real region for Amazon S3                                                                                        | Photos                                                     |
| `UPLOAD_DIR`                 | Development only             | No     | Folder for files when there is no bucket                                                                                            | –                                                          |
| `PUBLIC_API_URL`             | Development only             | No     | The API's address in links to those files. Set it to your computer's address to test on a phone                                     | –                                                          |
| `ALERT_WEBHOOK_URL`          | This or the next             | Yes    | A chat channel told about every problem                                                                                             | [Monitoring](#monitoring)                                  |
| `ALERT_PHONES`               | This or the one above        | No     | Up to 5 numbers texted about critical problems, with commas between                                                                 | Your staff                                                 |
| `HEARTBEAT_URL`              | Recommended                  | Yes    | Called each minute, so an outside service notices if KIOSK stops                                                                    | Monitoring                                                 |
| `REVIEW_LOGINS`              | During store review          | Yes    | Sign-ins for Apple's and Google's reviewers, with an end date                                                                       | [APP_REVIEW.md](APP_REVIEW.md)                             |
| `RELEASE`                    | Set by the image             | No     | The version shown on System health                                                                                                  | –                                                          |

`npm run simulate:delivery` also reads `API_URL` and `SECONDS` from the command line. It is for development only.

## Staff console and website

None of these reaches a browser, except the phone, the email and `LIVE_URL`, which are public anyway, and
`GOOGLE_MAPS_BROWSER_KEY`, which goes to signed-in staff only.

| Name                      | Required                | Secret           | What it does                                                        | Where to get it          |
| ------------------------- | ----------------------- | ---------------- | ------------------------------------------------------------------- | ------------------------ |
| `KIOSK_ENV`               | Always                  | No               | The same as the backend. Anything but production shows a banner     | –                        |
| `API_URL`                 | Always. Set on a server | No               | Where this server reaches the backend                               | –                        |
| `LIVE_URL`                | Yes. Set on a server    | No               | The backend's public https address, for live deliveries             | Your domain              |
| `ADMIN_SESSION_SECRET`    | Always                  | Yes              | Seals the staff cookie. Changing it signs all staff out             | `openssl rand -hex 32`   |
| `ADMIN_SERVICE_TOKEN`     | Always                  | Yes              | The same value as the backend's                                     | Copy it from the backend |
| `ADMIN_HOST`              | Yes. Set on a server    | No               | The console's host name. Other hosts get only the public pages      | Your domain              |
| `TRUST_PROXY_HOPS`        | No, 1                   | No               | Proxies in front of the console                                     | –                        |
| `GOOGLE_MAPS_BROWSER_KEY` | No                      | No, but limit it | Google's streets under the live map. Without it the map is a sketch | [Maps](#maps)            |
| `SUPPORT_PHONE`           | Yes                     | No               | Shown on the public pages. The placeholder is refused in production | Your support line        |
| `SUPPORT_EMAIL`           | Recommended             | No               | Shown on the support and privacy pages. Google Play asks for one    | Your support inbox       |

`STANDALONE` is set inside the Dockerfile only. `NODE_ENV` is set by the tools; don't set it yourself.

## Phone apps

`<app>` is `customer`, `business` or `rider`. Each has the same settings in its own file, but its own `EAS_PROJECT_ID`.

**All of these can be read by anyone who has the app.** That is normal for these values, and why no secret belongs here.

| Name                          | Required                                 | What it does                                                          | Where to get it                                   |
| ----------------------------- | ---------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------- |
| `EXPO_PUBLIC_KIOSK_ENV`       | Yes. `eas.json` sets it for cloud builds | The same as the backend. Production hides the test buttons            | –                                                 |
| `EXPO_PUBLIC_API_URL`         | Yes, https in staging and production     | The backend's address. On a real phone, not `localhost`               | Your domain                                       |
| `EXPO_PUBLIC_SITE_URL`        | Yes, https in staging and production     | The website, for the privacy policy                                   | Your domain                                       |
| `EXPO_PUBLIC_SUPPORT_PHONE`   | In production                            | The number people call for help. The same as `SUPPORT_PHONE`          | Your support line                                 |
| `EAS_PROJECT_ID`              | In staging and production                | Notifications and cloud builds                                        | `eas init`                                        |
| `GOOGLE_SERVICES_JSON`        | For Android builds                       | The path of Firebase's file. Without it Android gets no notifications | [Notifications](#notifications-expo-and-firebase) |
| `GOOGLE_MAPS_ANDROID_API_KEY` | No                                       | Google's map on Android. Without it the app draws a simple map        | [Maps](#maps)                                     |

## Server and backups

| Name                   | File         | Required                  | Secret | What it does                                                                         |
| ---------------------- | ------------ | ------------------------- | ------ | ------------------------------------------------------------------------------------ |
| `API_HOST`             | `deploy.env` | Yes                       | No     | The backend's host name, such as `api.your-domain`                                   |
| `ADMIN_HOST`           | `deploy.env` | Yes                       | No     | The console's                                                                        |
| `SITE_HOST`            | `deploy.env` | Yes                       | No     | The public website's                                                                 |
| `ACME_EMAIL`           | `deploy.env` | Yes                       | No     | Told if an https certificate can't be renewed                                        |
| `API_IMAGE`            | `deploy.env` | Written by `deploy.sh`    | No     | The version running                                                                  |
| `CONSOLE_IMAGE`        | `deploy.env` | Written by `deploy.sh`    | No     | The same                                                                             |
| `COMPOSE_PROFILES`     | `deploy.env` | No                        | No     | `database` runs PostgreSQL on the same server. Leave it empty with a hosted one      |
| `POSTGRES_PASSWORD`    | `deploy.env` | With that profile         | Yes    | `openssl rand -hex 24`                                                               |
| `BACKUP_PASSPHRASE`    | `backup.env` | Yes                       | Yes    | Encrypts backups: `openssl rand -hex 32`. **Without it no backup opens**             |
| `BACKUP_S3_URL`        | `backup.env` | Yes, for a copy elsewhere | No     | `https://<endpoint>/<bucket>`: a separate private bucket                             |
| `BACKUP_S3_REGION`     | `backup.env` | No, `auto`                | No     | As `S3_REGION`                                                                       |
| `BACKUP_S3_ACCESS_KEY` | `backup.env` | Yes                       | Yes    | A key that can add files but not delete them                                         |
| `BACKUP_S3_SECRET_KEY` | `backup.env` | Yes                       | Yes    | The same                                                                             |
| `DATABASE_ADMIN_URL`   | `backup.env` | With the restricted user  | Yes    | The address of the database's owner, for migrations, backups and restores. In quotes |
| `BACKUP_HEARTBEAT_URL` | `backup.env` | Recommended               | Yes    | Called after a good backup, so an outside service notices a missed one               |

`CADDY_IMAGE` and `POSTGRES_IMAGE` can replace the default images; you normally don't need them. GitHub's Deploy workflow
needs `SSH_TARGET`, `SSH_KEY` and `SSH_KNOWN_HOST`, set in GitHub: see [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md).

## Setting up each service

### Database (PostgreSQL)

**On your own computer** there is nothing to fill in. This starts a PostgreSQL that came with `npm install`, without Docker, and writes its address in
`apps/backend/.env` if there is none:

```bash
npm run db:up
```

It keeps running until `npm run db:down`, or until the computer restarts. Its data is in `apps/backend/.postgres`.

**A hosted one**, for staging and production, or if you prefer it:

1. Choose PostgreSQL 15 or newer. For production take a paid plan with point-in-time recovery, in or near Kenya's network. Make a separate one for each environment.
2. Make a database named `kiosk`. Copy its **direct** address. An address through a "transaction pooler" doesn't work: KIOSK sets time limits on each connection.
3. Let in only your server's address, if the provider can do that.
4. Write it in `api.env`, with a password of letters and digits only:

```
DATABASE_URL=postgresql://USER:PASSWORD@HOST/kiosk?sslmode=require
```

**In production, give the API a user that can't change history.** `npm run db:role` prints the SQL. As the owner of the database, after the first migration,
run it in `psql` or the provider's SQL page, and choose a password for `kiosk_api`. Put `kiosk_api` in `DATABASE_URL`, and the owner's address in `DATABASE_ADMIN_URL` in
`backup.env`. `deploy.sh` then migrates as the owner. After an update that adds a table of history, run the SQL again.

### M-Pesa (Safaricom Daraja)

1. At <https://developer.safaricom.co.ke>, sign up and create an app with **Lipa Na M-Pesa Sandbox** and **B2C/B2B**.
   Its page shows the consumer key and secret. The passkey and the test initiator are in the portal's test credentials.
2. Put them in the **staging** `api.env`, with `DARAJA_ENV=sandbox`. `DARAJA_CALLBACK_BASE_URL` must be reachable from the
   internet, so the sandbox can't call your own computer without a tunnel.
3. Encrypt the initiator's password with the certificate from the portal, the sandbox one for staging and the production
   one for production. This asks for the password without saving it:

```bash
read -rs P && printf %s "$P" | openssl pkeyutl -encrypt -certin -inkey Certificate.cer -pkeyopt rsa_padding_mode:pkcs1 | base64 | tr -d '\n'
```

4. Try it with `check-mpesa`: [GO_LIVE_FINANCE.md](GO_LIVE_FINANCE.md), section 3.
5. For real money, ask Safaricom to take your Paybill live, and to approve STK push, STK Query, B2C and B2B. You then get
   production keys and a production passkey. They go only in the production `api.env`.

The type of transaction is always `CustomerPayBillOnline`, which is for a Paybill. A Buy Goods Till as the **collecting**
number isn't supported.

### Other ways to pay

All optional. Each is off until every setting in its group is filled in, and the API refuses to start on half a group. The code follows each company's published API and is tested against stand-ins. **None has been tried with a real account yet**: make a small payment in each company's test system, then a real one, before switching it on in Settings.

- **Airtel Money**: make an app at developers.airtel.africa with the Collection product, and ask Airtel to approve it for each country. Test systems use Airtel's own test address by themselves.
- **MTN MoMo**: subscribe to Collections at momodeveloper.mtn.com for a test key. Real keys come from MTN in each country.
- **Paystack**: the secret key from the dashboard's API page. `sk_live_` works only in production, `sk_test_` everywhere else.

Give each company this address for its messages, with your own API address, country and `MPESA_CALLBACK_SECRET`: `https://<api>/v1/payments/hooks/<airtel|mtn|paystack>/<country>/<secret>`. A message only makes KIOSK go and ask the company itself.

Refunds and payouts by these companies aren't automatic: staff send them from the company's website and record the reference in the console.

### SMS and sign-in codes (Africa's Talking)

One service sends both. KIOSK makes and checks the codes itself, so there is no separate OTP provider.

1. At <https://africastalking.com>, create an account, a team and a live app.
2. **Settings → API Key** makes `AT_API_KEY`. `AT_USERNAME` is the app's username, not your own name.
3. Buy SMS credit, and register a sender name for `AT_SENDER_ID`. It takes days, so ask early.

To try their simulator, use the sandbox app's key with `AT_USERNAME=sandbox`.

### Email to staff

Optional. It carries invitations, password links and warnings about odd sign-ins. Customers never get any.

1. Any mail service works: Zoho Mail, Google Workspace, Amazon SES, Brevo, Mailgun and others. Prove to it that you own
   your domain, with the DNS records it gives you, or the mail lands in spam.
2. Its SMTP page has a server, a port, a user and a password. Together they are `SMTP_URL`:
   `smtps://user:password@server:465`, or `smtp://user:password@server:587`. In the password write `@` as `%40`, `:` as
   `%3A` and `/` as `%2F`.
3. Set `MAIL_FROM` and `ADMIN_URL`, and restart. Then invite yourself at a second address, to see that it arrives.

Someone who joins through an emailed link that nobody else saw counts as a second person for approvals. Someone whose
link was shown in the console, and passed on by hand, counts as the same person as whoever passed it on.

### Notifications (Expo and Firebase)

The backend sends through Expo, so it needs no Firebase key. The app needs these once:

1. `cd apps/customer && eas login && eas init` prints `EAS_PROJECT_ID`. Repeat in `apps/business` and `apps/rider`.
2. At <https://console.firebase.google.com>, create a project and add three **Android** apps: `ke.kiosk.customer`,
   `ke.kiosk.business` and `ke.kiosk.rider`. Staging builds end in `.staging` and need their own. Download
   `google-services.json`. Git ignores it.
3. Give the file to Expo for each environment that you build:

```bash
eas env:set --name GOOGLE_SERVICES_JSON --value ./google-services.json --type file --visibility secret --environment production
```

4. In Firebase, **Project settings → Service accounts → Generate new private key**. Give that file to Expo with
   `eas credentials` → Android → Google Service Account → FCM V1. It is a **secret**: never put it in the app, in an
   `.env` file or in Git. Then delete your copy.
5. For iPhone, `eas credentials` makes the push key with your Apple Developer account.

### Maps

iPhones use Apple's map and need no key. For Android, at <https://console.cloud.google.com>, turn on **Maps SDK for
Android** and make a key. Restrict it to that one API and to the three Android apps, `ke.kiosk.customer`, `.business` and `.rider`, with your signing
certificate's SHA-1. The key is visible inside the app, so this restriction is what protects it. Mapbox isn't used.

**The console's live map** has its own key, because a browser key and an Android key are limited in different ways:

1. In the same Google Cloud project, turn on **Maps JavaScript API**. Google asks for a billing account.
2. Under **APIs & Services → Credentials**, make an API key. Under **Application restrictions** choose **Websites** and add
   the console's address, such as `https://admin.example.co.ke/*`. Under **API restrictions** choose only **Maps JavaScript
   API**. For your own computer make a second key for `http://localhost:3000/*`.
3. Put the key in `apps/admin/.env` as `GOOGLE_MAPS_BROWSER_KEY` and start the console again.
4. Under **Maps JavaScript API → Quotas**, set a limit on map loads for each day, and under **Billing** a budget alert.
   Google counts a load each time a page with the map is opened. Updates, moving and zooming aren't counted again. Prices
   change, so read <https://mapsplatform.google.com/pricing/>.

Every signed-in member of staff can read this key in their browser. That is how Google's map works, and the website
restriction is what protects it. Google is sent the area on the screen and the console's address, and no rider, customer or
order.

### Photos and documents (Cloudflare R2 or S3)

1. In Cloudflare, open **R2** and create a bucket for each environment. Leave public access **off**: it holds ID documents.
2. **Manage API tokens**: make a token with Object Read & Write for that bucket only. It shows the access key and secret
   once.
3. `S3_ENDPOINT` is `https://<account id>.r2.cloudflarestorage.com`, without the bucket's name.
4. For the console and web version to send photos, allow `PUT` and `GET` from their addresses in the bucket's CORS rules.
   The phone apps don't need it.
5. Make a second bucket for backups, with its own key.

### Monitoring

Crash and speed reports from phones need no setting and no outside service: they go to KIOSK's own API.

KIOSK watches itself and keeps its own error list, on the console's **System health** page. Add:

- `ALERT_WEBHOOK_URL`: in Slack, **Apps → Incoming Webhooks**; in Google Chat, a space's **Apps & integrations → Webhooks**.
- `HEARTBEAT_URL`: a check at a service such as healthchecks.io or Better Stack, set to alarm after 5 minutes of silence.
- `BACKUP_HEARTBEAT_URL`: a second check, set to alarm after 7 hours.

Also point an uptime service at `https://api.your-domain/health/ready`.

## Not used, so there is nothing to fill in

`npm run env:check` lists any of these it finds in your files.

| Often expected                                           | KIOSK                                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `MONGODB_URI`, `DATABASE_HOST`, `DATABASE_USER` …        | `DATABASE_URL`: one address holds everything                                                            |
| `REDIS_URL`                                              | No Redis. Limits and locks are in PostgreSQL, which is enough for one API process                       |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` and their lifetimes   | No JWTs. Sessions are random, stored hashed, last 30 days and can be ended at once                      |
| `ENCRYPTION_KEY`                                         | `SESSION_PEPPER`                                                                                        |
| `OTP_PROVIDER`, `OTP_API_KEY`, `SMS_API_KEY` …           | `AT_API_KEY`, `AT_USERNAME`, `AT_SENDER_ID`                                                             |
| `OTP_EXPIRY_SECONDS`, `OTP_MAX_ATTEMPTS`, `RATE_LIMIT_*` | Security rules fixed in code and tested: 5 minutes and 5 tries. A setting could weaken them by accident |
| `MPESA_*`                                                | The same things as `DARAJA_*`. The three callback addresses come from `DARAJA_CALLBACK_BASE_URL`        |
| `EMAIL_*`                                                | KIOSK sends no email                                                                                    |
| `FIREBASE_PROJECT_ID`, `FIREBASE_PRIVATE_KEY` …          | Given to Expo, not to KIOSK                                                                             |
| `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`, `NEXT_PUBLIC_*`       | `GOOGLE_MAPS_ANDROID_API_KEY`. The console gets nothing through `NEXT_PUBLIC_`                          |
| `MAPBOX_ACCESS_TOKEN`                                    | Not used                                                                                                |
| `STORAGE_*`                                              | `S3_*`                                                                                                  |
| `SENTRY_DSN`                                             | Not used. Errors are on the System health page                                                          |
| Analytics keys                                           | No analytics or tracking service. The privacy policy says so                                            |
| `API_BASE_URL`, `FRONTEND_URL`, `MOBILE_APP_SCHEME`      | `DARAJA_CALLBACK_BASE_URL`, `CORS_ORIGINS`, and `scheme` in each `app.json`                             |

## If a secret gets out

Change it where it was made first, then here, and restart. Deleting a message or a commit is not enough. What each change
does is in [RUNBOOK.md](RUNBOOK.md). `scripts/check-secrets.sh` searches every commit, and CI runs it on every push.
