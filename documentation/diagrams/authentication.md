# Authentication

## Phone apps

```mermaid
sequenceDiagram
  actor P as Person
  participant App
  participant API
  participant DB as PostgreSQL
  participant SMS as Africa's Talking
  P->>App: 0712 345 678
  App->>API: POST /v1/auth/otp, X-Device-Id
  API->>DB: 30 s since the last? under 5 this hour? not being abused?
  API->>DB: save only a keyed hash, for 5 minutes
  API->>SMS: the 6 digits
  P->>App: types them
  App->>API: POST /v1/auth/verify, naming the app
  API->>DB: count the try first, then compare
  alt wrong, or the 6th try
    API-->>App: 400 WRONG_CODE
  else right
    API->>DB: delete the code, save hashes of two new keys
    API-->>App: token (30 min) and refresh token (30 days)
    App->>App: keep both in expo-secure-store
  end
  App->>API: any request with the token
  API->>DB: session, active role, grant approved, staff record: read every time
  Note over App,API: after 30 minutes
  App->>API: POST /v1/auth/refresh
  alt this refresh token was already swapped and its successor used
    API->>DB: end the session: somebody copied it
    API-->>App: 401
  else
    API-->>App: a new pair
  end
```

## Staff

```mermaid
sequenceDiagram
  actor S as Staff
  participant C as Console server
  participant API
  S->>C: email, password, authenticator code
  C->>API: POST /v1/admin/auth/sign-in with the service token
  API->>API: argon2, then TOTP. Each code works once. 5 failures lock for 15 minutes
  API-->>C: staff session, 8 hours
  C-->>S: sealed cookie: httpOnly, Secure, SameSite=strict
  S->>C: open a page or press a button
  C->>API: service token and staff session
  API->>API: section allowed? power allowed? country allowed?
  alt no
    API->>API: write it to the audit log
    API-->>S: a real 403
  else yes
    API->>API: do it, and write who did it
    API-->>S: the page
  end
```
