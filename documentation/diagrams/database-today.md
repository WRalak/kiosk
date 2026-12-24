# The collections that run today

Made from [collections.md](../database/collections.md), which has every field and index. Only keys, links, amounts and
states are drawn. `configVersions`, `counters`, `countries`, `faults`, `incidents` and `appStarts` link to nothing.
Every record also has `country`.

## People

```mermaid
erDiagram
  accounts {
    string phone UK
    number credit
    string referralCode UK
    objectid _id PK
  }
  roleGrants {
    objectid accountId FK
    string status
    objectid businessId FK
    objectid riderId FK
    objectid decidedBy FK
    objectid _id PK
  }
  sessions {
    string tokenHash UK
    string refreshHash UK
    objectid accountId FK
    objectid _id PK
  }
  otpCodes {
    string phone UK
    objectid _id PK
  }
  signInEvents {
    objectid _id PK
  }
  adminUsers {
    string email UK
    objectid _id PK
  }
  adminSessions {
    string tokenHash UK
    objectid adminUserId FK
    objectid _id PK
  }
  auditLogs {
    objectid _id PK
  }
  rateLimits {
    string key UK
    objectid _id PK
  }
  uploads {
    string key UK
    objectid accountId FK
    objectid _id PK
  }
  tickets {
    objectid accountId FK
    objectid orderId FK
    string status
    objectid _id PK
  }
  accounts ||--o{ roleGrants : "accountId"
  adminUsers |o--o{ roleGrants : "decidedBy"
  accounts ||--o{ sessions : "accountId"
  adminUsers ||--o{ adminSessions : "adminUserId"
  accounts ||--o{ uploads : "accountId"
  accounts ||--o{ tickets : "accountId"
```

## Shops and orders

```mermaid
erDiagram
  accounts {
    string phone UK
    number credit
    string referralCode UK
    objectid _id PK
  }
  businesses {
    string status
    objectid parentId FK
    objectid _id PK
  }
  staff {
    objectid businessId FK
    objectid accountId FK
    objectid _id PK
  }
  products {
    objectid businessId FK
    number price
    number stock
    objectid _id PK
  }
  stockMoves {
    objectid productId FK
    objectid businessId FK
    number balance
    objectid by FK
    objectid _id PK
  }
  counterSales {
    objectid businessId FK
    objectid by FK
    number total
    objectid voidedBy FK
    objectid _id PK
  }
  orders {
    string number UK
    objectid customerId FK
    objectid businessId FK
    number credit
    number commission
    objectid commissionRuleId FK
    number total
    string paymentStatus
    string status
    objectid riderId FK
    objectid _id PK
  }
  addresses {
    objectid accountId FK
    objectid _id PK
  }
  favourites {
    objectid accountId FK
    objectid businessId FK
    objectid _id PK
  }
  groupbaskets {
    string code UK
    objectid hostId FK
    objectid businessId FK
    string status
    objectid _id PK
  }
  promotions {
    objectid businessId FK
    objectid_list productIds FK
    objectid _id PK
  }
  promotionUses {
    objectid promotionId FK
    objectid orderId FK
    objectid _id PK
  }
  productReports {
    objectid productId FK
    objectid accountId FK
    objectid _id PK
  }
  businesses |o--o{ businesses : "parentId"
  businesses ||--o{ staff : "businessId"
  accounts ||--o{ staff : "accountId"
  businesses ||--o{ products : "businessId"
  products ||--o{ stockMoves : "productId"
  businesses ||--o{ stockMoves : "businessId"
  accounts ||--o{ stockMoves : "by"
  businesses ||--o{ counterSales : "businessId"
  accounts ||--o{ counterSales : "by"
  products |o--o{ counterSales : "items.productId"
  accounts |o--o{ counterSales : "voidedBy"
  accounts ||--o{ orders : "customerId"
  businesses ||--o{ orders : "businessId"
  products ||--o{ orders : "items.productId"
  promotions ||--o{ orders : "promotions.promotionId"
  accounts ||--o{ addresses : "accountId"
  accounts ||--o{ favourites : "accountId"
  businesses ||--o{ favourites : "businessId"
  accounts ||--o{ groupbaskets : "hostId"
  businesses ||--o{ groupbaskets : "businessId"
  accounts ||--o{ groupbaskets : "people.accountId"
  products ||--o{ groupbaskets : "people.items.productId"
  businesses |o--o{ promotions : "businessId"
  products |o--o{ promotions : "productIds"
  promotions ||--o{ promotionUses : "promotionId"
  orders ||--o{ promotionUses : "orderId"
  products ||--o{ productReports : "productId"
  accounts ||--o{ productReports : "accountId"
```

## Delivery

