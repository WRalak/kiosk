# Infrastructure architecture

[Drawn](diagrams/deployment.md). Step by step: [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md). Settings: [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md). When something breaks:
[DISASTER_RECOVERY.md](DISASTER_RECOVERY.md).

> **None of this exists yet.** The images, scripts and workflows were tried on a test machine. There is no server, domain, bucket or store account.

## What gets deployed

| Program                 | As                                                        | To                              | Own release                               |
| ----------------------- | --------------------------------------------------------- | ------------------------------- | ----------------------------------------- |
| Backend                 | `kiosk-api` image, Node 22, not root, no extra rights     | One server for each environment | Yes                                       |
| Console and public site | `kiosk-console` image                                     | The same server                 | Yes: `deploy.sh` takes a version for each |
| Three apps              | EAS builds, each with its own project, id and signing key | App Store, Google Play          | Yes                                       |
| Database                | Managed PostgreSQL 17, with a standby                     | In or near Kenya's network      | –                                         |
| Files                   | Two private buckets: files, and backups with another key  | R2 or S3                        | –                                         |
| HTTPS                   | Caddy, which gets its own certificates                    | The same server                 | –                                         |

## Three environments

Development, staging and production share nothing: not a database, bucket, key, secret or M-Pesa shortcode. `KIOSK_ENV` decides what is allowed. Staging accepts the test code and holds
made-up people only. Production refuses the test code, simulated payments, sandbox keys, the placeholder phone number and starting without a needed setting.

## How a version goes live

1. A push runs every check, on a real PostgreSQL, and builds both images.
2. A person starts **Deploy** and picks the environment. Set `production` in GitHub to need a second person's approval.
3. On the server, `deploy.sh` backs up, migrates, starts, and waits for `/health/ready`.
4. If it isn't healthy, the version before comes back by itself. `deploy.sh --back` does the same by hand.

Apps can't be taken back. Release to a small share first, watch crashes by version on System health, then to everyone. A build made for the store is tried on an emulator first.

## Costs to expect

Prices change, so these are what to ask for, not a quote: one server with 2 to 4 GB for each environment; a paid PostgreSQL plan with point-in-time recovery for production; storage by the gigabyte; SMS for
each sign-in and urgent message, **likely the largest**; Safaricom's charges; one Apple and one Google developer account; an uptime check. KIOSK needs no Redis, queue, routing
service, error service or search service.

## Secrets

- They live only in `*.env` files on the server, readable by root, and in GitHub's protected environments. Never in Git: every push searches all commits.
- Every example file has names and explanations, and no values.
- Everything named `EXPO_PUBLIC_…`, and the Android map key, can be read by anyone with the app. Limit the map key to the apps' ids and signatures at Google.
- The list of every setting, which are secret, and what each does: [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md).

## Watching it

`/health` says the process is up, `/health/ready` that the database answers too. The backend looks at itself each minute and tells a chat channel and phones. An outside service must watch
from outside, because a stopped server is silent. [RUNBOOK.md](RUNBOOK.md) says what to do about each problem.
