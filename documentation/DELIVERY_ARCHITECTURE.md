# Delivery architecture

[Finding a rider, drawn](diagrams/delivery-assignment.md). The code: [`services/jobs.ts`](../apps/backend/src/services/jobs.ts),
[`tracking.ts`](../apps/backend/src/services/tracking.ts), [`margin.ts`](../apps/backend/src/services/margin.ts),
[`zones.ts`](../apps/backend/src/services/zones.ts).

## Three ways to get an order

| Way           | Who carries it        | Who gets the fee          | Finished by                    |
| ------------- | --------------------- | ------------------------- | ------------------------------ |
| `kiosk_rider` | A KIOSK rider         | KIOSK, who pays the rider | The customer's PIN, or a photo |
| `own_staff`   | The shop's own people | The shop                  | The customer's PIN, or a photo |
| `pickup`      | The customer          | Nobody: there is no fee   | The customer's PIN, or a photo |

Riders use a motorbike, bicycle, tuk-tuk, car or van. The vehicle sets which documents are needed and how the arrival time is guessed. **It isn't yet matched to
the size of an order** (P2).

## Zones and distance

A zone is a neighbourhood with a middle and edges. An address or shop names its neighbourhood; its map point is used when it has one, and the middle
when it doesn't. Distance is a straight line. The edges are only drawn for staff: **the name decides the zone, not the point**: a
customer who picks the wrong neighbourhood is charged for it. P2: check the point against the edges, which are already indexed.

## Where each shop delivers

A shop can set a farthest distance, a list of neighbourhoods and its own delivery hours. KIOSK's limits still apply on
top. `reach()` in `services/area.ts` decides, and the list of shops, the shop's page, the quote and the order all ask it.
A shop that doesn't reach someone is still listed if they can collect, and says so.

The shop's own staff can take an order out. The shop picks who, and the customer sees the name.

## Trips

A trip is one pickup and up to three drops. A second order from the same shop joins a trip nobody has taken yet, if one of its drops is within 3 km. Drops go
nearest first, and pay is worked out again.

| Clock                     | What happens                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| Ready                     | The ten nearest online riders within 8 km are told. Anyone near sees it in their list            |
| 15 minutes, nobody        | Warning to staff                                                                                 |
| Accepted                  | One rider has it. An index makes sure they have only one                                         |
| 45 minutes, not collected | Critical alert. Orders → the order → **Find another rider**                                      |
| Handed back or taken back | It is offered again, not to the same rider. If staff took it back, that rider is also signed off |

**An offer doesn't run out for one rider and pass to the next.** Everyone near sees it and the first has it, which is quicker with few riders. One-at-a-time
offers would be fairer when there are many, and are a P3 choice.

Only someone who hasn't collected can be replaced. After that they hold the goods, so staff call them, or cancel the order.

## At the door

- The customer reads out a 4-digit PIN from their app. Whoever hands the order over types it in, and the backend compares it with a hash. The PIN is never sent to the rider or the shop. One check serves all three ways:
  [`proof.ts`](../apps/backend/src/services/proof.ts).
- After five wrong tries, or without a PIN, only a photo works. The order is flagged, also if the rider was over 500 m away or shared no place, or took cash without a
  PIN.
- If it can't be delivered: one of five reasons, 60 for the rider, the order is cancelled, and a paid customer gets a refund to approve. The goods go back to the shop. **KIOSK
  doesn't yet record that the shop received them** (P2).

Goods with a minimum age need one more thing: whoever hands them over says that they looked at ID. Without it the order
can't be finished. "No ID, or too young" and "too late" are reasons to take it back.

## Orders for someone else

It is an ordinary order with a recipient on it: the same states, payment and ledger. The buyer owns and pays for it.
The recipient has no account.

| Who       | Sees                                                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Buyer     | Everything about the order, the recipient's link and the PIN                                                                                                                          |
| Recipient | Progress, the rider once it is on the way, the PIN, the message, and the sender's name if the buyer allows it. Never prices or items of a gift, the buyer's number or how it was paid |
| Shop      | That it is for someone else, their name, and the message for the card. Their number and door only if its own staff deliver                                                            |
| Rider     | The recipient's name, numbers, place and directions. Nothing about the buyer                                                                                                          |

- Shops, the delivery area, fee, time and rider all come from the recipient's place. An address outside the area is refused before payment.
- Once the order is payable, the recipient gets an SMS with the PIN and a private link: `SITE_URL/r#key`. The key comes after `#`, so it isn't in
  server logs. The database keeps its hash. It stops working 7 days after the order ends.
- The buyer can change the details until the rider has collected: same neighbourhood, within 500 m, three times at most. A code to the buyer's own phone is
  needed once the shop has accepted, or to change the number on a paid order. The recipient then gets a new link and a new PIN, and the old ones stop working.
  Later corrections are made by staff, with a reason. `order_changes` keeps each one and can't be edited.
- The buyer has to enter a code when the pattern is unusual: many new people in a day, a large order to someone new, or earlier failed deliveries. Staff see the signs under
  Safety → Orders for others, and nobody is blocked by them. The limits are in Settings.
- Cash at the door is off for these orders until staff allow it, and never possible for a gift, also when switching after ordering.
- **Not done**: a recipient's number isn't checked with a code before ordering. A wrong one shows as an SMS that failed, a report from the link, or a failed delivery.

Code: [`recipients.ts`](../apps/backend/src/services/recipients.ts),
[`recipient-orders.ts`](../apps/backend/src/services/recipient-orders.ts),
[`recipient-watch.ts`](../apps/backend/src/services/recipient-watch.ts).

## Pay and cash

Pay is worked out when the trip is made, and again when it ends, from what happened. It doesn't depend on what the customer paid.
Before accepting an order, the backend checks that its delivery pays for itself or is covered by the subsidy budget: [FINANCE.md](FINANCE.md).

Cash the rider takes is booked as `rider_cash` at once. Over the limit (5,000 at launch), cash orders aren't offered. They hand it in by M-Pesa, at the office, or from their pay.

## Where the rider is

- Asked for only while they are online, and never in the background: neither app asks for that permission.
- About every 5 seconds on a trip, every 30 while waiting.
- A customer sees it only for their own order, from collection to delivery. Before accepting, a rider sees a customer's place only to about 1 km.
- Going offline removes the last place. The route of a trip deletes itself after 30 days, unless a dispute about it is open.
- Impossible jumps and hand-overs far from the address are noted, see [FRAUD_AND_DISPUTES.md](FRAUD_AND_DISPUTES.md). **A phone that fakes a slow, believable route isn't noticed** (P2). The PIN limits what that can gain.
