# API

[`apps/backend/openapi.json`](../apps/backend/openapi.json) describes every route with its request, response and access. It is
generated from the code, and CI fails if it is out of date. Open it in any OpenAPI viewer.

## Signing in

```
POST /v1/auth/otp      { "phone": "0712345678" }
POST /v1/auth/verify   { "phone": "0712345678", "code": "123456" }   → { "token": …, "refreshToken": … }
POST /v1/auth/refresh  { "refreshToken": … }                          → a new pair
```

Send `Authorization: Bearer <token>` afterwards. `POST /v1/me/role` chooses the active role and works only for one that
KIOSK has approved.

A `token` lasts 30 minutes and a session 30 days. On a 401, swap the refresh token for a new pair and save it before
using it. The old one works again only until the new pair is used, in case the answer got lost. After that, using it
ends the session. `POST /v1/auth/logout` ends this session and `POST /v1/auth/logout-others` every other one.

| Path                                                   | Who                                                                                            |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `/v1/market`                                           | Anyone: this country's neighbourhoods, categories, languages and ways to pay                   |
| `/v1/catalog/*`                                        | Anyone                                                                                         |
| `/v1/me/*`                                             | Any signed-in person                                                                           |
| `POST /v1/app-starts`                                  | Anyone: how the app opened and how its last run went. Counts only                              |
| `POST /v1/crashes`                                     | Anyone: what broke in the app, 10 an hour per device. Numbers and addresses are removed        |
| `/v1/customer/*`, `/v1/payments/*`                     | Customers, for their own orders                                                                |
| `/v1/business/*`                                       | Staff of one business, within their staff role                                                 |
| `/v1/rider/*`                                          | Approved riders, for their own jobs                                                            |
| `/v1/admin/*`                                          | The console only: a service token **and** a staff session, then the role's sections and powers |
| `/v1/payments/mpesa/{callback,result,timeout}/:secret` | Safaricom                                                                                      |
| `/v1/payments/hooks/:provider/:country/:secret`        | Airtel, MTN and Paystack. Only a hint: KIOSK asks the provider before it believes anything     |

Ids of the customer, business and rider come from the session. Bodies are strict, so sending `price`, `status`,
`businessId` or any other unknown field is refused.

## Errors

```json
{ "error": { "code": "BASKET_CHANGED", "message": "Choose a size for White Bread.", "requestId": "…" } }
```

`message` can be shown to people. `INVALID_REQUEST` adds `fields`; `RATE_LIMITED` adds `retryAfter` in seconds.

| Status | Meaning                                                                 |
| ------ | ----------------------------------------------------------------------- |
| 400    | Something in the request is wrong                                       |
| 401    | Not signed in, or the session has ended                                 |
| 403    | Signed in, but not allowed                                              |
| 404    | Doesn't exist, or isn't yours                                           |
| 409    | The situation changed: price, stock, or someone else acted first        |
| 429    | Too many requests. 300 a minute per session; sign-in has its own limits |

The app sends `X-Device-Id`, a random UUID it makes for itself, while nobody is signed in. It is optional, only helps spot
abuse, and never proves who someone is.

## Country

Send `X-Country: KE` (or `UG`, `TZ`, `RW`, `GH`, `NG`) while nobody is signed in. After signing in, the person's own country
is used whatever the header says. A country that isn't open answers 403 with `COUNTRY_CLOSED`. The console sends the country
its user chose, and the API refuses one they don't work in.

Money is always a whole number of the smallest coin that counts there: `1240` is KSh 1,240, or GH₵ 12.40.

## Placing an order

`POST /v1/customer/orders/quote` returns every line of the total. `POST /v1/customer/orders` works it out again from the
database. The `expectedTotal` it takes is only used to refuse the order if the price has changed. Send a new
`clientKey` for each checkout and the same one when retrying: a repeat returns the first order.

