# 1. Keep MongoDB; keep a relational design ready

**Status:** in use · **Reviewed:** 24 December 2026

## The question

The architecture brief asks for PostgreSQL with Prisma or Drizzle, and PostGIS. KIOSK runs on MongoDB: 45 collections, written and tested on a
replica set with real transactions. The first brief named MongoDB.

## Decision

Launch on MongoDB. Keep [`target-schema.sql`](../database/target-schema.sql) as the design to move to: PostgreSQL accepts it and its rules were attacked.

| What PostgreSQL would add            | How KIOSK has it today                                                                                          |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Foreign keys                         | Nothing that others point to is deleted. The hourly check compares the ledger with orders, payments and payouts |
| Rows that must balance               | One ledger row holds both sides, so it can't be out of balance                                                  |
| Unique and conditional rules         | Unique and partial indexes: receipts, one open prompt, one open payout, one trip                                |
| History the database itself protects | `npm run db:role` makes a database user that can't change or delete history                                     |
| Several changes at once              | Transactions, used for every order, payment and payout                                                          |
| Row-level security between shops     | Every shop query is limited to one business in code, and tested on every route. **Weaker than a database rule** |
| Points and areas on a map            | `2dsphere` indexes                                                                                              |
| Ad hoc financial questions in SQL    | Fixed reports and CSV. **PostgreSQL is clearly better**                                                         |

Moving means rewriting every query and transaction in about 17,000 lines, and testing all the money again. It would fix no
known fault, and would put off the first real M-Pesa payment, which is the largest unknown.

## What follows

Missing foreign keys and row-level security stay real gaps, covered by tests and by the hourly check. Nobody should add a
second database beside this one: two places for money is worse than either.

## Change it when

Any of these is true: an auditor or a bank needs SQL or database-level separation; one country passes about 5,000 orders a
day; reports slow down orders; or a second team starts to write to the data. The owner may also decide it before launch,
while there is no real data to move. [DATABASE_DESIGN.md](../DATABASE_DESIGN.md) has the steps.
