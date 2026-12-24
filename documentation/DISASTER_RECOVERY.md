# Disaster recovery

The commands are in [RUNBOOK.md](RUNBOOK.md#getting-data-back). This page says what can be lost, and what to do in which order.

|                       | With `backup.sh` only                                     | With a managed database's point-in-time recovery |
| --------------------- | --------------------------------------------------------- | ------------------------------------------------ |
| Most that can be lost | 6 hours                                                   | Minutes, as the provider promises                |
| Time to be back       | Under an hour is the aim. **Not measured with real data** | The same                                         |

**Use point-in-time recovery in production.** Six hours of orders and payments is too much to lose, and too much to put back by hand.

## What is copied

| What                                                           | How                                                                | Where                                                                                                                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Database                                                       | `backup.sh` every 6 hours, encrypted before it touches the disk    | The last 12 on the server, and a separate bucket with a key that can't delete                                                               |
| Photos and documents                                           | Turn on versioning in the bucket. **Nothing in KIOSK copies them** | The storage provider                                                                                                                        |
| Settings: `api.env`, `console.env`, `backup.env`, `deploy.env` | By a person, into a password manager                               | **Without `BACKUP_PASSPHRASE` no backup opens. Without `SESSION_PEPPER` everyone must sign in again and staff need new authenticator keys** |
| Code and images                                                | Git and ghcr.io                                                    | GitHub                                                                                                                                      |
| App signing keys                                               | EAS                                                                | Expo. Also download the Android key and keep it                                                                                             |

A restore was tried on a test server: backup, restore beside the live database, ledger check, all good. **It has never been tried with production data, because there is none.** Practise it
before launch, then each month.

## What to do

| What happened          | First                                                                                               | Then                                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| A bad version          | `deploy.sh --back`                                                                                  | Find the cause on staging                                                                                                             |
| The server is gone     | New server, `DEPLOYMENT_GUIDE.md` steps 1 to 3 with the saved settings, move the DNS records        | The database and files are elsewhere, so nothing is lost                                                                              |
| The database is gone   | Restore to a new one. Compare with Safaricom **before approving any payout**                        | Match or refund payments made since the backup                                                                                        |
| Wrong data was written | Don't restore everything. Ledger mistakes get a reversing row; the rest is corrected in the console | Restore a copy beside it to compare                                                                                                   |
| Safaricom is down      | Turn on cash on delivery. Unpaid orders close by themselves                                         | Payments are asked about again when it is back                                                                                        |
| SMS is down            | People already signed in aren't affected. Nobody new can sign in                                    | Call Africa's Talking. **There is no second SMS provider** (P2)                                                                       |
| A secret got out       | Change it where it was made, then on the server                                                     | [RUNBOOK.md](RUNBOOK.md) says what each change does                                                                                   |
| Someone got in         | Stop the API. Keep logs, the audit log and a backup as they are                                     | Change every secret, end all sessions, call a lawyer: Kenya's Data Protection Act gives 72 hours to report personal data that got out |
| GitHub or Expo is down | The running service isn't affected                                                                  | Build by hand if it can't wait: `DEPLOYMENT_GUIDE.md`                                                                                 |

Tell customers in plain words what works, what doesn't, and that their money is safe only if you have checked that it is.
