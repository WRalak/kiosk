# KIOSK platform audit

26 December 2026, on commit `5a2866d`. This part was written **before** anything was repaired. What was done about it is at
the end, under [After the repairs](#after-the-repairs).

**Verdict: not ready for real customers.** No critical hole was found in the code. Nine findings need work, two of them P1.
Real M-Pesa, real SMS, real phones and a server have never been tried, and no code can change that.

## How it was looked at

- **live run**: separate people (two customers, two shops, two riders) used the running system through its public
  addresses, with a real PostgreSQL. 69 checks, 24 of them attempts to reach somebody else’s records.
- **tests**: the automated tests, read against what they claim.
- **browser**: every console page opened, and every button of the phone apps pressed, in a browser. Not a phone.
- The code for orders, payments, deliveries, files, sessions and the shop’s side was read line by line.

## Priorities

P0: critical risk to security or money. P1: something important is broken. P2: something important is missing.
P3: looks and ease of use. “Launch” marks what needs an account, a phone or money from the owner, not code.

| Status            | Features |
| ----------------- | -------- |
| WORKING           | 60       |
| PARTIALLY WORKING | 9        |
| BROKEN            | 1        |
| NOT IMPLEMENTED   | 3        |
| MOCK / SIMULATED  | 6        |
| SECURITY RISK     | 4        |

## Findings to repair

| ID   | Priority | Where              | Status            | Finding                                                                    |
| ---- | -------- | ------------------ | ----------------- | -------------------------------------------------------------------------- |
| A-01 | P1       | Rider, shop        | SECURITY RISK     | One proof photo finishes any number of deliveries                          |
| A-02 | P1       | Business           | BROKEN            | Open orders vanish from the shop’s list after 100 newer ones               |
| A-03 | P2       | Customer, rider    | MOCK / SIMULATED  | Riders’ stars are shown but never collected                                |
| A-04 | P2       | Business, customer | NOT IMPLEMENTED   | Nothing can be left out of an order or replaced                            |
| A-05 | P2       | Business           | NOT IMPLEMENTED   | A shop can’t record that its own delivery failed, or that nobody collected |
| A-06 | P2       | Rider              | SECURITY RISK     | A phone that fakes its position isn’t noticed                              |
| A-07 | P3       | Rider, business    | PARTIALLY WORKING | No “I’m at the shop”, and the shop isn’t told                              |
| A-08 | P3       | Backend            | SECURITY RISK     | An old position counts as evidence of where the rider was                  |
| A-09 | P3       | Backend            | SECURITY RISK     | The payer’s number is kept inside M-Pesa’s message                         |

## Plan

1. **P1 first:** A-01 and A-02. Small changes, each with a test.
2. **Then what protects money and people:** A-06, A-08, A-09, A-05.
3. **Then what is missing:** A-03, A-04, A-07.
4. **All tests after each group**, then the live run again.

How A-04 must work: the database refuses to change what an order cost, and that stays. The shop asks, the customer
decides, and the money for what is missing goes through the refunds that exist, with the same approval.

## Everything that was inspected

### 1. Customer app

Used by: customer.

| Feature                                      | Status            | Does it work?                                                                                         | Backend                | Security                                                        | Bug or missing                                                                                           | Fix                                                | Priority  |
| -------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------- | ---------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | --------- |
| Registration, login, phone code              | MOCK / SIMULATED  | Yes, tests and browser. No real SMS has been sent                                                     | Yes                    | Hashed codes, 5 minutes, 5 tries, limits per number and address | Real SMS untried                                                                                         | Africa’s Talking account                           | P0 launch |
| Profile                                      | PARTIALLY WORKING | Yes, tests                                                                                            | Yes                    | —                                                               | A new phone number goes through support                                                                  | Keep: a number is the login, so a person checks it | P3        |
| Addresses                                    | WORKING           | Yes, live run. Another customer gets 404                                                              | Yes                    | Own records only                                                | —                                                                                                        | —                                                  | —         |
| Account security                             | WORKING           | Yes, tests                                                                                            | Yes                    | Keys hashed, swapped every 30 minutes, sign out everywhere else | A swapped SIM looks genuine                                                                              | SIM-swap check from the SMS provider               | P2        |
| Password or PIN recovery                     | WORKING           | Not needed: the login is a new code each time                                                         | Yes                    | —                                                               | —                                                                                                        | —                                                  | —         |
| Account deletion                             | WORKING           | Yes, tests. Refused while an order is open                                                            | Yes                    | Personal data gone in 30 days                                   | —                                                                                                        | —                                                  | —         |
| Browse, search, categories                   | WORKING           | Yes, tests and browser                                                                                | Yes                    | SQL typed into search is only text                              | —                                                                                                        | —                                                  | —         |
| Pictures and descriptions                    | PARTIALLY WORKING | Yes, browser                                                                                          | Yes                    | Photos are re-made, so where they were taken is dropped         | Example photos, marked as such, where a shop has none                                                    | Shops add their own                                | P3        |
| Availability and prices                      | WORKING           | Yes, live run. A price sent by the phone is ignored                                                   | Yes                    | Server decides                                                  | —                                                                                                        | —                                                  | —         |
| Basket, quantities, checkout                 | WORKING           | Yes, live run                                                                                         | Yes                    | Negative and huge quantities refused                            | —                                                                                                        | —                                                  | —         |
| Order for someone else                       | WORKING           | Yes, tests                                                                                            | Yes                    | Buyer’s payment details never shown to the recipient            | —                                                                                                        | —                                                  | —         |
| Delivery location and instructions           | WORKING           | Yes, live run                                                                                         | Yes                    | Rider sees the door only after accepting                        | —                                                                                                        | —                                                  | —         |
| M-Pesa STK push, confirmation, failures      | MOCK / SIMULATED  | Yes with simulated payments, live run                                                                 | Yes, STK Query decides | A forged callback was sent three times and not believed         | Never tried with Safaricom                                                                               | Daraja sandbox, then live keys                     | P0 launch |
| Cash on delivery                             | WORKING           | Yes, tests                                                                                            | Yes                    | Limits, and stopped after failed deliveries                     | —                                                                                                        | —                                                  | —         |
| Double payment protection                    | WORKING           | Yes, live run: refused with 409                                                                       | Yes                    | One prompt for two taps; unique receipts                        | —                                                                                                        | —                                                  | —         |
| Receipts, refund tracking                    | WORKING           | Yes, live run. More than was paid is refused                                                          | Yes                    | Own orders only                                                 | —                                                                                                        | —                                                  | —         |
| Order, acceptance, preparation, rider        | WORKING           | Yes, live run                                                                                         | Yes                    | —                                                               | —                                                                                                        | —                                                  | —         |
| Live tracking                                | WORKING           | Yes, live run. Closed to other customers, shops and riders                                            | Yes                    | Old positions are never shown as current                        | Untried with a real phone moving                                                                         | Phone test                                         | P1 launch |
| Delivery confirmation (PIN)                  | WORKING           | Yes, live run. A wrong PIN is refused                                                                 | Yes                    | PIN never sent to shop or rider                                 | —                                                                                                        | —                                                  | —         |
| History, order again                         | WORKING           | Yes, browser                                                                                          | Yes                    | —                                                               | —                                                                                                        | —                                                  | —         |
| Cancellation                                 | WORKING           | Yes, live run. Free until the shop accepts                                                            | Yes                    | —                                                               | A paid order waits for ever if the shop never answers, until the customer cancels: the time limit is off | Owner chooses a number of minutes in Settings      | P2        |
| Rating the shop                              | WORKING           | Yes, tests                                                                                            | Yes                    | Once per delivered order                                        | No written reviews                                                                                       | Decide after launch: words need moderation         | P3        |
| Rating the rider                             | MOCK / SIMULATED  | **No**, live run. The app shows riders’ stars, but nothing ever saves one. Only example data has them | **Missing**            | —                                                               | Always “New” for real riders                                                                             | **A-03** Ask for it after delivery and save it     | P2        |
| Complaints, disputes, wrong or missing items | WORKING           | Yes, live run                                                                                         | Yes                    | Evidence can’t be changed afterwards                            | —                                                                                                        | —                                                  | —         |
| Notifications                                | PARTIALLY WORKING | Yes, tests. Falls back to SMS                                                                         | Yes                    | Pharmacy names are left out on a locked phone                   | Real push untried                                                                                        | Expo project and Firebase                          | P1 launch |

### 2. Business app

Used by: owner, manager, cashier, order and stock staff.

| Feature                                         | Status            | Does it work?                                                 | Backend | Security                                                 | Bug or missing                                                                                                                | Fix                                                                            | Priority  |
| ----------------------------------------------- | ----------------- | ------------------------------------------------------------- | ------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | --------- |
| Registration, documents, tracking, approval     | WORKING           | Yes, tests                                                    | Yes     | Private files, checked by staff, history can’t be edited | No virus scan                                                                                                                 | Turn it on at the storage provider                                             | P2        |
| Profile, location, delivery area                | WORKING           | Yes, tests                                                    | Yes     | A new Till needs staff                                   | —                                                                                                                             | —                                                                              | —         |
| Dashboard                                       | WORKING           | Yes, browser                                                  | Yes     | —                                                        | Figures looked like buttons and did nothing. **Fixed** just before this audit                                                 | —                                                                              | —         |
| Hours, open and closed, blocking orders         | WORKING           | Yes, live run: new order refused, waiting order kept          | Yes     | Server’s clock decides                                   | —                                                                                                                             | —                                                                              | —         |
| Staff and permissions                           | WORKING           | Yes, tests                                                    | Yes     | Checked on every request                                 | —                                                                                                                             | —                                                                              | —         |
| Products: add, edit, delete, photos, categories | WORKING           | Yes, tests. Another shop gets 404                             | Yes     | —                                                        | —                                                                                                                             | —                                                                              | —         |
| Prices and price history                        | WORKING           | Yes, tests                                                    | Yes     | History can’t be edited                                  | —                                                                                                                             | —                                                                              | —         |
| Stock, sold out, hide                           | WORKING           | Yes, tests and browser                                        | Yes     | Never below zero, even with two buyers at once           | Rows of stock could not be tapped. **Fixed** just before this audit. When a delivery fails, stock returns before the goods do | Shop counts the goods when they are back                                       | P3        |
| Incoming orders                                 | BROKEN            | Mostly, live run. **The list stops at the newest 100**        | Yes     | —                                                        | An order for next week, still open, vanishes once 100 newer ones came                                                         | **A-02** Always send every open order                                          | P1        |
| Accept, reject, prepare                         | WORKING           | Yes, live run                                                 | Yes     | Steps can’t be skipped                                   | —                                                                                                                             | —                                                                              | —         |
| Missing products                                | NOT IMPLEMENTED   | **No**. The shop can only cancel everything                   | —       | —                                                        | No way to leave one thing out                                                                                                 | **A-04** Shop says what is missing, customer decides, money for it is refunded | P2        |
| Substitutions                                   | NOT IMPLEMENTED   | **No**                                                        | —       | —                                                        | No way to offer something else                                                                                                | **A-04** Offer another product; the customer never pays more                   | P2        |
| Customer instructions                           | WORKING           | Yes, browser                                                  | Yes     | Contact details hidden after 7 days                      | —                                                                                                                             | —                                                                              | —         |
| Own delivery runner                             | PARTIALLY WORKING | Yes, tests. **But “nobody home” can’t be recorded**, live run | Partly  | —                                                        | The order stays “on the way” until KIOSK staff cancel it. The same when a customer never collects                             | **A-05** Give shops the rider’s “What happened?”                               | P2        |
| KIOSK rider, pickup confirmation                | PARTIALLY WORKING | Yes, live run                                                 | Yes     | —                                                        | The shop isn’t told that the rider has arrived                                                                                | **A-07** An “I’m here” button that checks the position                         | P3        |
| Completed and cancelled orders                  | WORKING           | Yes, tests                                                    | Yes     | —                                                        | —                                                                                                                             | —                                                                              | —         |
| Sales, earnings, commission, balance            | WORKING           | Yes, live run, from the ledger                                | Yes     | Own shop only                                            | —                                                                                                                             | —                                                                              | —         |
| Settlements, refunds, reconciliation            | MOCK / SIMULATED  | Yes, tests                                                    | Yes     | A payout is never sent twice                             | No real payout yet                                                                                                            | Daraja B2C and B2B                                                             | P0 launch |

### 3. Rider app

Used by: rider.

| Feature                                                   | Status            | Does it work?                                                           | Backend | Security                                                                                                                     | Bug or missing                                          | Fix                                                              | Priority  |
| --------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------- | --------- |
| Registration: ID, photo, licence, vehicle, areas, contact | WORKING           | Yes, tests                                                              | Yes     | Private files; duplicates stopped                                                                                            | —                                                       | —                                                                | —         |
| Approval and tracking                                     | WORKING           | Yes, tests                                                              | Yes     | Nothing opens before approval                                                                                                | —                                                       | —                                                                | —         |
| Dashboard, online and offline                             | WORKING           | Yes, live run. Can’t go offline with a job                              | Yes     | No position is kept while offline                                                                                            | A dead row on Account. **Fixed** just before this audit | —                                                                | —         |
| Requests, accept, decline, give back                      | WORKING           | Yes, live run. A second rider gets 409                                  | Yes     | No name, phone or door before accepting                                                                                      | —                                                       | —                                                                | —         |
| Pickup, navigation, calling                               | WORKING           | Yes, browser                                                            | Yes     | —                                                                                                                            | Untried on a real phone                                 | Phone test                                                       | P1 launch |
| Several deliveries in one trip                            | WORKING           | Yes, tests: up to 3                                                     | Yes     | —                                                                                                                            | —                                                       | —                                                                | —         |
| Arrived at the shop                                       | PARTIALLY WORKING | Yes, by position, tests. **No button** for a rider who doesn’t share it | Yes     | Waiting pay depends on it, so it must be checked                                                                             | No way to say “I’m here”                                | **A-07**                                                         | P3        |
| Customer’s PIN                                            | WORKING           | Yes, live run                                                           | Yes     | 5 tries, then photo only                                                                                                     | —                                                       | —                                                                | —         |
| Delivery photo                                            | SECURITY RISK     | Yes, live run. **The same photo finished two deliveries**               | Yes     | **A rider can close deliveries that never happened with one old photo.** Staff see a mark, but the photo looks right         | No check that a photo is new                            | **A-01** Each photo works once                                   | P1        |
| Failed delivery, customer unavailable                     | WORKING           | Yes, live run. Rider paid, refund opened                                | Yes     | —                                                                                                                            | —                                                       | —                                                                | —         |
| Position                                                  | SECURITY RISK     | Yes, live run                                                           | Yes     | **An app that fakes GPS isn’t noticed**, unless it jumps. A very old position also counts as evidence of where the rider was | No mark from the phone                                  | **A-06**, **A-08** Send Android’s mark; ignore old positions     | P2        |
| Earnings: first drop, extra drops, bonuses                | WORKING           | Yes, live run and tests                                                 | Yes     | Server only                                                                                                                  | —                                                       | —                                                                | —         |
| Penalties                                                 | NOT IMPLEMENTED   | No                                                                      | —       | Automatic penalties would break the rule never to punish on one sign                                                         | Staff can’t charge a rider                              | Owner decides whether there should be any, and who approves them | P3        |
| Payment history, withdrawals                              | MOCK / SIMULATED  | Yes, tests                                                              | Yes     | Approved by staff; cash held comes off                                                                                       | No real payout yet                                      | Daraja B2C                                                       | P0 launch |
| Incidents, misconduct, disputes, emergency                | WORKING           | Yes, tests                                                              | Yes     | Own deliveries only                                                                                                          | The emergency SMS is untried for real                   | SMS account                                                      | P1 launch |

### 4. Admin web

Used by: super admin and eight staff roles.

| Feature                                                       | Status            | Does it work?                                             | Backend                 | Security                                            | Bug or missing                        | Fix               | Priority  |
| ------------------------------------------------------------- | ----------------- | --------------------------------------------------------- | ----------------------- | --------------------------------------------------- | ------------------------------------- | ----------------- | --------- |
| Dashboards, live board, reports, analytics                    | WORKING           | Yes. All 85 pages opened without an error, browser        | Yes, no made-up figures | Each role sees its own                              | —                                     | —                 | —         |
| Live map and riders’ positions                                | PARTIALLY WORKING | Yes, browser                                              | Yes                     | Only for staff with that power                      | Drawn map until there is a Google key | Google Maps key   | P2        |
| Active, unassigned, late and failed orders                    | WORKING           | Yes, tests                                                | Yes                     | —                                                   | —                                     | —                 | —         |
| Customers, businesses, riders                                 | WORKING           | Yes, tests                                                | Yes                     | Private details hidden; looking is recorded         | —                                     | —                 | —         |
| Approval, more information, rejection, suspension, back again | WORKING           | Yes, tests. Somebody suspended mid-delivery may finish it | Yes                     | Who, when and why are kept                          | —                                     | —                 | —         |
| Administrators, invitations, roles, permissions               | WORKING           | Yes, tests                                                | Yes                     | Nobody can raise their own rights                   | —                                     | —                 | —         |
| Audit log                                                     | WORKING           | Yes, live run. The database refuses any change            | Yes                     | Closed for good only with the smaller database user | Production must use it                | `npm run db:role` | P1 launch |
| Assign and take back riders, zones                            | WORKING           | Yes, tests                                                | Yes                     | Before pickup only                                  | —                                     | —                 | —         |
| Refunds, payouts, commission, reconciliation                  | MOCK / SIMULATED  | Yes, tests                                                | Yes                     | Second person over a limit; ledger can’t be edited  | No real money yet                     | Daraja            | P0 launch |
| Fraud signs, cases, disputes                                  | WORKING           | Yes, tests                                                | Yes                     | Signs never punish by themselves                    | —                                     | —                 | —         |
| System health                                                 | WORKING           | Yes, tests                                                | Yes                     | Shows only what is really measured                  | Nobody receives alerts yet            | `ALERT_` settings | P1 launch |

### 6 and 8. Backend, security and technical

Used by: everyone.

| Feature                                      | Status            | Does it work?                                                            | Backend | Security                                                                   | Bug or missing                                        | Fix                                | Priority  |
| -------------------------------------------- | ----------------- | ------------------------------------------------------------------------ | ------- | -------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------- | --------- |
| Sign-in, sessions, roles on every route      | WORKING           | Yes. Every route tested without a session and with the wrong role, tests | Yes     | 24 tries to reach somebody else’s record: all refused, live run            | —                                                     | —                                  | —         |
| Prices, input, injection                     | WORKING           | Yes, live run and tests                                                  | Yes     | Strict schemas                                                             | —                                                     | —                                  | —         |
| Uploads                                      | PARTIALLY WORKING | Yes, tests                                                               | Yes     | Type, size, owner and first bytes checked                                  | Proof photo could be used twice (A-01); no virus scan | A-01; provider’s scan              | P1        |
| Codes and limits                             | WORKING           | Yes, tests                                                               | Yes     | Per number, person and address                                             | —                                                     | —                                  | —         |
| Duplicate accounts, refund abuse, odd orders | WORKING           | Yes, tests                                                               | Yes     | A person decides                                                           | —                                                     | —                                  | —         |
| Database: 81 tables, 123 links, 341 rules    | WORKING           | Yes, live run. Order costs, ledger and logs can’t be changed             | Yes     | —                                                                          | —                                                     | —                                  | —         |
| Migrations                                   | WORKING           | Yes, tests                                                               | Yes     | —                                                                          | Never run on a hosted database                        | Hosting                            | P1 launch |
| Background work, notifications, live updates | WORKING           | Yes, tests                                                               | Yes     | —                                                                          | One API process                                       | Shared channel before a second one | P3        |
| M-Pesa messages kept whole                   | SECURITY RISK     | Works                                                                    | Yes     | The payer’s number is kept twice without need                              | Never shown or logged                                 | **A-09** Leave the number out      | P3        |
| Environment settings                         | WORKING           | Yes, tests. Production refuses to start without real ones                | Yes     | No secrets in Git                                                          | —                                                     | —                                  | —         |
| Errors and logs                              | WORKING           | Yes, tests                                                               | Yes     | No codes, PINs, numbers or stack traces                                    | —                                                     | —                                  | —         |
| Tests                                        | WORKING           | 850 before this audit, none skipped                                      | —       | —                                                                          | —                                                     | —                                  | —         |
| Build tools                                  | SECURITY RISK     | Works                                                                    | —       | `npm audit` names Expo’s own tools. Not in the finished apps or the server | No fixed version exists                               | Update when there is one           | P3        |
| Deployment                                   | PARTIALLY WORKING | Images build on GitHub                                                   | Yes     | —                                                                          | No server, domain or store accounts                   | Owner                              | P0 launch |

### 5. The apps together

| Step   | What happened                                                         | Seen in  |
| ------ | --------------------------------------------------------------------- | -------- |
| A–C, E | Order placed, received, accepted, prepared                            | live run |
| D      | Payment confirmed by the server only; hidden from the shop until then | live run |
| F–G    | Rider offered, accepts, collects                                      | live run |
| H      | Customer follows: stage and minutes                                   | live run |
| I–J    | Wrong PIN refused, right PIN completes                                | live run |
| K      | Commission, sale, delivery and rider pay in the ledger                | live run |
| L      | Admin opens the whole order: money, steps, people                     | browser  |
| +      | Shop closes with an order waiting: order kept, new one refused        | live run |
| +      | Rider goes offline with a job: refused                                | live run |
| +      | Customer cancels, shop rejects: stock back, refund opened             | live run |
| +      | Payment fails, then works                                             | live run |
| +      | Same callback three times: nothing counted                            | live run |
| +      | Rider can’t deliver                                                   | live run |
| +      | Missing item reported, refund asked                                   | live run |
| +      | Shop and rider suspended mid-order                                    | tests    |

## After the repairs

Done on 26 December 2026, after the report above. The tables above are left as they were found.

### Fixed

| ID   | Now                                                                                                                                                                                                                                                      | Shown by                                         |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| A-01 | A photo proves one delivery. The second try is refused, also when two are sent at the same moment, for riders and for a shop's own staff                                                                                                                 | tests, live run                                  |
| A-02 | A shop always sees every open order, and the newest 100 that are over                                                                                                                                                                                    | test with 121 orders                             |
| A-03 | The customer gives stars to the shop and to the rider, once each. The rider's average comes only from those                                                                                                                                              | tests, live run, browser                         |
| A-04 | The shop says what isn't in stock and may offer something else that costs the same or less. The customer takes it, leaves it out or cancels. The order as agreed is never rewritten. Cash: they pay less. M-Pesa: a refund that staff approve, as before | tests of every ledger account, live run, browser |
| A-05 | A shop can say that its own delivery failed, or that nobody came after an hour. Stock goes back and a payment is returned                                                                                                                                | tests, live run, browser                         |
| A-06 | A position that Android marks as made up is never stored, shown or counted. It is written down, the rider is told, and a repeat adds to the warning signs. Nobody is blocked by it                                                                       | tests; the mark itself needs a real phone        |
| A-07 | "I'm at the shop", checked by the server within 150 m. The shop is told, and waiting time counts from there                                                                                                                                              | tests, browser                                   |
| A-08 | A position older than five minutes proves nothing                                                                                                                                                                                                        | test                                             |
| A-09 | The payer's number is taken out of Safaricom's message before it is kept                                                                                                                                                                                 | test                                             |

Found on the way and fixed: two steps of an order in the same millisecond could be shown in the wrong order in the
evidence. The database now numbers them. Migration `0017` was also applied to a database that already held orders: every
order, step and shilling was still there.

### Tests

| What                                            | Passed | Failed |
| ----------------------------------------------- | ------ | ------ |
| Server tests, 18 of them new                    | 635    | 0      |
| Other tests: apps, admin, shared parts          | 236    | 0      |
| Black-box run against a running server          | 69     | 0      |
| Tries to reach somebody else's record, of those | 24     | 0      |
| Console pages opened                            | all    | 0      |

Before the repairs the black-box run failed on A-01 and A-03.

### Still open

- The same picture sent again as a new file isn't recognised.
- Uploaded files aren't scanned for viruses.
- `npm audit` names Expo's own build tools. There is no fixed version. They aren't in the finished apps or the server.
- One API process. A second one needs a shared channel for live updates first.
- Kiswahili for money and safety texts waits for a person to approve it.

For the owner to decide: whether an order nobody accepts should cancel itself, and after how long; penalties for riders;
whether goods from a failed delivery go back on sale at once.

### Needs real phones

Sound, vibration and notifications; the camera at a door; GPS, battery use and a fake-location app; typing a PIN; a weak
signal; iPhones, which nothing has run on yet.

### Needs real M-Pesa

A payment, a wrong PIN, a cancelled prompt, a late confirmation, a refund, a payout to a shop and to a rider, and
handing in cash. Until then every payment here is a simulated one.
