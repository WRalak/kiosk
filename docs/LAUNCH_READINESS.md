# Launch readiness

**KIOSK is not production-ready.** The app, console, API and documents are built and pass their automated tests, with
payments simulated. Nothing below has been done. It needs real phones, real money and real roads, so it can't be done
by the test suite.

Launch only when every box in this file is ticked. For each, write the date, who did it, and the evidence: a
screenshot, an M-Pesa receipt or an order number.

## Blockers

These stop the tests below from starting.

| Blocker                                                                                                           | Who                |
| ----------------------------------------------------------------------------------------------------------------- | ------------------ |
| **Deliveries under 4 km are refused** until you set a subsidy budget or change the fees or rider pay              | Owner              |
| Safaricom live access: STK push, STK Query, B2C and B2B, an operator and a float                                  | Owner              |
| Apple Developer, Google Play and Expo accounts, to put a build on a phone                                         | Owner              |
| Hosting, a domain, MongoDB as a replica set, S3 storage and an Africa's Talking sender name                       | Owner, engineering |
| A Google Maps key for Android. Without one the app draws a simple map                                             | Owner              |
| Your real support number. `0800 720 000` in `packages/shared/src/constants.ts` is a placeholder                   | Owner              |
| Your M-Pesa tariff and running costs. They are 0, so every margin looks better than it is                         | Owner, accountant  |
| A lawyer's review of the privacy policy and terms, and an accountant's answer on tax and holding customers' money | Owner              |

## 1. Phones

Use a preview build ([RELEASE.md](RELEASE.md)), not a browser or simulator. Include a cheap Android phone and a slow
connection.

| Test                                                                                          | Android | iPhone |
| --------------------------------------------------------------------------------------------- | ------- | ------ |
| Install, sign in with a code from a real SMS, close and reopen: still signed in               | [ ]     | [ ]    |
| Order as a customer: browse, search, address by GPS and on the map, basket, checkout, track   | [ ]     | [ ]    |
| Run a shop: apply with document photos, get approved, add a product, take and finish an order | [ ]     | [ ]    |
| Ride: apply, get approved, go online, accept, navigate, enter the PIN, use photo proof        | [ ]     | [ ]    |
| Refuse location, camera and notifications: the app explains and still works                   | [ ]     | [ ]    |
| Notifications arrive with the app open, in the background and closed, and open the right page | [ ]     | [ ]    |
| Lose signal at checkout, while paying and at the door, then come back                         | [ ]     | [ ]    |
| Largest text size, and TalkBack or VoiceOver through one order                                | [ ]     | [ ]    |
| Two hours online as a rider: battery, heat and live position                                  | [ ]     | [ ]    |

## 2. Switching roles

On both phones, with one account that has all three roles:

- [ ] Customer → shop → rider and back. Each opens its own screens with nothing left over from the last one.
- [ ] Switch with an order open in another role. Its notification opens the right role.
- [ ] A role that is pending, rejected or suspended can't be opened.
- [ ] Sign out and in again: the last role opens.

## 3. Real money

The steps are in [GO_LIVE_FINANCE.md](GO_LIVE_FINANCE.md), section 3.

- [ ] **STK push** from Safaricom's live system, for an order paid in full.
- [ ] **Callbacks** arrive and are confirmed by STK Query. Paid within 2 minutes with callbacks blocked.
- [ ] **Failed payments**: cancelled, wrong PIN, no money and timed out. None is ever marked paid.
- [ ] **Refunds**: a cancelled order and a complaint, each arriving once.
- [ ] **Shop settlements** to a Till and to a Paybill, matching the statement.
- [ ] **Rider payouts**, less the cash they hold.
- [ ] A payout that fails, and one Safaricom doesn't answer: never sent twice.
- [ ] The ledger balances and agrees with Safaricom's statement line by line.

## 4. What deliveries really cost

KIOSK measures distance **in a straight line**. Mombasa has an island, creeks, a bridge and the Likoni ferry, so roads
can be much longer. A 2 km line that is a 6 km ride pays the rider 75. This is the figure most likely to be wrong.

- [ ] Ride at least 30 trips across every pair of estates you'll serve, at quiet and busy times. For each, write down:
      order number, KIOSK's distance, road distance, minutes, fuel, waiting, and any ferry or parking charge.
- [ ] Compare each with **Delivery, as expected when placed** on the order's page, or export Reports → Orders, which has expected
      rider pay, costs and margin.
- [ ] Work out what riders earn an hour after fuel, and ask them whether they'd keep riding for it.
- [ ] If roads are much longer than the lines, decide before launch: change the bands, add amounts for estates across
      water in Settings, or have road distances built (it needs a paid maps service).
- [ ] Enter the real costs in Settings, look at the margins again, and set the subsidy budget from them.

## 5. Not checked, and not a blocker by itself

- Two of Expo's 20 project checks need internet access the build machine didn't have. Run `npx expo-doctor` in
  `apps/mobile` before the store build.
- Store screenshots must come from the real phones ([STORE.md](STORE.md)).
- The API runs as one process, because live tracking keeps its connections in memory
  ([DEPLOYMENT.md](DEPLOYMENT.md)).
- Advertising and paid plans stay off. The plans' benefits aren't built.

## Sign-off

| Part           | Passed on | By  | Evidence |
| -------------- | --------- | --- | -------- |
| Android        |           |     |          |
| iPhone         |           |     |          |
| Role switching |           |     |          |
| Payments       |           |     |          |
| Settlements    |           |     |          |
| Rider payouts  |           |     |          |
| Refunds        |           |     |          |
| Economics      |           |     |          |
