# 11. An error list of its own, not Sentry

**Status:** in use · **Reviewed:** 24 December 2026

## The question

The brief names Sentry.

## Decision

Errors from the backend, console and apps go to KIOSK's own API. Numbers, addresses and keys are taken out, and they delete
themselves after 14 days. Logs are structured JSON (`pino`) with a request id.

## What follows

No personal data goes to another company, and nothing to pay. Less detail: no recordings, no grouping by release beyond a version
number. An outside service must still notice when the API itself stops.

## Change it when

Finding causes takes too long. `deps.report()` is the only place to connect it.
