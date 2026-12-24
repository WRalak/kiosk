# Financial go-live checklist

This is the money part of [LAUNCH_READINESS.md](LAUNCH_READINESS.md). Do these in order. Nothing here has been done yet: the code has never talked to Safaricom's live system, because that
needs your credentials.

## 1. Decide

- [x] Deliveries under 4 km lose 10 to 15. The owner chose a subsidy of KSh 30,000 a month to cover them.
- [ ] Confirm the subsidy limit of 20 an order once real costs are in. A bigger loss than that is refused.
- [ ] Confirm the provisional rider pay: 75 to start, 20 a km past 8 km, and 40 + 10 a km + 2 an item for extra drops.
- [ ] Enter what a delivery costs you to run, in Settings → Payment and delivery costs.
- [ ] Commission by category, the service fee, and any special rate you have promised a business.
- [ ] Whether cash on delivery is on, its largest order, and how much cash a rider may hold (5,000).
- [ ] Referral reward (50 each), loyalty value, and the budgets of KIOSK's own codes.
- [ ] Whether a second person must approve payouts. **Recommended as soon as two people work in finance.**
- [ ] How many days customers have to ask for a refund (7), and whether the service fee is ever refunded (no).
- [ ] With an accountant: VAT or other tax on commission and fees, eTIMS invoices to businesses, withholding tax, and
      whether holding customers' money before settlement needs a licence or a trust account. **KIOSK does not calculate
      tax or issue tax invoices.** It exports the figures.

## 2. Safaricom

- [ ] A Paybill with M-Pesa Express (STK push) and STK Query approved for production.
- [ ] B2C approved, for riders and refunds. B2B approved, for paying Tills and Paybills.
- [ ] An API operator (initiator) allowed to send B2C and B2B, and its encrypted password.
- [ ] A float in the account that pays out. If it is a different shortcode from the Paybill, record each transfer in the
      console under Finance.
- [ ] Your real tariff in Settings → Payment and delivery costs. Until then every M-Pesa charge shows as 0 and profit is
      too high.
- [ ] The three callback addresses reachable from the internet over https:
      `/v1/payments/mpesa/callback`, `/result` and `/timeout`, each followed by the secret.

## 3. Try the connection

First with Safaricom's **sandbox**, on staging. Take the sandbox key, secret, passkey, shortcode, initiator and
credential from the Daraja portal, put them in `api.env` with `DARAJA_ENV=sandbox`, and restart. Then on the server:

```bash
cd /srv/kiosk && docker compose --env-file deploy.env exec api node dist/check-mpesa.js login
```

```bash
cd /srv/kiosk && docker compose --env-file deploy.env exec api node dist/check-mpesa.js prompt --phone 07XXXXXXXX --amount 1
```

- [ ] Sandbox: signs in, sends a prompt, and STK Query gives an answer.
- [ ] Sandbox: an order placed in a preview build is paid, cancelled and left to expire. Each ends in the right state.
- [ ] Production settings: the same two commands. The second takes KSh 1 of **real money** and asks you to type YES.
      It appears under M-Pesa → Unmatched: send it back from there.

## 4. Test with real money, in small amounts

Use staff phones and one real shop. Write down each M-Pesa receipt.

| Test                                                      | Must happen                                                                    |
| --------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [ ] Pay KSh 10 for an order                               | "Paid" within seconds; receipt on the M-Pesa page matches the SMS              |
| [ ] Cancel the prompt, enter a wrong PIN, let one run out | Order is never marked paid; you can try again                                  |
| [ ] Pay, then close the app at once                       | Order is paid when you open it again                                           |
| [ ] Pay with the callback address blocked                 | Paid within about 2 minutes, from STK Query                                    |
| [ ] Refund a paid order                                   | Money arrives; refund and ledger show it once. Smallest is KSh 10              |
| [ ] Pay one business by Till and one by Paybill           | Money arrives; the payout shows its receipt                                    |
| [ ] Pay one rider                                         | Money arrives, less any cash they hold                                         |
| [ ] Pay a wrong Till on purpose                           | Payout shows failed and the balance is intact                                  |
| [ ] Rider sends cash in by M-Pesa                         | Cash held goes down                                                            |
| [ ] Pay the Paybill directly, without the app             | Appears on your Safaricom statement only. KIOSK can't see these: match by hand |

- [ ] The ledger's trial balance is zero.
- [ ] The `mpesa` account equals the Safaricom balance, after recording the opening float and any charges.
- [ ] Export the M-Pesa statement report and compare it line by line with Safaricom's.

## 5. People and access

- [ ] Each person has their own login with the narrowest role. Nobody shares the super admin.
- [ ] The authenticator keys and `SESSION_PEPPER` are backed up somewhere safe.
- [ ] Test records are gone: production starts from an empty database.

## 6. Leave off at launch

- [ ] **Advertising.** Tracking, approval and billing work. Turn it on when businesses ask for it.
- [ ] **Subscriptions.** Billing works, but the benefits listed for Growth and Business Pro (advanced analytics,
      promotional tools, multiple branches) **are not built**. Don't charge for them until they are.
- [ ] Surge pricing, until customers have been told about it.

## Every day

- [ ] Payouts marked **unknown**: check the statement and record what happened. Never pay again before checking.
- [ ] Unmatched M-Pesa money: match it or send it back.
- [ ] Refund requests and held referrals.
- [ ] Riders holding cash for more than a day.

## Every month

- [ ] Compare the M-Pesa report with Safaricom's statement, and record rent, salaries and other expenses.
- [ ] Export the ledger, commission and settlement reports for the accountant.
