# 10. Expo push in front of Firebase

**Status:** in use · **Reviewed:** 24 December 2026

## The question

The brief names Firebase Cloud Messaging.

## Decision

Send through Expo's push service, which uses FCM on Android and APNs on iPhone. The keys for both are kept by Expo.

## What follows

One API for both phones. One more company between KIOSK and the phone. Urgent news also goes by SMS when push can't reach
someone.

## Change it when

Delivery is unreliable in practice, or notifications need something Expo doesn't pass on. Only `services/notify.ts` would change.
