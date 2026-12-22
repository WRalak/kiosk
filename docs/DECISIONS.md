# Money and data decisions

Agreed with the owner on 22 December 2026:

1. **Rider pay** is set in admin settings, separate from what the customer pays: KSh 150 for the first drop,
   KSh 130 for each extra drop on the same job, KSh 60 for a failed delivery.
2. **Payouts:** businesses are paid to their Till or Paybill by Daraja **B2B**; riders to their phone by **B2C**.
3. **Promotions** gain a `free_delivery` type, a minimum spend, estates and a first-order-only rule.
4. **Who pays for discounts:** KIOSK funds its own codes and takes commission on the full item price. Businesses
   fund theirs and commission is on the discounted price. Commission never applies to delivery fees.
5. **Tips** are not in the first version.
6. **Own-staff delivery:** when a business delivers with its own staff, the delivery fee goes to the business.

Smaller rules chosen while building, taken from the designs where they show one. Change any of these freely:

| Rule                                                                                                                                                | Source                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Pickup has no delivery fee                                                                                                                          |                                  |
| Each item gets the best running business offer, or the order gets the best order-wide one, whichever saves more. One promo code can be added on top |                                  |
| Offers apply to the item price, not to extras. Percentages round down to a whole shilling                                                           |                                  |
| A first-order code works once per phone number, even if the account is deleted and made again                                                       |                                  |
| Businesses can't offer free delivery, because KIOSK sets the fee                                                                                    |                                  |
| Stock is held when the order is placed and returned if it is cancelled or rejected                                                                  |                                  |
| Customers can cancel until the business accepts. The business can cancel, with a reason, until it is ready                                          |                                  |
| A business sees an M-Pesa order only once it is paid                                                                                                | "Paid" comes only from Safaricom |
| An M-Pesa order still unpaid after 30 minutes is cancelled                                                                                          |                                  |
| If money arrives for an order that is already paid or closed, a refund request is opened for staff                                                  |                                  |
| Prescription items can't be ordered yet: no screen collects a prescription. 18+ items need the customer to confirm                                  |                                  |
| Store reviewers can only order from review businesses, which nobody else sees                                                                       | Their payments are simulated     |

## Changed by the monetisation brief

The later brief on money replaces some of the rules above. [FINANCE.md](FINANCE.md) has the full picture.

| Now                                                                               | Before                           |
| --------------------------------------------------------------------------------- | -------------------------------- |
| Commission by category: 5, 7, 8 or 10%                                            | 12, 8 or 6%                      |
| Delivery is priced by distance. One fee per estate is still available in Settings | The fee of the business's estate |
| Customers pay a service fee of 10, 15 or 20                                       | None                             |
| Commission is booked when the order is delivered                                  | Only recorded on the order       |
| Background is `#F8F8F5`                                                           | The cream in the designs         |

**Rider pay stayed at the agreed 150 / 130 / 60**, because the brief gives no new figure, only 75 in an example. With delivery
fees of 60 to 140 that loses money on each delivery, so it needs the owner's decision.

## Chosen while building the money system

| Rule                                                                                                            | Why                                                          |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Payouts are never sent without a person's approval, even on schedule                                            | A mistake can't be called back                               |
| A payout with no clear answer is `unknown` and is never resent by the system                                    | Safaricom may have paid it                                   |
| Payout results are trusted from the secret callback address when the request, conversation and amount all match | Safaricom has no simple query for them, unlike STK push      |
| A business can't change its own Till. Staff with that power do, and the owner is messaged                       | Changing where money goes is the first thing a thief does    |
| Refunds and returned money go at once when approved, unless two people are required. Smallest is KSh 10         | KSh 10 is Safaricom's smallest B2C payment                   |
| Support staff see refunds but can't decide them                                                                 | The access table shows them the page; money needs more       |
| Loyalty and referral rewards are credit for orders, never cash                                                  |                                                              |
| Reversing is limited to entries that stand alone, such as commission or an expense                              | Reversing one side of a payment would leave the others wrong |
| Orders from before the ledger aren't added to it                                                                | They were test orders                                        |
| Paid plans stay off: the benefits listed for them aren't built                                                  | Nobody should pay for something that doesn't exist           |

## Other choices

| Rule                                                                                                | Why                                                       |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Riders see jobs within 8 km of where they are, or of their home estate if they don't share location |                                                           |
| 300 requests a minute per session. Codes: 5 an hour per phone, 100 an hour per address              | Kenyan mobile networks put many people behind one address |
| Shops give a separate phone number, shown only to customers who order there                         | The owner's own number is their login                     |
| Staff reorder and hide categories. A new category or estate needs a code change                     | Both have fixed pictures, map positions and rules         |
| Android without a Google Maps key, and the web version, draw a simple map                           | Google's map would crash                                  |
| `0800 720 000` is the support number from the designs, in `packages/shared/src/constants.ts`        | **Placeholder. Replace it with your own**                 |
| The privacy policy and terms are a first draft                                                      | **A lawyer should read them before launch**               |
