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

| Rule                                                                                                                                                | Source                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| The delivery fee is the one for the **business's** estate                                                                                           | Order K-2051: Nyali to Bamburi costs KSh 70, the Nyali fee |
| Pickup has no delivery fee                                                                                                                          |                                                            |
| Each item gets the best running business offer, or the order gets the best order-wide one, whichever saves more. One promo code can be added on top |                                                            |
| Offers apply to the item price, not to extras. Percentages round down to a whole shilling                                                           |                                                            |
| A first-order code works once per phone number, even if the account is deleted and made again                                                       |                                                            |
| Businesses can't offer free delivery, because KIOSK sets the fee                                                                                    |                                                            |
| Stock is held when the order is placed and returned if it is cancelled or rejected                                                                  |                                                            |
| Customers can cancel until the business accepts. The business can cancel, with a reason, until it is ready                                          |                                                            |
| A business sees an M-Pesa order only once it is paid                                                                                                | "Paid" comes only from Safaricom                           |
| An M-Pesa order still unpaid after 30 minutes is cancelled                                                                                          |                                                            |
| If money arrives for an order that is already paid or closed, a refund request is opened for staff                                                  |                                                            |
| Prescription items can't be ordered yet: no screen collects a prescription. 18+ items need the customer to confirm                                  |                                                            |
| Store reviewers can only order from review businesses, which nobody else sees                                                                       | Their payments are simulated                               |
