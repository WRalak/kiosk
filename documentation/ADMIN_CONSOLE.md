# KIOSK Admin

One web console for staff (`apps/admin`). There is no mobile admin. It has no database and no business rules of its
own: every figure and every change goes through the backend, which checks the person’s permissions again on every call.

It answers four questions. Is KIOSK running normally? Who is using it? Where are the problems? Is the money healthy?

Its structure was checked against “Carma Vehicle Management Design, Admin User Stories”, a design for another product.
[What came from it](#checked-against-the-carma-stories) is listed below. Nothing about vehicles was taken over.

## What existed before, and what was missing

| Surface           | Existed                                                                                           | Missing                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Pulse             | Today against last week, a list of problems                                                       | The other comparisons, revenue, failures, sign-ups, links to records, an activity feed               |
| Accounts          | Customer, business and rider pages, separate searches                                             | One search, full histories, masking, restrictions                                                    |
| Businesses        | Directory, approvals, suspend, Till, plan                                                         | Staff, branches, stock, sales, payouts, complaints, featured                                         |
| Riders            | Directory, approvals, suspend, cash, live map                                                     | Online history, failed deliveries, logged access to positions                                        |
| Marketplace       | Categories, reported listings, promotions, advertising                                            | Product sections, availability                                                                       |
| Orders            | Four views, one order in full                                                                     | The other views, refunds and cases on the order                                                      |
| Money             | Finance, ledger, payouts, reconciliation, refunds                                                 | Second approval above a limit, ledger by period and order                                            |
| Support           | Take, reply, resolve                                                                              | Priority, assignment, notes, escalation, reopening, times                                            |
| Trust and safety  | Disputes only                                                                                     | Cases, evidence, decisions, restrictions, signals                                                    |
| Growth            | Nothing                                                                                           | All of it                                                                                            |
| Configuration     | Versioned rates with a start date                                                                 | Drafts, preview, reasons, second approval, going back, switches                                      |
| Messaging         | Nothing                                                                                           | All of it                                                                                            |
| System            | Health, security, privacy requests                                                                | `/health` `/system` `/activity` `/security` `/privacy`                                               |
| Administration    | `/team/…` overview, people, invitations, roles, sessions, sign-ins, then `/audit` and `/requests` | `/team` `/staff` `/invitations` `/permissions` `/roles` `/sessions` `/sign-ins` `/audit` `/requests` |
| Audit and privacy | Who did what                                                                                      | Before and after, reasons, approvals, viewing of private details, privacy requests                   |

## The menu and the API behind each part

The first table lists the surfaces as they were planned. The super admin's menu has the twelve groups below, and every
other role has a menu of its own. All of them are in `MENUS` in `apps/admin/src/lib/format.ts`. Whatever a role may open
and its own menu doesn't list is added at the end under More. Every path below starts with `/v1/admin`. The full contract
is `apps/backend/openapi.json`.

| Group              | Pages                                                                                                           | API                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Overview           | `/`, the first screen, and `/pulse` against other days                                                          | `/dashboard` `/now` `/overview` `/feed` `/me`                                                                 |
| Live operations    | `/live`, `/live/deliveries`, `/live/riders`, `/live/orders`, `/dispatch`, `/live/issues`, `/alerts`             | `/now` `/live` `/dispatch` `/riders/{id}/now` `/orders/{id}` `/live-ticket`                                   |
| Marketplace        | Customers, businesses, verification, complaints, riders, categories, products, `/search`                        | `/customers` `/businesses` `/business-issues` `/applications` `/expiring` `/riders` `/categories` `/products` |
| Orders             | `/orders` and its views, `/orders/flow`, `/disputes`                                                            | `/orders` `/flow` `/disputes`                                                                                 |
| Finance            | `/finance/overview`, `/finance`, payments, `/finance/cash`, payouts, refunds, ledger, `/finance/reconciliation` | `/boards/finance` `/finance` `/finance/cash` `/transactions` `/payouts` `/refunds` `/ledger`                  |
| Support and safety | Tickets, `/support/history`, complaints, reported products, investigations                                      | `/support` `/support-times` `/communications` `/cases` `/links` `/products`                                   |
| Marketing          | Promotions, coupons, referrals, `/promotions/analytics`, messages, `/messages/segments`                         | `/promotions` `/growth` `/messages` `/segments`                                                               |
| Analytics          | `/analytics/…` sales, customers, retention, businesses, riders, categories, places, `/growth`, `/reports`       | `/boards/{name}` `/growth` `/reports/{key}`                                                                   |
| Admin management   | `/team` and its pages, `/requests`                                                                              | `/staff` `/invitations` `/permissions` `/sessions` `/sign-ins` `/requests`                                    |
| Configuration      | Countries, zones, delivery pricing, commissions, settings                                                       | `/countries` `/zones` `/settings` `/drafts` `/commission`                                                     |
| System             | Health                                                                                                          | `/health` `/system`                                                                                           |
| Audit and security | Audit logs, staff activity, security, privacy requests                                                          | `/audit` `/activity` `/security` `/privacy`                                                                   |

## A dashboard for each role

Everyone lands on `/` after signing in. The API decides which dashboard that is from the role in the database, so it
can't be asked for in an address. All of them read the same records.

| Role                   | Dashboard                 | Opens with | What it is about                                                         |
| ---------------------- | ------------------------- | ---------- | ------------------------------------------------------------------------ |
| Super Admin            | Platform overview         | Today      | The platform, live operations, money, health, what can be managed        |
| Operations Admin       | Operations overview       | Today      | Orders by stage, deliveries, the live map, jobs to give out, late orders |
| Finance Admin          | Finance overview          | 30 days    | What came in, what is owed to others, reconciliation                     |
| Business Admin         | Business overview         | 30 days    | Applications, documents, businesses that sell or have a complaint        |
| Customer Support Admin | Support overview          | 7 days     | Tickets, how long they take, disputes, refund requests                   |
| Rider Operations Admin | Rider operations overview | 7 days     | Riders at work, papers, cash, jobs to give out                           |
| Marketing Admin        | Marketing overview        | 30 days    | New and returning customers, campaigns, what offers cost                 |
| Analytics Admin        | Analytics overview        | 30 days    | Growth against the period before, retention, categories, places          |
| Read-Only Admin        | Overview                  | Today      | The parts a super admin gave it. Money and health only if they are added |

- **What is on each** is written once, in `packages/shared-types/src/dashboards.ts`: every figure with the section it
  needs, and every dashboard as a list of figures, charts and blocks. How each figure is counted is in
  `services/widgets.ts`.
- **A figure someone may not see isn't counted**, whatever their dashboard lists. A figure opens its records only for
  those who may open them. Analysts get totals from parts they can't open, without names.
- **"Nothing to compare"** and "Nothing yet" are shown instead of a zero or a percentage nobody can work out.
- **Arrange** lets each person sort and hide their own figures. The API refuses one that isn't on their dashboard.
- **A role someone makes** gets the dashboard chosen for it. The choice gives no permission: sections and actions do.
- **Loading and errors.** The figures come with the page. The blocks under them load by themselves, and one that fails
  says so and can be tried again while the rest stays.

### Things to know

- **Giving out a job** (`/dispatch`) is for roles with the riders section and the dispatch action. The rider has to be
  online, free, under the cash limit, and not have turned that job down. They can still hand it back.
- **Recommending a refund** opens the same request a customer can. Someone with the action for refunds decides, and never
  the person who recommended it.
- **A code KIOSK pays for** needs a second person once its budget is over `promotionOver`, KSh 5,000 to begin with. That
  value was chosen while building, not by the owner.
- **Downloading** is an action of its own, `reports.export`. Support, Business and Read-Only Admin can't. Roles somebody
  had changed keep it if they could already open Reports.

## The super admin's three views, and how they stay current

Platform overview (`/`), Live operations (`/live`) and Financial control (`/finance/overview`) have a switch at the top.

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

A role has three lists: sections it may open, sections it may change things in, and actions on top (`refunds.approve`,
`admins.create` and so on). In the sections it may change, it can also be kept from adding, editing or deleting. The nine starting roles are in `ADMIN_ACCESS` and `ADMIN_POWERS` in
`packages/shared-types`. A super admin changes them, or makes a new role, under Admin management, Roles and permissions.
Each change is a new row in `role_access`, so the old lists stay. The API reads the current list on every request.

Any request that isn’t a GET needs the right to change that section, so a role that may only look can’t write anywhere,
even on a route somebody adds later without thinking about it.

Fixed in code, so nobody can switch them off:

- Super Admin always has everything, so that KIOSK can't be locked out. Only a super admin manages roles.
- Analytics Admin can only ever have totals, reports and downloads, and Read-Only Admin can never change anything.
- Nobody changes their own role, status or countries, and nobody approves their own request.
- Nobody gives someone a role that has more than their own, or manages a person who has more.
- Only a super admin touches a super admin. The last active one can’t be suspended, changed or deleted.
- The ledger, the audit log and the sign-in history refuse updates and deletions in the database itself.
- There is no way to sign in as a customer, business or rider.

The console hides what a person can’t use. That is only for convenience: the API answers 403 and records the attempt.

## The team

| Step                   | What happens                                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Invite                 | A link that works once, for 72 hours. They choose a password, scan their authenticator key and sign in                           |
| Make the account       | The same, with a first password to pass on, for 24 hours                                                                         |
| Suspend, deactivate    | At once, by one person, and every browser is signed out. Coming back needs a second person                                       |
| Delete                 | By two people. The password, key and phone number go; the name stays, because the audit log needs it                             |
| Require a new password | The old one stops working at once. The link lasts 24 hours and asks for their code, unless a new authenticator was asked for too |
| Forgot password        | On the sign-in page, once email is set up. The link lasts an hour. The page says the same whether or not the address is known    |

Links are kept only as hashes, and sit after the `#` in the address, so they never reach a server log. KIOSK emails them
when `SMTP_URL`, `MAIL_FROM` and `ADMIN_URL` are set. Without that, the person who makes a link sees it once and passes
it on. They could have used it themselves, so from then on the two count as one person for approvals, until the other
chooses a new password by a link that was emailed.

A session lasts 8 hours. Its key changes every 10 minutes while it is used; if an old key turns up later, someone copied
it, so the session ends and it is recorded. A sign-in from a new address, or after wrong tries, is marked in the history.
That is a reason to ask the person, not proof.

## Alcohol and other goods with a minimum age

Everything is off until each step is done, in this order:

1. A lawyer in the country tells you the age, hours, places and licences. KIOSK doesn't know them.
2. **Settings, Alcohol and other age-restricted goods**: a super admin writes those down, with who checked the law and the
   date to look again, and switches it on. After that date it switches itself off.
3. The shop sends each licence from the business app. Staff open **Licences**, read the file and decide, with a note.
4. **Restricted goods** shows orders, refusals, ID checks and what stops a sale. Nothing on it can be changed or removed.

A shop hears about a licence before it runs out. When it does, its restricted goods disappear the same day.

## Two people

| Change                                                                                                              | Second person needed                 | Setting          |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ---------------- |
| Refund, returned payment, credit, matching a payment to an order                                                    | Over KSh 5,000                       | `refundOver`     |
| Ledger correction, or answering a payout nobody confirmed                                                           | Always (over 0)                      | `correctionOver` |
| Prices, commission and other rates that move money                                                                  | Yes                                  | `pricing`        |
| Inviting a super admin, changing a person’s role, bringing someone back, deleting an administrator, changing a role | Yes                                  | `staff`          |
| A code KIOSK pays for                                                                                               | Budget over KSh 5,000                | `promotionOver`  |
| Message to many people                                                                                              | Over 500 people                      | `messageOver`    |
| Giving someone’s details to an authority                                                                            | Always                               | None             |
| Deleting an account, exporting someone’s data                                                                       | Always, and this can’t be turned off | –                |

These starting values were chosen while building, not by the owner. Change them under Configuration, Rates and rules,
Approvals. A request is dropped after 24 hours. When it is approved, the change is checked again as if it were new, so
a request that no longer makes sense fails instead of being forced through.

**KIOSK needs two super admins before launch.** With one, prices and roles can’t be changed at all. The first is made with
`admin:create` on the server. While there is only one, they can invite the second from the console without anyone else’s
approval; from then on it takes two.

## Private details

Phone numbers, emails and addresses are masked in every list, search and record. Seeing one needs the `private` power and
a reason, and leaves a row in the audit log. The log says that someone looked, not what they saw. Rider positions work the
same way: opening the live map is recorded.

## Opening hours

The businesses list shows what each shop is **right now**, worked out by the same code that customers get, with filters for shops
that are closed, closed for days, and open but not answering. A business's page has its week, special days, time zone, the
orders it missed, and every change of its hours with who made it. Only KIOSK sets the time zone. A suspension always wins: a
shop can't open itself again. How long before closing a shop says “closing soon”, and whether orders for later exist at all, is under
Settings, Opening hours.

## Orders for someone else

Orders has the views For someone else, Gifts and Recipient has a problem, and finds an order by who receives it. The order shows both
people, each SMS and each change of address. Safety → Orders for others shows unusual patterns: one buyer with many new people, one
recipient with many buyers, repeated failed deliveries. Marking one as looked at, seeing a number and correcting an address each
need a reason and are written to the audit log.

## Risks looked at

| Risk                                 | What stops it                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Staff move money alone               | Second person above a limit; the ledger only takes new entries                                                      |
| A refund or message goes out twice   | One row for each refund and each person’s copy, claimed in the database                                             |
| A stolen staff session               | Password and authenticator, 8 hours, a key that changes every 10 minutes, Active sessions, lock after 5 wrong tries |
| A price typed wrongly                | Preview, a stop on loss-making delivery, second person, start time, going back. Old orders keep theirs              |
| A country is seen by the wrong staff | Each member of staff has a list of countries, applied to every query                                                |
| A signal is taken as guilt           | Signals open a case for a person to read. They never restrict anyone                                                |
| A message reaches the wrong people   | The count is made by the server, shown before sending, and has to match when it is sent                             |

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

1. Take a backup. Migrations `0002` to `0007` only add tables, columns and rules.
2. Deploy the API first, which applies the migrations, and then the console. The new console needs the new API.
3. Create the first super admin with `dist/create-admin.js`, as the deployment guide shows. They invite the second, a
   different person, under Administration.
4. Read Permissions and Approvals once, and change what doesn’t suit you.

## What it doesn’t do

- **WhatsApp and email to customers** aren’t connected, and Messaging says so. SMS works once Africa’s Talking keys are set.
- **There is no inbox in the apps.** Someone with notifications off gets a message only by SMS. The count says so.
- **Monitoring covers only what KIOSK measures itself**: the database, response times since the API started, scheduled
  work, payments, payouts and backups. It can’t see the server’s disk, or notice that KIOSK itself is down: use the
  heartbeat addresses in the deployment guide for that.
- **No assisted view of a customer’s screen.** Asking customers to read out a code would teach them to do so for
  fraudsters. If it is needed, build it so that the customer agrees inside the app.
- **Response times are kept in memory**, so they start again with each release.
