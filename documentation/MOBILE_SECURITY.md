# Mobile security and privacy audit

Checked on 23 December 2026: the app (Expo 58.1.4, React Native 0.88.2, React 19.3.0), and the API it talks to. This was
a review of the code with automated tests, by the people who build KIOSK. It isn't an outside penetration test.

One CRITICAL and four HIGH findings came up. All five are fixed. No way was found to reach someone else's account or to
get an order marked paid without paying.

## Findings

| #   | Level         | Finding                                                                                                                                            | State                                                                                                                         |
| --- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 0   | CRITICAL      | The finished Android app closed the moment it opened. The build tool removed a constructor that a library needs, and only a release build shows it | Fixed in `packages/utilities/expo/android-release.cjs`. A release build is now opened on an emulator whenever the app changes |
| 1   | HIGH          | A rider **offered** a job could read the customer's exact map point and landmark, and still could after the delivery                               | Fixed. Before and after, only the estate and a point rounded to about 1 km                                                    |
| 2   | HIGH          | One sign-in key lasted 30 days and never changed, so a stolen one worked for up to a month                                                         | Fixed. The key lasts 30 minutes and is swapped. Using an old one again ends the session and is recorded                       |
| 3   | HIGH          | Product photos were served as uploaded: full size, with anything the camera wrote inside, such as where a shop owner's phone was                   | Fixed on the server, and again on the phone before sending                                                                    |
| 4   | HIGH          | A customer could be told the same thing several times when orders shared a trip                                                                    | Fixed. Each person hears of each step once                                                                                    |
| 5   | MEDIUM        | A signed-out phone went on receiving that account's notifications                                                                                  | Fixed                                                                                                                         |
| 6   | MEDIUM        | A live tracking connection stayed open after signing out, after deleting an account, and for a rider who handed a job back                         | Fixed. Cut at once, and checked again every minute                                                                            |
| 7   | MEDIUM        | A shop could see a customer's phone number, landmark and building for ever                                                                         | Fixed. Hidden 7 days after the order closes                                                                                   |
| 8   | MEDIUM        | A rider who said no to sharing location was shared again after reopening the app                                                                   | Fixed. The choice is remembered, and ends if permission is taken away in the phone's settings                                 |
| 9   | MEDIUM        | Android could copy the app's data to the owner's Google account, and the basket stayed on the phone after signing out                              | Fixed. Backups are off; signing out clears the basket, saved pages, half-written products and place                           |
| 10  | MEDIUM        | Android notifications were sent to a channel the app never made                                                                                    | Fixed                                                                                                                         |
| 11  | MEDIUM        | A lost phone could be signed out only from that phone                                                                                              | Fixed. Account → Permissions and data → Sign out other phones. A new sign-in also alerts the phone already in use             |
| 20  | MEDIUM        | On Android the keyboard could cover the button at the bottom of a page, such as "Send code"                                                        | Fixed for pages and pop-up sheets. Seen working when signing in                                                               |
| 21  | LOW           | The Android app asked for three permissions it doesn't use: running in the foreground, biometrics and fingerprint                                  | Fixed. Blocked in the build                                                                                                   |
| 22  | MEDIUM        | Connected but not getting through to KIOSK, the app showed saved prices as if they were current                                                    | Fixed. A bar says so. The server always worked out the real price when ordering                                               |
| 12  | LOW           | Two quick taps could send a rider two M-Pesa prompts for cash they hold                                                                            | Fixed. One every 5 seconds                                                                                                    |
| 13  | LOW           | A shop could finish its own delivery with one tap, and unsaved changes were lost without asking                                                    | Fixed. Both ask first                                                                                                         |
| 14  | LOW           | An unknown link opened Expo's own error page, with a list of every page in the app                                                                 | Fixed. KIOSK's own page, and no list                                                                                          |
| 15  | LOW           | Notifications named the pharmacy, which can show on a locked phone                                                                                 | Fixed. They say "the shop"                                                                                                    |
| 16  | LOW           | `npm audit` reports 2 high and 6 moderate problems in packages under Expo and `react-native-svg`                                                   | Open. None of that code is in the finished app: checked in the bundle. It runs only while building. Update when Expo does     |
| 17  | LOW           | Customers whose orders share a trip can follow the rider while they are still at an earlier customer's door                                        | Open. They see a dot on a map, no name or address. Hiding it would make the wait look broken                                  |
| 18  | INFORMATIONAL | The app doesn't pin certificates, or look for rooted phones                                                                                        | Left out on purpose. A wrong pin locks everyone out, and the server trusts nothing the phone says anyway                      |
| 19  | INFORMATIONAL | Signing in relies on SMS, which someone who takes over the SIM can read                                                                            | Inherent to phone sign-in. An alert goes to the phone already in use, and payouts go only to the number that staff approved   |

## What was checked

"Test" means it runs in CI on every change.

