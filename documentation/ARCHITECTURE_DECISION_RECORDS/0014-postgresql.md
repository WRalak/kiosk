# 14. PostgreSQL, with Drizzle

**Status:** in use · **Decided by:** the owner, 24 December 2026 · **Replaces:** [ADR 1](0001-keep-mongodb.md)

## The question

KIOSK was written on MongoDB. The architecture brief asks for PostgreSQL. [ADR 1](0001-keep-mongodb.md) said the best time to move is before
launch, while there is no real data. The owner chose to move.

## Decision

PostgreSQL 17 holds everything, in 45 tables. [Drizzle](https://orm.drizzle.team) describes the tables, gives the types and writes the migrations.
A thin layer of our own, [`database/model.ts`](../../apps/backend/src/database/model.ts), does the everyday reads and updates. Reports, balances and
maps are written in SQL.

| Choice                                        | Instead of                                              | Why                                                                                                                                                |
| --------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| The 45 record types KIOSK had, as real tables | The 92-table design drawn before                        | Every rule was already written and tested on this shape. Doubling the tables would have changed the rules and the database at once                 |
| Lists that belong to their row stay JSON      | A table each for order lines, an order's history, drops | They are read and written with their row, never alone. **The database can't check links inside them**                                              |
| The same ids, and the same API                | UUIDs                                                   | No app has to change, and a phone with an older version keeps working                                                                              |
| Drizzle                                       | Prisma                                                  | Its tables are TypeScript, its migrations are plain SQL that a person can read, and nothing extra runs beside the API                              |
| `point` and a box index                       | PostGIS                                                 | Finding shops and riders within some kilometres needs no more, and every PostgreSQL has it. Areas of neighbourhoods are checked in code, as before |
| Repeatable read, with another try             | Serializable                                            | An update names the state it expects, and money rows are locked. When two collide, PostgreSQL stops one and KIOSK runs it again                    |

## What the database itself now refuses

- An order, payment, payout, refund or trip that points at something that doesn't exist: 60 foreign keys.
- An order whose total isn't its parts, a payout whose net isn't gross less deductions, negative stock, points or credit, a promotion over its budget.
- Any change to the ledger, the audit log, settings, commission rules, and the history of stock, credit and points, also by the owner of the tables.
- A state, role or country that isn't on the list.

## What follows

- A change to a table needs a migration in the same commit. CI fails without it.
- The API doesn't start on a database that is behind.
- Two pools of connections, so that work inside a transaction never waits for the work that is waiting for it.
- Nothing hides one shop's rows from another inside the database. That is still done in code and tested on every route.

## Change it when

- **PostGIS**: the map point decides the zone, or riders are matched by road.
- **A table for order lines or drops**: reports need them often, or a list becomes long.
- **Row-level security**: a second team or an outside party gets its own connection.
