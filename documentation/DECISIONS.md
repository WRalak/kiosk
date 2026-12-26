# Money and data decisions

Agreed with the owner on 22 December 2026:

1. **Rider pay** is set in admin settings, separate from what the customer pays. The amounts first agreed (150 / 130)
   were replaced by the launch decisions below. A failed delivery still pays KSh 60.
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

## Launch decisions

Made by the owner after the monetisation brief:

| Decision                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------- |
| First drop pays by distance: up to 2 km 75, 4 km 90, 6 km 110, 8 km 130. 75 is provisional and is the least a first drop pays |
| Extra drops on a trip are worked out on their own, from distance and workload                                                 |
| A delivery's economics are worked out before the order is accepted, and a loss is never accepted silently                     |
| KIOSK may choose to cover losses from a promotional budget, booked apart from ordinary revenue                                |
| The launch subsidy budget is KSh 30,000 a month                                                                               |
| An address alone never blocks a sign-in. The limits stay at 5 codes an hour per number and 100 per address                    |
| KIOSK isn't production-ready until every test in [LAUNCH_READINESS.md](LAUNCH_READINESS.md) passes                            |

The decisions left these open. **Each is a starting value to confirm**, and all but the last three are in Settings:

| Chosen                                                                                                          | Why                                                                   |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Beyond 8 km a rider earns 20 more for each started km                                                           | The same as the customer pays, so the margin stays at 10              |
| An extra drop pays 40, plus 10 for each started km from the drop before, plus 2 for each item past 10, up to 40 | Cheaper than a separate trip, and still more for a longer or big one  |
| The minimum margin is 0, and a subsidy covers at most 20 on one order                                           | Covers today's loss of 15, with 5 to spare for costs                  |
| Processing and running costs are 0                                                                              | Real figures are needed. Invented ones would make false profit        |
| A delivery that isn't covered is refused, and the customer is pointed to pickup                                 | The alternatives are a silent loss or charging more than the fee list |
| A delivery for less than the rider earns is flagged even when a subsidy covers it                               | So it can be found: Orders → Rider pay over fee                       |
| Saving prices that lose money needs a tick to accept it, and the audit log records which distances              |                                                                       |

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

## Chosen while preparing for production

| Decision                                                                            | Why                                                                                          |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| PostgreSQL holds everything, since 24 December 2026                                 | The owner chose it before launch: [ADR 14](ARCHITECTURE_DECISION_RECORDS/0014-postgresql.md) |
| No Redis                                                                            | Limits and locks live in PostgreSQL, and one API process is enough                           |
| A new section, System health, for super admins and operations                       | They are the ones who can act on it                                                          |
| A payment Safaricom confirms late is accepted even after KIOSK had marked it failed | The customer's money has left. STK Query is still what decides                               |
| A payout reported as sent without a receipt counts as unknown                       | A person must look before anything is paid twice                                             |

## Chosen in the architecture review

Technical ones are in [ARCHITECTURE_DECISION_RECORDS](ARCHITECTURE_DECISION_RECORDS/README.md).

| Decision                                                        | Why                                                            |
| --------------------------------------------------------------- | -------------------------------------------------------------- |
| Staff can take a job off a rider only before it is collected    | After that the rider has the goods                             |
| That rider is signed off                                        | Otherwise the next job would go to someone who isn't answering |
| Super admin, operations, support and rider operations may do it | They are the ones on the phone when it happens                 |
| Closing orders a shop never answers is built, and off           | It changes what a customer is promised, so the owner decides   |

## Other choices

