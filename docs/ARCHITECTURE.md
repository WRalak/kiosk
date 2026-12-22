# Architecture notes

## Requests

`Api.route()` (`apps/api/src/http/route.ts`) defines each endpoint once. It validates the request, runs the
handler, parses the response and generates the OpenAPI entry. Response parsing drops anything the schema doesn't
list, so a hash or PIN can't leak by accident. Request bodies are strict: unknown fields such as `status` or
`businessId` are refused.

## Who may do what

1. `signedIn` looks the session up by token hash and loads the account.
2. `requireRole` checks the session's active role matches the route, then re-reads the role grant.
3. `requireStaff(permission)` re-reads the staff record and checks `STAFF_ACCESS`.

Nothing is cached, so removing a staff member or a role applies to their next request. Business and rider ids come
only from these records, never from the request.

## Admin

`/v1/admin/*` needs the console's service token **and** a staff session, which the API issues after password and
authenticator checks. The staff identity is never a header the console asserts, so a leaked service token alone
gives no access. Sections come from `ADMIN_ACCESS`; refusals are written to `auditLogs`.

## Orders

`priceOrder()` works out every amount from database values; anything a client sends about money is dropped. Placing
an order writes the order, stock, stock log and offer budgets in one transaction. The app sends a `clientKey` per
checkout, so a double tap returns the same order. `moveOrder()` is the only code that changes an order's status, and
its filter makes sure two people acting at once can't both succeed.

## Mobile app

- One Expo Router app. `/customer`, `/business` and `/rider` are separate route trees, and each layout sends anyone
  whose active role differs to their own home. This is only for convenience: the API checks the role on every request.
- TanStack Query holds everything the server owns, including addresses and favourites. Every key starts with the
  active role, and switching role clears the old role's entries. Zustand holds the session, the basket and the chosen
  estate or address. The token is in `expo-secure-store`.
- The basket sends product ids, options and quantities. Totals on screen come from the API's quote, and checkout sends
  the total the customer saw only so the API can refuse if it has changed.
- "Paid" is shown only when the payment status route says so.
- `Loaded` in `src/components/states.tsx` gives each list its loading, empty, error and offline states.
- Wording lives in `src/i18n/en.ts` under typed keys, ready for Kiswahili.
- The web version exists for checking screens. It keeps the token in the browser, so it is not for release.

## M-Pesa

1. `startStk` marks the order `processing`, then sends the prompt. One pending prompt per order, enforced by an index.
2. The callback is answered at once and treated only as a hint. `checkPayment` asks STK Query, and `confirm` runs only
   if Safaricom says the payment succeeded.
3. Polling, retries and the sweeper use the same `checkPayment`, so a lost callback delays nothing for long.
4. The receipt number comes from the callback, because STK Query doesn't return it. It is stored only after the
   payment is confirmed, if its amount matches and no other payment has it. It can be missing if the callback is lost.
5. Money for an order already paid or closed opens a refund. Money that matches no order is stored without one.

## Additions to the brief's data model

| Addition                                                                            | Why                                                                                      |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `adminSessions`                                                                     | Staff sessions live in the API, so they can be revoked                                   |
| `adminUsers.failedAttempts`, `lockedUntil`, `lastTotpStep`                          | The lockout, and using each authenticator code once                                      |
| `rateLimits`                                                                        | Sign-in limits that hold across several API servers                                      |
| `promotions` type `free_delivery`, `minSpend`, `estates`, `firstOrderOnly`, `spent` | KARIBU and FREEDEL, and enforcing budgets                                                |
| `promotionUses`                                                                     | One first-order code per phone, kept as a keyed hash                                     |
| `orders.promotions`, `commissionPct`, `commission`                                  | Who funds each discount, and commission fixed at the time of sale                        |
| `orders.clientKey`, `closeReason`, `paymentStartedAt`, `ratedAt`, `refundRequests`  | Double taps, the reason shown to the customer, payment follow-up, reviews, refund limits |
| `businesses.ratingCount`, `review`                                                  | "312 ratings", and keeping store reviewers apart                                         |
| `payments.simulated`, `resultCode`, `lastCheckedAt`; `orderId` optional             | Test payments, failure messages, polling limits, unmatched money                         |
| `favourites`, `settings`, `counters`                                                | Saved shops, rider pay rules, order numbers                                              |
| `businesses.cover`                                                                  | The storefront picture on shop cards                                                     |
| `accounts.deletion.purgedAt`                                                        | Marks an account whose 30-day purge has run                                              |

## Keys

One secret, `SESSION_PEPPER`, derives separate keys (HKDF) for session hashes, code hashes and authenticator-secret
encryption. Changing it signs everyone out and makes stored authenticator secrets unreadable, so staff would need
new ones.

## Account deletion

Deletion signs out every device, clears name and email, and replaces the phone number so it can be used again. An
hourly job removes the remaining personal data after 30 days. Till, KRA PIN, orders and payments are kept.
