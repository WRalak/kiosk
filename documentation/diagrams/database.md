# Database diagrams: the relational design

Written by [`generate.mjs`](../database/generate.mjs) from the same database as [tables.md](../database/tables.md). Don’t edit
them by hand. Each part shows its own tables with their keys, and other parts’ tables as empty boxes. Links to staff who
signed something, and to `countries`, are left out: nearly every table has them.

## Places

```mermaid
erDiagram
  countries {
    country_code code PK
  }
  country_checks {
    country_code country PK, FK
    text check_name PK
  }
  countries ||--o{ country_checks : "country"
  regions {
    uuid id PK
    country_code country FK
  }
  countries ||--o{ regions : "country"
  cities {
    uuid id PK
    uuid region_id FK
    country_code country FK
  }
  regions ||--o{ cities : "region_id"
  neighbourhoods {
    uuid id PK
    uuid city_id FK
    country_code country FK
  }
  cities ||--o{ neighbourhoods : "city_id"
  delivery_zones {
    uuid id PK
    uuid neighbourhood_id FK, UK
    country_code country FK
  }
  neighbourhoods ||--o| delivery_zones : "neighbourhood_id"
```

## People and access

```mermaid
erDiagram
  users {
    uuid id PK
    country_code country FK
  }
  user_sessions {
    uuid id PK
    uuid user_id FK
    key_hash access_hash UK
    key_hash refresh_hash UK
  }
  users ||--o{ user_sessions : "user_id"
  spent_refresh_keys {
    key_hash key_hash PK
    uuid session_id FK
  }
  user_sessions ||--o{ spent_refresh_keys : "session_id"
  otp_codes {
    e164 phone PK
  }
  sign_in_events {
    bigint id PK
  }
  user_roles {
    uuid user_id PK, FK
    text role PK, FK
    review_status status
    uuid decided_by FK
  }
  admin_users |o--o{ user_roles : "decided_by"
  roles ||--o{ user_roles : "role"
  users ||--o{ user_roles : "user_id"
  roles {
    text key PK
  }
  permissions {
    text key PK
  }
  role_permissions {
    text role PK, FK
    text permission PK, FK
  }
  permissions ||--o{ role_permissions : "permission"
  roles ||--o{ role_permissions : "role"
  admin_users {
    uuid id PK
    citext email UK
  }
  admin_sessions {
    uuid id PK
    uuid admin_user_id FK
    key_hash token_hash UK
  }
  admin_users ||--o{ admin_sessions : "admin_user_id"
  admin_user_roles {
    uuid admin_user_id PK, FK
    country_code country PK, FK
    text role FK
  }
  admin_users ||--o{ admin_user_roles : "admin_user_id"
  roles ||--o{ admin_user_roles : "role"
  uploads {
    text key PK
    uuid owner_id FK
  }
  users ||--o{ uploads : "owner_id"
```

## Customers and rewards

```mermaid
erDiagram
  customers {
    uuid user_id PK, FK
    country_code country FK
    text referral_code UK
  }
  users ||--o| customers : "user_id"
  customer_preferences {
    uuid customer_id PK, FK
  }
  customers ||--o| customer_preferences : "customer_id"
  customer_addresses {
    uuid id PK
    uuid customer_id FK
    country_code country FK
    uuid neighbourhood_id FK
  }
  customers ||--o{ customer_addresses : "customer_id"
  neighbourhoods ||--o{ customer_addresses : "neighbourhood_id"
  customer_favourites {
    uuid customer_id PK, FK
    uuid branch_id PK, FK
  }
  business_branches ||--o{ customer_favourites : "branch_id"
  customers ||--o{ customer_favourites : "customer_id"
  customer_credit_moves {
    uuid id PK
    text idempotency_key UK
    uuid customer_id FK
    uuid order_id FK
  }
  customers ||--o{ customer_credit_moves : "customer_id"
  orders |o--o{ customer_credit_moves : "order_id"
  loyalty_lots {
    uuid id PK
    uuid customer_id FK
    uuid order_id FK, UK
  }
  customers ||--o{ loyalty_lots : "customer_id"
  orders ||--o| loyalty_lots : "order_id"
  loyalty_moves {
    uuid id PK
    uuid customer_id FK
    uuid order_id FK
  }
  customers ||--o{ loyalty_moves : "customer_id"
  orders |o--o{ loyalty_moves : "order_id"
  referrals {
    uuid id PK
    uuid referrer_id FK
    uuid friend_id FK, UK
    key_hash friend_phone_hash UK
    text status
    uuid order_id FK
  }
  customers ||--o| referrals : "friend_id"
  orders |o--o{ referrals : "order_id"
  customers ||--o{ referrals : "referrer_id"
```

