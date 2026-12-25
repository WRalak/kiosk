# KIOSK Admin

One web console for staff (`apps/admin`). There is no mobile admin. It has no database and no business rules of its
own: every figure and every change goes through the backend, which checks the person’s permissions again on every call.

It answers four questions. Is KIOSK running normally? Who is using it? Where are the problems? Is the money healthy?

Its structure was checked against “Carma Vehicle Management Design, Admin User Stories”, a design for another product.
[What came from it](#checked-against-the-carma-stories) is listed below. Nothing about vehicles was taken over.

## What existed before, and what was missing

| Surface           | Existed                                                | Missing                                                                                  |
| ----------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Pulse             | Today against last week, a list of problems            | The other comparisons, revenue, failures, sign-ups, links to records, an activity feed   |
| Accounts          | Customer, business and rider pages, separate searches  | One search, full histories, masking, restrictions                                        |
| Businesses        | Directory, approvals, suspend, Till, plan              | Staff, branches, stock, sales, payouts, complaints, featured                             |
| Riders            | Directory, approvals, suspend, cash, live map          | Online history, failed deliveries, logged access to positions                            |
| Marketplace       | Categories, reported listings, promotions, advertising | Product sections, availability                                                           |
| Orders            | Four views, one order in full                          | The other views, refunds and cases on the order                                          |
| Money             | Finance, ledger, payouts, reconciliation, refunds      | Second approval above a limit, ledger by period and order                                |
| Support           | Take, reply, resolve                                   | Priority, assignment, notes, escalation, reopening, times                                |
| Trust and safety  | Disputes only                                          | Cases, evidence, decisions, restrictions, signals                                        |
| Growth            | Nothing                                                | All of it                                                                                |
| Configuration     | Versioned rates with a start date                      | Drafts, preview, reasons, second approval, going back, switches                          |
| Messaging         | Nothing                                                | All of it                                                                                |
| System            | Incidents, faults, app versions, scheduled work        | Database size and speed, response times, releases, backup marks, running safe work again |
| Audit and privacy | Who did what                                           | Before and after, reasons, approvals, viewing of private details, privacy requests       |

## The menu and the API behind each part

The first table lists the surfaces as they were planned. The owner then chose this menu, so the same pages now sit under
nine groups. It is defined once, in `MENU` in `apps/admin/src/lib/format.ts`. Every path below starts with `/v1/admin`.
The full contract is `apps/backend/openapi.json`.

| Group              | Pages                                                                                            | API                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Overview           | `/`, the first screen, and `/pulse` against other days                                           | `/now` `/live` `/overview` `/feed` `/me`                                                   |
| Live operations    | `/live`, `/live/deliveries`, `/live/riders`, `/live/orders`, `/alerts`                           | `/now` `/live` `/riders/{id}/now` `/orders/{id}` `/live-ticket`                            |
| Marketplace        | Customers, businesses and verification, riders and applications, categories, products, `/search` | `/customers` `/businesses` `/applications` `/expiring` `/riders` `/categories` `/products` |
| Orders             | `/orders` and its views, `/orders/flow`, `/disputes`                                             | `/orders` `/flow` `/support`                                                               |
| Finance            | `/finance/overview`, `/finance`, payments, payouts, refunds, ledger                              | `/boards/finance` `/finance` `/transactions` `/payouts` `/refunds` `/ledger`               |
| Support and safety | Tickets, complaints, reported products, investigations, messages                                 | `/support` `/support-times` `/cases` `/links` `/products` `/messages`                      |
| Analytics          | `/analytics/…` sales, customers, businesses, riders, places, then `/growth` and `/reports`       | `/boards/{name}` `/growth` `/reports/{key}`                                                |
| Configuration      | Countries, zones, delivery pricing, commissions, promotions, settings                            | `/countries` `/zones` `/settings` `/drafts` `/commission` `/promotions`                    |
| System             | Health, staff, permissions, audit logs, security, privacy requests                               | `/health` `/system` `/staff` `/permissions` `/audit` `/activity` `/security` `/privacy`    |

## Three dashboards, and how they stay current

Executive overview (`/`), Live operations (`/live`) and Financial control (`/finance/overview`) have a switch at the top.

- **Every figure is counted when it is asked for**, and opens a list with the same number of records. The rule for each
  pair is written once, in `services/now.ts`. A figure someone may not see isn’t counted for them.
- **Updates** come over a WebSocket. `admin:changed` says only that an order or a rider changed. The page then asks
  again, through the same permission checks. Riders’ positions (`admin:tracking`, `admin:rider`) go only to staff who
  may see where riders are.
- **Without a connection** the page says so and asks every 10 seconds, and it asks every 30 seconds even with one. If
  KIOSK can’t be reached at all, the last figures stay and the page says that they are out of date.
- **Positions are never made up.** The map draws what a phone sent, and nothing in between. After a minute a marker is
  faded and dated. After five the rider leaves the map and is named under it. Phones send a position only while the rider
  is online, and looking at the map is written to the audit log.
- **Streets are Google's**, once the owner sets `GOOGLE_MAPS_BROWSER_KEY`. KIOSK draws its own markers over them, so Google
  gets the area on the screen and no rider, customer or order. Without a key, or when Google refuses it or can't be reached,
  the map is a sketch of the coast and the neighbourhoods and says so. Everything else on it works the same.
- **Customers online** means customers whose app asked for something in the last half hour. KIOSK doesn’t know who is
  looking at their phone.

### What counts as a problem

Written in `services/now.ts`. Each one opens its own record, and only staff with that section see it.

| Problem                                                       | From                                                                   |
| ------------------------------------------------------------- | ---------------------------------------------------------------------- |
| A shop hasn’t answered, or a ready order has no rider         | 15 minutes                                                             |
| A delivery is late                                            | An hour after the order, or after the time the customer chose          |
| A rider on a delivery sends no position                       | 5 minutes                                                              |
| A rider on a delivery hasn’t moved                            | 10 minutes within about 170 m, away from the shop and the customer     |
| A payment failed, or has no answer                            | While the order still waits for its money, or after 5 minutes          |
| Refund to decide, payout failed or unconfirmed, a rider’s SOS | At once                                                                |
| A shop turns many orders away, or has an open case            | As under Growth and Investigations. It is a question to ask, not proof |

A shop isn’t blamed for orders the customer cancelled or never paid for.

## Permissions

A role is a list of sections it may open and powers it may use. The starting lists are `ADMIN_ACCESS` and
`ADMIN_POWERS` in `packages/shared-types`. A super admin changes them under Configuration, Permissions. Each change is a
new row in `role_access`, so the old lists stay. The API reads the current list on every request.

Fixed in code, so nobody can switch them off:

- Super Admin always has everything, so that KIOSK can't be locked out. Only a super admin manages staff.
- Read-only Analyst can only ever have the overview’s totals, sales analytics, growth and reports, and can never write.
- Nobody approves their own request, whatever their role.
- The ledger and the audit log refuse updates and deletions in the database itself.
- There is no way to sign in as a customer, business or rider.

The console hides what a person can’t use. That is only for convenience: the API answers 403 and records the attempt.

## Two people

| Change                                                           | Second person needed                 | Setting          |
| ---------------------------------------------------------------- | ------------------------------------ | ---------------- |
| Refund, returned payment, credit, matching a payment to an order | Over KSh 5,000                       | `refundOver`     |
| Ledger correction, or answering a payout nobody confirmed        | Always (over 0)                      | `correctionOver` |
| Prices, commission and other rates that move money               | Yes                                  | `pricing`        |
| Making a super admin, changing a role or its permissions         | Yes                                  | `staff`          |
| Message to many people                                           | Over 500 people                      | `messageOver`    |
| Giving someone’s details to an authority                         | Always                               | None             |
| Deleting an account, exporting someone’s data                    | Always, and this can’t be turned off | –                |

These starting values were chosen while building, not by the owner. Change them under Configuration, Rates and rules,
Approvals. A request is dropped after 24 hours. When it is approved, the change is checked again as if it were new, so
a request that no longer makes sense fails instead of being forced through.

**KIOSK needs two super admins before launch.** With one, prices and roles can’t be changed at all. Create the second with
`admin:create` on the server.

## Private details

Phone numbers, emails and addresses are masked in every list, search and record. Seeing one needs the `private` power and
a reason, and leaves a row in the audit log. The log says that someone looked, not what they saw. Rider positions work the
same way: opening the live map is recorded.

## Risks looked at

| Risk                                 | What stops it                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Staff move money alone               | Second person above a limit; the ledger only takes new entries                                         |
| A refund or message goes out twice   | One row for each refund and each person’s copy, claimed in the database                                |
| A stolen staff session               | Password and authenticator, 8 hours, sign out from the staff page, lock after 5 wrong tries            |
| A price typed wrongly                | Preview, a stop on loss-making delivery, second person, start time, going back. Old orders keep theirs |
| A country is seen by the wrong staff | Each member of staff has a list of countries, applied to every query                                   |
| A signal is taken as guilt           | Signals open a case for a person to read. They never restrict anyone                                   |
| A message reaches the wrong people   | The count is made by the server, shown before sending, and has to match when it is sent                |

## Checked against the Carma stories

Added because of it:

| Story                       | In KIOSK                                                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| PULSE-02, 04, 05, 06        | Figures far outside the last four weeks are marked. All of yesterday, this week against last week, and five figures of your own at the top |
| ACCT-03, 04, SUP-07         | How far each customer got, people who never ordered, a log of calls and messages by staff, and one list of everything that happened        |
| WORK-05, 07                 | Where orders wait, which are stuck, why orders end early, and shops or riders far from the middle                                          |
| DATA-03, TRUST-05           | Prices far from their category’s. A photo can be taken down. The price and stock are never touched                                         |
| TRUST-04, GAR-05            | Shops, riders and people who share a Till, tax number, phone, plate or device, each with an innocent reason beside it                      |
| TRUST-06                    | A final record of what authorities were given, after a second person agrees                                                                |
| SUP-02, 04, 06              | Devices and “Sign out everywhere” on the ticket, and which topics grow                                                                     |
| GROW-01, 02, NOT-05         | Steps from joining to a second order, invited or not, and a date on every definition                                                       |
| COMM-01                     | A message can’t go out before a test has arrived                                                                                           |
| OPS-07, PRIV-04, AUD-02, 05 | Cost for each customer, a log of removed records, the audit log of one record, and staff sign-ins from a new address                       |

Already there: the live feed, search, account pages, suspending, verification, payments, refunds, the support queue and its
times, cases, limits on one capability, cohorts, referrals, countries, preview and rollback of rates, suppression lists,
releases, response times, backup marks, two-person approval, logged viewing and data requests.

Left out, and why:

| Story                          | Why                                                                                                                  |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| ACCT-05 verify a phone by hand | A number is only proved by its code. Staff doing it by hand would be a way into someone’s account                    |
| SUP-03 see the app as the user | Staff can never act as a user                                                                                        |
| ACCT-07, 08 restore or merge   | Moves orders, credit and consent between people. Needs a decision by the owner first                                 |
| GAR-07 hand over a business    | It moves money owed and tax details. The owner decided on 24 December 2026 to leave it out                           |
| ACCT-09 app version per phone  | The device is shown. The apps don’t send their version with a sign-in. System shows versions for all phones together |
| COMM-04, 05, 06                | Editable automatic messages, a what’s-new note and a banner need changes in the three apps                           |
| DATA-05 storage per account    | Sizes of photos aren’t kept                                                                                          |
| MON-01, 04, 05, 08, CFG-08     | Subscriptions are off at launch                                                                                      |
| GAR-04, CFG-04, vehicle pages  | About vehicles                                                                                                       |

## Run it on your computer

```bash
npm run dev
```

```bash
npm run dev:admin
```

Open <http://localhost:3000>. `npm run seed` prints one staff login for each role and a second super admin, so that you
can try a change that needs two people. Add each key to an authenticator app.

If you already had a local database, apply the new tables first:

```bash
npm run migrate
```

## Put it on a server

Follow [the deployment guide](DEPLOYMENT_GUIDE.md). For this version:

1. Take a backup. Migrations `0002` to `0006` only add tables, columns and rules.
2. Deploy the API first, which applies the migrations, and then the console. The new console needs the new API.
3. Create two super admins with `dist/create-admin.js`, as the deployment guide shows for the first. The console can’t
   make the second one: that change needs a second person itself. Give each to a different person.
4. Read Permissions and Approvals once, and change what doesn’t suit you.

## What it doesn’t do

- **WhatsApp and email** aren’t connected, and Messaging says so. SMS works once Africa’s Talking keys are set.
- **There is no inbox in the apps.** Someone with notifications off gets a message only by SMS. The count says so.
- **Monitoring covers only what KIOSK measures itself**: the database, response times since the API started, scheduled
  work, payments, payouts and backups. It can’t see the server’s disk, or notice that KIOSK itself is down: use the
  heartbeat addresses in the deployment guide for that.
- **No assisted view of a customer’s screen.** Asking customers to read out a code would teach them to do so for
  fraudsters. If it is needed, build it so that the customer agrees inside the app.
- **Response times are kept in memory**, so they start again with each release.
