# Store review

The three apps are reviewed separately, and each reviewer must be able to finish without an SMS or real money. One login works
in all three.

## Set up the review login

1. Choose a phone number that **no customer uses**, a random 6-digit code and an end date about a month away. The code
   can't be 246810.

```
REVIEW_LOGINS=[{"phone":"07XXXXXXXX","code":"XXXXXX","expiresAt":"2027-01-31T00:00:00Z"}]
```

2. Restart the API and prepare the test shop:

```bash
cd apps/backend && node --env-file=.env dist/setup.js
```

This gives the login all three roles and its own shop, **KIOSK Review Shop**. Customers never see that shop, reviewers
see no real one, payments are always simulated, no SMS is sent, and nothing counts in the finance figures.

3. After approval, set `REVIEW_LOGINS=[]` and restart. Keep the number: the next update needs it again.

## Notes to paste for the reviewer

> KIOSK is a local shopping and delivery service for Mombasa, Kenya. There are three apps: KIOSK for customers, KIOSK
> Business for shops and KIOSK Rider for riders. The same login opens all three.
>
> **Sign in:** tap "Skip" on the first pages, tap "I already have an account" (or "Register or sign in" in the other two), enter the phone number and code given in the sign-in fields. No SMS is
> needed.
>
> **KIOSK:** open KIOSK Review Shop, add an item, go to checkout, choose M-Pesa and place the order. This login never
> uses real money: tap "Paid" in the test panel.
>
> **KIOSK Business:** accept the order, then mark it as preparing and ready, delivered by a
> KIOSK rider.
>
> **KIOSK Rider:** go online and accept the job. Location is optional. Confirm the pickup, then enter
> the 4-digit PIN shown on the order in KIOSK.
>
> **Location** is used only while the app is open, when setting an address or a shop's place, or while online as a rider.
> **Payments** are for physical goods and their delivery, so in-app purchase does not apply (guideline 3.1.3(e)).
> **Delete account:** Account → Delete account, or /delete-account on our website. Please leave this
> until last: it closes the account in all three apps.

Paste only the paragraphs for the app being sent, and keep the first two in each. The business and rider apps need an order
to show anything: place one in KIOSK with the review login just before you submit, or tell the reviewer how.

If a reviewer deletes the account, change the number in `REVIEW_LOGINS` and run the setup again.

## Likely questions

| Question                          | Answer                                                                                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Why three apps?                   | They are for different people with different work, permissions and pages. None is a copy of another (guideline 4.3)                                                             |
| Why a phone number, not an email? | Riders and shops call the customer about the delivery. People can browse without an account                                                                                     |
| Sign in with Apple?               | Not needed: there is no other third-party sign-in                                                                                                                               |
| Alcohol, medicine                 | 18+ items ask for confirmation. Prescription items can't be ordered. Set the age rating to match                                                                                |
| Background location               | Not used, and blocked in the Android build                                                                                                                                      |
| Content from users                | Product text, photos and reviews. Products can be reported in the app, and staff can hide them                                                                                  |
| Business plans and adverts        | Switched off. Before turning them on, check guideline 3.1.1: paid digital services sold inside an iOS app may need in-app purchase. They are paid from the shop's KIOSK balance |
