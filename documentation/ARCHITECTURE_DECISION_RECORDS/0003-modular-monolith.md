# 3. One backend, in separable parts

**Status:** in use · **Reviewed:** 24 December 2026

## The question

33 areas of work could be many services. Orders, stock, payments and the ledger must change together or not at all.

## Decision

One program, one database, clear parts ([BACKEND_MODULES.md](../BACKEND_MODULES.md)). A transaction covers what separate services would need a
saga for.

## What follows

A fault can stop everything, so the proxy, health checks, automatic rollback and alerts matter. All parts are released together.

## Change it when

A part needs its own scale or its own release rhythm. The order to take them out: live tracking, then notifications, then
photos. They hold no money and already sit behind one file each. The ledger, orders and payments go last, together, or never.
