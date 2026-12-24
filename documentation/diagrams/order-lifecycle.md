# The life of an order

```mermaid
stateDiagram-v2
  [*] --> pending: customer orders. Stock is held
  pending --> accepted: shop
  pending --> rejected: shop, with a reason
  pending --> cancelled: customer, staff, 30 min unpaid,<br/>or no answer if staff set a time
  accepted --> preparing: shop
  accepted --> cancelled: shop or staff
  preparing --> ready: shop
  preparing --> cancelled: shop or staff
  ready --> rider_assigned: a rider accepts
  ready --> on_the_way: shop's own staff leave
  ready --> delivered: collected at the shop
  ready --> cancelled: staff
  rider_assigned --> ready: rider hands it back,<br/>or staff take it back
  rider_assigned --> picked_up: rider collects
  rider_assigned --> cancelled: staff
  picked_up --> on_the_way: this drop is next
  picked_up --> delivered: PIN or photo
  picked_up --> cancelled: can't deliver, or staff
  on_the_way --> delivered: PIN, photo, or own staff
  on_the_way --> cancelled: can't deliver, or staff
  delivered --> [*]: money shared out
  cancelled --> [*]: stock back, refund if paid
  rejected --> [*]: stock back, refund if paid
```

## Its payment, which moves on its own

```mermaid
stateDiagram-v2
  [*] --> unpaid
  unpaid --> processing: a prompt is sent
  processing --> paid: the provider confirms
  processing --> failed: refused or timed out
  failed --> processing: tries again
  failed --> paid: the money came late
  unpaid --> paid: cash, when delivered
  paid --> refunded: refunds reach the whole amount
```
