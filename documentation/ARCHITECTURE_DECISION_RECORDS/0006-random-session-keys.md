# 6. Random session keys, not JWTs

**Status:** in use · **Reviewed:** 24 December 2026

## The question

A JWT needs no database look-up. It also can't be taken back before it ends.

## Decision

Two random 256-bit keys, stored only as keyed hashes. One works for 30 minutes, the other swaps for a new pair and lasts 30
days. Session, role and staff record are read again on every request.

## What follows

Removing a cashier or suspending a rider works on their next tap. Each request costs a few indexed reads: 95% of answers
still took under 53 ms on one computer.

## Change it when

Those reads become the slowest part of a request. Then keep them for a few seconds, not longer.
