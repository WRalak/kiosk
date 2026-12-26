# KIOSK full application inspection

Done on 25 December 2026, on the code of that day, for Kenya. It covers the three phone apps, the admin web, the backend
and the database.

**Verdict: NOT READY.** The code passes its automated tests. Payments, SMS, phones and hosting have never been tried for
real, so KIOSK must not take real orders yet. [LAUNCH_READINESS.md](LAUNCH_READINESS.md) has the gates.

## How it was looked at

| What                 | How                                                                                                                                                     | Not covered                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Backend and database | Every automated test, with a real PostgreSQL. The code for hours, orders, payments, files, permissions and fraud was read                               | A hosted database                     |
| Three phone apps     | Every screen opened in a browser at 360 and 320 wide, with an order in each state: errors, empty pages, cut-off text, missing pictures, unnamed buttons | A real phone. A browser isn’t a phone |
| Admin web            | Every kind of page and every link in it followed, signed in as each of the nine roles                                                                   |                                       |
| Closing a shop       | Played in a browser with both apps open: the shop closes while a customer is at checkout                                                                |                                       |
| Money                | Simulated payments, and a stand-in for Safaricom                                                                                                        | Any real payment, SMS or notification |

What each status means: **PASS** works and was tested. **PARTIAL** works with a limit that is described. **MISSING** isn’t
built. **FAIL** was tried and is wrong. **BLOCKED** needs something from outside. **NOT APPLICABLE** isn’t needed.

## The findings in short

40 findings: 16 fixed now, 7 partial, 3 missing, 1 failing, 13 blocked by something outside the code.

