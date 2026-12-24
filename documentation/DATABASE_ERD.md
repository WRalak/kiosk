# Database diagrams

- **[What runs today](diagrams/database-today.md)**: 45 MongoDB collections, in four pictures: people, shops and orders, delivery, and money.
- **[The relational design](diagrams/database.md)**: 92 PostgreSQL tables, in 11 pictures. Not in use.

One picture of everything can't be read, so each shows one area, with the keys that lead to the others. Every column is in
[collections.md](database/collections.md) and [tables.md](database/tables.md). The rules behind them are in
[DATABASE_DESIGN.md](DATABASE_DESIGN.md).

The centre of both, without the details:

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
