# The order state machine

[See it drawn](diagrams/order-lifecycle.md). `moveOrder()` in [`services/orders.ts`](../apps/backend/src/services/orders.ts) is the only code that
changes an order's state, and a test makes sure it stays so.

An order has **ten** states. Its payment, its refunds and its trip have their own, because they move at their own pace: an order can be
on the way while a refund waits.

## The brief's 18 states

Nothing was renamed: the apps and saved orders use these names, and renaming them would add nothing
([ADR 13](ARCHITECTURE_DECISION_RECORDS/0013-keep-order-states.md)).

| In the brief                                           | In KIOSK                                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| CREATED                                                | `pending`. Placing an order is one step, so nothing half-made is ever saved                    |
| PENDING_PAYMENT                                        | `pending`, payment `unpaid` or `processing`. The shop doesn't see it yet                       |
| PAYMENT_CONFIRMED                                      | `pending`, payment `paid`. The shop is told now                                                |
| BUSINESS_ACCEPTED                                      | `accepted`                                                                                     |
| PREPARING, READY_FOR_PICKUP, RIDER_ASSIGNED, PICKED_UP | `preparing`, `ready`, `rider_assigned`, `picked_up`                                            |
| OUT_FOR_DELIVERY                                       | `on_the_way`                                                                                   |
| DELIVERED, COMPLETED                                   | `delivered`. The money is shared out in the same transaction, so there is no time between them |
| REJECTED, CANCELLED                                    | `rejected`, `cancelled`                                                                        |
| PAYMENT_FAILED                                         | payment `failed`. The order stays `pending` and can be paid again                              |
| DELIVERY_FAILED                                        | `cancelled` with a `failReason`                                                                |
| REFUND_PENDING                                         | a refund that is `requested` or `approved`                                                     |
| REFUNDED                                               | payment `refunded`, once refunds reach the whole amount                                        |
| DISPUTED                                               | a dispute ticket that is `open`. It never moves money by itself                                |

## Every step

| From                      | To               | Who                        | Only if                                                                            |
| ------------------------- | ---------------- | -------------------------- | ---------------------------------------------------------------------------------- |
| –                         | `pending`        | Customer                   | Shop is open, in stock, price unchanged, delivery pays for itself or is subsidised |
| `pending`                 | `accepted`       | Shop                       | Paid, or cash on delivery                                                          |
| `pending`                 | `rejected`       | Shop                       | A reason is given                                                                  |
| `pending`                 | `cancelled`      | Customer, staff, the clock | See below                                                                          |
| `accepted`                | `preparing`      | Shop                       |                                                                                    |
| `preparing`               | `ready`          | Shop                       | Its way of delivering agrees with what the customer chose                          |
| `accepted`, `preparing`   | `cancelled`      | Shop, staff                | A reason is given                                                                  |
| `ready`                   | `rider_assigned` | Rider                      | Online, not suspended, on no other trip, room for the cash                         |
| `rider_assigned`          | `ready`          | The same rider, staff      | Not collected yet                                                                  |
| `rider_assigned`          | `picked_up`      | The same rider             |                                                                                    |
| `picked_up`               | `on_the_way`     | By itself                  | This drop is next                                                                  |
| `ready`                   | `on_the_way`     | Shop                       | Its own staff deliver                                                              |
| `ready`                   | `delivered`      | Shop                       | The customer collects, and gives their PIN, or a photo                             |
| `on_the_way`              | `delivered`      | Shop                       | Its own staff deliver, with the customer's PIN, or a photo                         |
| `on_the_way`, `picked_up` | `delivered`      | The same rider             | The customer's PIN, or a photo                                                     |
| `on_the_way`, `picked_up` | `cancelled`      | The same rider             | One of five reasons                                                                |
| any open state            | `cancelled`      | KIOSK staff                | A reason is given. Audited                                                         |

**Anything else is refused**: 409 if the state has changed, 404 if the order isn't theirs. `delivered`, `cancelled` and `rejected` never change. Two people
at once can't both succeed, because the update itself names the state it starts from.

## What each step does

| Step                           | Stock             | Money                                                                 | Who hears                                            |
| ------------------------------ | ----------------- | --------------------------------------------------------------------- | ---------------------------------------------------- |
| Placed                         | Held              | Offer budgets, credit and subsidy are held                            | The shop, for cash                                   |
| Paid                           | –                 | `customer_deposits` grows                                             | Customer, and the shop                               |
| `accepted` to `rider_assigned` | –                 | –                                                                     | Customer, and riders nearby when it is ready         |
| `on_the_way`                   | –                 | –                                                                     | Customer, also by SMS if push can't reach them       |
| `delivered`                    | Sold              | Sale, commission, fees and rewards are booked in the same transaction | Customer                                             |
| `rejected`, `cancelled`        | Back on the shelf | What was held goes back. If it was paid, a refund waits for staff     | Customer, also by SMS, and the rider if there is one |
| Delivery failed                | Back on the shelf | As cancelled. The rider still earns 60                                | Customer                                             |

## Clocks

| After                                        | What happens                                                                                         | Where                     |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------- |
| 2 minutes without a payment answer           | KIOSK asks the provider                                                                              | `services/payments.ts`    |
| 10 minutes                                   | The payment expires. Late money is still accepted                                                    | `services/payments.ts`    |
| 30 minutes unpaid                            | The order is cancelled, and nobody is charged                                                        | `services/payments.ts`    |
| 15 minutes paid and unanswered               | Warning to staff                                                                                     | `services/monitor.ts`     |
| A time staff choose, **off at first**        | The unanswered order is cancelled, and a paid customer gets a refund to approve. Settings → Checkout | `services/order-sweep.ts` |
| 15 minutes ready without a rider             | Warning to staff                                                                                     | `services/monitor.ts`     |
| 45 minutes accepted and not collected        | Critical alert. Staff can find another rider                                                         | `services/monitor.ts`     |
| 3 hours on the way                           | Warning to staff                                                                                     | `services/monitor.ts`     |
| 2 minutes after a step nobody was told about | The news is sent                                                                                     | `services/order-sweep.ts` |

For an order placed for later, the time to answer starts at the time it is wanted.

## A shop that closes

No new order is written and no payment starts for a shop that is shut, paused or suspended: `services/hours.ts`. Orders it already
has carry on through the same steps.

## Trace

Every step is kept on the order with its time and who took it. Steps by staff are also in the audit log. Tests: `orders.test.ts`, `delivery.test.ts`,
`order-sweep.test.ts`, `payments.test.ts`.
