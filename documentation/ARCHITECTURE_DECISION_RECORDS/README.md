# Architecture decisions

Why KIOSK is built the way it is, and what would change each answer. Decisions about money and business rules are in
[DECISIONS.md](../DECISIONS.md).

| #                                           | Decision                                           |
| ------------------------------------------- | -------------------------------------------------- |
| [0001](0001-keep-mongodb.md)                | Keep MongoDB for launch. **Replaced by 14**        |
| [0002](0002-express-not-nestjs.md)          | Express with one small route helper, not NestJS    |
| [0003](0003-modular-monolith.md)            | One backend, in separable parts                    |
| [0004](0004-no-redis-or-queue.md)           | No Redis and no BullMQ                             |
| [0005](0005-three-apps.md)                  | Three apps, one account, one backend               |
| [0006](0006-random-session-keys.md)         | Random session keys, not JWTs                      |
| [0007](0007-ledger-pairs.md)                | A ledger row holds both sides                      |
| [0008](0008-ask-the-provider.md)            | A payment is believed only after KIOSK asks        |
| [0009](0009-one-database-many-countries.md) | One database, with the country on every record     |
| [0010](0010-expo-push.md)                   | Expo push in front of Firebase                     |
| [0011](0011-own-error-list.md)              | An error list of its own, not Sentry               |
| [0012](0012-straight-line-distance.md)      | Straight-line distance, with no routing service    |
| [0013](0013-keep-order-states.md)           | Keep the order states, and map the brief's to them |
| [0014](0014-postgresql.md)                  | PostgreSQL, with Drizzle                           |
