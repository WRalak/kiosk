# 2. Express with one small route helper, not NestJS

**Status:** in use · **Reviewed:** 24 December 2026

## The question

NestJS gives modules, dependency injection, guards and OpenAPI. KIOSK's backend is Express 5 with 177 routes.

## Decision

Stay with Express. `Api.route()` in [`route.ts`](../../apps/backend/src/http/route.ts) already gives each route one definition: its checks, its
request and response shapes, and its OpenAPI entry. `deps` is passed in, so tests replace M-Pesa, SMS and storage without a
container.

## What follows

Boundaries that a framework would suggest are kept by a test instead:
[`architecture.test.ts`](../../apps/backend/test/architecture.test.ts) fails on circles, on a service that uses a route, and on a second
writer of money.

## Change it when

Several teams work in the backend and need a shared, well-known structure more than they need less code.
