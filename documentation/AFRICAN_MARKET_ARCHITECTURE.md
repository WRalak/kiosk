# Built for African markets

[Drawn](diagrams/multi-country.md). How to open a country or a city: [EXPANSION.md](EXPANSION.md). Languages: [LANGUAGES.md](LANGUAGES.md).

**Only Kenya is open.** Uganda, Tanzania, Rwanda, Ghana and Nigeria are prepared, and the backend refuses them.

## Where a country lives

| Kind                                                                                                            | Where                                                       | Changed by                                        |
| --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------- |
| What can't be argued with: currency, clock, phone numbers, emergency numbers, ways to pay that exist, main laws | [`countries.ts`](../packages/shared-types/src/countries.ts) | A release                                         |
| What KIOSK chooses: fees, pay, limits, costs, commission, categories, languages, ways to pay in use             | `config_versions`, `commission_rules`                       | Super admin, from a date, with every version kept |
| Places                                                                                                          | `zones`                                                     | Staff with that section                           |
| Whether it is open                                                                                              | `countries`, with five signatures                           | Super admin                                       |
| Provider keys                                                                                                   | The backend's settings                                      | Whoever runs the server                           |

Shared rules ask `here()` and never name Kenya. [`country.ts`](../apps/backend/src/country.ts) gives each record its country and limits each query to it, so a rule written for one
country can't touch another's money.

**What still assumes one place:** a straight line for every distance; refunds and payouts by hand outside Kenya; one legal text for all; support from one phone number.

## Ways to pay

Each country lists its own, and each needs a working provider: [PAYMENT_ARCHITECTURE.md](PAYMENT_ARCHITECTURE.md). Vodacom M-Pesa and Tigo Pesa in Tanzania, and cards in Uganda,
Tanzania and Rwanda, aren't built. The first two have no public documents to build from honestly.

## Addresses the way people give them

Many places have no street name or number. Only a neighbourhood and a landmark are required ("Behind Naivas, blue gate"). Street, building, house, directions, a map
point and another person's phone are extra. The rider sees the landmark first, and can call.

## Phones and data

| Made for                               | How                                                                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cheap Android phones                   | Lists draw only what shows, small photos, 3.9 MB of code. Tried on an emulator with 2 GB                                                          |
| Expensive data                         | Data saver: 240-pixel photos, a drawn map instead of a downloaded one, a third as many requests                                                   |
| Weak signal                            | Shops seen before open without a connection, marked as possibly old. Nothing about money or orders is ever shown as done until the server says so |
| No app notifications                   | Urgent news by SMS                                                                                                                                |
| Many people behind one network address | Limits follow the number, the session and the device. **An address alone never blocks anyone**                                                    |
| Cash                                   | Cash on delivery, with limits for the order and for what a rider holds                                                                            |

## Languages

The apps have English and Kiswahili. Kiswahili was written for KIOSK but **not checked by a native speaker**, and words about money, law and safety stay in English until someone
approves them. SMS, messages from the server and the public pages are only in English.

## Shops as they are

Counter sales and a day's cash sit beside KIOSK's orders. A shop needs one phone, no computer and no till. Owners can have several branches and give a cashier only what
a cashier needs.
