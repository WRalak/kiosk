# Performance architecture

The apps' figures are in [MOBILE_PERFORMANCE.md](MOBILE_PERFORMANCE.md). **Nothing here was measured on a real phone, a real network or a production server.**

## Measured

| What                                                      | Result                                                                                                  | Where                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 95% of catalogue answers                                  | Within 55 ms, 508 shops and 15,394 products                                                             | One computer                               |
| 25 people ordering at the same moment, each tapping twice | Half within 0.2 s, 95% within 0.6 s, slowest 1.4 s. No double order, no deadlock, and the ledger agreed | One computer, which also ran the 25 people |
| On a slow connection (50 kbit/s, 0.8 s there and back)    | List of shops 1.5 s, menu 1.9 s, 2.8 KB                                                                 | Browser, slowed                            |
| Requests in 15 idle seconds on Home                       | 0                                                                                                       | The same                                   |
| First page of the app                                     | 1.4–2.0 s                                                                                               | Emulator                                   |

## How it stays quick

- **Database.** Lists of orders, products, payments and jobs have an index for the order they are shown in, and "near me" uses a map index. Searching by name
  compares every product's name, which was quick with 15,394.
- **Prices** are always worked out, never kept. Neighbourhoods are kept for 30 seconds; settings are one indexed read.
- **Photos** are sent straight to the bucket, resized once, kept for a week by the phone.
- **Slow work** happens after the answer: notifications, SMS, photos.
- **The apps** ask only for the page that shows, stop asking when it is hidden, and keep public pages for a day.

## What will be slow first

| #   | What                                                                                 | Where                                   | When it hurts                           | Then                                                      |
| --- | ------------------------------------------------------------------------------------ | --------------------------------------- | --------------------------------------- | --------------------------------------------------------- |
| 1   | The balance of all accounts reads the whole ledger, each hour and on the Ledger page | `services/ledger.ts`                    | About a million rows, or 120,000 orders | Daily totals                                              |
| 2   | Searching compares each name, and first reads the ids of every active shop           | `services/catalog.ts`                   | Thousands of shops                      | A search index, and the shop's state kept on its products |
| 3   | Telling riders sorts up to 500 in memory                                             | `services/jobs.ts`                      | Hundreds online in one country          | A map query by last place                                 |
| 4   | Menus come whole, up to 2,000 products                                               | `modules/catalog.ts`, `modules/shop.ts` | Supermarkets                            | Pages. The app draws only what shows, so data is the cost |
| 5   | Live positions and timed work share one process                                      | `server.ts`                             | Thousands of open connections           | See below                                                 |

The numbers in the fourth column are estimates, not measurements.

## Growing

1. **A bigger server and a bigger database** come first. They need no change.
2. **A worker**: the same image, only for timed work. Each task already claims its run.
3. **Several API processes**: Socket.IO needs a shared adapter, which brings Redis or one that uses PostgreSQL. Everything else already works with several.
4. **Reading reports from a read-only copy** of the database.
5. **Taking out live tracking** as its own program.

Don't start any of these before System health shows the need. A load test on the production server, before launch, will say how far step 1 goes: P1.
