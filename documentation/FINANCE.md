# How KIOSK makes and moves money

All amounts are whole Kenyan shillings. Every price and rate below is a **launch value** that a super admin can
change in the console (Settings → Rates and rules). A change is checked, audited, starts at a chosen time and keeps
every earlier version. Orders keep the amounts they were placed with.

The calculations live in one place, [`packages/utilities/src/finance.ts`](../packages/utilities/src/finance.ts), and are run
by the API. The app and console only show the results.

## Income

| Income        | Launch value                                                                           | When it counts     |
| ------------- | -------------------------------------------------------------------------------------- | ------------------ |
| Commission    | Restaurants 10%, butcheries and bakeries 7%, fashion and beauty 8%, everything else 5% | On delivery        |
| Delivery      | Up to 2 km 60, 4 km 80, 6 km 110, 8 km 140, then 20 for each further km, up to 20 km   | On delivery        |
| Service fee   | Items below 500: 10. 500 to 1,500: 15. Above: 20                                       | On delivery        |
| Advertising   | **Off.** 100 to 500 a day by placement                                                 | As the days run    |
| Subscriptions | **Off.** Free 0, Growth 500, Business Pro 1,000, Enterprise by agreement               | When a plan renews |

- Commission is on the price of the goods, never on delivery. A business's own discount lowers it; a KIOSK code
  doesn't. The most specific rule wins: one business, then its category, then everyone. A promotional rate must have an
  end date and beats a standard one while it runs.
- Distance is in a straight line between the shop and the address. Settings can switch to one fee per estate, add an
  extra charge for an estate, add capped surge pricing, or make delivery free above an amount. Free delivery is paid for
  from the subsidy budget below.
- When a business delivers with its own staff, the delivery fee is theirs.

**Worked example.** Goods 10,000, business discount 500, commission 5%: the business receives 9,500 − 475 = **9,025**.
A customer buying goods for 800, delivery 100, service fee 15 and a code worth 50 pays **865**.

## Costs

| Cost              | Launch value                                                                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rider pay         | First drop by distance, extra drops by their own rule (below), 60 for a failed drop. Area, peak, waiting and daily bonuses are available and set to 0 |
| Referrals         | 50 credit each, after the friend's first delivered order of 200 or more. Pairs that share a phone are held for a person                               |
| Loyalty           | 1 point per 100 spent on goods, worth 1 shilling of credit, expires after 365 days. Never cash                                                        |
| KIOSK promo codes | Each has a budget the API won't exceed                                                                                                                |
| M-Pesa charges    | **0 until you enter your Safaricom tariff**                                                                                                           |

### Rider pay

The first drop of a trip pays by its distance from the shop, and never less than the minimum of 75. **75 is
provisional.**

| Distance   | Rider earns                  | Customer pays | Left for KIOSK |
| ---------- | ---------------------------- | ------------- | -------------- |
| Up to 2 km | 75                           | 60            | **−15**        |
| 2 to 4 km  | 90                           | 80            | **−10**        |
| 4 to 6 km  | 110                          | 110           | 0              |
| 6 to 8 km  | 130                          | 140           | 10             |
| Past 8 km  | 130 + 20 for each started km | 140 + 20      | 10             |

Those margins are before processing and running costs, which are 0 until you enter real ones.

Each extra drop on the same trip pays **40**, plus **10** for each started kilometre from the drop before it, plus
**2** for each item past ten (at most 40). If nobody answers at one door, that ride counts towards the next delivery's
distance. For example, a drop 1.5 km from the shop and another 1.5 km further with 15 items pays
75 + 40 + 20 + 10 = **145**.

## Whether a delivery pays for itself

Before accepting an order that a KIOSK rider may deliver, the API works out:

> customer's delivery fee − rider pay − processing − running cost = KIOSK's margin

- **Rider pay** assumes the order travels alone, with the area and peak bonuses that apply. Waiting and daily bonuses
  can't be known yet.
- **Processing** is Safaricom's percentage on the delivery fee, plus this delivery's share of the rider's payout charge.
- **Running cost** is an amount for each delivery and each kilometre: messages, maps, support, insurance.
- The result is saved on the order and shown in the console, never to customers, shops or riders.

If the margin is below the minimum in Settings, the order needs a **promotional subsidy**. Without one, the delivery is
refused at the basket and at checkout, and the customer is pointed to pickup. The console's overview and Delivery zones
pages say which distances are being refused.

