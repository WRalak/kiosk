# API architecture

How the API is designed. How to call it is in [API_DOCUMENTATION.md](API_DOCUMENTATION.md), and every route in
[`openapi.json`](../apps/backend/openapi.json) (OpenAPI 3.1, 177 paths).

## One definition for each route

```ts
api.route({
  method: 'post', path: '/v1/customer/orders', summary: 'Place an order', tag: 'Customer',
  security: 'session', body: placeOrderBody, response: placedOrder,
  handler: async ({ body }, req) => { … },
});
```

[`Api.route()`](../apps/backend/src/http/route.ts) checks the request, runs the handler, checks the answer and writes the OpenAPI entry. So the description
can't be out of date: CI makes it again and fails if it differs. Fields the answer doesn't name are dropped, so a hash or a PIN can't slip out.

## Conventions

| Topic                                          | Rule                                                                                                                             |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Address                                        | `/v1/<who>/<things>/{id}`. The audience comes first (`customer`, `business`, `rider`, `admin`), because it decides access        |
| Reading, adding, replacing, changing, removing | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`                                                                                          |
| Actions that aren't a change of fields         | `POST …/{id}/<verb>`: `accept`, `cancel`, `approve`                                                                              |
| Bodies                                         | JSON up to 100 KB. An unknown field is refused, so `status` or `price` can't be slipped in                                       |
| Lists                                          | A page at a time with a cursor or page number, where a list can grow. Three don't yet: see below                                 |
| Money                                          | Whole numbers of the smallest unit, with the currency from the country                                                           |
| Times                                          | ISO 8601 in UTC. The apps show the country's clock                                                                               |
| Errors                                         | `{ error: { code, message, requestId } }`. `message` can be shown to people. Never a stack trace or a database message           |
| Someone else's record                          | 404, so nobody can find out that it exists                                                                                       |
| Repeating safely                               | `clientKey` for orders and counter sales, one open prompt for payments, unique keys for the ledger                               |
| Limits                                         | 300 a minute for a session, 3,000 for an address. Tighter ones for codes, payments and uploads. Answers with `RateLimit` headers |

## Changing it without breaking phones

People update late, so the API must serve old apps:

- **Allowed at any time:** a new route, a new optional field in a request, a new field in an answer.
- **Not allowed in `/v1`:** removing or renaming a field, a new required field, a new state that old apps don't know.
- **If it must break:** add `/v2` for that route, keep `/v1` until the console's System health page shows nobody on old versions, then
  answer 410 with "Please update KIOSK".

This release adds `POST /v1/admin/orders/{id}/unassign`, `canUnassign` on an order for staff, and `acceptMinutes` in the checkout settings. Nothing was removed.

## Live updates

Socket.IO on the same address, with the same token. A client may only listen to orders that are theirs, and the server checks again each minute.
Everything it sends can also be asked for with a plain request, because many phones lose the connection.

## Not done yet

- `/v1/catalog/businesses/{id}/products`, `/v1/business/products` and `/v1/admin/zones` return everything. A shop can have 2,000 products. P2.
- Webhooks for partners and keys for other companies: nobody has asked.
