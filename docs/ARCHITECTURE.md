# Architecture notes

## Requests

`Api.route()` (`apps/api/src/http/route.ts`) defines each endpoint once. It validates the request, runs the
handler, parses the response and generates the OpenAPI entry. Response parsing drops anything the schema doesn't
list, so a hash or PIN can't leak by accident. Request bodies are strict: unknown fields such as `status` or
`businessId` are refused.

## Who may do what

1. `signedIn` looks the session up by token hash and loads the account.
2. `requireRole` checks the session's active role matches the route, then re-reads the role grant.
3. `requireStaff(permission)` re-reads the staff record and checks `STAFF_ACCESS`.

Nothing is cached, so removing a staff member or a role applies to their next request. Business and rider ids come
only from these records, never from the request.

## Admin

`/v1/admin/*` needs the console's service token **and** a staff session, which the API issues after password and
authenticator checks. The staff identity is never a header the console asserts, so a leaked service token alone
gives no access. Sections come from `ADMIN_ACCESS`; refusals are written to `auditLogs`.

## Additions to the brief's data model

| Addition                                                   | Why                                                    |
| ---------------------------------------------------------- | ------------------------------------------------------ |
| `adminSessions`                                            | Staff sessions live in the API, so they can be revoked |
| `adminUsers.failedAttempts`, `lockedUntil`, `lastTotpStep` | The lockout, and using each authenticator code once    |
| `rateLimits`                                               | Sign-in limits that hold across several API servers    |
| `accounts.deletion.purgedAt`                               | Marks an account whose 30-day purge has run            |

## Keys

One secret, `SESSION_PEPPER`, derives separate keys (HKDF) for session hashes, code hashes and authenticator-secret
encryption. Changing it signs everyone out and makes stored authenticator secrets unreadable, so staff would need
new ones.

## Account deletion

Deletion signs out every device, clears name and email, and replaces the phone number so it can be used again. An
hourly job removes the remaining personal data after 30 days. Till, KRA PIN, orders and payments are kept.
