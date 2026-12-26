# KIOSK: system design

A marketplace for local shops, with delivery and mobile money, starting in Mombasa. Customers, shops and riders each have an app; KIOSK's staff have a console;
one backend serves all four and is the only place where rules, prices and access are decided.

> **KIOSK is not ready for real customers.** It is built and passes its automated tests. No real payment, SMS or phone has been used, and there is no server. The gates are in
> [LAUNCH_READINESS.md](LAUNCH_READINESS.md).

## Where to find what

| Question                      | Document                                                                                                                                                                                |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How is it put together?       | [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) · [diagrams](diagrams/README.md) · [the 33 backend modules](BACKEND_MODULES.md)                                                        |
| How do shops and riders join? | [REGISTRATION_AND_APPROVAL.md](REGISTRATION_AND_APPROVAL.md)                                                                                                                            |
| Why this way?                 | [Architecture decisions](ARCHITECTURE_DECISION_RECORDS/README.md) · [business decisions](DECISIONS.md)                                                                                  |
| What is in the database?      | [DATABASE_DESIGN.md](DATABASE_DESIGN.md) · [DATABASE_ERD.md](DATABASE_ERD.md)                                                                                                           |
| How does the API work?        | [API_ARCHITECTURE.md](API_ARCHITECTURE.md) · [API_DOCUMENTATION.md](API_DOCUMENTATION.md)                                                                                               |
| Orders, delivery              | [ORDER_STATE_MACHINE.md](ORDER_STATE_MACHINE.md) · [DELIVERY_ARCHITECTURE.md](DELIVERY_ARCHITECTURE.md)                                                                                 |
| Money                         | [PAYMENT_ARCHITECTURE.md](PAYMENT_ARCHITECTURE.md) · [FINANCIAL_LEDGER_DESIGN.md](FINANCIAL_LEDGER_DESIGN.md) · [FINANCE.md](FINANCE.md) · [GO_LIVE_FINANCE.md](GO_LIVE_FINANCE.md)     |
| Safety                        | [AUTHENTICATION_DESIGN.md](AUTHENTICATION_DESIGN.md) · [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md) · [MOBILE_SECURITY.md](MOBILE_SECURITY.md)                                  |
| Other countries               | [AFRICAN_MARKET_ARCHITECTURE.md](AFRICAN_MARKET_ARCHITECTURE.md) · [EXPANSION.md](EXPANSION.md) · [LANGUAGES.md](LANGUAGES.md)                                                          |
| Speed                         | [PERFORMANCE_ARCHITECTURE.md](PERFORMANCE_ARCHITECTURE.md) · [MOBILE_PERFORMANCE.md](MOBILE_PERFORMANCE.md)                                                                             |
| Running it                    | [INFRASTRUCTURE_ARCHITECTURE.md](INFRASTRUCTURE_ARCHITECTURE.md) · [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) · [DISASTER_RECOVERY.md](DISASTER_RECOVERY.md) · [RUNBOOK.md](RUNBOOK.md) |
| Settings and testing          | [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md) · [TESTING_STRATEGY.md](TESTING_STRATEGY.md)                                                                                               |
| Stores                        | [RELEASE.md](RELEASE.md) · [STORE.md](STORE.md) · [APP_REVIEW.md](APP_REVIEW.md)                                                                                                        |

## The target, in one paragraph

Keep what is there: three apps, a console, and one backend in clear parts, on PostgreSQL. Fix what is weak, get real accounts, prove it with small amounts of real money and real phones, and grow only where the
figures ask for it. The brief's stack was compared with the code piece by piece:

