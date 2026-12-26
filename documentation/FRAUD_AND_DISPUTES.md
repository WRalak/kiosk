# Fraud, safety and disputes

What protects customers, shops, riders and KIOSK from each other's tricks and mistakes, and what happens when they disagree.

Three ideas run through it:

1. **The record is made by the server and the database**, never by an app.
2. **The program notices, people decide.** Nothing here stops, charges or closes anyone by itself.
3. **Every decision has a name, a reason and a way to appeal.**

## What the database itself refuses

These hold even for a mistake in the program, or for somebody with the database open. Migration `0016_trust`.

| Try to                                                                                            | Answer  |
| ------------------------------------------------------------------------------------------------- | ------- |
| Change an order's money, items, customer, shop or number                                          | Refused |
| Open a delivered, cancelled or rejected order again                                               | Refused |
| Mark an order paid without a confirmed payment (cash aside)                                       | Refused |
| Make a paid order unpaid                                                                          | Refused |
| Change a confirmed payment                                                                        | Refused |
| Change a refund that was decided, or decide one's own                                             | Refused |
| Decide an appeal against one's own decision                                                       | Refused |
| Delete an order, a payment, a refund, a payout or a ticket                                        | Refused |
| Change or remove a line of the audit log, the ledger, an order's steps, price changes or evidence | Refused |

**What this can't stop:** whoever holds the password of the database's owner can switch these rules off. So in production the
API must sign in as the smaller user that `npm run db:role` makes: it can add to the record, but can't change or empty it,
or switch a rule off. Keep the owner's password with one person. ENVIRONMENT_SETUP.md has the steps.

## An order's record

`order_events` gets a line for every step: ordered, accepted, preparing, ready, rider found, collected, on the way, PIN
right or wrong, photo, handed over, delivered, and every change of payment. A trigger writes the steps. Each line says who
did it (customer, shop, rider, staff or KIOSK itself) and, when collecting and handing over, how far the rider's phone was
from where it should be. The PIN itself is never written.

Staff see it on the order and in a dispute. Customers have a receipt, which says "Paid" only when the server has a confirmed
payment.

## Disputes

| Step       | Who                     | What                                                                                                                                                                                             |
| ---------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Report     | Customer, shop or rider | In the app: Account, Problems and disputes, or from the order. What it is about, which order, words, up to 5 photos. Only about their own orders, for 30 days, one open at a time for each order |
| Look       | Staff                   | The record, facts drawn from it, confirmed payments, refunds, files, messages, earlier disputes, and the rider's trail for those who may see riders' places                                      |
| Ask        | Staff                   | The other side answers in their own app. They aren't told who complained                                                                                                                         |
| Decide     | Staff                   | Agreed, partly, not agreed, taken back, or can't be known. Whose fault, and an explanation the person reads word for word                                                                        |
| Money back | Someone else            | A dispute only recommends. The refund goes the usual way, with limits and a second person                                                                                                        |
| Appeal     | The person              | Once, within 14 days. Someone who didn't decide the first time answers                                                                                                                           |

Opening evidence or a trail is written to the audit log. A shop's owner can dispute, and staff who may see its orders.

## Being stopped, and appealing

Staff can limit a customer (all of KIOSK, ordering, cash, promo codes) or pause a shop or a rider, always with a reason. The
history is in the audit log, with who and when. The person sees what is stopped and why, and can ask for another look, even
when they can do nothing else. The one who stopped them can't answer. "Agreed" is only possible once the hold is lifted.

## Warning signs

Every hour the server counts what really happened and gives a score out of 100. Staff can change each number or switch a
rule off in Settings, under Warning signs.

| About       | Signs                                                                                                                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Customers   | Many orders in a day, cancels often, asks for money back often, cash deliveries that failed, many failed payments, claims not agreed with, many accounts on one phone, failed or refunded orders by such accounts together, orders from their own shop |
| Shops       | Turns many orders away, prices raised by half or more, refunds on its orders, found at fault                                                                                                                                                           |
| Riders      | Failed deliveries, a position that jumps impossibly far, finishing far from the address, photos instead of PINs, orders said to be missing, the same shop, customer and rider again and again                                                          |
| KIOSK staff | Tried what their role doesn't allow, several refunds to one person, the same two people asking and approving, many private details opened                                                                                                              |

- From 40 points it is shown to staff, from 70 it is called high. **One kind of sign alone never gets to high.**
- Each sign is shown with what was counted and with an innocent explanation.
- A person writes what they found. It comes back only with a new sign, or clearly more of the same.
- Signs about staff are seen only by those who manage staff, and never by the person themselves.

## Refund limits

| Role                                | Most in one refund |
| ----------------------------------- | ------------------ |
| Super admin                         | No limit           |
| Finance                             | KSh 50,000         |
| Operations manager                  | KSh 5,000          |
| Other roles that may decide refunds | KSh 1,000          |

Over KSh 5,000 a second person has to agree, and the limit holds for them too. Both are in Settings, under Second approvals.

## What was asked, and where it stands

**PASS** means automated tests ran and passed. None of it has been tried with real money, a real fraudster or real phones.

| Asked                                            | State           | Tests                                |
| ------------------------------------------------ | --------------- | ------------------------------------ |
| Fake payment callbacks                           | PASS            | `trust.test.ts`, `payments.test.ts`  |
| Duplicate payment callbacks                      | PASS            | `trust.test.ts`, `payments.test.ts`  |
| Unauthorized refunds                             | PASS            | `trust.test.ts`, `console.test.ts`   |
| False delivery completion                        | PASS            | `trust.test.ts`, `delivery.test.ts`  |
| OTP bypass attempts                              | PASS            | `auth.test.ts`, `trust.test.ts`      |
| Unauthorized dashboard access                    | PASS            | `trust.test.ts`, `roles.test.ts`     |
| Duplicate account abuse                          | PASS            | `trust.test.ts`                      |
| Order manipulation                               | PASS            | `trust.test.ts`, `orders.test.ts`    |
| Admin permission escalation                      | PASS            | `trust.test.ts`, `roles.test.ts`     |
| Audit log tampering                              | PASS            | `trust.test.ts`, `db.test.ts`        |
| Real M-Pesa payments and refunds                 | BLOCKED         | Needs KIOSK's own Daraja credentials |
| Government check of ID numbers and number plates | NOT IMPLEMENTED | Staff check the papers by eye        |
| A phone that fakes a slow, believable route      | NOT IMPLEMENTED | Jumps and distances are noticed      |
| A photo that was edited before it was sent       | NOT IMPLEMENTED | Staff judge it beside the record     |

## Putting it live

1. Make a backup, then run `npm run migrate`, and `npm run db:role` again as the database's owner, so the new history tables are
   add-only too. It fills in the record of older orders and marks old disputes "Not recorded".
2. It needs no new environment variables.
3. Restart the API. The hourly count starts by itself.
4. Look at the limits and signs in Settings before the first day.
5. The customer app now has a photo picker, so it needs a new build for the stores. Older apps keep working: a dispute sent
   with their old button arrives in the same list.
6. Two people are needed for appeals and for large refunds. With one administrator, those wait.