| Rule                                                                                                | Why                                                                                                                                            |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Riders see jobs within 8 km of where they are, or of their home estate if they don't share location |                                                                                                                                                |
| 300 requests a minute per session, or per device before signing in                                  | Kenyan mobile networks put many people behind one address                                                                                      |
| Shops give a separate phone number, shown only to customers who order there                         | The owner's own number is their login                                                                                                          |
| Staff add, rename, order and hide categories and the kinds under them, and add estates              | Pictures come from a fixed set, so every app can draw them                                                                                     |
| African fashion pays the fashion rate, 8%. Wines and spirits pay the rate for others, 5%            | The owner's rates, read for the new kinds. Change them on the commission page                                                                  |
| The console's live map uses Google's streets, with KIOSK's markers drawn over them                  | The owner chose Google. Markers of our own keep names and positions away from Google, and work without it                                      |
| Android without a Google Maps key, and the web version, draw a simple map                           | Google's map would crash                                                                                                                       |
| `0800 720 000` is the support number from the designs, shown until you set `SUPPORT_PHONE`          | **Placeholder. Production refuses it**                                                                                                         |
| The look follows the picture the owner sent: a light page, a white tab bar, coloured round icons    | The owner's choice, and it replaces the dark tops from the first designs. The colours, fonts and logos are now those of the branding brief     |
| Where the look differs from that picture                                                            | Only real figures, text dark enough to read on orange and yellow, and no customer names in the console's live orders table                     |
| Plus Jakarta Sans for headings and Inter for the rest, instead of Satoshi                           | The owner's branding brief asks for them, after Satoshi. Their licence allows them in the repository, so nothing is downloaded when installing |
| Four logos from one drawing, and a page of its own for each app's first launch                      | One brand that still tells the apps apart: [BRAND.md](BRAND.md)                                                                                |
| Customer's payment page names Airtel Money and cards                                                | The brief asks for it. The page also says that checkout shows only the ones that work where you are                                            |
| The console asks for the code on a second page, and checks nothing before it                        | Checking the password first would tell a stranger which passwords are right                                                                    |
| Code lifetime, tries and request limits are not settings                                            | They are security rules, and a setting could weaken them by accident                                                                           |
| Live M-Pesa is refused unless `KIOSK_ENV` is production                                             | Anyone can sign in elsewhere with the public test code                                                                                         |
| The privacy policy and terms are a first draft                                                      | **A lawyer should read them before launch**                                                                                                    |

## Three apps, and more than one country

| Decision                                                                 | Why                                                                                                                      |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Three apps, one account, one API                                         | Asked for. The old app was never released, so there are no installs to move                                              |
| One database for all countries, with the country on every record         | Several databases would need several ledgers, backups and migrations before the second country has a customer            |
| The country is added to every query in one place, not by each query      | One forgotten filter would mix two currencies                                                                            |
| A country opens only when five checks are signed and a provider works    | Asked for. A signature is a person's name in the audit log, not a setting                                                |
| Other countries start with no prices of their own and can't open so      | Kenyan prices in another currency would be nonsense                                                                      |
| Provider adapters exist only for APIs with public documents              | Tigo Pesa and Vodacom M-Pesa in Tanzania have none we could build from honestly, so they can't be switched on            |
| Outside Kenya, refunds and payouts are paid by bank and recorded by hand | No payout provider has been chosen there                                                                                 |
| Counter sales stay out of the ledger                                     | That money never passes through KIOSK, and no commission is taken on it                                                  |
| A group order has one payer                                              | Splitting a payment needs several confirmations before an order can be accepted                                          |
| WhatsApp sharing opens WhatsApp with a message written                   | It needs no account with Meta and sends nothing by itself. Shared text never has a PIN, a full address or a phone number |
| Money rules, the law, privacy and safety stay in English until approved  | Asked for: no unreviewed translation of these                                                                            |

## The administration team

| Decision                                                                                                | Why                                                                                                              |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| One role for each person, and permissions only through roles                                            | To know what someone may do, you read one list. A person who needs something of their own gets a role of its own |
| No `admin_user_roles` and `admin_role_permissions` tables                                               | `admin_users.role` and `role_access` already did this, and a second copy could disagree with the first           |
| The codes of permissions are in the program, not in a table                                             | A permission means something only where the program checks it                                                    |
| Looking and changing are separate for every section                                                     | Asked for. It is checked in one place for all routes                                                             |
| Suspending is immediate, and coming back needs two people                                               | Stopping a stolen account can’t wait for a colleague                                                             |
| Whoever sees someone’s link counts as the same person for approvals                                     | Otherwise one person could make the second account that approves their own requests                              |
| Email through any SMTP provider, and links shown on screen without one                                  | No provider has been chosen. The team can still be managed without a developer                                   |
| Pages have no loading screens, only a ring on the link that was pressed. Blocks on a dashboard have one | With one, a refused page would answer 200 before the check was done                                              |

### What changed in the API

For the console only; the three apps are not affected. Deploy the API and the console together.

