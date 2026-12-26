# Launch readiness

**KIOSK is not production-ready.** The code is built and passes its automated tests, with payments simulated. 9 of the 15
launch gates still need real accounts, phones, money or a server. Checked on 25 December 2026,
for Kenya only: no other country is open or ready ([EXPANSION.md](EXPANSION.md)).
The newest audit is [PLATFORM_AUDIT.md](PLATFORM_AUDIT.md). Every earlier finding is in [KIOSK_FULL_APPLICATION_INSPECTION.md](KIOSK_FULL_APPLICATION_INSPECTION.md).
The apps have their own reports: [MOBILE_SECURITY.md](MOBILE_SECURITY.md) and [MOBILE_PERFORMANCE.md](MOBILE_PERFORMANCE.md).

- **PASS**: done, and the evidence is in the table.
- **FAIL**: tried, and it doesn't work.
- **BLOCKED**: can't be tried without something from outside. It is not a pass.
- **N/A**: KIOSK doesn't need it.

## The 15 launch gates

Launch only when all 15 say PASS.

| #   | Gate                                   | State       | Evidence, or what is missing                                                                                                              |
| --- | -------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | No unresolved critical vulnerabilities | PASS        | Every route tested without a session and with the wrong role; no known hole in server packages. No outside penetration test has been done |
| 2   | Authentication works                   | **BLOCKED** | Passes in tests and a browser. No code has ever been sent by a real SMS                                                                   |
| 3   | Customer checkout works                | PASS        | Tests, and a whole order in a browser from basket to delivery, with a simulated payment                                                   |
| 4   | M-Pesa payments verified               | **BLOCKED** | Tested only against a stand-in for Safaricom. Neither sandbox nor live has been reached                                                   |
| 5   | Ledger balances                        | PASS        | Tests, and the ledger check after a rush of simulated orders and after a restore. Repeat against the first real statement                 |
| 6   | Merchant settlement calculations       | PASS        | Tests of commission, discounts, refunds and payouts                                                                                       |
| 7   | Rider payment calculations             | PASS        | Tests of every band, extra drops and cash held. The distances themselves are straight lines: section 4                                    |
| 8   | Refunds work                           | **BLOCKED** | Rules and ledger pass in tests. No money has been sent back                                                                               |
| 9   | Admin permissions secure               | PASS        | All nine roles against every section, in tests and in a browser. Refusals are recorded                                                    |
| 10  | Backups and recovery verified          | **BLOCKED** | Backup, upload, restore and ledger check worked on a test server. No production backup exists to restore                                  |
| 11  | Physical Android testing               | **BLOCKED** | Not done: section 1                                                                                                                       |
| 12  | Physical iOS testing                   | **BLOCKED** | Not done: section 1                                                                                                                       |
| 13  | Production monitoring operational      | **BLOCKED** | Built and tested. Nobody receives an alert until there is a server and `ALERT_` settings                                                  |
| 14  | Privacy and legal documents            | **BLOCKED** | Privacy policy, terms and account deletion exist as drafts. A lawyer hasn't read them                                                     |
| 15  | Production deployment verified         | **BLOCKED** | The images, HTTPS proxy, update and automatic rollback worked on a test server. There is no production server                             |

## Everything else

