# 7. A ledger row holds both sides

**Status:** in use · **Reviewed:** 24 December 2026

## The question

Double entry can be a transaction with several lines, or a row that names a debit account, a credit account and one amount.

## Decision

One row with both sides. Several rows that belong together are written in one database transaction, and share the order.

## What follows

A row can't be out of balance, so the books always add up to zero. A person reads several rows to see one sale. The relational
design uses header and lines, because there the database can check that lines balance.

## Change it when

The move to PostgreSQL. Each row becomes a header and two lines, keeping its key.
