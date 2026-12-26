# Navigation in the three phone apps

26 December 2026. What was wrong with the tabs, what replaced them, and what has and hasn't been tried.

## What was wrong

- A tinted pill behind the icon touched the top edge, with about 25 px of empty white under the words.
- Small icons and 11 px words. Nothing answered a press, and nothing showed that work was waiting.
- The basket had no button of its own: it could only be reached from a shop's page.
- Inventory, promotions and payouts were hidden inside other pages of the business app.
- A rider on a delivery had no way back to it from Earnings, History or Account.
- Headers differed: centred logos, taglines, and titles at different heights from tab to tab.

## Before and after

| App      | Before                                            | After                                           |
| -------- | ------------------------------------------------- | ----------------------------------------------- |
| Customer | ![Before](images/navigation/customer-before.webp) | ![After](images/navigation/customer-after.webp) |
| Business | ![Before](images/navigation/business-before.webp) | ![After](images/navigation/business-after.webp) |
| Rider    | ![Before](images/navigation/rider-before.webp)    | ![After](images/navigation/rider-after.webp)    |

With room for an iPhone's home line: ![iPhone room](images/navigation/iphone-inset.webp)

320 points wide, the narrowest phone still in use: ![Smallest phone](images/navigation/smallest-phone.webp)

Checkout, and the start page: ![Checkout](images/navigation/checkout.webp) ![Start](images/navigation/start.webp)

These are the real apps in a browser with the local API behind them, not drawings.

## Decisions

| Decision                                                                                          | Why                                                                             |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| One bar in `packages/ui/src/tabs.tsx`; each app says in its own layout what is on it              | One family, three identities, and one place to fix                              |
| The open tab's icon sits in a filled shape of the app's colour, which slides; its word is bold    | Easier to see than the thin line that was there first, and not by colour alone  |
| Tabs inside a page use the same colour, with small counts                                         | The two kinds of tabs read as one family                                        |
| Whole rows and figures open what they show. Every press dims. A figure that opens nothing is flat | On the Stock page only a small button worked, and the rest seemed dead          |
| Adding a product is a button over the page's corner                                               | A bar above the tabs, and the order strip, made three bars on top of each other |
| Lucide icons, 24 px, all outlined, thicker when open                                              | The library already in use. No filled ones mixed in                             |
| Words of 12 px that grow with the phone's text size as far as the longest one fits                | A cut-off word says less than a smaller one                                     |
| The slide runs on the phone's animation thread for 0.18 s, or not at all if movement is off       | Costs a cheap phone next to nothing                                             |
| Numbers only for real things waiting: open orders, new orders, offered deliveries                 | An invented number would be ignored after a day                                 |
| The basket is a button at the top right of every customer tab                                     | As asked: not a sixth tab                                                       |
| Saved holds businesses and products                                                               | Products are new: table `saved_products`, `GET /v1/customer/saved-products`     |
| Home and Account became Dashboard and More in the business app; Jobs became Deliveries            | As asked. The pages keep their addresses, so links and notifications still work |
| New orders come first on the dashboard, and a dark strip leads to them from the other tabs        | Somebody is waiting for an answer                                               |
| Open or closed is at the top right of every business tab and opens the hours                      | It decides whether orders come at all                                           |
| A green strip leads a rider back to the delivery from every tab. No offers are counted then       | One thing to do at a time                                                       |
| Muted words stay `#4B5563`, darker than the `#6B7280` asked for                                   | Small words need the contrast in sunlight                                       |
| Back goes to the first tab, then out. A page opened by a link goes to the front page first        | What Android users expect. Before, Back closed the app there                    |
| The bar hides while somebody types on Android                                                     | It would sit on top of the keyboard                                             |

## Alerts for shops and riders

While the app is open it rings and vibrates for a new order or an offered delivery, on every page, again every 30 seconds
until it is answered, at most six times. A rider on a delivery isn't rung. `packages/authentication/src/alerts.tsx`.

With the app closed, only a notification from the server can ring. That needs the installed app: Expo Go on Android
can't receive them. The server sends them already, with sound, on a channel that vibrates.

## Checkout

The order's items are now on the checkout page too, with less, more and Remove. Below the shop's minimum the order
button is off and the page says how much is missing. The server checks the same again.

## Which copy a phone is running

At the bottom of Account (More in the business app) stands the app's name, version, and the commit and date of its code.
Expo Go never shows an app's own splash, so the start page now looks like it.

## Files

`packages/ui/src/tabs.tsx`, `packages/ui/src/tab-size.ts`, `packages/ui/src/index.tsx`, the layouts and pages under
`(tabs)` in each app, `apps/customer/src/components/basket-button.tsx`, `apps/customer/src/components/lines.tsx`,
`apps/business/src/components/shop-state.tsx`, `packages/authentication/src/alerts.tsx`,
`packages/authentication/src/ring-rules.ts`, `packages/authentication/src/shell.tsx`,
`apps/backend/src/modules/catalog.ts`, `scripts/phone-check.mjs`.

## Results

| Check                                                                                                      | Result                                                    |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Automated tests, among them saved products, ring timing and word sizes                                     | PASS                                                      |
| Every tab pressed in the three apps, in a browser, at 320, 360 and 393 points                              | PASS                                                      |
| Every page opened at 360 points: errors, cut words, words off the page                                     | PASS                                                      |
| Basket button and count, saving a product, pressing the open tab, Back from a tab                          | PASS                                                      |
| Every row of More, Settlements opening on payouts, the order strip, the delivery strip from 5 tabs         | PASS                                                      |
| Less, more, Remove and the minimum at checkout                                                             | PASS                                                      |
| Android 14 emulator, release builds: tabs, Back, large words, five sizes, clear of the phone's own buttons | PASS, within one pixel of rounding                        |
| Android 14 emulator: the ring for a new order and an offered delivery, with sound and vibration on         | PASS                                                      |
| iPhone simulator                                                                                           | Only when the `Mobile` workflow is started by hand        |
| A real Android phone or iPhone: feel, sound, vibration, screen reader                                      | BLOCKED: none here                                        |
| Notifications with the app closed                                                                          | BLOCKED: needs an installed build and Expo's push service |

## Still open

- There is no list of past notifications in the apps, so there is no count of unread ones either.
- The ring uses the phone's own notification sound. A sound of KIOSK's own needs an installed build.
- With the screen locked, a phone may stop the open app after a while. Only the installed app's notifications cover that.
