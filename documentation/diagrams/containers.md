# Containers

```mermaid
flowchart LR
  subgraph Phones
    C[KIOSK<br/>ke.kiosk.customer]
    B[KIOSK Business<br/>ke.kiosk.business]
    R[KIOSK Rider<br/>ke.kiosk.rider]
  end
  Browser[Staff browser]
  subgraph Server
    P[Caddy<br/>HTTPS]
    A[Console and public site<br/>Next.js, port 3000]
    API[Backend<br/>Express and Socket.IO, port 8787]
    J[Timed work<br/>in the same process]
  end
  DB[(MongoDB<br/>replica set)]
  S3[(Private bucket)]
  C & B & R -->|HTTPS, WebSocket| P
  Browser -->|sealed cookie| P
  P --> A
  P --> API
  A -->|service token and staff session| API
  API --- J
  API --> DB
  J --> DB
  API -->|signed links| S3
  C & B & R -->|send a photo with a signed link| S3
```

Each phone app, the console and the backend is built and released by itself. The console never touches the database.
