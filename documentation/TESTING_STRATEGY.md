# Testing strategy

Three kinds of evidence, never to be mixed up:

| Kind                                                                                        | State                                                                                               |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Automated tests**: rules, routes, database, money, on made-up data and stand-in providers | Run on every push                                                                                   |
| **A real phone**                                                                            | **Not done.** An Android emulator was used. iPhones: see [LAUNCH_READINESS.md](LAUNCH_READINESS.md) |
| **Real money, SMS and notifications**                                                       | **Not done**, not even in a sandbox                                                                 |

A build that compiles proves nothing about any of these.

## What runs by itself

| Layer                    | What                                                                                                            | Where                                                  |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Types and style          | TypeScript, ESLint, Prettier                                                                                    | `npm run typecheck`, `npm run lint`                    |
| Rules                    | Money, time, phone numbers, basket, words                                                                       | `packages/*/test`, `apps/customer/test`                |
| API                      | Every route through HTTP, on a **real MongoDB replica set** with transactions                                   | `apps/backend/test`                                    |
| Access                   | Every route without a session and with the wrong role. The list comes from the routes, so a new one is included | `security.test.ts`, `roles.test.ts`, `console.test.ts` |
| Money                    | Commission, fees, pay, refunds, payouts, subsidy, and that the books balance after each                         | `finance.test.ts`, `margin.test.ts`                    |
| Payments                 | Repeated, forged, late, wrong and lost answers                                                                  | `payments.test.ts`, `countries.test.ts`                |
| Two at once              | Last item, two riders, accept and cancel, two payouts                                                           | `orders`, `delivery`, `finance`                        |
| Reconciling and watching | The hourly check finds planted mistakes; alerts open and close                                                  | `ops.test.ts`                                          |
| Shape                    | Layers, circles, one writer for money, history that can't change                                                | `architecture.test.ts`                                 |
| Description              | OpenAPI and the list of collections agree with the code                                                         | CI                                                     |
| Secrets and packages     | Every commit searched, known holes in server packages                                                           | CI                                                     |
| Images                   | Both build                                                                                                      | CI                                                     |
| Phones                   | Three Android release builds, each opened and used on an emulator with 508 shops                                | `mobile.yml`                                           |

Run them all:

```bash
npm run typecheck && npm run lint && npm test && npm run build
```

The tests need no accounts and touch nothing outside the computer. They have their own database, and their clock is set by hand. MongoDB's own cleaner is off in tests, because it goes by
the real clock and deleted sign-in codes in the middle of a test.

## By hand, before launch

[LAUNCH_READINESS.md](LAUNCH_READINESS.md) has every step for phones, [GO_LIVE_FINANCE.md](GO_LIVE_FINANCE.md) for money. They need a person, real accounts and small real amounts. Write the date, phone and
result there; without them a gate stays BLOCKED.

## Still missing

| Test                                                                                | Level |
| ----------------------------------------------------------------------------------- | ----- |
| Safaricom's sandbox, then each other provider's                                     | P0    |
| Real phones, cheap ones first                                                       | P0    |
| Someone from outside trying to break in                                             | P1    |
| Load on the production server                                                       | P1    |
| The iOS builds of the three apps                                                    | P1    |
| Taps through a whole order in the finished app: today a script does it in a browser | P2    |

## When you change something

Add a test that fails without your change. For money, also check what happens when it is done twice, by two people, or stops half-way. Never turn a test off to make a build pass.