| Area           | Item                                                                        | State   | Note                                                                                                                                        |
| -------------- | --------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Security       | Prices, roles, payment status and pay decided by the server only            | PASS    | Tests                                                                                                                                       |
| Security       | Injection, other people's records, forged sessions, wrong file types        | PASS    | Tests                                                                                                                                       |
| Security       | CSRF and XSS                                                                | PASS    | Strict cookies, a content policy with nonces, no raw HTML                                                                                   |
| Security       | Secrets in Git                                                              | PASS    | Every commit searched. CI repeats it                                                                                                        |
| Security       | Known holes in the app's build tools                                        | FAIL    | 2 high reports under Expo's tools. Not in the app or servers. Update when fixed                                                             |
| Sign-in        | Expiry, resend, wrong tries, shared addresses, per-number limits            | PASS    | Tests                                                                                                                                       |
| Sign-in        | Token refresh                                                               | PASS    | 30-minute keys, swapped, with replay ending the session                                                                                     |
| Money          | Loss-making deliveries shown, limited to KSh 30,000 a month and 20 an order | PASS    | Tests                                                                                                                                       |
| Money          | M-Pesa and running costs                                                    | BLOCKED | Still 0, so margins look better than they are                                                                                               |
| M-Pesa         | Repeated, late, missing, failed and expired answers                         | PASS    | Tests against a stand-in                                                                                                                    |
| Files          | Signed uploads and private reads                                            | PASS    | Against a test S3 server, not yet your bucket                                                                                               |
| Database       | PostgreSQL, with migrations                                                 | PASS    | Moved from MongoDB on 24 December 2026. Tests, a made-up rush, backup and restore, all on a test computer. **No hosted database was tried** |
| Infrastructure | Redis                                                                       | N/A     | One API process, with limits kept in PostgreSQL                                                                                             |
| Infrastructure | Database down, API killed, bad version deployed                             | PASS    | Tried on a test server: clear errors, and it recovers by itself                                                                             |
| Countries      | Money, records and staff of one country kept from another                   | PASS    | Tests                                                                                                                                       |
| Payments       | Airtel Money and cards in Kenya                                             | BLOCKED | Built from the providers' documents, tried only against stand-ins. Off until keys exist                                                     |
| Language       | Kiswahili                                                                   | BLOCKED | Drafted. No native speaker has read it: [LANGUAGES.md](LANGUAGES.md)                                                                        |
| Pictures       | Photographs of real shops, food and riders                                  | BLOCKED | Example photos stand in, marked as such, until they are taken                                                                               |
| App            | Android release build                                                       | PASS    | Compiles on GitHub and runs on an emulator. Signed with a test key, so not for the store                                                    |
| App            | iOS release build                                                           | PASS    | All three apps compile on GitHub and open on a simulator. Unsigned, so not for the store. **No iPhone was used**                            |
| App            | Signed builds for the stores                                                | BLOCKED | Expo, Apple and Google accounts                                                                                                             |
| App            | Recovery when a screen breaks                                               | PASS    | In a browser                                                                                                                                |
| Stores         | Text, icons, permission texts, privacy answers, reviewer notes              | PASS    | [STORE.md](STORE.md), [APP_REVIEW.md](APP_REVIEW.md)                                                                                        |
| Stores         | Screenshots, signing, submission, approval                                  | BLOCKED | Accounts and phones                                                                                                                         |

For each manual test below, write the date, who did it, and the evidence: a screenshot, an M-Pesa receipt or an order
number.

## Blockers

These stop the tests below from starting.

| Blocker                                                                                                           | Who                |
| ----------------------------------------------------------------------------------------------------------------- | ------------------ |
| Safaricom live access: STK push, STK Query, B2C and B2B, an operator and a float                                  | Owner              |
| Apple Developer, Google Play and Expo accounts, to put a build on a phone                                         | Owner              |
| Hosting, a domain, a managed PostgreSQL, S3 storage and an Africa's Talking sender name                           | Owner, engineering |
| A Firebase project for Android notifications ([ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md))                       | Owner              |
| A Google Maps key for the console's live map. Without one the map is a sketch                                     | Owner              |
| A Google Maps key for Android. Without one the app draws a simple map                                             | Owner              |
| Your real support number. `0800 720 000` is a placeholder: set `SUPPORT_PHONE`                                    | Owner              |
| Your M-Pesa tariff and running costs. They are 0, so every margin looks better than it is                         | Owner, accountant  |
| A lawyer's review of the privacy policy and terms, and an accountant's answer on tax and holding customers' money | Owner              |

## 1. Phones

Use a staging build ([RELEASE.md](RELEASE.md)), not a browser or simulator. Include a cheap Android phone and a slow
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

## 2. Three apps on one phone

On both phones, with one account that has all three roles:

- [ ] Install all three. Each has its own icon and name, and opens its own pages.
- [ ] Sign in to each. Signing out of one leaves the other two signed in; deleting the account closes all three.
- [ ] A notification opens the app it is for.
- [ ] A role that is pending, rejected or suspended shows why, and opens nothing else.
- [ ] A Kiswahili speaker from the coast uses each app in Kiswahili for a day and writes down every wrong or odd word.
- [ ] Data saver on, with a cheap phone and a weak 3G signal: one whole order.

## 3. Real money

The steps are in [GO_LIVE_FINANCE.md](GO_LIVE_FINANCE.md), sections 3 and 4.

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
- [ ] Enter the real costs in Settings, look at the margins again, and check that KSh 30,000 a month and 20 an order
      still cover short deliveries.

## 5. Not checked, and not a blocker by itself

- Two of Expo's 20 project checks need internet access the build machine didn't have. Run `npx expo-doctor` in
  each phone app's folder before the store build.
- Store screenshots must come from the real phones ([STORE.md](STORE.md)).
- The API runs as one process, because live tracking keeps its connections in memory
  ([DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)).
- Advertising and paid plans stay off. The plans' benefits aren't built.

## Sign-off

| Part          | Passed on | By  | Evidence |
| ------------- | --------- | --- | -------- |
| Android       |           |     |          |
| iPhone        |           |     |          |
| Three apps    |           |     |          |
| Payments      |           |     |          |
| Settlements   |           |     |          |
| Rider payouts |           |     |          |
| Refunds       |           |     |          |
| Economics     |           |     |          |
