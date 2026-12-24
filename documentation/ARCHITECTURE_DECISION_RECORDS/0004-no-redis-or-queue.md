# 4. No Redis and no BullMQ

**Status:** in use · **Reviewed:** 24 December 2026

## The question

The brief lists Redis for limits, sessions and cache, and BullMQ for timed work.

## Decision

Limits, sessions and once-only work are in PostgreSQL. Timed work runs in the API process: each run first claims its own record, so a
second process or a restart can't do it twice. Work that must survive a crash is found again by looking at the
records: unconfirmed payments, untold news, unpaid orders.

## What follows

One service less to run, secure, back up and pay for. Limits cost a small write each. Nothing is delayed or retried by a queue, so
every sweeper must be able to run at any time.

## Change it when

There is a second API process: Socket.IO then needs a shared adapter, and Redis is the usual one. Or timed work slows
requests: then run the same image as a separate worker first.