- `GET /v1/admin/staff` answers with pages (`rows`, `total`, `pageSize`), and takes a search, filters and an order.
- `PATCH /v1/admin/staff/{id}` changes a name, email or phone. Role and status have their own routes.
- `POST /v1/admin/staff/{id}/reset` answers with a link instead of a password.
- `PUT /v1/admin/permissions/{role}` takes `manage` as well.
- `GET` and `PUT /v1/admin/dashboard` are new: the dashboard of whoever asks, and how they arranged it.
- `GET /v1/admin/reports/{key}` also needs the `exports` action.
- `POST /v1/admin/promotions` can answer with `waiting`: a large budget needs a second person.

## Neighbourhood businesses and goods with a minimum age

| Decision                                                                                                                                                                              | Why                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Alcohol is off in every country until a super admin writes down who checked the law, when to look again, where, when and from what age it may be sold                                 | KIOSK can't know the law of each county. Accepting terms is not proof of anything                   |
| Licences, hours, places and terms start empty. The form starts at 18, and whoever switches it on must check that too                                                                  | A list in the code would look as if someone had checked it                                          |
| Four things must all be true before anyone can see or buy it: the country is on and in date, the shop has every licence in date, the place is on the list, and it is inside the hours | Any one missing hides the goods and refuses the order                                               |
| The buyer says their age and accepts the terms. Whoever hands it over must say they looked at ID                                                                                      | The PIN alone doesn't show how old someone is. KIOSK records what they said; it doesn't read the ID |
| A shop finishes its own deliveries and collections with the customer's PIN, or a flagged photo, as a rider does                                                                       | Otherwise a shop could say that an order arrived when it hadn't, and be paid for it                 |
| Names such as beer, wine and vodka count as alcohol even when a shop doesn't mark them                                                                                                | A shop could forget, or hope nobody notices. Staff can clear a wrong match                          |
| A shop can mark a product as having a minimum age but can't take that off                                                                                                             | Only staff can, with a reason                                                                       |
| A shop that is only for these goods is paused when a licence runs out, and comes back when a new one is approved. Others only lose those goods                                        | A supermarket can go on selling bread                                                               |
| Licences are read by staff. No register is asked                                                                                                                                      | No register with a service KIOSK can use was found or checked                                       |
| Shops are listed only if they can serve the place: a trip that fits the shop's distance, neighbourhoods and KIOSK's limits, or collecting                                             | The list and the checkout ask the same function, so they can't disagree                             |
| Distances are straight lines                                                                                                                                                          | See ADR 12                                                                                          |
| A size keeps its own count only if the shop asks for it                                                                                                                               | Existing products keep one count. Nothing changes by itself                                         |
| Something made to order isn't given a delivery time at checkout. The shop starts it and says when it is ready                                                                         | Nobody knows the hour two weeks ahead                                                               |

### What changed in the API

Old versions of the apps keep working, with three limits: they can't order goods with a minimum age, or clothes that need
measurements, and an old business app can't finish an order that the shop hands over itself. It is told to update. Update the API first, then the console and the apps.

- `GET /v1/market` answers with `categoryList`: names, pictures and what is under what. `categories` is still the keys.
- `category` is any key from that list, no longer one of twenty.
- `GET /v1/catalog/businesses` takes `to` (the neighbourhood), `subcategory` and `fulfilment`. Without `to` it works
  from the closest neighbourhood to `near`.
- A quote answers with `restricted` and `makeDays`. An order takes `acceptTerms`, and `measurements` on each item.
- `delivered`, `confirm` and `photo` take `idChecked`, and refuse without it when the order has goods with a minimum age.
- A shop's `delivered` needs `pin` or `photo`, and answers `PIN_NEEDED` without either. A customer who collects now sees
  a `deliveryPin` until they have the order.
- An address answers with `location`, to its owner only.
- New: `/v1/business/licences`, `/v1/business/carriers`, `/v1/admin/licences`, `/v1/admin/restricted`.

## Orders for someone else

| Decision                                                                          | Why                                                                     |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| The recipient is part of the order, not a second order or an account              | One payment, one ledger, one set of states                              |
| The PIN also goes to the recipient, by SMS and on their link                      | They are the one at the door. The shop and the rider still never get it |
| Cash is off at first, and never for a gift                                        | Nobody should be asked for money for something they didn't order        |
| A buyer can't move an order to another neighbourhood. They cancel and order again | The fee, the time and the rider were worked out for the first one       |
| Signs of misuse ask for a code or show to staff. They block nobody                | Many honest people send to family and clients                           |

