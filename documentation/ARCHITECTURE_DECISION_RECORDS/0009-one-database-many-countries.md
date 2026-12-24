# 9. One database, with the country on every record

**Status:** in use · **Reviewed:** 24 December 2026

## The question

Each country could have its own database or its own copy of KIOSK.

## Decision

One database. [`country.ts`](../../apps/backend/src/country.ts) adds the country to every new record and every query, in one place.

## What follows

A forgotten filter can't mix two currencies. Personal data of every country is in one region: a lawyer must say whether that is
allowed before each one opens.

## Change it when

A country's law needs its data at home. The same image can then run there with its own database.