| Asked for                                                            | KIOSK                                   | Answer                           | Why                                                                                                                   |
| -------------------------------------------------------------------- | --------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Expo, React Native, TypeScript, Expo Router, TanStack Query, Zustand | The same                                | Keep                             |                                                                                                                       |
| Next.js console                                                      | The same                                | Keep                             |                                                                                                                       |
| NestJS                                                               | Express 5                               | Keep Express                     | [ADR 2](ARCHITECTURE_DECISION_RECORDS/0002-express-not-nestjs.md): a rewrite for structure that a test already guards |
| PostgreSQL, Prisma or Drizzle, PostGIS                               | PostgreSQL 17, Drizzle, built-in points | **Moved**, by the owner's choice | [ADR 14](ARCHITECTURE_DECISION_RECORDS/0014-postgresql.md). No PostGIS yet: nothing needs it                          |
| Redis, BullMQ                                                        | PostgreSQL, timed work in the backend   | Not yet                          | [ADR 4](ARCHITECTURE_DECISION_RECORDS/0004-no-redis-or-queue.md): needed with a second API process                    |
| Phone codes, secure sessions                                         | The same                                | Keep                             | [ADR 6](ARCHITECTURE_DECISION_RECORDS/0006-random-session-keys.md)                                                    |
| S3-compatible storage                                                | The same                                | Keep                             |                                                                                                                       |
| Daraja, Airtel Money                                                 | The same, and MTN and Paystack          | Keep                             | [ADR 8](ARCHITECTURE_DECISION_RECORDS/0008-ask-the-provider.md)                                                       |
| Google Maps or Mapbox                                                | The phone's own map                     | Keep                             | [ADR 12](ARCHITECTURE_DECISION_RECORDS/0012-straight-line-distance.md)                                                |
| Firebase messaging                                                   | Expo push, which uses it                | Keep                             | [ADR 10](ARCHITECTURE_DECISION_RECORDS/0010-expo-push.md)                                                             |
| Sentry                                                               | KIOSK's own error list                  | Keep                             | [ADR 11](ARCHITECTURE_DECISION_RECORDS/0011-own-error-list.md)                                                        |
| Docker, GitHub Actions                                               | The same                                | Keep                             |                                                                                                                       |

## Assessment

**PASS**: built, and tested by machine. **NEEDS IMPROVEMENT**: works, with a named weakness. **BLOCKED**: can't be shown without something from outside.
**MISSING**: not built.

| Area                                                             | State             | Evidence, or what is weak                                                                                                                     |
| ---------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Four programs, each released alone                               | PASS              | `apps/*`, `apps.test.ts`                                                                                                                      |
| Backend boundaries                                               | PASS              | One circle was found, between `tracking.ts` and `accounts.ts`, and removed. `architecture.test.ts`                                            |
| Prices and totals decided by the server                          | PASS              | `services/pricing.ts`, `orders.test.ts`                                                                                                       |
| Access for every route                                           | PASS              | `middleware/`, `security.test.ts`, `roles.test.ts`                                                                                            |
| Keeping shops apart                                              | PASS              | In code and tests. No second lock in the database                                                                                             |
| Keeping countries apart                                          | PASS              | `src/country.ts`, `countries.test.ts`                                                                                                         |
| Sign-in                                                          | BLOCKED           | Tested. No code has been sent by real SMS                                                                                                     |
| Orders                                                           | PASS              | `services/orders.ts`. News could be lost in a crash: fixed                                                                                    |
| M-Pesa                                                           | BLOCKED           | `services/mpesa.ts`, tested against a stand-in                                                                                                |
| Airtel, MTN, Paystack                                            | BLOCKED           | As above. A payment could be lost if the answer never came: fixed                                                                             |
| Ledger                                                           | PASS              | `services/ledger.ts`. History was protected only by code: the database now refuses, and a user without the right exists, **and must be used** |
| Matching with Safaricom's statement                              | NEEDS IMPROVEMENT | A person compares. No import                                                                                                                  |
| Payouts and refunds                                              | BLOCKED           | Tested. No money has moved                                                                                                                    |
| Finding riders                                                   | NEEDS IMPROVEMENT | A rider who vanished blocked an order: fixed. Sorts in memory; size of order against vehicle isn't checked                                    |
| Zones                                                            | NEEDS IMPROVEMENT | The chosen name decides, not the map point: `services/zones.ts`                                                                               |
| Distance                                                         | NEEDS IMPROVEMENT | Straight line, across creeks too                                                                                                              |
| Fraud                                                            | NEEDS IMPROVEMENT | Fake GPS isn't noticed. Payments, codes, referrals and photo proof are watched                                                                |
| Notifications                                                    | NEEDS IMPROVEMENT | One SMS provider. No list of past notifications in the apps. Real delivery untested                                                           |
| Console                                                          | PASS              | Six roles against every page, `console.test.ts`                                                                                               |
| Watching                                                         | BLOCKED           | `services/monitor.ts` works. Nobody receives its alerts until there is a server                                                               |
| Backups                                                          | BLOCKED           | Tried on a test server. No production data to restore                                                                                         |
| Infrastructure                                                   | BLOCKED           | Written and tried on a test machine. No server exists                                                                                         |
| Phones                                                           | BLOCKED           | Emulator only                                                                                                                                 |
| English and Kiswahili                                            | NEEDS IMPROVEMENT | Kiswahili unchecked by a native speaker. SMS and public pages in English only                                                                 |
| Terms and privacy                                                | BLOCKED           | A lawyer hasn't read them                                                                                                                     |
| Baskets kept on the server, saved baskets, staff notes on orders | MISSING           | None is needed to launch                                                                                                                      |
| Microservices                                                    | NOT APPLICABLE    | [ADR 3](ARCHITECTURE_DECISION_RECORDS/0003-modular-monolith.md)                                                                               |

