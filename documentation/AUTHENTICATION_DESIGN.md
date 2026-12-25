# Authentication and access

[Both sign-ins, drawn](diagrams/authentication.md). Checking who someone is happens in [`services/otp.ts`](../apps/backend/src/services/otp.ts),
[`accounts.ts`](../apps/backend/src/services/accounts.ts) and [`admin-auth.ts`](../apps/backend/src/services/admin-auth.ts). What they may do is checked in
[`middleware/`](../apps/backend/src/middleware).

## Phone and code

| Rule                 | Value                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------- |
| Numbers              | Written any way people write them (07…, 01…, +254…), checked for the country, saved one way        |
| Code                 | 6 random digits, saved only as a keyed hash                                                        |
| Lasts                | 5 minutes, 5 tries. The try is counted before the code is compared, so parallel guesses don't help |
| Another code         | After 30 seconds, 5 an hour for each number                                                        |
| A new number         | Gets the customer role, and nothing else                                                           |
| What the answer says | The same, whether the number has an account or not                                                 |
| Test code `246810`   | Refused when `KIOSK_ENV` is `production`                                                           |

These are fixed in code, not settings, so nobody can weaken them by accident.

## Sessions

- Two random 256-bit keys. The **token** works for 30 minutes. The **refresh token** swaps for a new pair, up to 30 days. The backend saves only hashes.
- If the answer to a swap is lost, the old key works again until the new one is used. After that, using it means somebody copied it: the session ends and it is
  written down.
- On the phone both are in the keychain (`expo-secure-store`). Android's cloud backup of them is off.
- Signing out, "Sign out other phones", deleting the account and being removed all work at once, also for open live connections.
- One account works in all three apps. Each app asks for its own role and has its own session.

## What each person may do

Every request, in this order: a valid session → the active role fits the route → the role is approved → for shops, the staff record and its permission → for
riders, the trip is theirs. All of it is read from the database each time.

| Shop role         | orders | sales | products | inventory | promotions | profile | staff |
| ----------------- | ------ | ----- | -------- | --------- | ---------- | ------- | ----- |
| Owner             | ✓      | ✓     | ✓        | ✓         | ✓          | ✓       | ✓     |
| Manager           | ✓      | ✓     | ✓        | ✓         | ✓          | ✓       |       |
| Cashier           | ✓      | ✓     |          |           |            |         |       |
| Order manager     | ✓      |       |          |           |            |         |       |
| Inventory manager |        |       | ✓        | ✓         |            |         |       |

## Staff

Email, password (argon2) and an authenticator code that works once. A new account, or one given a new password, sets up
its authenticator on the sign-in page: for 24 hours, and only until the first sign-in, the password shows a new key. Each
look replaces the key and is recorded, and wrong tries count towards the same lock. On a developer's own computer `ADMIN_SKIP_CODE`
turns the code off; the API refuses to start with it anywhere else. Five wrong tries lock the account for 15 minutes. A session lasts 8 hours, in a
sealed cookie that page scripts can't read. There is no public demo account.

A **section** lets someone open a page. A **power** lets them act on money, people or trips:

| Power               | Roles                                                   |
| ------------------- | ------------------------------------------------------- |
| `prices`, `staff`   | Super admin                                             |
| `payouts`, `ledger` | Super admin, finance                                    |
| `refunds`           | Super admin, finance, operations                        |
| `cash`              | Super admin, finance, rider operations                  |
| `tills`             | Super admin, verification                               |
| `suspend`           | Super admin, operations, verification, rider operations |
| `dispatch`          | Super admin, operations, support, rider operations      |

Both tables are in [`constants.ts`](../packages/shared-types/src/constants.ts). The console only hides buttons; the API decides. Staff also work only in the countries they were
given.

**One thing to decide:** anyone who can open Orders can cancel one, and that includes finance. The access table you gave allows it. If it shouldn't, make it a
power like the others.

## Spotting abuse

Limits stay at 5 codes an hour and 5 tries a code for each number, with 30 seconds between codes. On top of those,
`services/sign-in-guard.ts` looks at the number, a random id the app makes for its device, and how earlier codes were
used:

| Signal                                                                                                                                   | What happens                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 30 wrong codes for one number in a day                                                                                                   | Refused                                                             |
| 25 wrong codes from one device in a day                                                                                                  | Refused                                                             |
| An eleventh number from one device in a day                                                                                              | Refused                                                             |
| Past 100 codes or 300 checks an hour from one address, **and** the device has never signed in, **and** under 30% of codes there get used | Refused                                                             |
| A device that has signed in to this number in the last 90 days                                                                           | Always passes these checks, so an attacker can't lock the owner out |

The first refusal from each source each day goes to the audit log, and the console's overview counts them. The device id
can be faked, so it only adds to other signals. The website sends none. Someone with a **new** phone whose number is
under attack may have to wait up to a day; the phone they used before still works. A ceiling of 3,000 requests a minute
from one address remains across the whole API, only to survive a flood.
