# Countries, and opening the next one

KIOSK starts in Mombasa. The rest of Kenya comes next, then East, West and Southern Africa. Only Kenya can be used today. The
others below are prepared, not ready: their settings exist, and the API refuses them.

## What is prepared

| Country  | Money | Collects through                                         | Not built                             |
| -------- | ----- | -------------------------------------------------------- | ------------------------------------- |
| Kenya    | KSh   | M-Pesa (Safaricom), Airtel Money, cards (Paystack), cash | –                                     |
| Uganda   | USh   | MTN MoMo, Airtel Money, cash                             | Cards: no provider chosen             |
| Tanzania | TSh   | Airtel Money, cash                                       | M-Pesa (Vodacom), Tigo Pesa and cards |
| Rwanda   | FRw   | MTN MoMo, Airtel Money, cash                             | Cards                                 |
| Ghana    | GH₵   | MTN MoMo, Telecel Cash and cards (Paystack), cash        | –                                     |
| Nigeria  | ₦     | Bank transfer, cards and USSD (Paystack), cash           | –                                     |

**No provider here has moved real money through KIOSK**, and only stand-ins have been used in tests. Each was written from the
provider's public documents, so expect corrections when the first sandbox key arrives.

## Another city in Kenya

No code is needed. In the console, **Delivery zones → Add a neighbourhood**: its name, city, county and the middle of it on a
map. It can be chosen at once. Recruit riders there before shops, and shops before customers.

## Another country

1. **Settle it on paper**: a company, a tax number, data protection registration, and a lawyer's answer on holding customers'
   money. The console lists the main laws for each country. The list is a start, not legal advice.
2. **Get keys** for at least one provider, and put them in the API's settings
   ([ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md)). Try each on staging: a payment, a refused one, a wrong amount, a lost
   answer.
3. In the console, choose the country at the bottom of the menu. Under **Settings**, set its prices, rider pay, limits,
   costs, ways to pay and languages. Nothing is copied from Kenya, and it can't open until all are set.
4. Add its neighbourhoods. Under **Settings → Staff → Countries**, give its staff that country and no other.
5. Try whole orders on staging with real phones, then a small real payment, refund and payout.
6. **Settings → Countries**: sign the five checks. Write what you saw and where the proof is. Your name stays on it.
7. Press **Open**. The API refuses while anything is missing, and says what.

Closing works the same way, and needs no release. Finish open orders first.

## A country that isn't in the list

Add it to `packages/shared-types/src/countries.ts`: currency, hours ahead of UTC, phone numbers, ways to pay, emergency numbers
and laws. The types then point at everything else that needs an answer. The apps need a new release; people with older
versions see it once they update.

## A new payment provider

1. Write a class with `start` and `check` in `apps/backend/src/services/gateways.ts`. `check` must ask the provider and return
   the amount and currency it holds.
2. Add its settings to `env.ts`, the `.env` examples and ENVIRONMENT_SETUP, and build it in `createGateways`.
3. Name it beside the method in `countries.ts`. Until then the method can't be switched on.
4. Copy the tests in `countries.test.ts`: right amount, wrong amount, wrong currency, repeated message, no answer.

Don't add one that only pretends. A method without a provider is better left off.

## Known limits

- Refunds and payouts outside Kenya are paid by staff by bank and recorded in the console. A payout provider is worth adding
  before a country grows.
- KIOSK measures distance in a straight line everywhere.
- The apps are published for Kenya. In the stores, add each country to all three apps when it opens.
- One API process serves every country ([DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)).
