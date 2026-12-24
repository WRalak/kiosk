# Architecture notes

```mermaid
flowchart LR
  C[KIOSK<br/>customers] -->|HTTPS + Socket.IO| API[API<br/>Express]
  B[KIOSK Business] --> API
  R[KIOSK Rider] --> API
  Staff[Staff browser] -->|sealed cookie| Console[Console and public site<br/>Next.js]
  Console -->|service token + staff session| API
  Staff -.->|live positions| API
  API --> DB[(MongoDB<br/>replica set)]
  API --> Files[(Private S3 bucket)]
  API <-->|STK, query, B2C, B2B| Daraja[Safaricom Daraja]
  API <-->|collections| More[Airtel, MTN, Paystack<br/>when their keys are set]
  API --> SMS[Africa's Talking]
  API --> Push[Expo push]
```

## Requests

`Api.route()` (`apps/backend/src/http/route.ts`) defines each endpoint once. It validates the request, runs the
handler, parses the response and generates the OpenAPI entry. Response parsing drops anything the schema doesn't
list, so a hash or PIN can't leak by accident. Request bodies are strict: unknown fields such as `status` or
`businessId` are refused.

## Who may do what

1. `signedIn` looks the session up by token hash, checks its 30 minutes aren't over, and loads the account.
2. `requireRole` checks the session's active role matches the route, then re-reads the role grant.
3. `requireStaff(permission)` re-reads the staff record and checks `STAFF_ACCESS`.

Nothing is cached, so removing a staff member or a role applies to their next request. Business and rider ids come
only from these records, never from the request.

## Admin

`/v1/admin/*` needs the console's service token **and** a staff session, which the API issues after password and
authenticator checks. The staff identity is never a header the console asserts, so a leaked service token alone
gives no access. Sections come from `ADMIN_ACCESS`; refusals are written to `auditLogs`.

The console is a Next.js server. The browser holds only an encrypted, `httpOnly`, `SameSite=strict` cookie; the tokens
inside it never reach page scripts. Each page and each action asks the API, so the API decides even if a page is wrong,
and a refused page really answers 403.

## Money

- **Prices** come from versioned settings (`configVersions`, `commissionRules`) through the functions in
  `packages/utilities/src/finance.ts`. A new version has a start date; an order stores the amounts and the rule it used.
- **The ledger** (`ledgerEntries`) holds balanced pairs and refuses edits and deletes. `settleOrder()` books a delivered
  order in the same transaction that marks it delivered. Balances are sums over the ledger, never a stored number.
- **Payouts** lock the payee, take the balance and any cash held, and move through prepared → sending → paid, failed or
  unknown. Each try has its own request id, so clicks, batches and callbacks can repeat safely.
- **Reports** read the ledger, so every figure can be traced to its entries.

More in [FINANCE.md](FINANCE.md).

## Knowing what is broken

- `deps.report()` saves each unexpected error as a `faults` record for 14 days, with numbers, emails and tokens taken
  out. The app and console send theirs to `/v1/crashes`.
- `services/monitor.ts` looks every minute for paid orders without a sale in the ledger, payouts nobody has explained,
  prompts that keep failing, SMS that don't leave, orders without a rider, unusual payments and work that has stopped.
  Each problem opens one `incidents` record, tells people once, and closes itself when it is over.
- `services/reconcile.ts` compares the ledger with every order, payment, refund and payout, each hour. It changes
  nothing.
- Each time the app opens, it sends how long that took and whether its last run ended by itself. `appDays` adds them up by
  day and version, with nothing about whose phone it was.
- An outside service must watch the API itself (`HEARTBEAT_URL`): a stopped program can't say so.

## Delivery

A `jobs` record groups up to several orders from one shop for one rider. Riders ask for jobs near them; accepting is one
atomic update, so two riders can't take the same job. Positions go over Socket.IO, are deleted after 30 days, and reach only the
order's customer, its business and staff. The delivery PIN is stored hashed, shown to the customer, and checked by the
API.

## Orders

