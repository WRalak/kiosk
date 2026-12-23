# API

[`backend/openapi.json`](../backend/openapi.json) describes every route with its request, response and access. It is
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
| `/v1/catalog/*`                                        | Anyone                                                                                         |
| `/v1/me/*`                                             | Any signed-in person                                                                           |
| `POST /v1/app-starts`                                  | Anyone: how the app opened and how its last run went. Counts only                              |
| `POST /v1/crashes`                                     | Anyone: what broke in the app, 10 an hour per device. Numbers and addresses are removed        |
| `/v1/customer/*`, `/v1/payments/*`                     | Customers, for their own orders                                                                |
| `/v1/business/*`                                       | Staff of one business, within their staff role                                                 |
| `/v1/rider/*`                                          | Approved riders, for their own jobs                                                            |
| `/v1/admin/*`                                          | The console only: a service token **and** a staff session, then the role's sections and powers |
| `/v1/payments/mpesa/{callback,result,timeout}/:secret` | Safaricom                                                                                      |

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

## Placing an order

`POST /v1/customer/orders/quote` returns every line of the total. `POST /v1/customer/orders` works it out again from the
database. The `expectedTotal` it takes is only used to refuse the order if the price has changed. Send a new
`clientKey` for each checkout and the same one when retrying: a repeat returns the first order.

## Live updates

Socket.IO on the same address. Connect with `auth: { token }`, then watch an order. The server checks that the order is
yours, sends positions about every 5 seconds while a rider is on the way, and `GET /v1/tracking/:orderId` is the
fallback.

## Photos

`/v1/photos/product/:owner/:name?size=small` is at most 480 pixels, for lists; `large`, the default, is at most 1080. Both
are WebP, made once and kept beside the original, which is never served. They can be cached for a week.
