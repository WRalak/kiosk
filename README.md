# KIOSK

**Your Neighbourhood. Everything Delivered.** A local commerce and delivery marketplace for Kenya, starting in Mombasa.

> **Not production-ready.** It passes its automated tests, but no real phone, real M-Pesa money or real Mombasa delivery
> has been through it. [LAUNCH_READINESS](docs/LAUNCH_READINESS.md) lists what must pass first.

| Folder      | What it is                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------- |
| `mobile`    | One Expo app with customer, business and rider roles                                               |
| `admin-web` | Next.js console for KIOSK staff, and the public pages (privacy, terms, support, delete account)    |
| `backend`   | Express 5 + MongoDB API. The only place that decides roles, permissions, prices and payment status |
| `shared`    | Types, Zod schemas, prices and rates, design tokens, access tables                                 |
| `design`    | Exported screens and prototypes, read only                                                         |

| Document                                                                                     | For                                                                |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [FINANCE](docs/FINANCE.md)                                                                   | How KIOSK earns, pays and counts money                             |
| [LAUNCH_READINESS](docs/LAUNCH_READINESS.md)                                                 | **What must pass before launch. KIOSK isn't production-ready yet** |
| [GO_LIVE_FINANCE](docs/GO_LIVE_FINANCE.md)                                                   | **The checklist before taking real money**                         |
| [DEPLOYMENT](docs/DEPLOYMENT.md)                                                             | Servers, every setting, first deployment                           |
| [RELEASE](docs/RELEASE.md), [STORE](docs/STORE.md), [APP_REVIEW](docs/APP_REVIEW.md)         | Getting the app into the stores                                    |
| [MOBILE_SECURITY](docs/MOBILE_SECURITY.md), [MOBILE_PERFORMANCE](docs/MOBILE_PERFORMANCE.md) | What was found in the app, what was fixed, and how fast it is      |
| [RUNBOOK](docs/RUNBOOK.md)                                                                   | What to do when something goes wrong                               |
| [API](docs/API.md)                                                                           | Using the API                                                      |
| [ARCHITECTURE](docs/ARCHITECTURE.md), [DECISIONS](docs/DECISIONS.md)                         | How it works, and why it works that way                            |

## Run the API locally

You need Node 22.18 or newer, npm, and Docker for MongoDB.

```bash
npm ci
npm run env:setup -- --secrets
npm run db:up
npm run seed
npm run dev
```

`env:setup` makes the three `.env` files and KIOSK's own development secrets. To use Atlas instead of Docker, put its
address in `MONGODB_URI` in `backend/.env` and skip `db:up`. `npm run env:check` says what is missing or wrong. Every
setting is explained in [ENVIRONMENT_SETUP](docs/ENVIRONMENT_SETUP.md).

The API listens on <http://localhost:8787>; check it at `/health/ready`.

MongoDB must run as a **replica set**, because orders and payments use transactions. `npm run db:up` starts a
single-node one. To use your own `mongod`, start it with `--replSet rs0` and run `rs.initiate()` once.

### Test accounts

`npm run seed` fills an empty database and prints a temporary login for each staff role. `npm run seed -- --reset`
deletes everything first. It refuses to run in production.

| Number       | Role                        |
| ------------ | --------------------------- |
| 0712 345 678 | Customer (Amina)            |
| 0722 000 001 | Owner of Mama Wanjiku Kiosk |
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

The password and authenticator key are printed once and never stored in readable form.

```bash
npm run admin:create -w @kiosk/backend -- --email you@example.com --name "Your Name" --role super_admin
```

Roles: `super_admin`, `operations`, `finance`, `support`, `verification`, `rider_ops`.

Money and data rules are in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Run the mobile app

```bash
npm run dev:mobile
```

Press `i` for the iOS Simulator, `a` for an Android emulator or `w` for a browser. On a real phone, set
`EXPO_PUBLIC_API_URL` to your computer's address on the network.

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

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). What is and isn't ready is in
[docs/LAUNCH_READINESS.md](docs/LAUNCH_READINESS.md).

## Checks

```bash
npm run ci
```

This runs the type check, lint, tests and build. Tests start their own MongoDB replica set and download MongoDB on
first use; set `MONGOMS_SYSTEM_BINARY` to use an installed `mongod` instead.

After changing a route or schema, run `npm run openapi` and commit `backend/openapi.json`. CI fails if it is out of date.
