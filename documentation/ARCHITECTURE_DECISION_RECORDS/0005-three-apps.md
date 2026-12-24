# 5. Three apps, one account, one backend

**Status:** in use · **Reviewed:** 24 December 2026

## The question

Customers, shops and riders have different needs, permissions and store pages.

## Decision

Three Expo apps with their own ids, icons, permissions and releases. They share packages for sign-in, API calls, looks and words, and
never each other's pages: a test checks it. The rules live only in the backend.

## What follows

Being a separate app protects nothing by itself. The API checks the role on every request, whichever app sends it. Three store
listings must be kept up to date.

## Change it when

Not expected.