```mermaid
erDiagram
  orders {
    string number UK
    objectid customerId FK
    objectid businessId FK
    number credit
    number commission
    objectid commissionRuleId FK
    number total
    string paymentStatus
    string status
    objectid riderId FK
    objectid _id PK
  }
  businesses {
    string status
    objectid parentId FK
    objectid _id PK
  }
  riders {
    objectid accountId FK
    string status
    number cashInHand
    objectid _id PK
  }
  jobs {
    objectid businessId FK
    string status
    objectid riderId FK
    objectid_list declinedBy FK
    objectid _id PK
  }
  locationPings {
    objectid riderId FK
    objectid jobId FK
    objectid _id PK
  }
  zones {
    objectid _id PK
  }
  accounts {
    string phone UK
    number credit
    string referralCode UK
    objectid _id PK
  }
  accounts ||--o{ orders : "customerId"
  businesses ||--o{ orders : "businessId"
  riders |o--o{ orders : "riderId"
  businesses |o--o{ businesses : "parentId"
  accounts ||--o| riders : "accountId"
  businesses ||--o{ jobs : "businessId"
  orders ||--o{ jobs : "drops.orderId"
  riders |o--o| jobs : "riderId"
  riders |o--o{ jobs : "declinedBy"
  riders ||--o{ locationPings : "riderId"
  jobs ||--o{ locationPings : "jobId"
```

## Money

```mermaid
erDiagram
  accounts {
    string phone UK
    number credit
    string referralCode UK
    objectid _id PK
  }
  businesses {
    string status
    objectid parentId FK
    objectid _id PK
  }
  riders {
    objectid accountId FK
    string status
    number cashInHand
    objectid _id PK
  }
  orders {
    string number UK
    objectid customerId FK
    objectid businessId FK
    number credit
    number commission
    objectid commissionRuleId FK
    number total
    string paymentStatus
    string status
    objectid riderId FK
    objectid _id PK
  }
  payments {
    objectid orderId FK
    objectid riderId FK
    number amount
    string checkoutRequestId UK
    string mpesaReceipt UK
    string status
    objectid _id PK
  }
  refunds {
    objectid orderId FK
    number amount
    string status
    objectid decidedBy FK
    objectid _id PK
  }
  ledgerEntries {
    string key UK
    string debit
    string credit
    number amount
    string status
    objectid orderId FK
    objectid businessId FK
    objectid riderId FK
    objectid accountId FK
    objectid reverses FK
    objectid _id PK
  }
  payouts {
    objectid payeeId UK
    objectid refundId FK
    objectid paymentId FK
    number net
    string status
    string mpesaRef UK
    objectid _id PK
  }
  commissionRules {
    objectid businessId FK
    objectid _id PK
  }
  creditMoves {
    string key UK
    objectid accountId FK
    objectid orderId FK
    objectid _id PK
  }
  pointLots {
    objectid accountId FK
    objectid orderId FK
    objectid _id PK
  }
  pointMoves {
    objectid accountId FK
    objectid orderId FK
    objectid _id PK
  }
  referrals {
    objectid referrerId FK
    objectid friendId FK
    string phoneHash UK
    string status
    objectid orderId FK
    objectid _id PK
  }
  subscriptions {
    objectid businessId FK
    number price
    string status
    objectid _id PK
  }
  campaigns {
    objectid businessId FK
    objectid productId FK
    string status
    objectid _id PK
  }
  adEvents {
    string key UK
    objectid _id PK
  }
  businesses |o--o{ businesses : "parentId"
  accounts ||--o| riders : "accountId"
  accounts ||--o{ orders : "customerId"
  businesses ||--o{ orders : "businessId"
  commissionRules |o--o{ orders : "commissionRuleId"
  riders |o--o{ orders : "riderId"
  orders |o--o| payments : "orderId"
  riders |o--o{ payments : "riderId"
  orders ||--o{ refunds : "orderId"
  orders |o--o{ ledgerEntries : "orderId"
  businesses |o--o{ ledgerEntries : "businessId"
  riders |o--o{ ledgerEntries : "riderId"
  accounts |o--o{ ledgerEntries : "accountId"
  ledgerEntries |o--o| ledgerEntries : "reverses"
  refunds |o--o| payouts : "refundId"
  payments |o--o| payouts : "paymentId"
  businesses |o--o{ commissionRules : "businessId"
  accounts ||--o{ creditMoves : "accountId"
  orders |o--o{ creditMoves : "orderId"
  accounts ||--o{ pointLots : "accountId"
  orders ||--o| pointLots : "orderId"
  accounts ||--o{ pointMoves : "accountId"
  orders |o--o{ pointMoves : "orderId"
  accounts ||--o{ referrals : "referrerId"
  accounts ||--o| referrals : "friendId"
  orders |o--o{ referrals : "orderId"
  businesses ||--o| subscriptions : "businessId"
  businesses ||--o{ campaigns : "businessId"
```
