# 12. Straight-line distance, with no routing service

**Status:** in use · **Reviewed:** 24 December 2026

## The question

Fees and rider pay depend on distance. A routing service costs money on every quote and must be reachable at checkout.

## Decision

Measure in a straight line, on both sides: what the customer pays and what the rider earns. Maps are only drawn, never asked for
distances.

## What follows

Checkout never waits for another company. **A creek or a bridge makes the ride longer than the fee assumes**: Nyali and Likoni are
the examples. Staff can add an extra charge for a neighbourhood.

## Change it when

Real trips show that riders often go much further than they are paid for. Then add one factor for each
neighbourhood before a routing service.
