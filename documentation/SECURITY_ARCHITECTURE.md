# Security architecture

Who someone is and what they may do: [AUTHENTICATION_DESIGN.md](AUTHENTICATION_DESIGN.md). The apps' own audit, with every finding: [MOBILE_SECURITY.md](MOBILE_SECURITY.md).

## What is trusted

|                     | Trusted for                                   | Never for                                                           |
| ------------------- | --------------------------------------------- | ------------------------------------------------------------------- |
| Phone app           | What the person chose                         | Prices, totals, roles, ids of others, payment status, distance, pay |
| Console's browser   | Nothing. It holds a sealed cookie             | –                                                                   |
| Console's server    | Passing on requests and the browser's address | Who the staff member is: the API checks that itself                 |
| Provider's callback | That it is time to ask                        | That money has moved                                                |
| The database user   | Reading and writing what is current           | Changing history                                                    |

## Against what

| Threat                                         | Protection                                                                                                                                                                      | Checked by                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Guessing codes                                 | 5 tries counted before comparing, 5 minutes, limits by number and device                                                                                                        | `auth.test.ts`                        |
| Locking out people who share a network address | An address alone never blocks. 100 codes and 300 checks an hour, and then only unknown devices with a bad record                                                                | `auth.test.ts`                        |
| A stolen session                               | 30-minute keys. A copied refresh key ends the session. Sign out other phones                                                                                                    | `sessions.test.ts`                    |
| Reading someone else's order                   | Every query names its owner. 404                                                                                                                                                | `security.test.ts`                    |
| A shop reading another's                       | The business comes from the staff record                                                                                                                                        | `security.test.ts`                    |
| Sending a lower price                          | Unknown fields are refused, totals worked out again                                                                                                                             | `orders.test.ts`                      |
| Pretending to have paid                        | Only the provider's answer to KIOSK counts                                                                                                                                      | `payments.test.ts`                    |
| Changing one's own pay or commission           | No route takes it                                                                                                                                                               | `finance.test.ts`                     |
| Staff sending money to themselves              | A person approves, and can be required to be another. Tills need another power, the owner is told, everything is audited                                                        | `finance.test.ts`                     |
| Editing the books                              | Refused by the model and by the database role                                                                                                                                   | `architecture.test.ts`                |
| Bad input, injected queries                    | Strict shapes. Values are never part of the SQL text, and unknown columns are refused                                                                                           | `security.test.ts`                    |
| Scripts in the console                         | No raw HTML, a content policy with nonces, a cookie scripts can't read                                                                                                          | `console.test.ts`                     |
| Forged requests to the console                 | `SameSite=strict`, and Next.js checks the origin                                                                                                                                | `apps/admin/test`                     |
| Harmful files                                  | Type and size fixed in the signed link and checked again. Photos are made anew, which removes hidden data. Documents are private, open for 5 minutes, and each view is recorded | `delivery.test.ts`, `console.test.ts` |
| Taking over a SIM                              | An alert to the phone already in use. Payouts go only to an approved number. **Can't be prevented**                                                                             | `sessions.test.ts`                    |
| Someone else reading a recipient's details     | A 128-bit key kept as a hash, sent in the body and never in an address, limited tries, dead after a change or 7 days                                                            | `recipients.test.ts`                  |
| A stolen phone sending goods elsewhere         | A code to the buyer's number for unusual orders and late changes, small moves only, every change kept                                                                           | `recipients.test.ts`                  |
| Flooding                                       | Limits, and a proxy in front. **No protection against a large attack**: use a service such as Cloudflare if one comes                                                           | –                                     |

## Personal data

Location only while online and never in the background. Shops lose a customer's contact details 7 days after an order closes. Riders see an exact address only for their own trip. Deleting an
account takes effect at once and finishes in 30 days. Logs and error reports have no codes, PINs, keys, numbers or addresses.
How long each thing is kept: [DATABASE_DESIGN.md](DATABASE_DESIGN.md#deleting-and-how-long-things-are-kept).

## Findings of this review

| Level  | Finding                                                                                                                            | State                                                                                    |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| HIGH   | Airtel, MTN and Paystack: if their answer was lost, a real payment had no record (`services/payments.ts`)                          | Fixed, tested                                                                            |
| HIGH   | Ledger and audit log were protected by the application only. Anyone with its database password could edit them                     | A role exists and was tried (`npm run db:role`). **Closed only once production uses it** |
| MEDIUM | An order could stay with a rider who vanished, holding a customer's money (`services/jobs.ts`)                                     | Fixed, tested                                                                            |
| MEDIUM | A paid order's news could be lost for ever if the server stopped at that moment (`services/events.ts`)                             | Fixed, tested. If it stops while sending, that message can still be lost                 |
| MEDIUM | The old MongoDB test database's password was sent in a chat                                                                        | **Open.** Nothing uses that database now: delete it                                      |
| LOW    | Finance staff can cancel orders, as the access table allows (`modules/console-ops.ts`)                                             | **Open.** The owner decides                                                              |
| LOW    | Provider messages are kept whole in `payments.raw_callback`, with phone numbers                                                    | **Open.** Never shown or logged. P2                                                      |
| LOW    | A phone that fakes a slow, believable route isn't noticed. Impossible jumps and far-away hand-overs are, see FRAUD_AND_DISPUTES.md | **Partly fixed.** P2                                                                     |
| LOW    | Reports against Expo's build tools in `npm audit`                                                                                  | **Open.** Not in the finished apps                                                       |

No outside penetration test has been done.

## Before launch

Use the role from `db:role`. Let the database accept only the server's address. Put a reviewer on production deploys. Limit the console to known addresses if you can. Give each person their own staff account
with the smallest role that works. Turn on "another person must approve" for payouts as soon as two people can.
