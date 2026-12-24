# 8. A payment is believed only after KIOSK asks

**Status:** in use · **Reviewed:** 24 December 2026

## The question

Providers send a callback when money moves. Anyone who learns the address could send one.

## Decision

A callback is a hint. KIOSK then asks the provider itself, and checks amount and currency. The phone app is never believed. Payments KIOSK can
name itself are saved before the provider is asked.

## What follows

A lost, late, repeated or forged callback changes nothing. Three limits: Daraja names its own payments, so if its first
answer is lost, the money shows up as unmatched for staff. Airtel's check doesn't repeat the amount, so KIOSK uses what it asked
for. B2C and B2B results can't be asked for, so they are believed only if the secret address, request, conversation and
amount all match.

## Change it when

A provider offers signed callbacks **and** no way to ask.
