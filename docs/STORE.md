# Store listing

## Text

**Name:** KIOSK

**Subtitle (iOS, 30):** Food, shopping and delivery

**Short description (Google Play, 80):** Order from shops near you in Mombasa. Pay by M-Pesa or cash. Track your rider.

**Description:**

> Your Neighbourhood. Everything Delivered.
>
> Order food, groceries, medicine, gas and household things from shops near you in Mombasa.
>
> • See which shops are open, how far they are and what delivery costs before you order
> • Pay by M-Pesa, or in cash when it arrives
> • Follow your rider on the map
> • Give your delivery PIN only when your order is in your hands
>
> SELL ON KIOSK
> Put your products in front of the neighbourhood, take orders, keep stock and see every shilling of your sales,
> commission and payouts.
>
> RIDE WITH KIOSK
> Go online when you like, see what a job pays before you accept it, and get paid to M-Pesa.
>
> Businesses and riders are checked by our team before they start.

**Keywords (iOS, 100):** `delivery,mombasa,food,groceries,mpesa,shop,duka,rider,boda,gas,pharmacy,order,kenya,market`

**Category:** Food & Drink (Apple), Food & Drink (Google). **Second (Apple):** Shopping.

**Addresses:** privacy `/privacy`, terms `/terms`, support `/support-kiosk`, deletion `/delete-account`, on your public
domain.

## Pictures

| File                                   | State                                                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App icon, splash, notification icon    | Ready, in `mobile/assets`                                                                                                                               |
| Google Play feature graphic 1024 × 500 | Ready, `store/play-feature-1024x500.png`                                                                                                                |
| Phone screenshots                      | **To do**, from the preview build on a real iPhone (6.9") and Android phone. Suggested: home, shop, checkout, live tracking, business orders, rider job |

Tablet screenshots aren't needed: the iOS app is for iPhone only.

## Apple: App Privacy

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
| Messages to support, reviews           | Yes       | Reviews are public                                      | No                   | App functionality |
| Device ids                             | Yes       | No                                                      | No                   | Notifications     |
| Crash logs and diagnostics, unlinked   | Yes       | No                                                      | Yes                  | App functionality |

Encrypted in transit: yes. People can ask for deletion: yes. M-Pesa, SMS and hosting companies act for KIOSK and are
service providers, not sharing.

**Also declare:** no adverts from ad networks; the financial features form (KIOSK takes payment for goods, and offers no
loans); alcohol in the content rating if shops sell it; foreground location only. New personal Google Play accounts must
first run a closed test with real testers.
