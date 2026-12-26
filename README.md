# KIOSK

**Africa's Neighbourhood Commerce Platform.** Your neighbourhood. Everything delivered. It starts in Mombasa, Kenya, and is
built so that other countries can follow one at a time.

> **Not production-ready.** It passes its automated tests, but no real phone, real mobile money or real delivery has been
> through it. [LAUNCH_READINESS](documentation/LAUNCH_READINESS.md) lists what must pass first.

Three phone apps and one console share one API, one database, one sign-in and one ledger.

| Folder           | What it is                                                                                            |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| `apps/customer`  | KIOSK, the shopping app (`ke.kiosk.customer`)                                                         |
| `apps/business`  | KIOSK Business, for shops and their staff (`ke.kiosk.business`)                                       |
| `apps/rider`     | KIOSK Rider (`ke.kiosk.rider`)                                                                        |
| `apps/admin`     | Next.js console for KIOSK staff, and the public pages (privacy, terms, support, delete account)       |
| `apps/backend`   | Express 5 + PostgreSQL API. The only place that decides roles, permissions, prices and payment status |
| `packages`       | What the apps share: types and countries, validation, API client, sign-in, screens, design, helpers   |
| `infrastructure` | Docker images, server set-up, backups and settings to copy                                            |
| `design`         | Exported screens and prototypes, read only                                                            |

| Document                                                                                                                                                      | For                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [**SYSTEM_DESIGN_DOCUMENT**](documentation/SYSTEM_DESIGN_DOCUMENT.md)                                                                                         | **Start here: the whole system, its state, what to do next, and every other document** |
| [LAUNCH_READINESS](documentation/LAUNCH_READINESS.md)                                                                                                         | **What must pass before launch. KIOSK isn't production-ready yet**                     |
| [INSPECTION](documentation/KIOSK_FULL_APPLICATION_INSPECTION.md)                                                                                              | What was looked at in every app, what was fixed and what is open                       |
| [PLATFORM_AUDIT](documentation/PLATFORM_AUDIT.md)                                                                                                             | The audit of every feature of all four apps, and what was repaired after it            |
| [GO_LIVE_FINANCE](documentation/GO_LIVE_FINANCE.md)                                                                                                           | **The checklist before taking real money**                                             |
| [EXPANSION](documentation/EXPANSION.md)                                                                                                                       | Countries, payment providers, and opening the next one                                 |
| [LANGUAGES](documentation/LANGUAGES.md)                                                                                                                       | Kiswahili, what a person must still approve, adding a language                         |
| [ENVIRONMENT_SETUP](documentation/ENVIRONMENT_SETUP.md)                                                                                                       | Every setting, and where to get it                                                     |
| [DEPLOYMENT_GUIDE](documentation/DEPLOYMENT_GUIDE.md)                                                                                                         | Servers and the first deployment                                                       |
| [RELEASE](documentation/RELEASE.md), [STORE](documentation/STORE.md), [APP_REVIEW](documentation/APP_REVIEW.md)                                               | Getting the three apps into the stores                                                 |
| [FINANCE](documentation/FINANCE.md)                                                                                                                           | How KIOSK earns, pays and counts money                                                 |
| [MOBILE_SECURITY](documentation/MOBILE_SECURITY.md), [MOBILE_PERFORMANCE](documentation/MOBILE_PERFORMANCE.md)                                                | What was found in the apps, what was fixed, and how fast they are                      |
| [RUNBOOK](documentation/RUNBOOK.md)                                                                                                                           | What to do when something goes wrong                                                   |
| [API_DOCUMENTATION](documentation/API_DOCUMENTATION.md), [SYSTEM_ARCHITECTURE](documentation/SYSTEM_ARCHITECTURE.md), [DECISIONS](documentation/DECISIONS.md) | How it works, and why it works that way                                                |

## Run the API locally

You need Node 22.18 or newer, and npm. The database comes with `npm ci`; Docker isn't needed.

```bash
npm ci
npm run env:setup -- --secrets
npm run db:up
npm run seed
npm run dev
```

