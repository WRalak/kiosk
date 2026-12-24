# Finding a rider

```mermaid
flowchart TB
  A[Shop marks the order ready] --> B{Another offered trip from this shop<br/>with a drop within 3 km and room for one more?}
  B -->|yes| C[Joins it. Nearest drop first. Pay is worked out again]
  B -->|no| D[New trip: distance, pay and cash to collect]
  C & D --> E[Push to the 10 nearest online riders within 8 km]
  E --> F{Rider's phone lists it if they are online, not suspended,<br/>haven't declined it and have room under their cash limit}
  F -->|decline| E
  F -->|accept| G{Still offered?<br/>One atomic update decides}
  G -->|no| H[Another rider has taken this job]
  G -->|yes| I[Every order on it: rider_assigned.<br/>An index allows a rider one trip at a time]
  I -->|hands it back| E
  I -->|45 min and not collected| W[Critical alert to staff] --> U[Staff: find another rider.<br/>The first is signed off and not offered it again] --> E
  I -->|collects| J[On the way to the first drop]
  J --> K{At the door}
  K -->|customer's PIN| L[Delivered]
  K -->|PIN fails 5 times, or no PIN| M[Photo proof, flagged for staff] --> L
  K -->|can't deliver| N[Failed, with a reason. 60 for the rider.<br/>Order cancelled, stock back, refund if paid]
  L & N --> O{Another drop?}
  O -->|yes| J
  O -->|no| Q[Pay worked out from what happened and booked once]
  E -->|15 min and no rider| X[Warning to staff]
```