## Businesses

```mermaid
erDiagram
  businesses {
    uuid id PK
    country_code country FK
    text category FK
  }
  categories ||--o{ businesses : "category"
  business_branches {
    uuid id PK
    uuid business_id FK
    country_code country FK
    uuid neighbourhood_id FK
    text status
  }
  businesses ||--o{ business_branches : "business_id"
  neighbourhoods ||--o{ business_branches : "neighbourhood_id"
  business_staff {
    uuid branch_id PK, FK
    uuid user_id PK, FK
    text role FK
  }
  business_branches ||--o{ business_staff : "branch_id"
  users ||--o{ business_staff : "user_id"
  business_documents {
    uuid id PK
    uuid business_id FK
    text file_key FK
    uuid verified_by FK
  }
  businesses ||--o{ business_documents : "business_id"
  business_verifications {
    uuid id PK
    uuid branch_id FK
    review_status status
    uuid submitted_by FK
    uuid decided_by FK
  }
  business_branches ||--o{ business_verifications : "branch_id"
  users ||--o{ business_verifications : "submitted_by"
  business_payout_accounts {
    uuid id PK
    uuid business_id FK
    uuid set_by FK
  }
  businesses ||--o{ business_payout_accounts : "business_id"
  business_subscriptions {
    uuid business_id PK, FK
    text status
  }
  businesses ||--o| business_subscriptions : "business_id"
  ad_campaigns {
    uuid id PK
    uuid branch_id FK
    uuid product_id FK
    text status
  }
  business_branches ||--o{ ad_campaigns : "branch_id"
  products |o--o{ ad_campaigns : "product_id"
```

## Things for sale

```mermaid
erDiagram
  categories {
    text key PK
  }
  country_categories {
    country_code country PK, FK
    text category PK, FK
  }
  categories ||--o{ country_categories : "category"
  products {
    uuid id PK
    uuid branch_id FK
  }
  business_branches ||--o{ products : "branch_id"
  product_variants {
    uuid id PK
    uuid product_id FK
  }
  products ||--o{ product_variants : "product_id"
  product_images {
    uuid product_id PK, FK
    smallint position PK
    text file_key FK
  }
  products ||--o{ product_images : "product_id"
  product_attributes {
    uuid product_id PK, FK
    text key PK
  }
  products ||--o{ product_attributes : "product_id"
  inventory {
    uuid product_id PK, FK
    integer on_hand
  }
  products ||--o| inventory : "product_id"
  inventory_movements {
    uuid id PK
    uuid product_id FK
    integer balance
    uuid order_id FK
    uuid by_user FK
  }
  users |o--o{ inventory_movements : "by_user"
  orders |o--o{ inventory_movements : "order_id"
  products ||--o{ inventory_movements : "product_id"
  product_reports {
    uuid product_id PK, FK
    uuid user_id PK, FK
  }
  products ||--o{ product_reports : "product_id"
  users ||--o{ product_reports : "user_id"
```

## Baskets and offers

```mermaid
erDiagram
  carts {
    uuid id PK
    uuid customer_id FK
    uuid branch_id FK
    text share_code UK
  }
  business_branches ||--o{ carts : "branch_id"
  customers ||--o{ carts : "customer_id"
  cart_items {
    uuid id PK
    uuid cart_id FK
    uuid added_by FK
    uuid product_id FK
    uuid variant_id FK
  }
  users ||--o{ cart_items : "added_by"
  carts ||--o{ cart_items : "cart_id"
  products ||--o{ cart_items : "product_id"
  product_variants |o--o{ cart_items : "variant_id"
  saved_carts {
    uuid id PK
    uuid customer_id FK
    uuid branch_id FK
  }
  business_branches ||--o{ saved_carts : "branch_id"
  customers ||--o{ saved_carts : "customer_id"
  promotions {
    uuid id PK
    country_code country FK
    uuid branch_id FK
  }
  business_branches |o--o{ promotions : "branch_id"
  promotion_products {
    uuid promotion_id PK, FK
    uuid product_id PK, FK
  }
  products ||--o{ promotion_products : "product_id"
  promotions ||--o{ promotion_products : "promotion_id"
  coupons {
    uuid id PK
    uuid promotion_id FK
    country_code country FK
  }
  promotions ||--o{ coupons : "promotion_id"
  coupon_uses {
    uuid coupon_id PK, FK
    uuid order_id PK, FK
  }
  coupons ||--o{ coupon_uses : "coupon_id"
  orders ||--o{ coupon_uses : "order_id"
  commission_rules {
    uuid id PK
    country_code country FK
    text category FK
    uuid business_id FK
    uuid set_by FK
  }
  businesses |o--o{ commission_rules : "business_id"
  categories |o--o{ commission_rules : "category"
```