`env:setup` makes the five `.env` files and KIOSK's own development secrets. `db:up` starts PostgreSQL; `db:down`
stops it. To use another, put its address in `DATABASE_URL` in `apps/backend/.env` and skip `db:up`. `npm run env:check` says what is missing or wrong. Every
setting is explained in [ENVIRONMENT_SETUP](documentation/ENVIRONMENT_SETUP.md).

The API listens on <http://localhost:8787>; check it at `/health/ready`.

### Test accounts

`npm run seed` fills an empty database and prints a temporary login for each staff role. `npm run seed -- --reset`
deletes everything first. It refuses to run in production.

| Number       | Role                        |
| ------------ | --------------------------- |
| 0712 345 678 | Customer (Amina)            |
| 0722 000 001 | Owner of Mama Wanjiku Kiosk |
| 0722 000 002 | Owner of Swahili Bites      |
| 0798 551 220 | Rider (Kevin)               |
| 0711 000 003 | All three roles             |

Shops keep the opening hours in the designs, so some are closed at night. Three Roles Test Shop is always open.

### M-Pesa

With no Daraja settings, payments are simulated and `POST /v1/payments/:orderId/simulate` chooses the outcome. To use
the Daraja sandbox, fill in every `DARAJA_*` setting and `MPESA_CALLBACK_SECRET`. The callback address must be public
https, so use a tunnel locally; without one, payments are still confirmed by status checks, only without a receipt.

### Sign in

Outside production, the code `246810` works for any number after you ask for a code:

```bash
curl -s localhost:8787/v1/auth/otp -H 'content-type: application/json' -d '{"phone":"0712345678"}'
curl -s localhost:8787/v1/auth/verify -H 'content-type: application/json' -d '{"phone":"0712345678","code":"246810"}'
```

### Create a staff member

The password is printed once and never stored in readable form. Within 24 hours, choose “First time here?” on the
sign-in page and scan the code with an authenticator app.

```bash
npm run admin:create -w @kiosk/backend -- --email you@example.com --name "Your Name" --role super_admin
```

Roles: `super_admin`, `operations`, `finance`, `support`, `verification`, `rider_ops`, `analyst`. Large changes need two people, so create two
super admins. [`documentation/ADMIN_CONSOLE.md`](documentation/ADMIN_CONSOLE.md) explains the console.

Money and data rules are in [`documentation/DECISIONS.md`](documentation/DECISIONS.md).

## Run the phone apps

Each has its own command, so you can run one or all three beside the API:

```bash
npm run dev:customer
```

```bash
npm run dev:business
```

```bash
npm run dev:rider
```

Press `i` for the iOS Simulator, `a` for an Android emulator or `w` for a browser. On a real phone on the same Wi-Fi,
the app finds the API on your computer by itself. Windows may ask to let Node.js through its firewall: allow private networks.

## Run the admin console

```bash
npm run dev:admin
```

Open <http://localhost:3000> and sign in with a staff login that `npm run seed` printed;
add its key to an authenticator app first. The public pages are at `/about`, `/privacy`, `/terms`, `/support-kiosk` and
`/delete-account`.

## Watch a delivery

With the API running, sign in as Amina in one window and open the console in another, then:

```bash
npm run simulate:delivery
```

It places an order at Swahili Bites, moves Kevin from the shop to the customer through the real API, and labels every
position "Live · simulated". Finish it as Kevin with the PIN that it prints. Production refuses simulated positions.

## Put it on a server

See [documentation/DEPLOYMENT_GUIDE.md](documentation/DEPLOYMENT_GUIDE.md). What is and isn't ready is in
[documentation/LAUNCH_READINESS.md](documentation/LAUNCH_READINESS.md).

## Checks

```bash
npm run ci
```

This runs the type check, lint, tests and build. Tests start their own PostgreSQL and never touch yours.

After changing a table, run `npm run db:change -- --name what_changed` and `npm run docs:db`, and commit what they write.

After changing a route or schema, run `npm run openapi` and commit `apps/backend/openapi.json`. CI fails if it is out of date.
