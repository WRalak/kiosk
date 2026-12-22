# KIOSK

**Your Neighbourhood. Everything Delivered.** A local commerce and delivery marketplace for Kenya, starting in Mombasa.

| Folder            | What it is                                                                                          | Status                                             |
| ----------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `apps/api`        | Express 5 + MongoDB API. The only place that decides roles, permissions, prices and payment status. | Phases 1–5 done                                    |
| `packages/shared` | Types, Zod schemas, design tokens, Kenyan helpers, access tables                                    | Phases 1–5 done                                    |
| `apps/mobile`     | One Expo app with customer, business and rider roles                                                | Customer done; business, rider and live map in 6–7 |
| `apps/admin`      | Next.js console for KIOSK staff                                                                     | Phase 8                                            |
| `design`          | Exported screens and prototypes, read only                                                          |                                                    |

## Run the API locally

You need Node 22.18 or newer, npm, and Docker for MongoDB.

```bash
npm ci
cp apps/api/.env.example apps/api/.env
npm run db:up
npm run seed
npm run dev:api
```

Before `npm run seed`, set `SESSION_PEPPER` and `ADMIN_SERVICE_TOKEN` in `apps/api/.env`. Generate each with
`openssl rand -base64 48`. The API listens on <http://localhost:8787>; check it at `/health/ready`.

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
npm run admin:create -w @kiosk/api -- --email you@example.com --name "Your Name" --role super_admin
```

Roles: `super_admin`, `operations`, `finance`, `support`, `verification`, `rider_ops`.

Money and data rules are in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Run the mobile app

```bash
cp apps/mobile/.env.example apps/mobile/.env
npm run dev:mobile
```

Press `i` for the iOS Simulator, `a` for an Android emulator or `w` for a browser. On a real phone, set
`EXPO_PUBLIC_API_URL` to your computer's address on the network. For the browser, add `http://localhost:8081` to
`CORS_ORIGINS` in `apps/api/.env`.

## Checks

```bash
npm run ci
```

This runs the type check, lint, tests and build. Tests start their own MongoDB replica set and download MongoDB on
first use; set `MONGOMS_SYSTEM_BINARY` to use an installed `mongod` instead.

After changing a route or schema, run `npm run openapi` and commit `apps/api/openapi.json`. CI fails if it is out of date.