| Area                                                                                                                                                               | Result                                                                                                                                         | Where                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| **1. Signing in**: new numbers get the customer role only, one account when two sign-ins race, expired and unknown sessions refused                                | Pass                                                                                                                                           | `auth.test.ts`                              |
| **2. Codes**: 5 tries even in parallel, 5 minutes, 30 seconds between codes, 5 an hour, the same answer whether a number exists or not                             | Pass                                                                                                                                           | `auth.test.ts`                              |
| Many people behind one address (Kenyan networks share them)                                                                                                        | Pass. 100 codes and 300 checks an hour, and past that only unknown devices with a bad record are refused. Unchanged, like the per-number limit | `auth.test.ts`                              |
| **3. Keys**: stored hashed on the server and only in the keychain on the phone, swapped once for many requests, safe if an answer is lost, replay ends the session | Pass                                                                                                                                           | `sessions.test.ts`, `session.test.ts`       |
| **4. Roles**: every route without a session, and with the wrong role                                                                                               | Pass. The list is made from the routes, so a new one can't be forgotten                                                                        | `security.test.ts`, `roles.test.ts`         |
| **5–7. Other people's records**: customers, shops and riders                                                                                                       | Pass. They answer like records that don't exist                                                                                                | `security`, `privacy`, `delivery`, `orders` |
| **8. Location**: rounded until needed, only while online, never in the background                                                                                  | Pass. Background location is blocked in the Android build                                                                                      | `delivery.test.ts`, `check-apk.sh`          |
| **9. Payments**: amounts from the database, paid only after STK Query, forged and wrong callbacks                                                                  | Pass, against a stand-in for Safaricom                                                                                                         | `payments.test.ts`, `finance.test.ts`       |
| **10. Paying twice**: two taps, repeated callbacks, both prompts paid, a lost answer                                                                               | Pass                                                                                                                                           | `payments`, `orders`, `offline`             |
| Refunds, payouts and commission can't be changed from the app; ledger entries can't be edited or deleted                                                           | Pass                                                                                                                                           | `finance.test.ts`                           |
| Injection, prototype changes, unknown fields, too large requests, wrong file types                                                                                 | Pass                                                                                                                                           | `security.test.ts`, `delivery.test.ts`      |
| Errors never show stack traces, database messages or settings                                                                                                      | Pass                                                                                                                                           | `security.test.ts`, `ops.test.ts`           |
| Identity documents: private, signed links for 5 minutes, verification staff only, each view recorded                                                               | Pass                                                                                                                                           | `delivery.test.ts`, `console.test.ts`       |
| Nothing secret in the finished app, no unencrypted traffic, no unneeded permission                                                                                 | Checked on the compiled app                                                                                                                    | `scripts/check-apk.sh`                      |
| **11, 12. Losing the connection**: an order, payment or delivery is never shown as done without the server's answer                                                | Pass                                                                                                                                           | `offline.test.ts`, emulator                 |
| **13. Photos**: made smaller, hidden details removed, two sizes                                                                                                    | Pass                                                                                                                                           | `delivery.test.ts`                          |
| **14, 15. Long lists and searching**                                                                                                                               | Measured in [MOBILE_PERFORMANCE.md](MOBILE_PERFORMANCE.md)                                                                                     | `phone-check.mjs`, `measure.ts`             |
| **16, 17. The basket and checkout** come back after closing the app, and a second try gives the same order                                                         | Pass                                                                                                                                           | `offline.test.ts`, emulator                 |
| **18. Notifications**: open only plain KIOSK pages, none sent twice                                                                                                | Pass. Real delivery to a phone is untested                                                                                                     | `offline.test.ts`, `delivery.test.ts`       |
| **19, 20. Little memory, and a crash**                                                                                                                             | Pass on an emulator: carries on, comes back signed in with its basket, and reports the crash                                                   | `phone-check.mjs`                           |

## What someone can do about their own data

- Read what each permission is for, and open the phone's settings from there.
- Type an address instead of sharing location. Refuse notifications and get SMS.
- Sign out every other phone.
- Delete the account, in the app or at `/delete-account`. Personal details go within 30 days.

## What stays on the phone

| What                                                                 | Where                 | Until                           |
| -------------------------------------------------------------------- | --------------------- | ------------------------------- |
| Sign-in keys, and a random id for this phone                         | Keychain or Keystore  | Keys until signing out          |
| Name, number and roles; the basket; the chosen estate                | The app's own storage | Signing out                     |
| Shops and menus, which are public. For a rider, the delivery in hand | The app's own storage | A day, or the delivery finishes |
| A half-written product                                               | The app's own storage | Saved, discarded or signed out  |

Orders, addresses, sales and earnings are never written to it.

## Crash reporting

- Errors in the app's own code go to `/v1/crashes`, with numbers, emails and keys removed.
- Each start sends counts only, to `/v1/app-starts`: how long it took, whether the last run ended by itself, and how many
  requests failed. That also catches crashes the app's own code never sees. **System health** in the console shows them by
  version, and opens a problem when under 99.5% of 200 or more uses ended well.
- For where in Android or iOS a crash happened, use **Android vitals** in Play Console and **Crashes** in App Store Connect.
  Both are free and need nothing in the app.
