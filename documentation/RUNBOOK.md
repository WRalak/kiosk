# Runbook

Errors shown to people carry a `requestId`. Search the API log for it. Logs never hold codes, PINs or tokens.

The console's **System health** page shows what is broken now. The same problems are sent to `ALERT_WEBHOOK_URL`, and
critical ones by SMS to `ALERT_PHONES`. Each is told once, and again when it is over.

| Problem                                   | Do this                                                                                                                                                                                                                                                   |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer paid, order still says waiting   | Console → M-Pesa → find the payment → **Ask Safaricom**. It also checks by itself after 2 minutes. If there is no payment, the money went to another number or Till                                                                                       |
| Money arrived for no order                | Console → M-Pesa → Unmatched → **Match** or **Send back**                                                                                                                                                                                                 |
| Payout is unknown                         | Look for it on the Safaricom statement. Console → Payouts → record it as paid with the receipt, or as not paid. **Never prepare another one first**                                                                                                       |
| Payout failed                             | Read the reason. Fix the Till, or the float, then try again from Payouts. The money stays in the balance                                                                                                                                                  |
| All prompts fail                          | Check Safaricom's status, then the key, passkey and shortcode. Turn on cash on delivery meanwhile. Orders waiting for payment close after 30 minutes and nobody is charged                                                                                |
| Trial balance isn't zero                  | This should be impossible. Stop approving payouts, export the ledger, and call a developer. Don't edit the database                                                                                                                                       |
| Codes don't arrive by SMS                 | Check Africa's Talking credit and sender name. A number can ask 5 times an hour. If the audit log shows sign-ins refused, see the next row                                                                                                                |
| Someone says they can't sign in           | Search the audit log for "Refused sign-in". A number with 30 wrong codes in a day, or a device with 25 wrong codes or 10 numbers, waits until those are a day old. The phone a person last used still works. Nobody is refused for a shared address alone |
| Customers say delivery isn't available    | Console → Overview says which distances are refused. Settings → Delivery margin and subsidies: check the budget isn't used up                                                                                                                             |
| Nobody takes an order                     | Only online riders within 8 km see it, and cash orders need room under the rider's cash limit. Console → Riders shows who is online: call them. If nobody can go, cancel the order                                                                        |
| A rider accepted and never came           | Call them. Console → Orders → the order → **Find another rider**. They are signed off, and others are offered it at once. After they have collected it this isn't possible: call, or cancel the order                                                     |
| A shop doesn't answer a paid order        | Call the shop. If it can't, cancel the order and approve the refund. Settings → Checkout can close such orders after a time you choose                                                                                                                    |
| Rider can't finish a drop without the PIN | The customer reads it from the app. If they can't, the rider finishes with a photo instead, and the order is flagged for staff to look at. Nobody can look the PIN up                                                                                     |
| Staff member lost their phone or password | Console → Settings → their name → **New password**. That gives a new password and authenticator key and signs them out                                                                                                                                    |
| The only super admin is locked out        | Wait 15 minutes after 5 wrong tries. If the phone is lost, create another super admin with `dist/create-admin.js`                                                                                                                                         |
| Staff member leaves                       | Console → Settings → switch them off. It works at once                                                                                                                                                                                                    |
| Login or session secrets leaked           | Change `ADMIN_SERVICE_TOKEN` and `ADMIN_SESSION_SECRET` on both servers and restart. Changing `SESSION_PEPPER` signs everyone out **and** makes every authenticator key unusable: recreate staff logins afterwards                                        |
| Daraja secrets leaked                     | Change them in the Daraja portal first, then here. Change `MPESA_CALLBACK_SECRET` too; prompts already sent are confirmed by STK Query                                                                                                                    |
| Someone asks for their data to be deleted | They do it in the app or at `/delete-account`. Personal data goes within 30 days; payment records stay for the legal period                                                                                                                               |
| Suspected fraud                           | Suspend the account and hold its payouts, both from its page in the console. Then read the audit log in Compliance                                                                                                                                        |

## The site is down

1. Look at System health, or `https://api.your-domain/health/ready`. **503** means the API is up and the database isn't.
2. On the server, see what is running and what it says:

```bash
cd /srv/kiosk && docker compose --env-file deploy.env ps
```

```bash
cd /srv/kiosk && docker compose --env-file deploy.env logs --since 15m api console proxy
```

3. If it started with an update, go back one version:

```bash
cd /srv/kiosk && ./deploy.sh --back
```

Payments taken while the API is down aren't lost: it asks Safaricom about each one when it is back.

## Getting data back

`backup.sh` runs every 6 hours, so up to 6 hours can be lost. If you use a managed PostgreSQL, also turn on its
point-in-time recovery and prefer that.

Practise this each month. It opens the backup next to the live database, checks the ledger, and removes the copy:

```bash
cd /srv/kiosk && ./restore.sh backups/kiosk-<time>.dump.gpg
```

For real:

1. Stop the API, so nothing new is written: `docker compose --env-file deploy.env stop api`
2. Restore and keep the copy. It prints the new database's name. The live database isn't touched:

```bash
cd /srv/kiosk && ./restore.sh backups/kiosk-<time>.dump.gpg --keep
```

3. Put that name in `DATABASE_URL` in `api.env`, let the API's own user in if it has one (`restore.sh` prints how), and start: `docker compose --env-file deploy.env up -d --wait`
4. Payments made after the backup exist at Safaricom but not here. Compare the statement line by line **before**
   approving any payout, and match or refund what is missing.

## The ledger check

It runs every hour. To run it by hand, for any number of days:

```bash
cd /srv/kiosk && docker compose --env-file deploy.env exec api node dist/reconcile.js --days 90
```
