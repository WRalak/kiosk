# The KIOSK brand

One company, four products: KIOSK Customer, KIOSK Business, KIOSK Rider and KIOSK Admin.

**Your Neighbourhood. Everything Delivered.**

## Logos

All five logos are the same shopping bag in the same lettering. What changes is the symbol on the bag and the colour.

| Logo           | Symbol                | Its colour       | Lines of movement | On its icon               |
| -------------- | --------------------- | ---------------- | ----------------- | ------------------------- |
| KIOSK          | A basket on wheels    | Orange `#FF9F1C` | Yes               | None: it is the company's |
| KIOSK Customer | A home on a map pin   | Orange `#FF9F1C` | Yes               | Warm white bag on orange  |
| KIOSK Business | A shop front          | Yellow `#FFC928` | No                | Charcoal bag on yellow    |
| KIOSK Rider    | A delivery motorbike  | Green `#168A45`  | Yes               | Warm white bag on green   |
| KIOSK Admin    | A shield with a chart | Navy `#263B80`   | No                | Warm white bag on navy    |

They are drawn once, as shapes, in `packages/design-tokens/src/logo.ts`. The apps and the console draw them from there.
`npm run brand` makes every file below from the same shapes, and the first-launch pictures from `scripts/brand/scenes.mjs`.
Change a drawing there, run it, and commit what it makes. Don't edit the files by hand.

| Files                                               | What they are                                                                 |
| --------------------------------------------------- | ----------------------------------------------------------------------------- |
| `packages/ui/assets/branding/`                      | KIOSK's own logo, also with the tagline                                       |
| `apps/{customer,business,rider}/assets/branding/`   | Each app's logo                                                               |
| `apps/{customer,business,rider}/assets/icons/`      | The iPhone icon, Android's front and one-colour layers, the notification icon |
| `apps/{customer,business,rider}/assets/splash/`     | The opening screen, on the app's colour                                       |
| `apps/{customer,business,rider}/assets/onboarding/` | Six pictures for the first launch, about 30 KB each                           |
| `apps/{customer,business,rider}/store/`             | The Play Store icon and banner                                                |
| `apps/admin/public/branding/`, `public/icons/`      | The console's logo, KIOSK's own, and the larger icons                         |
| `apps/admin/src/app/icon.png`, `apple-icon.png`     | The browser tab and the iPhone home screen                                    |

Each `branding` folder holds `logo-light` (for light pages), `logo-dark` (for dark pages), `mark` (the bag alone),
`mark-small` (without the lines, for under 32 pixels), `mark-black` and `mark-white` (one colour).

Don't stretch or recolour them, put them on a photo without a plain area behind, or use an emoji in their place.

## Colours

| Name       | Colour    | Used for                                             |
| ---------- | --------- | ---------------------------------------------------- |
| Charcoal   | `#202124` | Words, and everything on orange or yellow            |
| Warm white | `#FFFDF7` | Bags, first-launch pages                             |
| Background | `#F8F8F5` | Pages                                                |
| Border     | `#E5E7EB` | Lines                                                |
| Success    | `#168A45` | Icons and marks. Buttons with white words: `#14853F` |
| Error      | `#DC3545` | Icons and marks. Red words: `#B02A37`                |

The two darker shades are there because small words in or on the brand's green and red are a little too faint to read
(4.3 and 4.0 to 1 on a tint; 4.5 is the accepted minimum). White words never go on orange or yellow.

They are in `packages/design-tokens/src/index.ts` for the apps and `apps/admin/src/app/globals.css` for the console.

## The top of each home screen

The customer app opens under orange, the business app under yellow and the rider app under green. Words are charcoal on
orange and yellow, and white on green. The console's side menu is navy with its chosen page in orange.

## Photos of products

A product shows the shop's own photo. Until there is one, the app shows a real example photo that suits the product's
name, and the product's page says it is an example. `packages/ui/src/goods.ts` matches the names, and shows nothing where
no photo is right.

- The files are in `packages/ui/assets/goods/`. All are CC BY 2.0, cropped and made smaller.
- That licence asks us to name each photographer. They are in `packages/design-tokens/src/photos.ts` and shown on the
  website at `/photo-credits`, which the apps' privacy page links to. A photo without its line there fails a test.
- There is none for goat meat, gas cylinders or prescription medicine.

## Letters

Plus Jakarta Sans for headings, Inter for the rest. Both are under the SIL Open Font License, which is kept beside them in
`packages/design-tokens/fonts/`. They hold only Latin letters, which includes Swahili's, to keep the apps small.

## The first launch

Each app has its own `src/app/onboarding.tsx`, with its own layout, words and pictures. What they share, in
`packages/ui/src/tour.tsx`, is only how pages move, are counted and are read out.

| App      | Feels like                       | Ends with                                                          |
| -------- | -------------------------------- | ------------------------------------------------------------------ |
| Customer | A walk through the neighbourhood | **Get Started**: the welcome page, to look around or sign in       |
| Business | A poster on a shop               | **Register Your Business**: the phone number, then the application |
| Rider    | An evening on the road           | **Join as a Rider**: the phone number, then the application        |

- They show once. Skip and the last button both count as seen, and so does signing in.
- That is remembered on the phone as `kiosk.tour`, which holds only yes or no. Sign-in keys are in the phone's keychain.
- Logging out keeps it, so the next person sees the sign-in and not the pages.
- Account, How KIOSK works opens them again and goes back to Account.
- The pictures come with the app, so the pages work with no connection.
- They give nobody access. A business or rider still can't work until KIOSK's staff approve them, which the server checks
  on every request.
- Pages about money are in English only until a person has approved the Swahili ([LANGUAGES.md](LANGUAGES.md)).