## Opening hours

| Decision                                                                                         | Why                                                                            |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| The status is worked out each time it is asked. No job opens or closes shops                     | A job can be late or stop. This can't be                                       |
| It is checked at the basket, at the order, inside the order's transaction and before any payment | Each closes a gap that somebody at checkout at closing time could fall through |
| Ordering stops exactly at closing time                                                           | A shop that wants time to finish sets an earlier time                          |
| Orders for later are off until a shop switches them on                                           | The brief asks for the shop's own yes                                          |
| A shop closed by hand takes nothing, also not for later                                          | The owner closed a shop and could still order. Closed has to mean closed       |
| A time zone belongs to a shop, and KIOSK sets it                                                 | A country can have more than one, and changing it moves every hour             |
| Changes of hours have a table that can't be edited                                               | Complaints about a shut shop need an answer                                    |
| Staff are shown shops that are open and don't answer. Nothing closes them                        | One slow evening isn't proof of anything                                       |
| `opens_at` and `closes_at` stay as the earliest and latest of the week                           | Older apps and lists need one pair                                             |
| The apps ring for new work themselves while open, and not twice when a notification comes too    | A shop that misses an order loses it. See MOBILE_NAVIGATION_REDESIGN.md        |

## Registration and approval

| Decision                                                                                      | Why                                                                             |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `role_grants` still decides who gets in. `applications` stands in front of it                 | One gate that every request already passes, and it was tested                   |
| A registration can only be approved after somebody started checking it and ticked every check | Approval should mean that a person looked                                       |
| Changed details are a second registration. The old ones stay in use                           | Otherwise a stolen phone could move a shop's money to another till              |
| What a shop sells, its hours and how it delivers aren't changed there                         | The first decides commission. The others need no check and have their own pages |
| An ID number is kept encrypted, with a keyed fingerprint to find doubles                      | Doubles must be found without a list of ID numbers to steal                     |
| A shared phone, till or number plate is shown to staff and blocks nobody                      | Families share these. It isn't proof                                            |
| Someone on foot gets trips of up to 3 km, and needs no licence                                | The brief allows walking. A long walk is late food                              |
| A rider gets trips only from the estates they chose                                           | That is what the question is for. An empty list, from before, means everywhere  |
| Closing an account for good is refused while orders, trips or held cash are open              | Somebody is waiting for these                                                   |
| Drafts go after 90 days without a change                                                      | We keep no ID papers of people who never applied                                |
| Older apps can still send the short form. It is filed as incomplete                           | They can't show the new pages, and staff can ask for the rest                   |

## Fraud and disputes

| Decision                                                                                             | Why                                                         |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| A score only asks a person to look. No rule stops, charges or closes anything                        | One weak signal must not punish anyone                      |
| One kind of sign can't reach "High", however often it happened                                       | The same reason, in the arithmetic and not only on paper    |
| Each sign is shown with an innocent explanation                                                      | Whoever reads it should think of both                       |
| A dispute is a kind of ticket, not a new system                                                      | Support already had the queue, the owner and the history    |
| An order's steps are written by the database itself, by a trigger                                    | A program that forgets, or is changed, can't leave a gap    |
| The database refuses a new total, a reopened order and a payment nobody confirmed                    | The rule holds even if the program is wrong                 |
| Whoever decided can't decide the appeal. The database checks too                                     | An appeal to the same person isn't one                      |
| An appeal about limits or a pause can be agreed only once it is lifted                               | Nobody should read "you were right" and still be locked out |
| Money back in a dispute is a recommendation. Someone else approves it                                | Two people for money, as everywhere else                    |
| Refund limits by role: operations KSh 5,000, finance KSh 50,000, others KSh 1,000, super admins none | A starting point. Change them under Second approvals        |
| 30 days to dispute, 14 to appeal, from 40 points a look, from 70 high                                | Starting points as well, all in Settings                    |
| Somebody stopped altogether can still sign in to read why and to appeal                              | A right to appeal that can't be reached is none             |
| A rider's trail is kept while a dispute about that trip is open                                      | Deleting it on schedule would delete the evidence           |
| The customer app chooses photos, and never opens the camera                                          | One permission less                                         |