## Orders

```mermaid
erDiagram
  orders {
    uuid id PK
    text number UK
    country_code country FK
    currency_code currency FK
    uuid customer_id FK
    uuid branch_id FK
    order_status status
    order_payment_status payment_status
    money_amount subtotal
    money_amount total
    uuid commission_rule_id FK
  }
  business_branches ||--o{ orders : "branch_id"
  commission_rules |o--o{ orders : "commission_rule_id"
  customers ||--o{ orders : "customer_id"
  order_items {
    uuid id PK
    uuid order_id FK
    uuid product_id FK
  }
  orders ||--o{ order_items : "order_id"
  products ||--o{ order_items : "product_id"
  order_status_transitions {
    order_status from_status PK
    order_status to_status PK
  }
  order_status_history {
    bigint id PK
    uuid order_id FK
    order_status status
  }
  orders ||--o{ order_status_history : "order_id"
  order_cancellations {
    uuid order_id PK, FK
  }
  orders ||--o| order_cancellations : "order_id"
  order_notes {
    uuid id PK
    uuid order_id FK
    uuid author_id FK
  }
  orders ||--o{ order_notes : "order_id"
  order_promotions {
    uuid order_id PK, FK
    uuid promotion_id PK, FK
    uuid coupon_id FK
    money_amount amount
  }
  coupons |o--o{ order_promotions : "coupon_id"
  orders ||--o{ order_promotions : "order_id"
  promotions ||--o{ order_promotions : "promotion_id"
  order_ratings {
    uuid order_id PK, FK
    uuid branch_id FK
  }
  business_branches ||--o{ order_ratings : "branch_id"
  orders ||--o| order_ratings : "order_id"
  order_economics {
    uuid order_id PK, FK
  }
  orders ||--o| order_economics : "order_id"
  counter_sales {
    uuid id PK
    uuid branch_id FK
    uuid sold_by FK
    money_amount total
    uuid voided_by FK
  }
  business_branches ||--o{ counter_sales : "branch_id"
  users ||--o{ counter_sales : "sold_by"
  users |o--o{ counter_sales : "voided_by"
```

## Riders and delivery

```mermaid
erDiagram
  riders {
    uuid user_id PK, FK
    country_code country FK
    uuid neighbourhood_id FK
    text status
  }
  neighbourhoods ||--o{ riders : "neighbourhood_id"
  users ||--o| riders : "user_id"
  rider_vehicles {
    uuid id PK
    uuid rider_id FK
  }
  riders ||--o{ rider_vehicles : "rider_id"
  rider_documents {
    uuid id PK
    uuid rider_id FK
    text file_key FK
    uuid verified_by FK
  }
  riders ||--o{ rider_documents : "rider_id"
  rider_locations {
    uuid rider_id PK, FK
  }
  riders ||--o| rider_locations : "rider_id"
  delivery_trips {
    uuid id PK
    country_code country FK
    uuid branch_id FK
    uuid rider_id FK
    trip_status status
    money_amount earnings
  }
  business_branches ||--o{ delivery_trips : "branch_id"
  riders |o--o{ delivery_trips : "rider_id"
  deliveries {
    uuid order_id PK, FK
    uuid trip_id FK
    drop_status status
  }
  orders ||--o| deliveries : "order_id"
  delivery_trips ||--o{ deliveries : "trip_id"
  delivery_assignments {
    uuid id PK
    uuid trip_id FK
    uuid rider_id FK
    uuid decided_by FK
  }
  riders ||--o{ delivery_assignments : "rider_id"
  delivery_trips ||--o{ delivery_assignments : "trip_id"
  delivery_proofs {
    uuid order_id PK, FK
    text photo_key FK
  }
  orders ||--o| delivery_proofs : "order_id"
  location_pings {
    uuid trip_id PK, FK
    timestamptz at PK
  }
  delivery_trips ||--o{ location_pings : "trip_id"
```

