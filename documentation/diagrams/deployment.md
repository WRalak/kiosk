# Deployment

```mermaid
flowchart LR
  dev[Developer] -->|push| gh[GitHub]
  gh --> ci[CI: types, lint, tests on a real PostgreSQL,<br/>builds, secret scan, images]
  gh --> mob[Mobile workflow: three Android release builds,<br/>each tried on an emulator]
  ci -->|Deploy, started by a person| reg[ghcr.io images]
  reg -->|staging: at once| S
  reg -->|production: a reviewer approves| Pr
  subgraph S[Staging server]
    s1[Caddy, console, API, PostgreSQL]
  end
  subgraph Pr[Production server]
    p0[deploy.sh: back up, migrate, start,<br/>wait until healthy, or go back]
    p1[Caddy] --> p2[Console]
    p1 --> p3[API]
  end
  p3 --> pg[(Managed PostgreSQL<br/>standby, point-in-time recovery)]
  p3 --> bucket[(Private bucket)]
  cron[backup.sh, every 6 hours] -->|encrypted| bbucket[(Backup bucket,<br/>another key)]
  eas[EAS Build, started by a person] --> stores[App Store and Google Play:<br/>three listings]
```

The scripts, images and workflows are written, and were tried on a test machine. **No staging or production server exists yet,
and nothing has been sent to a store.**