| ID              | Finding                                                         | Severity | Status      |
| --------------- | --------------------------------------------------------------- | -------- | ----------- |
| [KI-01](#ki-01) | A customer could pay after the shop had closed                  | Critical | PASS, fixed |
| [KI-02](#ki-02) | A shop could close while an order was being written             | High     | PASS, fixed |
| [KI-03](#ki-03) | The page of a business or rider crashed for staff who see money | High     | PASS, fixed |
| [KI-04](#ki-04) | Rider staff could read what customers wrote to support          | Medium   | PASS, fixed |
| [KI-05](#ki-05) | No outside penetration test                                     | High     | BLOCKED     |
| [KI-06](#ki-06) | Uploads aren’t scanned for viruses                              | Low      | MISSING     |
| [KI-07](#ki-07) | Known holes in the tools that build the apps                    | Low      | FAIL        |
| [KI-08](#ki-08) | Phone numbers inside kept provider messages                     | Low      | PARTIAL     |
| [KI-09](#ki-09) | Shops, riders and customers working together weren’t noticed    | Medium   | PASS, fixed |
| [KI-10](#ki-10) | There is no risk score                                          | Low      | PARTIAL     |
| [KI-11](#ki-11) | A phone that fakes its GPS isn’t noticed                        | Medium   | MISSING     |
| [KI-12](#ki-12) | Collecting money with a stolen SIM                              | Medium   | PARTIAL     |
| [KI-13](#ki-13) | No real payment has ever been made                              | Critical | BLOCKED     |
| [KI-14](#ki-14) | M-Pesa and running costs are still 0                            | Medium   | BLOCKED     |
| [KI-15](#ki-15) | One super admin can’t finish large refunds and payouts alone    | Medium   | BLOCKED     |
| [KI-16](#ki-16) | Links that some roles couldn’t open                             | Low      | PASS, fixed |
| [KI-17](#ki-17) | The basket showed a drawing in place of the shop                | Low      | PASS, fixed |
| [KI-18](#ki-18) | Small areas to tap, and a cut-off hint                          | Low      | PASS, fixed |
| [KI-19](#ki-19) | Example photos stand in for real ones                           | Medium   | PARTIAL     |
| [KI-20](#ki-20) | Kiswahili hasn’t been read by a native speaker                  | Medium   | BLOCKED     |
| [KI-21](#ki-21) | One pair of hours for all seven days                            | Critical | PASS, fixed |
| [KI-22](#ki-22) | Orders for later were on for every shop                         | High     | PASS, fixed |
| [KI-23](#ki-23) | Hours followed the country’s clock, not the shop’s              | Medium   | PASS, fixed |
| [KI-24](#ki-24) | “Nobody home” for a shop’s own delivery staff                   | Medium   | MISSING     |
| [KI-25](#ki-25) | Reaching a shop still takes a person                            | Low      | PARTIAL     |
| [KI-26](#ki-26) | Some lists come whole                                           | Low      | PARTIAL     |
| [KI-27](#ki-27) | No load test on real hardware                                   | Medium   | BLOCKED     |
| [KI-28](#ki-28) | One API process                                                 | Low      | PARTIAL     |
| [KI-29](#ki-29) | Missing indexes                                                 | Low      | PASS, fixed |
| [KI-30](#ki-30) | No hosted database has been used                                | High     | BLOCKED     |
| [KI-31](#ki-31) | Saving a business profile with nothing in it answered 500       | Low      | PASS, fixed |
| [KI-32](#ki-32) | Older apps know one pair of opening times                       | Medium   | PASS, fixed |
| [KI-33](#ki-33) | Not one physical phone has passed                               | Critical | BLOCKED     |
| [KI-34](#ki-34) | No real SMS has been sent                                       | Critical | BLOCKED     |
| [KI-35](#ki-35) | No production server, domain or storage                         | Critical | BLOCKED     |
| [KI-36](#ki-36) | Legal texts are drafts                                          | High     | BLOCKED     |
| [KI-37](#ki-37) | No store accounts or signed builds                              | High     | BLOCKED     |
| [KI-38](#ki-38) | Nobody receives alerts yet                                      | High     | BLOCKED     |
| [KI-39](#ki-39) | A closed shop could still be ordered from, for later            | Critical | PASS, fixed |
| [KI-40](#ki-40) | Buttons in the console that did nothing                         | High     | PASS, fixed |

## 1. Critical issues

### KI-01

**A customer could pay after the shop had closed**

- **Where:** Backend, payments: `apps/backend/src/services/payments.ts`
- **What:** The shop was checked when an order was placed, but not when an M-Pesa prompt was sent or an unpaid order was switched to cash. An order placed at 21:58 could be paid at 22:20.
- **Severity:** Critical
- **Effect on the business:** Money taken for food nobody would cook, then refunds and complaints
- **Effect on security:** A direct API request could do the same
- **Recommended fix:** Ask again, on the server’s clock, just before any prompt or switch to cash. Done in `checkStillOpen`
- **Tests:** `hours.test.ts`: “asks for no money once the shop is closed”
- **Status:** PASS, fixed

### KI-02

**A shop could close while an order was being written**

- **Where:** Backend, orders: `apps/backend/src/services/orders.ts`
- **What:** The hours were read before the order’s transaction. A shop that closed or was suspended in between still got the order.
- **Severity:** High
- **Effect on the business:** Orders the shop never agreed to take
- **Effect on security:** Two requests sent together could get past the closing time
- **Recommended fix:** Hold the shop’s row and look again inside the transaction. Done
- **Tests:** `hours.test.ts`: “looks again while the order is written…”, “is refused when the basket was priced before and sent after”
- **Status:** PASS, fixed

### KI-03

**The page of a business or rider crashed for staff who see money**

- **Where:** Admin web, backend: `apps/backend/src/modules/console-care.ts`
- **What:** The payouts were looked up by a column that doesn’t exist, so the API answered 500. Only roles that see money were affected, and the older test used another role.
- **Severity:** High
- **Effect on the business:** Super admins and finance couldn’t open a business that had a problem
- **Effect on security:** None
- **Recommended fix:** Look payouts up by who is paid, and let the compiler check it. Done
- **Tests:** `control.test.ts`: “shows a business and a rider in full…”, now also as super admin
- **Status:** PASS, fixed

## 2. Security vulnerabilities

### KI-04

**Rider staff could read what customers wrote to support**

- **Where:** Admin web, backend: `apps/backend/src/modules/console-ops.ts`, `apps/backend/src/modules/console-insights.ts`
- **What:** Rider Operations may see riders’ tickets only. The order page and the activity feed left that rule out.
- **Severity:** Medium
- **Effect on the business:** Complaints about a rider were visible to the rider’s own managers
- **Effect on security:** Personal messages shown to a role without a need for them
- **Recommended fix:** Use one rule, `ticketsOf`, wherever tickets are read. Done
- **Tests:** `console.test.ts`: “keeps what a customer wrote from staff who only look after riders”
- **Status:** PASS, fixed

### KI-05

**No outside penetration test**

- **Where:** All: `documentation/SECURITY_ARCHITECTURE.md`
- **What:** The checks here were made by the people who built it. Nobody independent has attacked it.
- **Severity:** High
- **Effect on the business:** Unknown holes are found by customers or thieves
- **Effect on security:** Unknown
- **Recommended fix:** Hire a tester for the staging server before real money
- **Tests:** None possible here
- **Status:** BLOCKED

### KI-06

**Uploads aren’t scanned for viruses**

- **Where:** Backend, files: `apps/backend/src/services/storage.ts`
- **What:** Type, size, owner and first bytes are checked, documents are private, and nothing is run. A harmful PDF would still be stored.
- **Severity:** Low
- **Effect on the business:** Verification staff open files from strangers
- **Effect on security:** A staff computer could be attacked through a PDF reader
- **Recommended fix:** Scan the bucket with the storage provider’s own service once hosting is chosen
- **Tests:** `delivery.test.ts`: “accept only the promised file, and only from its owner”
- **Status:** MISSING

### KI-07

**Known holes in the tools that build the apps**

- **Where:** Customer, business, rider: `package-lock.json`
- **What:** `npm audit` lists 8 reports (2 high, 6 moderate) under Expo and `react-native-svg`. None is in the API or the console. The code concerned reads build files or SVG text, and the apps load no SVG from outside.
- **Severity:** Low
- **Effect on the business:** None known
- **Effect on security:** Small
- **Recommended fix:** Update when Expo does. Forcing it would install Expo 52
- **Tests:** CI runs `npm audit` for the servers
- **Status:** FAIL

### KI-08

**Phone numbers inside kept provider messages**

- **Where:** Backend, payments: `apps/backend/src/models/payments.ts`
- **What:** M-Pesa’s whole answer is kept in `raw_callback`, with the payer’s number. It is never shown or logged.
- **Severity:** Low
- **Effect on the business:** None
- **Effect on security:** More personal data kept than needed
- **Recommended fix:** Keep only the fields that are used, after the first real statement has been matched
- **Tests:** None
- **Status:** PARTIAL

## 3. Fraud risks

### KI-09

**Shops, riders and customers working together weren’t noticed**

- **Where:** Backend, investigations: `apps/backend/src/services/insights.ts`
- **What:** Shared Tills, phones and number plates were listed. Nothing looked at who delivers to whom, or at staff who order from their own shop.
- **Severity:** Medium
- **Effect on the business:** Invented orders to earn delivery pay, codes and points
- **Effect on security:** None
- **Recommended fix:** Two new signs in Investigations. Each needs several orders in 30 days, says what an innocent reason would be, and stops nobody. Done
- **Tests:** `watch.test.ts`: “people who may be working together”
- **Status:** PASS, fixed

### KI-10

**There is no risk score**

- **Where:** Admin, investigations: `apps/backend/src/services/insights.ts`
- **What:** KIOSK shows separate signs with counts, and a person opens a case. It doesn’t add them up to one number, and nothing bans anybody by itself.
- **Severity:** Low
- **Effect on the business:** Staff must read several lines, not one figure
- **Effect on security:** None
- **Recommended fix:** Decide on weights after some months of real cases. A made-up formula would look more certain than it is
- **Tests:** `watch.test.ts`, `control.test.ts`, `recipients.test.ts`
- **Status:** PARTIAL

### KI-11

**A phone that fakes its GPS isn’t noticed**

- **Where:** Rider app, backend: `apps/backend/src/services/tracking.ts`
- **What:** Positions are taken as the phone sends them. A rider can run an app that invents them.
- **Severity:** Medium
- **Effect on the business:** Late riders look close. Pay doesn’t depend on it, as it follows the agreed distance
- **Effect on security:** The PIN is still needed to finish, and photo proof is marked for staff
- **Recommended fix:** Send Android’s “mock location” mark and show it to staff
- **Tests:** `delivery.test.ts`: PIN and tracking tests
- **Status:** MISSING

### KI-12

**Collecting money with a stolen SIM**

- **Where:** Customer app: `apps/backend/src/services/otp.ts`
- **What:** Whoever holds the SIM gets the code. Limits, a notice to the phone already in use and signing out elsewhere exist, but a swapped SIM looks genuine.
- **Severity:** Medium
- **Effect on the business:** Credit and saved addresses exposed
- **Effect on security:** Account takeover through the phone company
- **Recommended fix:** Ask the SMS provider for its SIM-swap check before large credit is spent
- **Tests:** `sessions.test.ts`: “tells the phone already in use when an unknown one signs in”
- **Status:** PARTIAL

## 4. Financial risks

### KI-13

**No real payment has ever been made**

- **Where:** Backend, payments: `apps/backend/src/services/mpesa.ts`
- **What:** STK push, STK Query, callbacks, refunds and payouts are tested against a stand-in for Safaricom.
- **Severity:** Critical
- **Effect on the business:** Money could be lost or stuck on the first day
- **Effect on security:** A wrong assumption about Safaricom’s answers would show only live
- **Recommended fix:** Sandbox, then a few real shillings with a till you own, then compare with the statement: GO_LIVE_FINANCE.md
- **Tests:** `payments.test.ts`, `finance.test.ts`, simulated only
- **Status:** BLOCKED

### KI-14

**M-Pesa and running costs are still 0**

- **Where:** Admin, finance: `packages/validation/src/config.ts`
- **What:** Margins look better than they are until the real tariffs are entered.
- **Severity:** Medium
- **Effect on the business:** Wrong prices and subsidies
- **Effect on security:** None
- **Recommended fix:** Enter Safaricom’s agreed charges under Settings, Costs
- **Tests:** `margin.test.ts`
- **Status:** BLOCKED

### KI-15

**One super admin can’t finish large refunds and payouts alone**

- **Where:** Admin: `apps/backend/src/services/config.ts`
- **What:** Above a limit a second person must agree, on purpose. With one account nothing above it can be approved.
- **Severity:** Medium
- **Effect on the business:** Refunds wait
- **Effect on security:** None. The rule protects the money
- **Recommended fix:** Invite a second super admin before launch
- **Tests:** `control.test.ts`: “holds a big refund until a second person agrees, and pays it once”
- **Status:** BLOCKED

## 5. UI/UX problems

### KI-16

**Links that some roles couldn’t open**

- **Where:** Admin web: `apps/admin/src/ui/record.tsx`, `apps/admin/src/app/(console)/categories/page.tsx`
- **What:** Names in lists and one button linked to pages outside the person’s role, and ended at “not allowed”.
- **Severity:** Low
- **Effect on the business:** Wasted time, and false refusals in the audit log
- **Effect on security:** None. The server refused them
- **Recommended fix:** Show the name without a link when the page is closed to that role. Done
- **Tests:** Every link followed as each of nine roles in a browser
- **Status:** PASS, fixed

### KI-17

**The basket showed a drawing in place of the shop**

- **Where:** Customer app: `apps/customer/src/app/basket.tsx`
- **What:** Everywhere else has photographs.
- **Severity:** Low
- **Effect on the business:** Looked unfinished
- **Effect on security:** None
- **Recommended fix:** Use the shop’s own cover photo. Done
- **Tests:** Looked at in a browser
- **Status:** PASS, fixed

### KI-18

**Small areas to tap, and a cut-off hint**

- **Where:** All three apps: `packages/ui/src/index.tsx`, `apps/customer/src/words.ts`
- **What:** Choices in a list answered only on the line of words, and the search hint was cut on small phones.
- **Severity:** Low
- **Effect on the business:** Harder with one hand or on a bike
- **Effect on security:** None
- **Recommended fix:** The whole card answers, and the hint is shorter. Done
- **Tests:** Every screen at 360 and 320 wide in a browser
- **Status:** PASS, fixed

### KI-19

**Example photos stand in for real ones**

- **Where:** All three apps: `documentation/BRAND.md`
- **What:** Products without a photo get a real photograph of the same kind of goods, marked “Example photo”. Goat meat and gas still need their own.
- **Severity:** Medium
- **Effect on the business:** Customers trust a shop’s own photos more
- **Effect on security:** None
- **Recommended fix:** Ask each shop for photos when it joins. The app already warns the shop
- **Tests:** `packages/ui/test/goods.test.ts`
- **Status:** PARTIAL

### KI-20

**Kiswahili hasn’t been read by a native speaker**

- **Where:** All three apps: `documentation/LANGUAGES.md`
- **What:** Everything is translated, including the new opening hours. It is marked as a draft.
- **Severity:** Medium
- **Effect on the business:** Wrong words about money or age limits
- **Effect on security:** None
- **Recommended fix:** Have a person read and approve it
- **Tests:** `packages/ui/test/words.test.ts` checks that no text is missing, not that it is right
- **Status:** BLOCKED

## 6. Missing features

### KI-21

**One pair of hours for all seven days**

- **Where:** Backend, business, customer and admin apps: `apps/backend/src/services/hours.ts`
- **What:** There were no closed days, breaks, holidays, timed pauses or emergency closing, and no history.
- **Severity:** Critical
- **Effect on the business:** Orders for closed shops
- **Effect on security:** None
- **Recommended fix:** A full opening-hours system. Done: see below
- **Tests:** `hours.test.ts`, all of it
- **Status:** PASS, fixed

### KI-22

**Orders for later were on for every shop**

- **Where:** Backend, orders: `apps/backend/src/services/hours.ts`
- **What:** A closed shop took orders for tomorrow without having agreed to.
- **Severity:** High
- **Effect on the business:** Orders nobody expected
- **Effect on security:** None
- **Recommended fix:** Each shop switches it on. It is off after the update. Done
- **Tests:** `hours.test.ts`: “are taken only by shops that switched them on, open or closed”
- **Status:** PASS, fixed

### KI-23

**Hours followed the country’s clock, not the shop’s**

- **Where:** Backend: `apps/backend/src/services/hours.ts`
- **What:** A country with two time zones or summer time would have been wrong twice a year.
- **Severity:** Medium
- **Effect on the business:** None in Kenya
- **Effect on security:** None
- **Recommended fix:** A time zone for each shop, set by KIOSK. Done
- **Tests:** `hours.test.ts`: “time zones”
- **Status:** PASS, fixed

### KI-24

**“Nobody home” for a shop’s own delivery staff**

- **Where:** Business app: `apps/business/src/app/(work)/order/[id].tsx`
- **What:** A KIOSK rider can report a failed delivery. A shop’s own staff can’t, so KIOSK staff must cancel it.
- **Severity:** Medium
- **Effect on the business:** A call to support each time
- **Effect on security:** None
- **Recommended fix:** Give shops the rider’s “What happened?” step
- **Tests:** None
- **Status:** MISSING

### KI-25

**Reaching a shop still takes a person**

- **Where:** Admin: `apps/backend/src/services/widgets.ts`
- **What:** Staff see shops that are open but don’t answer, and shops closed for days. KIOSK doesn’t close them by itself.
- **Severity:** Low
- **Effect on the business:** Some orders still wait until they are cancelled automatically
- **Effect on security:** None
- **Recommended fix:** Decide after launch whether three missed orders should pause a shop
- **Tests:** `hours.test.ts`: “finds a shop that is open with nobody answering”
- **Status:** PARTIAL

## 7. Performance problems

### KI-26

**Some lists come whole**

- **Where:** Backend: `apps/backend/src/modules/catalog.ts`
- **What:** A shop’s menu, its product list and the zones aren’t split into pages. 400 products are 168 KB, or 4 KB zipped.
- **Severity:** Low
- **Effect on the business:** Slow for a shop with thousands of products
- **Effect on security:** None
- **Recommended fix:** Pages for shops above 500 products
- **Tests:** `apps/backend/scripts/measure.ts`
- **Status:** PARTIAL

### KI-27

**No load test on real hardware**

- **Where:** Backend: `apps/backend/scripts/measure.ts`
- **What:** With 508 shops and 15,394 products, on the test computer, the middle request took 5 to 55 ms and 95% took under 80 ms, one at a time. Many people at once were not tried.
- **Severity:** Medium
- **Effect on the business:** Unknown on a busy evening
- **Effect on security:** None
- **Recommended fix:** Repeat on the hosted server with many people at once
- **Tests:** `apps/backend/scripts/measure.ts`
- **Status:** BLOCKED

### KI-28

**One API process**

- **Where:** Backend: `documentation/ARCHITECTURE_DECISION_RECORDS/0004-no-redis-or-queue.md`
- **What:** Live updates and background jobs assume one process, on purpose for now.
- **Severity:** Low
- **Effect on the business:** A restart is a short pause
- **Effect on security:** None
- **Recommended fix:** Add a shared channel before a second process
- **Tests:** `ops.test.ts`
- **Status:** PARTIAL

## 8. Database problems

### KI-29

**Missing indexes**

- **Where:** Database: `apps/backend/migrations/0012_lookup_indexes.sql`
- **What:** Staff of a shop, a rider’s role and a rider’s payments were found by reading the whole table.
- **Severity:** Low
- **Effect on the business:** Slower as KIOSK grows
- **Effect on security:** None
- **Recommended fix:** Three indexes. Done
- **Tests:** `db.test.ts` runs every migration
- **Status:** PASS, fixed

### KI-30

**No hosted database has been used**

- **Where:** Database: `documentation/DEPLOYMENT_GUIDE.md`
- **What:** PostgreSQL ran only on test computers. Backup and restore worked there.
- **Severity:** High
- **Effect on the business:** Unknown until it is tried
- **Effect on security:** Unknown access rules
- **Recommended fix:** Make the database, run the migrations, back up, restore
- **Tests:** `db.test.ts`
- **Status:** BLOCKED

## 9. API problems

### KI-31

**Saving a business profile with nothing in it answered 500**

- **Where:** Backend: `apps/backend/src/modules/shop.ts`
- **What:** An empty change ended in “Something went wrong”.
- **Severity:** Low
- **Effect on the business:** None seen
- **Effect on security:** None. No details were shown
- **Recommended fix:** Answer with the record as it is. Done
- **Tests:** `hours.test.ts`: “keeps its week when an app that knows one pair of times…”
- **Status:** PASS, fixed

### KI-32

**Older apps know one pair of opening times**

- **Where:** Backend: `apps/backend/src/modules/shop.ts`
- **What:** The new week could have been wiped by an older business app, which sends both times with every save.
- **Severity:** Medium
- **Effect on the business:** A shop would lose its breaks
- **Effect on security:** None
- **Recommended fix:** Both old fields stay. The week changes only if the times really changed. Done
- **Tests:** The same test
- **Status:** PASS, fixed

## 10. Production deployment blockers

### KI-33

**Not one physical phone has passed**

- **Where:** All three apps: `documentation/LAUNCH_READINESS.md`
- **What:** Tests ran in a browser, on Android emulators and on iPhone simulators on GitHub. Camera, GPS, battery, sunlight and real networks were not tried.
- **Severity:** Critical
- **Effect on the business:** The app may fail in the hand
- **Effect on security:** Secure storage was not tried on a real phone
- **Recommended fix:** The list in LAUNCH_READINESS.md, on at least two Androids and one iPhone
- **Tests:** None possible here
- **Status:** BLOCKED

### KI-34

**No real SMS has been sent**

- **Where:** Backend: `apps/backend/src/services/sms.ts`
- **What:** Sign-in codes and the messages to recipients depend on Africa’s Talking and an approved sender name.
- **Severity:** Critical
- **Effect on the business:** Nobody can sign in without it
- **Effect on security:** None
- **Recommended fix:** Your account, a sender name, then a test to each network
- **Tests:** `auth.test.ts`, against a stand-in
- **Status:** BLOCKED

### KI-35

**No production server, domain or storage**

- **Where:** All: `documentation/DEPLOYMENT_GUIDE.md`
- **What:** The images and the automatic step back worked on a test server only.
- **Severity:** Critical
- **Effect on the business:** Nothing to launch on
- **Effect on security:** HTTPS and private files unproven in place
- **Recommended fix:** Follow DEPLOYMENT_GUIDE.md
- **Tests:** `settings.test.ts`: the API refuses to start half set up
- **Status:** BLOCKED

### KI-36

**Legal texts are drafts**

- **Where:** All: `documentation/STORE.md`
- **What:** A lawyer hasn’t read the privacy policy, terms or data rules. Goods with a minimum age stay off.
- **Severity:** High
- **Effect on the business:** Fines or removal from the stores
- **Effect on security:** None
- **Recommended fix:** A Kenyan lawyer
- **Tests:** `neighbourhood.test.ts`: “can’t be switched on without the law behind it, or by one person”
- **Status:** BLOCKED

### KI-37

**No store accounts or signed builds**

- **Where:** All three apps: `documentation/RELEASE.md`
- **What:** Release builds compile, signed with a test key.
- **Severity:** High
- **Effect on the business:** Nothing can be submitted
- **Effect on security:** None
- **Recommended fix:** Expo, Google Play and Apple accounts
- **Tests:** `.github/workflows/mobile.yml`
- **Status:** BLOCKED

### KI-38

**Nobody receives alerts yet**

- **Where:** Backend: `documentation/RUNBOOK.md`
- **What:** Checks and messages are built. They need a server and somebody’s address.
- **Severity:** High
- **Effect on the business:** Problems are noticed by customers first
- **Effect on security:** Attacks too
- **Recommended fix:** Fill in the `ALERT_` settings and send a test
- **Tests:** `ops.test.ts`
- **Status:** BLOCKED

### KI-39

**A closed shop could still be ordered from, for later**

- **Where:** Backend, opening hours: `apps/backend/src/services/hours.ts`, `apps/backend/src/seed.ts`
- **What:** The owner of KIOSK found this after the inspection. Most demo shops had orders for later switched on without anybody choosing it. A shop with it on kept taking baskets and orders for a later time, also after somebody at the shop had closed it by hand.
- **Severity:** Critical
- **Effect on the business:** Orders at a shop that said it was closed
- **Effect on security:** None
- **Recommended fix:** Closed by hand now means closed, for later too. Orders for later are off until an owner switches them on, and migration 0013 switches them off wherever no choice is on record. A page left open notices within a minute; the server refuses straight away
- **Tests:** `hours.test.ts`: “stop too while somebody at the shop has closed it, however they closed it”, “are off in every shop until its owner switches them on”. Played in a browser
- **Status:** PASS, fixed

### KI-40

**Buttons in the console that did nothing**

- **Where:** Admin: `apps/admin/next.config.ts`, `apps/admin/src/ui/act.tsx`
- **What:** The inspection followed links and did not press buttons, so it missed this. With `npm run dev:admin`, a console opened by any address but `localhost` got no scripts, and every button was dead. Opened over plain http by its address, boxes that ask first and “Copy link” failed too. Elsewhere grey buttons gave no reason, and “Show everything” on a map that already did was silent.
- **Severity:** High
- **Effect on the business:** Staff can't do their work
- **Effect on security:** None. Only this computer's own addresses are allowed, in development only
- **Recommended fix:** Done. A button that can't be used yet says why when pressed
- **Tests:** `browser.test.ts`, and every kind of button on every kind of page pressed in a browser, for seven roles
- **Status:** PASS, fixed

## Every module

### Customer app

| Module                                                                | Status  | Evidence                                               |
| --------------------------------------------------------------------- | ------- | ------------------------------------------------------ |
| Registration, sign-in, codes                                          | PARTIAL | `auth.test.ts`, `sessions.test.ts`. No real SMS: KI-34 |
| Home, discovery, categories, search, filters                          | PASS    | `orders.test.ts`, `neighbourhood.test.ts`              |
| Product details, sizes, basket                                        | PASS    | `orders.test.ts`, `basket.test.ts`                     |
| Closed shops: badge, hours, next opening, locked buttons, kept basket | PASS    | `hours.test.ts`, and played in a browser               |
| Order for someone else                                                | PASS    | `recipients.test.ts`                                   |
| Checkout                                                              | PASS    | `orders.test.ts`, `hours.test.ts`                      |
| Payments                                                              | BLOCKED | Simulated: KI-13                                       |
| Addresses, tracking, history, favourites                              | PASS    | `delivery.test.ts`, `orders.test.ts`                   |
| Notifications                                                         | BLOCKED | Sending is tested. No real phone received one          |
| Support, refunds, rewards, profile, privacy, deletion                 | PASS    | `finance.test.ts`, `roles.test.ts`, `privacy.test.ts`  |

### Business app

| Module                                                       | Status  | Evidence                                                              |
| ------------------------------------------------------------ | ------- | --------------------------------------------------------------------- |
| Registration and verification                                | PASS    | `roles.test.ts`, `admin.test.ts`                                      |
| Dashboard, branches                                          | PASS    | `countries.test.ts`                                                   |
| Opening hours, closures, pauses, preview of the next opening | PASS    | `hours.test.ts`, and played in a browser                              |
| Products, sizes, stock, photos                               | PASS    | `delivery.test.ts`, `neighbourhood.test.ts`. The camera needs a phone |
| Orders: accept, reject, prepare, hand over                   | PASS    | `orders.test.ts`                                                      |
| Own delivery staff                                           | PARTIAL | `neighbourhood.test.ts`. KI-24                                        |
| Sales, earnings, settlements                                 | PASS    | `finance.test.ts`. No real payout: KI-13                              |
| Staff, settings, support                                     | PASS    | `delivery.test.ts`, `roles.test.ts`                                   |

### Rider app

| Module                              | Status  | Evidence                                            |
| ----------------------------------- | ------- | --------------------------------------------------- |
| Registration, verification, sign-in | PASS    | `roles.test.ts`                                     |
| Availability, requests, accepting   | PASS    | `delivery.test.ts`                                  |
| Navigation, calling                 | BLOCKED | Opens the phone’s own apps. Needs a phone           |
| Pickup, PIN, photo, failed delivery | PASS    | `delivery.test.ts`, `recipients.test.ts`            |
| Earnings, cash, payouts, history    | PASS    | `finance.test.ts`. No real payout: KI-13            |
| Location permission, live position  | BLOCKED | Rules tested. Real GPS and battery not tried: KI-33 |
| Offline                             | PASS    | `offline.test.ts`, and in a browser                 |
| Safety, support                     | PASS    | `countries.test.ts`                                 |

### Admin web

| Module                                                                  | Status  | Evidence                                                                    |
| ----------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------- |
| A dashboard, menu and data for each role only                           | PASS    | `dashboards.test.ts`, `team.test.ts`, and every link followed as nine roles |
| Administrators, roles, permissions                                      | PASS    | `team.test.ts`                                                              |
| Live operations, deliveries, riders                                     | PASS    | `boards.test.ts`, `delivery.test.ts`                                        |
| Businesses: status now, hours, closures, history of changes, suspension | PASS    | `hours.test.ts`                                                             |
| Customers, riders, categories, orders                                   | PASS    | `console.test.ts`, `control.test.ts`                                        |
| Payments, ledger, settlements, payouts                                  | PASS    | `finance.test.ts`. Simulated money: KI-13                                   |
| Fraud, investigations                                                   | PARTIAL | `watch.test.ts`. KI-10                                                      |
| Support, promotions, analytics, settings                                | PASS    | `control.test.ts`, `console.test.ts`                                        |
| Security, audit log that can’t be changed                               | PASS    | `team.test.ts`, `db.test.ts`                                                |
| System health                                                           | PARTIAL | Shows what KIOSK measures itself. Hosting isn’t connected: KI-38            |

### Backend and database

| Module                                                   | Status  | Evidence                                                                |
| -------------------------------------------------------- | ------- | ----------------------------------------------------------------------- |
| Every route needs the right session, role and owner      | PASS    | `security.test.ts`, `roles.test.ts`, `apps.test.ts`                     |
| Order steps                                              | PASS    | `orders.test.ts`, `order-sweep.test.ts`                                 |
| Payment callbacks, repeats, forged answers               | PASS    | `payments.test.ts`, against a stand-in                                  |
| Ledger in pairs, never edited                            | PASS    | `finance.test.ts`, `db.test.ts`                                         |
| Dispatch, notifications, background jobs                 | PASS    | `dashboards.test.ts`, `apps.test.ts`, `ops.test.ts`                     |
| Rate limits, checked input, errors, logs without secrets | PASS    | `auth.test.ts`, `security.test.ts`, `foundation.test.ts`, `ops.test.ts` |
| Indexes and speed                                        | PARTIAL | KI-26, KI-27, KI-29                                                     |
| Settings                                                 | PASS    | `settings.test.ts`                                                      |

## Protection against abuse

| Threat                                         | What stops it                                                                                         | Tests                                    | Status         |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------- | -------------- |
| Taking over an account                         | Codes with five tries, limits by number, device and address, short keys, a notice to the phone in use | `auth.test.ts`, `sessions.test.ts`       | PARTIAL: KI-12 |
| Fake businesses and riders                     | Staff approve each one with documents. Shared Tills, KRA PINs, phones and plates are listed           | `admin.test.ts`, `watch.test.ts`         | PASS           |
| Changed prices, totals or payment status       | The server works them out and ignores what the app says                                               | `orders.test.ts`, `payments.test.ts`     | PASS           |
| Paying twice                                   | One open prompt for an order, one use for a receipt, a refund if two are paid                         | `payments.test.ts`                       | PASS           |
| False proof of delivery                        | A PIN that only the customer’s side has, five tries. Photo proof is marked for staff                  | `delivery.test.ts`, `recipients.test.ts` | PARTIAL: KI-11 |
| Misuse of refunds                              | Never more than was paid, a second person above a limit, people who ask often are listed              | `finance.test.ts`, `control.test.ts`     | PASS           |
| Misuse of codes                                | Once for each number, also after deleting the account, with a budget                                  | `orders.test.ts`, `finance.test.ts`      | PASS           |
| Suspicious orders                              | A code or a daily limit after several recipients, failures shown to staff                             | `recipients.test.ts`                     | PASS           |
| Business and rider together                    | Two new signs in Investigations                                                                       | `watch.test.ts`                          | PASS           |
| Staff going too far                            | Permissions checked by the server, two people for risky actions, an audit log nobody can change       | `team.test.ts`, `control.test.ts`        | PASS           |
| Reading other people’s records                 | Someone else’s record answers as if it didn’t exist                                                   | `security.test.ts`, `roles.test.ts`      | PASS           |
| Flooding the API                               | 300 requests a minute for a session, 3,000 for an address, tighter for codes and payments             | `auth.test.ts`                           | PASS           |
| Harmful files                                  | Type, size, owner and first bytes                                                                     | `delivery.test.ts`                       | PARTIAL: KI-06 |
| Ordering from a closed shop by calling the API | The server’s clock and the shop’s hours, twice                                                        | `hours.test.ts`                          | PASS           |

No sign bans anybody. Staff look at it, open a case and give a reason.

## The opening-hours lock

- `services/hours.ts` works out the status each time it is asked, from the shop’s hours, its time zone and the server’s
  clock. No timer opens or closes a shop, so it can’t be late.
- States: open, closing soon, closed, paused, suspended. A suspension or a missing approval always wins.
- In this order: suspension, then a pause or closing by hand, then opening outside the hours, then a special day, then the week.
- It is checked when the basket is priced, when the order is sent, once more inside the transaction that writes it, and
  before any payment. Orders the shop already has carry on.
- Every change is kept in `shop_hour_changes` with who made it. The database refuses to change or delete those rows.

| Situation asked about                                              | Test in `hours.test.ts`                                                                             |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Open in its hours, closed outside them                             | “is open during them, closing soon near the end, and closed after…”                                 |
| Closed days, midday break, holidays                                | “is closed on the days it chose…”, “closes for a break…”, “has its own hours on a holiday, or none” |
| Paused, opened again by hand                                       | “pauses for a while and starts again by itself”, “opens early or on a closed day…”                  |
| Suspended by KIOSK                                                 | “takes nothing, and nobody at the shop can open it”                                                 |
| Branches with different hours                                      | “lets each branch keep its own”                                                                     |
| Time zones, clocks that change                                     | “time zones”                                                                                        |
| Checkout at closing time, changed clocks and statuses from the app | “ordering near closing time”                                                                        |
| Paying a closed shop                                               | “asks for no money once the shop is closed”                                                         |
| Orders already accepted                                            | “leaves orders the shop already has alone”                                                          |
