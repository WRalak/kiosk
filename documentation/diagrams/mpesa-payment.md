# An M-Pesa payment

```mermaid
sequenceDiagram
  actor P as Customer
  participant App
  participant API
  participant DB as PostgreSQL
  participant D as Daraja
  App->>API: POST /v1/payments/start { orderId }
  API->>DB: the order is theirs and unpaid. The amount comes from the order
  API->>D: STK push
  D-->>API: CheckoutRequestID
  API->>DB: save payment: pending. An index allows one per order
  D->>P: prompt on the phone
  P->>D: M-Pesa PIN
  par the callback
    D->>API: POST /v1/payments/mpesa/callback/{secret}
    API-->>D: 200 at once
    API->>API: only a hint: go and ask
  and the app asks
    App->>API: GET /v1/payments/{orderId}/status
  and the sweeper, 2 minutes on
    API->>DB: payments still pending
  end
  API->>D: STK Query
  alt ResultCode 0
    API->>DB: one transaction: payment confirmed, order paid, ledger row payment:…
    API-->>App: Paid
    API->>API: tell the shop
  else refused, cancelled or timed out
    API->>DB: payment failed, order can be paid again
    API-->>App: what went wrong, and try again
  else no answer yet
    API->>API: ask again later. Unknown for 10 minutes: expired, but late money is still accepted
  end
  Note over API,DB: the same callback again: already confirmed, nothing changes
  Note over API,DB: money for a closed or paid order: a refund for staff to approve
  Note over API,DB: money no order matches: kept as unmatched for staff
```

Airtel, MTN and Paystack go through the same steps, except that KIOSK chooses the payment's name and saves it **before**
asking. If their answer never comes, the payment is still there to follow up.
