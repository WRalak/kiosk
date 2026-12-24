# Payment architecture

[See an M-Pesa payment drawn](diagrams/mpesa-payment.md). Rules about prices and pay are in [FINANCE.md](FINANCE.md), and the books in
[FINANCIAL_LEDGER_DESIGN.md](FINANCIAL_LEDGER_DESIGN.md).

> **No real money has moved through KIOSK.** Every provider below was tested against a stand-in. Safaricom's sandbox hasn't been reached either.

## One path for every provider

| Part   | File                                                               | What it does                                                                   |
| ------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Routes | [`modules/payments.ts`](../apps/backend/src/modules/payments.ts)   | Who may start, ask about or answer a payment                                   |
| Rules  | [`services/payments.ts`](../apps/backend/src/services/payments.ts) | One prompt at a time, confirm, expire, unmatched money, sweeping               |
| M-Pesa | [`services/mpesa.ts`](../apps/backend/src/services/mpesa.ts)       | STK push, STK Query, B2C and B2B                                               |
| Others | [`services/gateways.ts`](../apps/backend/src/services/gateways.ts) | `Gateway`: `start` a payment and `check` one. Airtel Money, MTN MoMo, Paystack |

A `Gateway` can't say "paid". It only reports what the provider answered: `confirmed` with amount and currency, `failed`, or `pending`.

| Provider        | Countries prepared              | Who names the payment | Check gives the amount                         |
| --------------- | ------------------------------- | --------------------- | ---------------------------------------------- |
| M-Pesa (Daraja) | Kenya                           | Safaricom             | STK Query says yes or no. KIOSK set the amount |
| Airtel Money    | Kenya, Uganda, Tanzania, Rwanda | KIOSK                 | No: KIOSK uses what it asked for               |
| MTN MoMo        | Uganda, Rwanda, Ghana           | KIOSK                 | Yes                                            |
| Paystack        | Kenya, Ghana, Nigeria           | KIOSK                 | Yes                                            |

Which are offered is a setting of each country, and a provider without keys isn't offered. In production nothing takes its place.

## The ten steps of an M-Pesa payment

1. The customer asks to pay. The app sends only the order's id.
2. The backend checks that the order is theirs, open and unpaid, and takes the amount from the order.
3. It sends the STK push with KIOSK's shortcode and passkey, which only the backend has.
4. It saves the payment as `pending` with Safaricom's `CheckoutRequestID`. An index refuses a second one for the same order.
5. The customer enters their M-Pesa PIN on the phone. KIOSK never sees it.
6. Safaricom calls the secret address. KIOSK answers 200 at once and believes nothing yet.
7. KIOSK asks STK Query. `ResultCode 0` is the only yes.
8. In one transaction: the payment is confirmed, the order is paid, the ledger is written.
9. The app, which has been asking, now shows "Paid", and the shop is told.
10. If any of this is lost, the sweeper asks again after 2 minutes, and the hourly check compares the books.

## When it goes wrong

| What happens                           | What KIOSK does                                                                                                                          | Test                |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| The same callback twice                | The second finds the payment confirmed and changes nothing. The ledger key would refuse it too                                           | `payments.test.ts`  |
| A forged callback                      | Without the secret: 404. With it: KIOSK asks Safaricom, who says no                                                                      | `payments.test.ts`  |
| Two taps                               | One prompt. The second gets `PROMPT_SENT`                                                                                                | `payments.test.ts`  |
| Wrong PIN, cancelled, no money         | `failed`, with words the customer understands. They can try again                                                                        | `payments.test.ts`  |
| Airtel, MTN or Paystack doesn't answer | The payment was saved first, so it is asked about until it is known                                                                      | `countries.test.ts` |
| Safaricom doesn't answer the push      | KIOSK has no name to ask about. A second prompt waits 2 minutes. If the first was paid, its callback shows up as **unmatched** for staff | `payments.test.ts`  |
| Paid after it expired                  | Accepted. The provider's word decides, not KIOSK's clock                                                                                 | `payments.test.ts`  |
| Both prompts were paid                 | The second becomes a refund for staff to approve                                                                                         | `payments.test.ts`  |
| Paid for an order that has closed      | The same                                                                                                                                 | `payments.test.ts`  |
| Wrong amount or currency               | Not accepted as payment. Reported for staff                                                                                              | `countries.test.ts` |
| The server stops half-way              | The transaction happened or it didn't. The sweeper finishes                                                                              | `payments.test.ts`  |

Payments are never sent again by themselves, by the app or the backend.

## Money going out

A person approves every payout and refund. B2C goes to riders and customers, B2B to a shop's Till or Paybill.

`waiting` → `sending` → `paid`, `failed` or `unknown`. Each try has its own request id. **`unknown` is never sent again by the system**: Safaricom may
have paid it, and there is no simple way to ask. After 15 minutes without an answer a payout becomes `unknown`, and a person reads the statement.
Outside Kenya, staff pay by bank and record it.

## Matching with the provider

| Check                                                  | How often                          | By                                                     |
| ------------------------------------------------------ | ---------------------------------- | ------------------------------------------------------ |
| Payments still open                                    | Each minute, after 2 minutes       | `sweepPayments`                                        |
| Ledger against every order, payment, refund and payout | Each hour, and `npm run reconcile` | `services/reconcile.ts`                                |
| Money that belongs to no order                         | Critical alert after an hour       | `services/monitor.ts`                                  |
| KIOSK's books against Safaricom's statement            | Each day                           | **A person**: [GO_LIVE_FINANCE.md](GO_LIVE_FINANCE.md) |

The last row should become an import of the statement (P1 in the [roadmap](SYSTEM_DESIGN_DOCUMENT.md#what-to-do-in-what-order)). Its file format
must be seen first: guessing it would be a made-up integration.

## Keys

Provider keys are only in the backend's settings, one set for each environment. A phone app never holds one:
`scripts/check-apk.sh` looks inside the finished app. Live M-Pesa keys are refused unless `KIOSK_ENV` is `production`, and production
refuses to start without them. The secret part of callback addresses is hidden in the log.
