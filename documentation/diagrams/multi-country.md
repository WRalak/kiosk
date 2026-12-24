# Countries

```mermaid
flowchart TB
  req[Request] --> who{Signed in?}
  who -->|yes| acc[The person's own country.<br/>The header is ignored]
  who -->|no| hdr[X-Country header]
  who -->|staff| sw[The country they switched to,<br/>if they are allowed in it]
  acc & hdr & sw --> open{Open?}
  open -->|no| no[403 COUNTRY_CLOSED]
  open -->|yes| here["here() — kept for the whole request"]
  here --> facts[Fixed facts in countries.ts:<br/>currency, clock, phone numbers, ways to pay, law]
  here --> set[Settings of that country:<br/>fees, pay, limits, languages. By version]
  here --> gw{"gateways['airtel:UG'] …"}
  here --> q[Every query and every new record<br/>gets this country, in one place]
  q --> db[(One database)]
  gw -->|keys set| prov[Provider]
  gw -->|no keys| off[That way to pay isn't offered]
```

Only Kenya is open. A country opens when staff sign five checks, its settings and neighbourhoods exist, and a provider has
keys.
