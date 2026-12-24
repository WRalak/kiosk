# 13. Keep the order states, and map the brief's to them

**Status:** in use · **Reviewed:** 24 December 2026

## The question

The brief lists 18 states that mix the order, its payment and its refund.

## Decision

Keep ten order states, and separate states for payment, refund and trip. An order can be on its way **and** have a refund waiting.
[ORDER_STATE_MACHINE.md](../ORDER_STATE_MACHINE.md) maps each of the 18.

## What follows

Renaming them would break the three apps and every saved order for no gain. Reading "paid" means looking at the payment state, not the
order state.

## Change it when

A new version of the API is made for another reason.
