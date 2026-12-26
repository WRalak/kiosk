# Store listing

Each app has its own page in each store. The words are in its folder: `store.config.json` for Apple, which
`eas metadata:push` sends, and `store/listing.md` for Google Play.

| App            | Apple name     | Apple category       | For                         |
| -------------- | -------------- | -------------------- | --------------------------- |
| KIOSK          | KIOSK          | Food & Drink         | Anyone ordering             |
| KIOSK Business | KIOSK Business | Business             | Shop owners and their staff |
| KIOSK Rider    | KIOSK Rider    | Business, Navigation | People who deliver          |

**Addresses:** privacy `/privacy`, terms `/terms`, support `/support-kiosk`, deletion `/delete-account`, on your public
domain.

## Pictures

| File                                   | State                                                                                                                                                                              |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App icon, splash, notification icon    | Ready, in each app's `assets`                                                                                                                                                      |
| Google Play feature graphic 1024 × 500 | Ready, each app's `store/play-feature-1024x500.png`                                                                                                                                |
| Phone screenshots                      | **To do**, from the staging build on a real iPhone (6.9") and Android phone. Suggested: home, shop, checkout and tracking; orders, products and day summary; job, map and earnings |

The drawings of shops and food in the apps are stand-ins. **Photographs of real Mombasa shops, food and riders are still
needed**, taken with their written permission.

Tablet screenshots aren't needed: the iOS apps are for iPhone only.

## Apple: App Privacy

The list is for all three. Only the business and rider apps use the camera. In the customer app people can choose a photo
to show what went wrong with an order. Only the customer and rider apps ask for precise
location while in use; the business app asks once, for the shop's place. Leave out what an app doesn't have.

No tracking. All of these are linked to the person and used only for **App Functionality**, matching the privacy
manifest in `app.json`:

Name · Phone number · Physical address · Precise location · Photos · Purchase history · Customer support · User ID ·
Device ID (the notification address, and a random id the app makes to protect sign-in)

**Crash data** and **performance data** (how fast the app opens) are collected too, **not** linked to the person, for App Functionality.

Email is collected only if someone types it in their profile. Add **Email address** if you ask people for it.

## Google Play: Data safety

| Data                                   | Collected | Shared                                                  | Required             | Why               |
| -------------------------------------- | --------- | ------------------------------------------------------- | -------------------- | ----------------- |
| Name, phone, address                   | Yes       | With the shop and rider for the order                   | Yes                  | App functionality |
| Email                                  | Yes       | No                                                      | No                   | App functionality |
| Precise location                       | Yes       | A rider's position, with that order's customer and shop | No                   | App functionality |
| Purchase history, other financial info | Yes       | No                                                      | Yes                  | App functionality |
| Photos, files (ID and permits)         | Yes       | No                                                      | Only to sell or ride | Checking people   |
| Photos sent as evidence in a dispute   | Yes       | No                                                      | No                   | App functionality |
| Messages to support, reviews           | Yes       | Reviews are public                                      | No                   | App functionality |
| Device ids                             | Yes       | No                                                      | No                   | Notifications     |
| Crash logs and diagnostics, unlinked   | Yes       | No                                                      | Yes                  | App functionality |

Encrypted in transit: yes. People can ask for deletion: yes. M-Pesa, SMS and hosting companies act for KIOSK and are
service providers, not sharing.

**Also declare:** no adverts from ad networks; the financial features form (KIOSK takes payment for goods, and offers no
loans); alcohol in the content rating if shops sell it; foreground location only. New personal Google Play accounts must
first run a closed test with real testers.
