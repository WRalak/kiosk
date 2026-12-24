# Database diagrams

**[All 45 tables, in seven pictures](diagrams/database.md)**: people, shops, orders, delivery, money, rewards, and running the platform.
One picture of everything can't be read, so each shows one area, with the keys that lead to the others. They are written from the code, and CI fails
if they are out of date. Every column is in [tables.md](database/tables.md). The rules behind them are in [DATABASE_DESIGN.md](DATABASE_DESIGN.md).

The centre, without the details. Order lines are a list inside the order, and drops a list inside the trip:

```mermaid
erDiagram
  USER ||--o{ ORDER : places
  SHOP ||--o{ PRODUCT : sells
  SHOP ||--o{ ORDER : receives
  SHOP ||--o{ STAFF : employs
  USER ||--o{ STAFF : "works as"
  USER ||--o| RIDER : "may be"
  ORDER ||--|{ ORDER_ITEM : has
  PRODUCT ||--o{ ORDER_ITEM : "was sold as"
  PRODUCT ||--o{ STOCK_MOVE : changes
  RIDER ||--o{ TRIP : rides
  TRIP ||--|{ ORDER : "carries 1 to 3"
  ORDER ||--o{ PAYMENT : "is paid by"
  ORDER ||--o{ REFUND : "may give back"
  PAYMENT ||--o| LEDGER : "is booked in"
  ORDER ||--o{ LEDGER : "is shared out in"
  REFUND ||--o{ LEDGER : "is booked in"
  PAYOUT ||--o{ LEDGER : "is booked in"
  SHOP ||--o{ PAYOUT : "is paid by"
  RIDER ||--o{ PAYOUT : "is paid by"
```