## Payments

```mermaid
erDiagram
  payments {
    uuid id PK
    country_code country FK
    currency_code currency FK
    uuid order_id FK
    uuid rider_id FK
    money_amount amount
    payment_status status
  }
  orders |o--o{ payments : "order_id"
  riders |o--o{ payments : "rider_id"
  payment_attempts {
    uuid id PK
    uuid payment_id FK
  }
  payments ||--o{ payment_attempts : "payment_id"
  payment_callbacks {
    uuid id PK
    uuid payment_id FK
  }
  payments |o--o{ payment_callbacks : "payment_id"
  payment_reconciliations {
    uuid id PK
    country_code country FK
    bigint statement_amount
    bigint ledger_amount
    uuid signed_by FK
  }
  refunds {
    uuid id PK
    uuid order_id FK
    currency_code currency FK
    money_amount amount
    text status
    uuid decided_by FK
  }
  orders ||--o{ refunds : "order_id"
  refund_payouts {
    uuid id PK
    uuid refund_id FK, UK
    uuid payment_id FK, UK
    money_amount amount
    payout_status status
    uuid approved_by FK
    uuid request_id UK
  }
  payments |o--o| refund_payouts : "payment_id"
  refunds |o--o| refund_payouts : "refund_id"
```

## The books

```mermaid
erDiagram
  financial_accounts {
    uuid id PK
    country_code country FK
    currency_code currency FK
  }
  ledger_transactions {
    uuid id PK
    text idempotency_key UK
    currency_code currency FK
    text status
    uuid order_id FK
    uuid reverses FK, UK
  }
  orders |o--o{ ledger_transactions : "order_id"
  ledger_transactions |o--o| ledger_transactions : "reverses"
  ledger_entries {
    bigint id PK
    uuid transaction_id FK
    uuid account_id FK
    currency_code currency FK
    char_1 side
    money_amount amount
    uuid branch_id FK
    uuid rider_id FK
    uuid customer_id FK
  }
  financial_accounts ||--o{ ledger_entries : "account_id"
  business_branches |o--o{ ledger_entries : "branch_id"
  customers |o--o{ ledger_entries : "customer_id"
  riders |o--o{ ledger_entries : "rider_id"
  ledger_transactions ||--o{ ledger_entries : "transaction_id"
  account_snapshots {
    uuid account_id PK, FK
    date day PK
  }
  financial_accounts ||--o{ account_snapshots : "account_id"
  business_settlements {
    uuid id PK
    uuid branch_id FK
    uuid payout_account_id FK
    money_amount net
    payout_status status
    uuid approved_by FK
    uuid request_id UK
  }
  business_branches ||--o{ business_settlements : "branch_id"
  business_payout_accounts ||--o{ business_settlements : "payout_account_id"
  rider_payouts {
    uuid id PK
    uuid rider_id FK
    money_amount net
    payout_status status
    uuid approved_by FK
    uuid request_id UK
  }
  riders ||--o{ rider_payouts : "rider_id"
  platform_expenses {
    uuid id PK
    uuid transaction_id FK, UK
    currency_code currency FK
    money_amount amount
    text receipt_key FK
    uuid recorded_by FK
  }
  ledger_transactions ||--o| platform_expenses : "transaction_id"
  subsidy_budgets {
    text key PK
    country_code country FK
  }
```

## Running the platform

```mermaid
erDiagram
  notifications {
    uuid id PK
    uuid user_id FK
  }
  users ||--o{ notifications : "user_id"
  support_tickets {
    uuid id PK
    country_code country FK
    uuid user_id FK
    uuid order_id FK
    text status
    uuid owner_id FK
  }
  orders |o--o{ support_tickets : "order_id"
  users ||--o{ support_tickets : "user_id"
  disputes {
    uuid id PK
    uuid order_id FK
    uuid opened_by FK
    uuid refund_id FK
    text status
    uuid owner_id FK
  }
  users ||--o{ disputes : "opened_by"
  orders ||--o{ disputes : "order_id"
  refunds |o--o{ disputes : "refund_id"
  audit_logs {
    bigint id PK
    country_code country FK
  }
  system_settings {
    bigint id PK
    country_code country FK
    uuid set_by FK
  }
  outbox_events {
    bigint id PK
  }
  incidents {
    uuid id PK
  }
```
