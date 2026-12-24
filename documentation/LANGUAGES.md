# Languages

| Language                                                               | State                                                        |
| ---------------------------------------------------------------------- | ------------------------------------------------------------ |
| English                                                                | Complete                                                     |
| Kiswahili                                                              | **Drafted, not read by a native speaker.** Try before launch |
| Luganda, Kinyarwanda, French, Hausa, Yoruba, Igbo, Twi, Amharic, Oromo | Prepared. Can't be switched on until someone translates them |

People choose in **Account → Language**, and it changes at once. Staff choose which are offered in each country, under
**Settings → Languages**. A missing word shows in English. Messages from the server, SMS and the public pages are in English.

## Have Kiswahili checked

Ask someone who speaks it on the coast, not only someone who studied it. The files are `packages/ui/src/words.sw.ts` and
`src/words.sw.ts` in each app.

## Words a person must approve first

These are about money, the law, privacy or safety, where a wrong word can cost someone. They stay in English until a
qualified person has translated them. Add them to the same files, then take their names out of `HELD` in
`packages/ui/test/i18n.test.ts`, which otherwise fails.

**All apps** (92 of 314): `welcome` (1), `phone` (1), `profile` (1), `product` (2), `checkout` (1), `pay` (12), `track` (2), `account` (3), `refund` (7), `privacy` (20), `delete` (10), `deleted` (2), `support` (2), `apply` (3), `sales` (13), `payout` (12).

**KIOSK** (56 of 272): `basket` (4), `checkout` (11), `pay` (11), `paid` (3), `track` (4), `account` (2), `rewards` (19), `privacy` (2).

**KIOSK Business** (92 of 356): `shopOrder` (7), `apply` (4), `shop` (2), `leave` (1), `products` (5), `promos` (1), `profileShop` (2), `sales` (22), `paid` (5), `grow` (23), `ad` (9), `welcome` (1), `phone` (1), `privacy` (5), `delete` (1), `sell` (2), `branch` (1).

**KIOSK Rider** (85 of 188): `apply` (2), `ride` (8), `job` (8), `failed` (2), `earn` (16), `cash` (10), `welcome` (2), `phone` (1), `privacy` (5), `delete` (1), `safety` (30).

Some are only names, such as M-Pesa, and can stay as they are.

## Add a language

1. Copy the four `words.sw.ts` files, such as `words.lg.ts`, and translate them. Keep the words in `{braces}`.
2. Add it to `others` in `packages/ui/src/i18n.ts` and pass it from each app's `i18n.ts`.
3. Set `ready: true` for it in `packages/shared-types/src/countries.ts`. Staff can then switch it on.