`priceOrder()` works out every amount from database values; anything a client sends about money is dropped. Placing
an order writes the order, stock, stock log and offer budgets in one transaction. The app sends a `clientKey` per
checkout, so a double tap returns the same order. `moveOrder()` is the only code that changes an order's status, and
its filter makes sure two people acting at once can't both succeed.

## Countries

- `packages/shared-types/src/countries.ts` holds the fixed facts of each country: currency, clock, phone numbers, ways to
  pay, emergency numbers and what the law asks. Prices, categories, languages and zones are settings that staff change.
- `here()` answers "which country?" everywhere. The API sets it for each request from the signed-in person or the
  `X-Country` header; the apps set it from the phone number; the console from a switch in its menu.
- `apps/backend/src/country.ts` stamps every record with its country and adds it to every query. Code that forgets still
  reads and writes only its own country, so shillings and cedis can't meet in one sum. Records from before are Kenya's.
- Money is a whole number of the currency's smallest coin that counts: shillings in Kenya, pesewas in Ghana.
- A country other than Kenya answers 403 until it is opened. [EXPANSION.md](EXPANSION.md) says how.

## Phone apps

- Three Expo apps, each with its own id, icon, permissions, settings and store page. They share packages, never pages. A
  test reads each app's code and fails if it opens another's page or calls another's part of the API. This is only
  tidiness: the API checks the role on every request, whichever app sends it.
- One account works in all three. Each app asks for its own role when it signs in, and keeps its own session.
- TanStack Query holds everything the server owns. Zustand holds the session, the basket, the chosen place and the
  phone's settings (country, language, data saver). Both sign-in keys are in `expo-secure-store`.
- The basket sends product ids, options and quantities. Totals on screen come from the API's quote, and checkout sends
  the total the customer saw only so the API can refuse if it has changed.
- "Paid" is shown only when the payment status route says so.
- `Loaded` in `packages/ui/src/states.tsx` gives each list its loading, empty, error and offline states.
- Words live in `words.ts` files with typed keys, and Kiswahili beside them in `words.sw.ts`.
  [LANGUAGES.md](LANGUAGES.md) says which are held back.
- Pages that refresh themselves use `usePolled`, which stops while another tab is showing. Lists use `ListScreen`, which
  draws only what is near the screen.
- **Data saver** asks for 240-pixel pictures, draws the map instead of downloading it, and asks for news a third as
  often.
- `packages/api-client/src/saved.ts` keeps public shop pages, neighbourhoods and a rider's delivery in hand for a day, so
  they open without a connection. Nothing else the server owns is written to the phone.
- Orders, payments and money are never sent again by the app itself: the person taps again, and the same `clientKey`
  returns the same order. Only "I've picked up the order" waits for a signal and goes by itself, because it moves no
  money and the server takes it once.
- The web version exists for checking screens. It keeps the token in the browser, so it is not for release.

## Paying

One path for every provider, in `apps/backend/src/services/gateways.ts`:

1. A `Gateway` does two things: `start` a payment and `check` one. It never says "paid" by itself.
2. The provider's message is answered at once and treated only as a hint. KIOSK then asks the provider, and marks the
   order paid only if the answer has the right amount **and** the right currency.
3. A provider without keys isn't there. Outside production the apps offer a labelled test payment; production offers nothing.
4. Money from people arrives through any of them. Money **to** people goes through M-Pesa in Kenya; elsewhere staff pay by
   bank and record it, until a payout provider is added.

## M-Pesa

1. `startStk` marks the order `processing`, then sends the prompt. One pending prompt per order, enforced by an index.
2. The callback is answered at once and treated only as a hint. `checkPayment` asks STK Query, and `confirm` runs only
   if Safaricom says the payment succeeded.
3. Polling, retries and the sweeper use the same `checkPayment`, so a lost callback delays nothing for long.
4. The receipt number comes from the callback, because STK Query doesn't return it. It is stored only after the
   payment is confirmed, if its amount matches and no other payment has it. It can be missing if the callback is lost.
