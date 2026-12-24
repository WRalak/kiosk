# Releasing the three apps

`ke.kiosk.customer`, `ke.kiosk.business` and `ke.kiosk.rider` are built, versioned and reviewed separately. Everything below
is done once in **each** of `apps/customer`, `apps/business` and `apps/rider`; the commands show the first. You need an Expo account, an Apple Developer account
and a Google Play developer account.

## Once

```bash
npm install -g eas-cli
```

```bash
cd apps/customer && eas login && eas init
```

`eas init` prints a project id. Copy `apps/customer/.env.production.example` to `apps/customer/.env.production`, fill it in, delete the
lines you leave empty, and send it to Expo. Do the same with the `staging` file and `preview`:

```bash
cd apps/customer && eas env:push --environment production --path .env.production
```

```bash
cd apps/customer && eas env:push --environment preview --path .env.staging
```

Development and staging builds have their own ids (`ke.kiosk.customer.dev`, `ke.kiosk.customer.staging`), so they sit beside
the real app on a phone.

Then set up Firebase for Android and the push key for iPhone:
[ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md#notifications-expo-and-firebase).

## Checking a build without phones

The **Mobile** workflow runs on GitHub when an app changes. For each app it compiles the Android release, checks what it asks
for and contains, then runs it on an emulator: opening, signing in, no server, a slow one, little memory and a crash. The
customer app also scrolls 508 shops and a long menu. Its pictures and numbers are attached to the run. The iPhone apps are compiled only when you ask, because GitHub's Mac
machines are often busy: **Actions → Mobile → Run workflow**. It takes about 90 minutes,
and needs a newer Xcode than 26.3: Expo's own code doesn't compile with that one. Neither replaces step 4 below.

## Each release

1. `npm run ci` passes.
2. Raise `version` in `apps/customer/app.json`. EAS raises the build number.
3. Build and try it on real phones against staging:

```bash
cd apps/customer && npx expo-doctor && eas build --profile staging --platform all
```

4. Test on an iPhone and on a cheap Android phone: sign in, order, pay, follow a rider, Kiswahili, data saver, slow network, no
   network, location refused, notifications refused, large text, screen reader.
5. Deploy the API first. Older app versions stay in use for weeks, so an API change must keep working for them.
6. Build. Android gives an `.aab` for Google Play, and iOS an `.ipa` for the App Store:

```bash
cd apps/customer && eas build --profile production --platform android
```

```bash
cd apps/customer && eas build --profile production --platform ios
```

EAS makes and keeps the signing keys the first time: an upload key for Google Play App Signing, and a distribution
certificate and profile for Apple. Download a copy of the Android key with `eas credentials` and keep it safe.
Then send both:

```bash
cd apps/customer && eas submit --profile production --platform all
```

7. Release in steps on Google Play (10%, 50%, 100%) and with phased release on the App Store.

| Profile       | Server                | Test code and buttons | For        |
| ------------- | --------------------- | --------------------- | ---------- |
| `development` | Your computer         | Yes                   | Building   |
| `staging`     | Staging               | Yes                   | Testers    |
| `production`  | `EXPO_PUBLIC_API_URL` | No                    | The stores |

Staging and production builds stop if the API or site address isn't https, or `EAS_PROJECT_ID` or Android's Firebase file is
missing. Production also stops if the support number
is still the placeholder. Hiding test buttons is only tidiness: the production
**server** refuses the test code, test approvals and simulated positions.
