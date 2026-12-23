# Mobile performance

Measured on 23 December 2026. Before-and-after numbers come from the same scripts. **No physical phone was used.** Where a
number comes from a browser or an emulator, it says so. Those are good for comparing two versions of KIOSK, not for
promising how fast a real phone will be.

## Against the targets

The emulator is Android 14 with 2.4 GB of memory, on a GitHub machine, running the finished, minified app with 508 shops.

| Target                              | Result                                                                                                                       | Where it was measured | Met?                      |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------- |
| Opens in under 3 s                  | 1.4–2.0 s until the first page is ready, the middle of 6 starts in each run. The very first time after installing: 2.6–3.5 s | Emulator, 3 runs      | On the emulator           |
| Comes back in under 1.5 s           | 0.2–0.6 s                                                                                                                    | Emulator              | On the emulator           |
| API answers in under 500 ms         | 95% within 53 ms                                                                                                             | One computer          | Yes, without the internet |
| Photos in lists under 100 KB        | 10–48 KB                                                                                                                     | Real photographs      | Yes                       |
| Larger photos 100–250 KB            | 100–165 KB                                                                                                                   | Real photographs      | Yes                       |
| Searching waits for a pause         | Yes, and stops the request before                                                                                            | Code                  | Yes                       |
| About 60 frames a second            | **Not shown.** See below                                                                                                     | Emulator              | **Needs a real phone**    |
| 99.5% of uses without a crash       | No crash in the emulator runs. The console counts it once people use the app                                                 | Emulator              | **Needs real use**        |
| No double payments                  | None, in tests of two taps, repeated answers and lost answers                                                                | Tests, no real money  | In tests                  |
| No money action by the wrong person | None, on every route                                                                                                         | Tests                 | In tests                  |

**Scrolling.** The emulator has no graphics chip and draws in software. The same swipes, in the same run:

| What was scrolled                  | Middle frame | 95%    |
| ---------------------------------- | ------------ | ------ |
| KIOSK, home with its shops         | 53 ms        | 89 ms  |
| KIOSK, a menu of 400               | 69 ms        | 113 ms |
| Android's own Settings, to compare | 85 ms        | 150 ms |

60 frames a second needs 17 ms. Settings, which is smooth on any phone, is slower here than KIOSK, so these numbers say more
about the emulator than about the app. They can't show whether KIOSK is smooth: only a real, cheap phone can.

**Memory.** About 110 MB on the home page and 210 MB after scrolling a menu of 400.

## Before and after

| What                                       | Before                    | After         | Change                        |
| ------------------------------------------ | ------------------------- | ------------- | ----------------------------- |
| App code, Android (Hermes)                 | 5.81 MB                   | 3.94 MB       | −32%                          |
| Pieces of code loaded                      | 3,907                     | 1,768         | −55%                          |
| Opening a shop with 400 products           | 4.2 s                     | 1.7–2.0 s     | About half                    |
| Things drawn on that page                  | 5,685                     | 745           | −87%                          |
| Memory on that page                        | 41 MB                     | 14 MB         | −66%                          |
| Scrolling it: time per frame, middle / 95% | 21 / 54 ms                | 21 / 50–56 ms | Same                          |
| Opening the app                            | 3.3 s                     | 3.0 s         | About 10%, near the noise     |
| Requests in 40 seconds, customer on Home   | 2                         | 0             |                               |
| Requests in 40 seconds, rider on Earnings  | 4                         | 0             |                               |
| Requests in 40 seconds, shop on Products   | 4                         | 2             | The rest watch for new orders |
| A product photo in a list                  | As uploaded, often 2–4 MB | 10–48 KB      |                               |
| A photo across the screen                  | As uploaded               | 100–165 KB    |                               |

The first two rows are the finished code. Photos were made from three real photographs, joined into camera-sized files.
The other rows are the app in a browser, slowed to a sixth of this computer's speed: memory there leaves out the
native half of the app.

## API answers

With 508 shops and 15,394 products, on one computer, without the internet between. Nothing here needed changing, and nothing
got faster: they were already well under the 500 ms target.

| Request                         | Middle | 95%   | Sent, compressed |
| ------------------------------- | ------ | ----- | ---------------- |
| Home: nearest shops             | 32 ms  | 49 ms | 0.6 KB           |
| Home: best rated                | 36 ms  | 51 ms | 0.7 KB           |
| Categories                      | 2 ms   | 5 ms  | 0.2 KB           |
| Search shops and what they sell | 43 ms  | 52 ms | 0.6 KB           |
| Search products                 | 28 ms  | 35 ms | 0.9 KB           |
| Menu with 400 products          | 22 ms  | 29 ms | 4.3 KB           |

## What changed

- **Icons.** The whole icon library was in the app, over 2,200 files. Only the ones KIOSK uses are now
  (`src/components/icons.ts`; a new icon must be added there).
- **Lists** draw only what is near the screen: explore, shop menus, products, stock, orders and history. Explore loads
  more as you scroll. Adding one thing to the basket no longer draws the whole menu again. Five list settings were tried,
  and the smoothest kept.
- **Photos** are made smaller on the phone before sending, then into two sizes on the server.
- **Tabs that aren't showing** stop asking for news, and nothing is asked for in the background.
- **A rider's location** is taken every 5 seconds on a delivery, but every 30 seconds and less exactly while only waiting for
  a job.
- **Searching** stops the request for a letter you have already typed past.
- **Shop pages** are kept for a day, so they show at once and without a connection.

Left alone on purpose: 807 KB of source from the checking library's other languages. Leaving it out would need a change
to how the app is bundled, and starting doesn't get measurably faster.

## A bad connection

Tried in the running app, with the server cut off or its answer lost:

- A menu, the home page and the basket open without a server. A bar says prices and stock may be out of date.
- An order whose answer was lost isn't shown as placed. A second tap returned **the same order**.
- Requests stop after 20 seconds. Reading is tried again twice, waiting longer each time. Orders, payments and money never
  are.
- "I've picked up the order" waits for a signal, says so, and goes by itself. The PIN and photo proof need a signal, because
  they finish the delivery.
- A rider sees when their position isn't getting through.

Also tried on the emulator with the finished app: a menu seen earlier opens with no server and keeps the basket, a new
one opens on a slow connection, and the app carries on when memory runs low. After being closed by the phone or by a crash it
opens again, still signed in, and reports the crash.

The emulator showed something the browser hadn't. When a phone was connected but KIOSK couldn't be reached, such as with a
data bundle that had run out, saved prices were shown without a word. Now a bar says so, and goes when KIOSK answers.

## Measuring again

```bash
npm run measure -w @kiosk/backend
```

The **Mobile** workflow on GitHub measures a release build on an emulator each time the app changes. After launch, the
console's **System health** page shows how many real phones open the app within 3 seconds, by version.