> **Deliveries under 4 km depend on the subsidy.** The launch budget is KSh 30,000 a month and at most 20 an order,
> enough for at least 2,000 of them at today's prices. When it runs out they are refused until the next month. If
> processing and running costs push a loss past 20, those orders are refused too, so check the limit after entering them.

### The subsidy budget

Settings → Delivery margin and subsidies has a budget for each day or month and a most for one order.

1. The whole shortfall is set aside when the order is placed. Orders placed together can't overspend the budget.
2. It goes back if the order is cancelled, the delivery fails, or the shop's own staff deliver.
3. When the trip ends, only what was needed is booked: orders that share a trip cost less. The rest goes back.
4. It is booked as its own entry, `delivery_subsidy`, from `rider_cost` to `delivery_subsidy_cost`. Finance and the
   revenue reports show it apart from ordinary revenue, next to KIOSK's other promotional costs.
5. A trip that costs more than expected, because of waiting for example, leaves the extra loss in the delivery margin.

Changing fees, rider pay, costs or the subsidy shows what every distance would make before saving. If any would lose
money, the person must tick that they accept it, the API checks again, and the audit log records it.

## Settlement

1. A delivered order adds the business's share to its balance and the rider's pay to theirs. Commission is taken off
   at that moment and shown to the business.
2. Businesses are prepared for payment on Monday at 09:00 and riders daily at 21:00. Staff can also prepare a batch by
   hand, and a rider can ask for theirs early. **Nothing is sent until a person approves it.** Settings can require the
   approver to be someone other than the preparer.
3. Businesses are paid to their Till or Paybill (Daraja B2B), riders to their phone (B2C).
4. Cash a rider still holds is taken off their pay. Riders can also send it in by M-Pesa or bring it to the office.
5. If Safaricom gives no clear answer, the payout becomes **unknown** and is never resent automatically. Someone checks
   the M-Pesa statement and records what happened.

Refunds go back to the M-Pesa number that paid. On goods that were already settled, the business gives back the price
and KIOSK gives back its commission, unless staff mark the refund as KIOSK's cost.

## The ledger

Every movement is a pair: one account debited, one credited, the same amount. Entries can't be edited or deleted; a
mistake is corrected by one reversing entry. Each has a unique key, so a repeated callback or click can't be booked
twice. The trial balance is on the Ledger page and must always be zero.

| Group                             | Accounts                                                                                                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What KIOSK holds                  | `mpesa`, `bank`, `rider_cash`                                                                                                                             |
| What KIOSK owes                   | `customer_deposits`, `unmatched_receipts`, `business_payable`, `rider_payable`, `payouts_in_transit`, `refunds_payable`, `customer_credit`, `ads_prepaid` |
| In between, zero after each order | `order_clearing`                                                                                                                                          |
| Owner                             | `owner_funds`                                                                                                                                             |
| Income                            | `commission_revenue`, `delivery_revenue`, `service_fee_revenue`, `ad_revenue`, `subscription_revenue`                                                     |
| Costs                             | `rider_cost`, `delivery_subsidy_cost`, `promotion_cost`, `referral_cost`, `loyalty_cost`, `refund_loss`, `payment_cost`, `operating_expense`              |

## What the figures mean

| Figure                      | Meaning                                                                                                    |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| GMV                         | Price of goods in delivered orders. This is not income                                                     |
| Delivery margin             | Delivery fees less all rider pay. The whole fee is never counted as income                                 |
| Gross platform revenue      | Commission + delivery margin with subsidised losses taken out + service fees + advertising + subscriptions |
| Net platform revenue        | Gross less delivery subsidies, M-Pesa charges, promotions, referrals, loyalty and refund losses            |
| Operating profit (estimate) | Net less operating expenses that staff have recorded                                                       |

When a report is filtered, costs that belong to no single order, such as rent, are left out instead of guessed.
Store reviewers' orders are never counted. Outside production, simulated payments are counted, so the screens can be
tested.

## Who can do what

| Action                                    | Roles                                               |
| ----------------------------------------- | --------------------------------------------------- |
| Change any price, rate or limit           | Super admin                                         |
| Prepare, approve and record payouts       | Super admin, finance                                |
| Decide refunds, returned money, referrals | Super admin, finance, operations                    |
| Record expenses and reverse entries       | Super admin, finance                                |
| Count in a rider's cash                   | Super admin, finance, rider operations              |
| Change where a business is paid           | Super admin, verification. The owner gets a message |

Customers can't set a payment status, businesses can't touch commission, and riders can't touch their earnings: there is
no request that accepts those values, and tests check it.