`POST /v1/payments/start` begins a payment by any method of the country except cash. It answers with a prompt to wait for, or
a `checkoutUrl` to open. Neither means paid: ask `GET /v1/payments/:orderId/status`.

## Newer parts

| Path                                                        | What it does                                                                     |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `/v1/customer/groups`, `/:code`, `/:code/items`, `/close`   | Ordering together. Others see names and choices, never phone numbers             |
| `/v1/business/day?day=2027-01-05`                           | One day: KIOSK orders, counter sales, cash that should be in the drawer          |
| `/v1/business/counter-sales`, `/:id/void`                   | Sales at the counter. They are the shop's own records and never touch the ledger |
| `/v1/business/branches`, `/:id/open`                        | More shops with the same owner. Staff approve each one                           |
| `PUT /v1/rider/emergency-contact`, `POST /v1/rider/sos`     | Safety. Opens an urgent ticket and messages the rider's own contact              |
| `/v1/admin/countries`, `/check`, `/open`, `/v1/admin/zones` | Signing a country's checks, opening it, adding neighbourhoods                    |

## Opening hours

| Path                                      | What it does                                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| `PUT /v1/business/hours`                  | The week, up to four times a day, special days, and `takesScheduled` for orders for later |
| `POST /v1/business/pause`                 | Stops new orders: for some minutes, until the next opening, or until opened by hand       |
| `POST /v1/business/reopen`                | Takes orders again, or opens outside the hours for a while                                |
| `POST /v1/admin/businesses/{id}/timezone` | Staff set a shop's time zone, with a reason                                               |

A shop answers with `status` (`open`, `closing_soon`, `closed`, `paused`, `suspended`), `opens` and `hours`. Show times with the
offset in the answer, and ask again at `changesAt`. An order or a payment for a shop that is shut answers 409 with `CLOSED`,
`PAUSED`, `NOT_TRADING` or `NO_SCHEDULING`. Never work the status out on the phone.

For apps from before this:

- `opensAt` and `closesAt` stay in the answers, as the earliest and latest of the week. `PATCH /v1/business/me` still takes them,
  and sets all seven days when they really changed.
- `POST /v1/business/open` still opens and closes a shop.
- **A shop closed by hand takes no orders for later either.** `takesScheduled` is false for customers until it opens again.
- **A shop takes orders for later only once it switches that on.** Before, every shop did. An older app that asks for a later time
  gets `NO_SCHEDULING` with words it can show.

Run `npm run migrate` before the new API starts. It keeps every shop's hours as they are.

## Orders for someone else

| Path                                    | What it does                                                   |
| --------------------------------------- | -------------------------------------------------------------- |
| `/v1/customer/recipients`, `/:id`       | The people a buyer sends to                                    |
| `POST /v1/customer/confirm-code`        | Texts the buyer a code, for when an answer is `CONFIRM_NEEDED` |
| `PUT /v1/customer/orders/:id/recipient` | Changes who receives it or where                               |
| `POST /v1/recipient/order`, `/report`   | For the recipient, with the key from their link and no account |
| `/v1/admin/risks`, `/:id`               | Unusual patterns, and what staff decided                       |
| `POST /v1/admin/orders/:id/address`     | Staff correct an address, with a reason                        |

A quote and an order take `recipientId` and `gift`. An order also takes `message`, `showSender` and `confirmCode`. The payment
status has `cashAllowed`. All are optional or new, so older apps keep working.

## Live updates

Socket.IO on the same address. Connect with `auth: { token }`, then watch an order. The server checks that the order is
yours, sends positions about every 5 seconds while a rider is on the way, and `GET /v1/tracking/:orderId` is the
fallback.

## Photos

`/v1/photos/product/:owner/:name?size=small` is at most 480 pixels, for lists; `tiny`, 240, is for data saver; `large`, the default, is at most 1080. All
are WebP, made once and kept beside the original, which is never served. They can be cached for a week.
