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
  risk_events {
    text id PK
    text account_id FK
    text order_id FK
    text reviewed_by FK
  }
  accounts ||--o{ risk_events : "account_id"
  orders |o--o{ risk_events : "order_id"
  admin_users |o--o{ risk_events : "reviewed_by"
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
    text role FK
    text invited_by FK
    text status
    timestamp_with_time_zone status_at
    text status_note
  }
  admin_roles ||--o{ admin_users : "role"
  admin_users |o--o{ admin_users : "invited_by"
  admin_sessions {
    text id PK
    text token_hash UK
    text admin_user_id FK
  }
  admin_users ||--o{ admin_sessions : "admin_user_id"
  admin_roles {
    text id PK
    text key UK
  }
  admin_invitations {
    text id PK
    text role FK
    text token_hash UK
    text status
    text invited_by FK
    text shown_to FK
    text admin_user_id FK
  }
  admin_roles ||--o{ admin_invitations : "role"
  admin_users ||--o{ admin_invitations : "invited_by"
  admin_users |o--o{ admin_invitations : "shown_to"
  admin_users |o--o{ admin_invitations : "admin_user_id"
  admin_resets {
    text id PK
    text admin_user_id FK
    text token_hash UK
    text asked_by FK
    text shown_to FK
  }
  admin_users ||--o{ admin_resets : "admin_user_id"
  admin_users |o--o{ admin_resets : "asked_by"
  admin_users |o--o{ admin_resets : "shown_to"
  admin_sign_ins {
    text id PK
    text admin_user_id FK
  }
  admin_users |o--o{ admin_sign_ins : "admin_user_id"
  role_access {
    text id PK
    text role FK
  }
  admin_roles ||--o{ role_access : "role"
  approvals {
    text id PK
    bigint amount
    text asked_by FK
    text status
    text decided_by FK
  }
  admin_users ||--o{ approvals : "asked_by"
  admin_users |o--o{ approvals : "decided_by"
  audit_logs {
    text id PK
    text approval_id FK
  }
  approvals |o--o{ audit_logs : "approval_id"
  uploads {
    text id PK
    text key UK
    text account_id FK
  }
  accounts ||--o{ uploads : "account_id"
  consents {
    text id PK
    text account_id FK
  }
  accounts ||--o{ consents : "account_id"
  privacy_requests {
    text id PK
    text account_id FK
    text status
    text approval_id FK
  }
  accounts ||--o{ privacy_requests : "account_id"
  approvals |o--o{ privacy_requests : "approval_id"
  disclosures {
    text id PK
    text account_id FK
    text approval_id FK
  }
  accounts |o--o{ disclosures : "account_id"
  approvals ||--o{ disclosures : "approval_id"
  purges {
    text id PK
  }
```

## Shops and what they sell

```mermaid
erDiagram
  businesses {
    text id PK
    text category FK
    text status
    text parent_id FK
  }
  categories ||--o{ businesses : "category"
  businesses |o--o{ businesses : "parent_id"
  shop_hour_changes {
    text id PK
    text business_id FK
  }
  businesses ||--o{ shop_hour_changes : "business_id"
  staff {
    text id PK
    text business_id FK
    text account_id FK
  }
  businesses ||--o{ staff : "business_id"
  accounts ||--o{ staff : "account_id"
  applications {
    text id PK
    text reference UK
    text account_id FK
    text status
    text reviewer_id FK
    text decided_by FK
    text business_id FK
    text rider_id FK
  }
  accounts ||--o{ applications : "account_id"
  businesses |o--o{ applications : "business_id"
  riders |o--o{ applications : "rider_id"
  application_events {
    text id PK
    text application_id FK
  }
  applications ||--o{ application_events : "application_id"
  categories {
    text id PK
    text key UK
    text parent_key FK
  }
  categories |o--o{ categories : "parent_key"
  products {
    text id PK
    text business_id FK
    integer stock
    integer low_stock_at
  }
  businesses ||--o{ products : "business_id"
  price_changes {
    text id PK
  }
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
  saved_products {
    text id PK
    text account_id FK
    text product_id FK
  }
  accounts ||--o{ saved_products : "account_id"
  products ||--o{ saved_products : "product_id"
  licences {
    text id PK
    text business_id FK
    text status
    text sent_by FK
  }
  businesses ||--o{ licences : "business_id"
  accounts ||--o{ licences : "sent_by"
  restricted_events {
    text id PK
    text business_id FK
    text order_id FK
    text licence_id FK
  }
  businesses |o--o{ restricted_events : "business_id"
  orders |o--o{ restricted_events : "order_id"
  licences |o--o{ restricted_events : "licence_id"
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
    text recipient_link_hash UK
    text payment_status
    text status
    text rider_id FK
    text carrier_id FK
  }
  accounts ||--o{ orders : "customer_id"
  businesses ||--o{ orders : "business_id"
  commission_rules |o--o{ orders : "commission_rule_id"
  riders |o--o{ orders : "rider_id"
  staff |o--o{ orders : "carrier_id"
  addresses {
    text id PK
    text account_id FK
  }
  accounts ||--o{ addresses : "account_id"
  recipients {
    text id PK
    text account_id FK
  }
  accounts ||--o{ recipients : "account_id"
  order_changes {
    text id PK
    text order_id FK
  }
  orders ||--o{ order_changes : "order_id"
  order_events {
    text id PK
    text order_id FK
  }
  orders ||--o{ order_events : "order_id"
  shortages {
    text id PK
    text order_id FK
    text status
    text asked_by FK
  }
  orders ||--o{ shortages : "order_id"
  accounts ||--o{ shortages : "asked_by"
  recipient_notices {
    text id PK
    text order_id FK
  }
  orders ||--o{ recipient_notices : "order_id"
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
  rider_shifts {
    text id PK
    text rider_id FK
    text status
  }
  riders ||--o{ rider_shifts : "rider_id"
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
    text asked_by FK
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
    text category FK
    text business_id FK
  }
  categories |o--o{ commission_rules : "category"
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
  config_drafts {
    text id PK
  }
  countries {
    text id PK
  }
  counters {
    text id PK
  }
  notices {
    text id PK
    text account_id FK
  }
  accounts ||--o{ notices : "account_id"
  tickets {
    text id PK
    text account_id FK
    text order_id FK
    text status
    text owner_id FK
    text reference UK
    text side_of FK
    text appeal_of FK
    text made_by FK
    text decided_by FK
  }
  accounts ||--o{ tickets : "account_id"
  orders |o--o{ tickets : "order_id"
  tickets |o--o{ tickets : "side_of"
  tickets |o--o{ tickets : "appeal_of"
  ticket_files {
    text id PK
    text ticket_id FK
    text file_key UK
  }
  tickets ||--o{ ticket_files : "ticket_id"
  contacts {
    text id PK
    text account_id FK
  }
  accounts ||--o{ contacts : "account_id"
  ticket_events {
    text id PK
    text ticket_id FK
  }
  tickets ||--o{ ticket_events : "ticket_id"
  risk_assessments {
    text id PK
    text case_id FK
    text reviewed_by FK
  }
  cases |o--o{ risk_assessments : "case_id"
  cases {
    text id PK
    text number UK
    text order_id FK
    text ticket_id FK
    text status
    text owner_id FK
  }
  orders |o--o{ cases : "order_id"
  tickets |o--o{ cases : "ticket_id"
  case_events {
    text id PK
    text case_id FK
  }
  cases ||--o{ case_events : "case_id"
  incidents {
    text id PK
  }
  faults {
    text id PK
  }
  app_starts {
    text id PK
  }
  releases {
    text id PK
  }
  message_templates {
    text id PK
    text name UK
  }
  broadcasts {
    text id PK
    text status
  }
  broadcast_copies {
    text id PK
    text broadcast_id FK
    text account_id FK
    text status
  }
  broadcasts ||--o{ broadcast_copies : "broadcast_id"
  accounts ||--o{ broadcast_copies : "account_id"
```
