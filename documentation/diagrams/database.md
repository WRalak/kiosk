# Database diagrams

Written by `npm run docs:db` with [the table list](../database/tables.md). Don’t edit them by hand. Each part shows its own
tables with their keys, amounts and states, and other parts’ tables as empty boxes. Links to the member of staff who signed
something are left out.

## People and access

```mermaid
erDiagram
  accounts {
    text id PK
    text phone UK
    bigint credit
    text referral_code UK
  }
  role_grants {
    text id PK
    text account_id FK
    text status
    text business_id FK
    text rider_id FK
    text decided_by FK
  }
  accounts ||--o{ role_grants : "account_id"
  businesses |o--o{ role_grants : "business_id"
  riders |o--o{ role_grants : "rider_id"
  admin_users |o--o{ role_grants : "decided_by"
  sessions {
    text id PK
    text token_hash UK
    text refresh_hash UK
    text account_id FK
  }
  accounts ||--o{ sessions : "account_id"
  otp_codes {
    text id PK
    text phone UK
  }
  sign_in_events {
    text id PK
  }
  rate_limits {
    text id PK
    text key UK
  }
  admin_users {
    text id PK
    text email UK
  }
  admin_sessions {
    text id PK
    text token_hash UK
    text admin_user_id FK
  }
  admin_users ||--o{ admin_sessions : "admin_user_id"
  audit_logs {
    text id PK
  }
  uploads {
    text id PK
    text key UK
    text account_id FK
  }
  accounts ||--o{ uploads : "account_id"
```

## Shops and what they sell

```mermaid
erDiagram
  businesses {
    text id PK
    text status
    text parent_id FK
  }
  businesses |o--o{ businesses : "parent_id"
  staff {
    text id PK
    text business_id FK
    text account_id FK
  }
  businesses ||--o{ staff : "business_id"
  accounts ||--o{ staff : "account_id"
  products {
    text id PK
    text business_id FK
    integer stock
    integer low_stock_at
  }
  businesses ||--o{ products : "business_id"
  stock_moves {
    text id PK
    text business_id FK
    integer balance
  }
  businesses ||--o{ stock_moves : "business_id"
  counter_sales {
    text id PK
    text business_id FK
    text by FK
    bigint total
    text voided_by FK
  }
  businesses ||--o{ counter_sales : "business_id"
  accounts ||--o{ counter_sales : "by"
  accounts |o--o{ counter_sales : "voided_by"
  product_reports {
    text id PK
    text product_id FK
    text account_id FK
  }
  products ||--o{ product_reports : "product_id"
  accounts ||--o{ product_reports : "account_id"
  favourites {
    text id PK
    text account_id FK
    text business_id FK
  }
  accounts ||--o{ favourites : "account_id"
  businesses ||--o{ favourites : "business_id"
```

## Orders and offers

```mermaid
erDiagram
  orders {
    text id PK
    text number UK
    text customer_id FK
    text business_id FK
    bigint subtotal
    bigint credit
    text commission_rule_id FK
    bigint total
    text payment_status
    text status
    text rider_id FK
  }
  accounts ||--o{ orders : "customer_id"
  businesses ||--o{ orders : "business_id"
  commission_rules |o--o{ orders : "commission_rule_id"
  riders |o--o{ orders : "rider_id"
  addresses {
    text id PK
    text account_id FK
  }
  accounts ||--o{ addresses : "account_id"
  group_baskets {
    text id PK
    text code UK
    text host_id FK
    text business_id FK
    text status
  }
  accounts ||--o{ group_baskets : "host_id"
  businesses ||--o{ group_baskets : "business_id"
  promotions {
    text id PK
    text business_id FK
  }
  businesses |o--o{ promotions : "business_id"
  promotion_uses {
    text id PK
    text promotion_id FK
    text order_id FK
  }
  promotions ||--o{ promotion_uses : "promotion_id"
  orders ||--o{ promotion_uses : "order_id"
```

## Riders and delivery

```mermaid
erDiagram
  riders {
    text id PK
    text account_id FK, UK
    text status
    bigint cash_in_hand
  }
  accounts ||--o| riders : "account_id"
  jobs {
    text id PK
    text business_id FK
    bigint earnings
    text status
    text rider_id FK
  }
  businesses ||--o{ jobs : "business_id"
  riders |o--o{ jobs : "rider_id"
  location_pings {
    text id PK
    text rider_id FK
    text job_id FK
  }
  riders ||--o{ location_pings : "rider_id"
  jobs ||--o{ location_pings : "job_id"
  zones {
    text id PK
  }
```

## Money

```mermaid
erDiagram
  payments {
    text id PK
    text order_id FK
    text rider_id FK
    bigint amount
    text checkout_request_id UK
    text mpesa_receipt UK
    text status
  }
  orders |o--o{ payments : "order_id"
  riders |o--o{ payments : "rider_id"
  refunds {
    text id PK
    text order_id FK
    bigint amount
    text status
    text decided_by FK
  }
  orders ||--o{ refunds : "order_id"
  ledger_entries {
    text id PK
    text key UK
    text debit
    text credit
    bigint amount
    text status
    text order_id FK
    text business_id FK
    text rider_id FK
    text account_id FK
    text reverses FK, UK
  }
  orders |o--o{ ledger_entries : "order_id"
  businesses |o--o{ ledger_entries : "business_id"
  riders |o--o{ ledger_entries : "rider_id"
  accounts |o--o{ ledger_entries : "account_id"
  ledger_entries |o--o| ledger_entries : "reverses"
  payouts {
    text id PK
    text refund_id FK, UK
    text payment_id FK, UK
    bigint net
    text status
    text mpesa_ref UK
  }
  refunds |o--o| payouts : "refund_id"
  payments |o--o| payouts : "payment_id"
  commission_rules {
    text id PK
    text business_id FK
  }
  businesses |o--o{ commission_rules : "business_id"
  campaigns {
    text id PK
    text business_id FK
    text product_id FK
    text status
  }
  businesses ||--o{ campaigns : "business_id"
  products |o--o{ campaigns : "product_id"
  ad_events {
    text id PK
    text key UK
  }
  subscriptions {
    text id PK
    text business_id FK, UK
    text status
  }
  businesses ||--o| subscriptions : "business_id"
```

## Rewards

```mermaid
erDiagram
  credit_moves {
    text id PK
    text key UK
    text account_id FK
    text order_id FK
  }
  accounts ||--o{ credit_moves : "account_id"
  orders |o--o{ credit_moves : "order_id"
  point_lots {
    text id PK
    text account_id FK
    text order_id FK, UK
  }
  accounts ||--o{ point_lots : "account_id"
  orders ||--o| point_lots : "order_id"
  point_moves {
    text id PK
    text account_id FK
    text order_id FK
  }
  accounts ||--o{ point_moves : "account_id"
  orders |o--o{ point_moves : "order_id"
  referrals {
    text id PK
    text referrer_id FK
    text friend_id FK, UK
    text phone_hash UK
    text status
    text order_id FK
  }
  accounts ||--o{ referrals : "referrer_id"
  accounts ||--o| referrals : "friend_id"
  orders |o--o{ referrals : "order_id"
```

## Running the platform

```mermaid
erDiagram
  config_versions {
    text id PK
  }
  countries {
    text id PK
  }
  counters {
    text id PK
  }
  tickets {
    text id PK
    text account_id FK
    text order_id FK
    text status
  }
  accounts ||--o{ tickets : "account_id"
  orders |o--o{ tickets : "order_id"
  incidents {
    text id PK
  }
  faults {
    text id PK
  }
  app_starts {
    text id PK
  }
```
