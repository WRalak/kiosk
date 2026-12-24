# Backend modules

Arrows point at what a part needs. [`architecture.test.ts`](../../apps/backend/test/architecture.test.ts) fails if a circle
appears, or if a service starts to need a route.

```mermaid
flowchart TB
  subgraph Routes["modules/ — routes: check, call a service, answer"]
    auth & me & catalog & market & customer & payR[payments] & business & shop & counter & sales & riderR[rider] & trackingR[tracking] & console["admin and console-*"]
  end
  subgraph Rules["services/ — the rules"]
    direction TB
    identity["Identity<br/>otp, sign-in-guard, accounts, admin-auth, rooms"]
    orders["Orders<br/>pricing, orders, stock, order-sweep"]
    delivery["Delivery<br/>jobs, zones, tracking"]
    payments["Payments<br/>payments, gateways, mpesa"]
    money["Money<br/>ledger, settle, payouts, margin, rewards, growth, reconcile, finance, reports"]
    config["Settings<br/>config, countries"]
    news["News<br/>events, notify, sms"]
    watch["Watching<br/>monitor, faults, schedule, purge"]
    files["Files<br/>storage, photos"]
  end
  subgraph Records["models/ — records, and the rules the database keeps"]
    M[(identity, marketplace, commerce, delivery, payments, finance, admin, ops)]
  end
  Routes --> Rules --> Records
  payments --> orders
  payments --> news
  payments --> money
  delivery --> orders
  orders --> money
  orders --> config
  money --> config
  news --> delivery
  watch --> money
  delivery --> identity
```
