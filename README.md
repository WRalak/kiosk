# KIOSK

**Your Neighbourhood. Everything Delivered.** A local commerce and delivery marketplace for Kenya, starting in Mombasa.

| Folder            | What it is                                                                                          | Status          |
| ----------------- | --------------------------------------------------------------------------------------------------- | --------------- |
| `apps/api`        | Express 5 + MongoDB API. The only place that decides roles, permissions, prices and payment status. | Phases 1–2 done |
| `packages/shared` | Types, Zod schemas, design tokens, Kenyan helpers, access tables                                    | Phases 1–2 done |
| `apps/mobile`     | One Expo app with customer, business and rider roles                                                | Phases 5–7      |
| `apps/admin`      | Next.js console for KIOSK staff                                                                     | Phase 8         |
| `design`          | Exported screens and prototypes, read only                                                          |                 |

## Run the API locally

You need Node 22.18 or newer, npm, and Docker for MongoDB.

```bash
npm ci
cp apps/api/.env.example apps/api/.env
npm run db:up
npm run dev:api
```

Before the first start, set `SESSION_PEPPER` and `ADMIN_SERVICE_TOKEN` in `apps/api/.env`. Generate each with
`openssl rand -base64 48`. The API listens on <http://localhost:8787>; check it at `/health/ready`.

MongoDB must run as a **replica set**, because orders and payments use transactions. `npm run db:up` starts a
single-node one. To use your own `mongod`, start it with `--replSet rs0` and run `rs.initiate()` once.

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

## Checks

```bash
npm run ci
```

This runs the type check, lint, tests and build. Tests start their own MongoDB replica set and download MongoDB on
first use; set `MONGOMS_SYSTEM_BINARY` to use an installed `mongod` instead.

After changing a route or schema, run `npm run openapi` and commit `apps/api/openapi.json`. CI fails if it is out of date.