5. Money for an order already paid or closed opens a refund. Money that matches no order is stored without one.

## Additions to the brief's data model

| Addition                                                                            | Why                                                                                                                            |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `countries`, `country` on every record                                              | Which countries are open, who signed each check, and keeping their money apart                                                 |
| `zones`, address `street`, `building`, `house`, `directions`, `phone`               | Neighbourhoods staff can add, and addresses the way people give them                                                           |
| `groupbaskets`, `counterSales`, `businesses.parentId`, `riders.emergency`           | Ordering together, sales at the counter, branches, rider safety                                                                |
| `adminSessions`                                                                     | Staff sessions live in the API, so they can be revoked                                                                         |
| `adminUsers.failedAttempts`, `lockedUntil`, `lastTotpStep`                          | The lockout, and using each authenticator code once                                                                            |
| `rateLimits`                                                                        | Sign-in limits that hold across several API servers                                                                            |
| `signInEvents`                                                                      | Sign-in history for spotting abuse, stored as keyed hashes that delete themselves after 7 days, or 90 for a successful sign-in |
| `orders.economics`, `subsidy`                                                       | What the delivery was expected to make, and what was set aside and used from the subsidy budget                                |
| `promotions` type `free_delivery`, `minSpend`, `estates`, `firstOrderOnly`, `spent` | KARIBU and FREEDEL, and enforcing budgets                                                                                      |
| `promotionUses`                                                                     | One first-order code per phone, kept as a keyed hash                                                                           |
| `orders.promotions`, `commissionPct`, `commission`                                  | Who funds each discount, and commission fixed at the time of sale                                                              |
| `orders.clientKey`, `closeReason`, `paymentStartedAt`, `ratedAt`, `refundRequests`  | Double taps, the reason shown to the customer, payment follow-up, reviews, refund limits                                       |
| `businesses.ratingCount`, `review`                                                  | "312 ratings", and keeping store reviewers apart                                                                               |
| `payments.simulated`, `resultCode`, `lastCheckedAt`; `orderId` optional             | Test payments, failure messages, polling limits, unmatched money                                                               |
| `favourites`, `counters`                                                            | Saved shops; order numbers, finished migrations, scheduled runs and the subsidy budget used                                    |
| `businesses.cover`                                                                  | The storefront picture on shop cards                                                                                           |
| `accounts.deletion.purgedAt`                                                        | Marks an account whose 30-day purge has run                                                                                    |

## Keys

One secret, `SESSION_PEPPER`, derives separate keys (HKDF) for session hashes, code hashes and authenticator-secret
encryption. Changing it signs everyone out and makes stored authenticator secrets unreadable, so staff would need
new ones.

## Sign-in protection

Limits stay at 5 codes an hour and 5 tries a code for each number, with 30 seconds between codes. On top of those,
`services/sign-in-guard.ts` looks at the number, a random id the app makes for its device, and how earlier codes were
used:

| Signal                                                                                                                                   | What happens                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 30 wrong codes for one number in a day                                                                                                   | Refused                                                             |
| 25 wrong codes from one device in a day                                                                                                  | Refused                                                             |
| An eleventh number from one device in a day                                                                                              | Refused                                                             |
| Past 100 codes or 300 checks an hour from one address, **and** the device has never signed in, **and** under 30% of codes there get used | Refused                                                             |
| A device that has signed in to this number in the last 90 days                                                                           | Always passes these checks, so an attacker can't lock the owner out |

The first refusal from each source each day goes to the audit log, and the console's overview counts them. The device id
can be faked, so it only adds to other signals. The website sends none. Someone with a **new** phone whose number is
under attack may have to wait up to a day; the phone they used before still works. A ceiling of 3,000 requests a minute
from one address remains across the whole API, only to survive a flood.

## Account deletion

Deletion signs out every device, clears name and email, and replaces the phone number so it can be used again. An
hourly job removes the remaining personal data after 30 days. Till, KRA PIN, orders and payments are kept.