## Changed in this round

| Risk                                     | Change                                                                                                  | Where                                                        |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Money taken, and KIOSK doesn't know      | A payment is saved under KIOSK's own name before Airtel, MTN or Paystack is asked                       | `services/payments.ts`, `services/gateways.ts`               |
| A paid order the shop never hears about  | News that a crash lost is found and sent                                                                | `services/order-sweep.ts`                                    |
| An order stuck with a rider who vanished | Staff can take the job back; an alert after 45 minutes                                                  | `POST /v1/admin/orders/{id}/unassign`, `services/monitor.ts` |
| A paid order nobody answers              | Staff can set a time after which it closes and a refund waits. **Off** until they do                    | Settings → Checkout → `acceptMinutes`                        |
| Financial history edited in the database | A role that can't                                                                                       | `npm run db:role`                                            |
| A second writer of stock history         | One writer                                                                                              | `services/stock.ts`                                          |
| The structure wearing away               | Tests of layers, circles and single writers                                                             | `architecture.test.ts`                                       |
| Tests failing by chance                  | The database's own cleaner deleted codes, because tests set their own clock. KIOSK now cleans up itself | `services/purge.ts`                                          |

## What to do, in what order

**P0: before any real customer.** None of these can be done in code.

| #   | What                                                                                                                            | Who                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| 1   | Safaricom live access, first in the sandbox. Then the tests in [GO_LIVE_FINANCE.md](GO_LIVE_FINANCE.md) with small real amounts | Owner                      |
| 2   | A server, domain, managed PostgreSQL with point-in-time recovery, two buckets                                                   | Owner                      |
| 3   | Use the role from `npm run db:role` in production                                                                               | Whoever sets up the server |
| 4   | Africa's Talking account and sender name. Send real codes to each network                                                       | Owner                      |
| 5   | Real phones, all three apps, cheap Androids first                                                                               | Owner, testers             |
| 6   | A lawyer for terms, privacy and holding customers' money; an accountant for tax and how long to keep records                    | Owner                      |
| 7   | Real M-Pesa charges and running costs in Settings. They are 0, so margins look better than they are                             | Owner                      |
| 8   | Delete the old MongoDB test database. Its password was sent in a chat, and nothing uses it now                                  | Owner                      |

**P1: in the first weeks.**

| #   | What                                                                        | Where                             |
| --- | --------------------------------------------------------------------------- | --------------------------------- |
| 9   | Import Safaricom's statement and compare it line by line. Needs a real file | `services/reconcile.ts`           |
| 10  | Decide whether unanswered orders close, and after how long                  | Settings → Checkout               |
| 11  | A load test on the real server                                              | `apps/backend/scripts/measure.ts` |
| 12  | Someone from outside trying to break in                                     | –                                 |
| 13  | Kiswahili read by a native speaker                                          | `words.sw.ts`                     |
| 14  | Real ride distances against straight lines, for Nyali and Likoni first      | `services/zones.ts`               |
| 15  | Decide whether finance may cancel orders                                    | `ADMIN_POWERS`                    |

**P2: when there is time.**

| #   | What                                                                            | Where                                       |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------- |
| 16  | Daily totals for the ledger                                                     | `services/ledger.ts`                        |
| 17  | Pages for menus, and product search that doesn't read every shop                | `modules/catalog.ts`, `services/catalog.ts` |
| 18  | The map point decides the zone                                                  | `services/zones.ts`                         |
| 19  | Notice fake GPS; match vehicle to order size; record goods returned to the shop | `services/jobs.ts`, rider app               |
| 20  | A second SMS provider                                                           | `services/sms.ts`                           |
| 21  | A list of past notifications, SMS in Kiswahili                                  | `services/notify.ts`                        |
| 22  | Raw provider messages kept only as long as needed: they hold phone numbers      | `payments.raw_callback`                     |

**P3: only when the figures ask.** A worker, a second API process with a shared adapter, a map query for riders, offers one rider at a time, PostGIS,
payout providers for the second country, a routing service.
