# Releasing the mobile app

One app, `co.ke.kiosk.app`, for customers, businesses and riders. You need an Expo account, an Apple Developer account
and a Google Play developer account.

## Once

```bash
npm install -g eas-cli
```

```bash
cd mobile && eas login && eas init
```

`eas init` prints a project id. Copy `mobile/.env.production.example` to `mobile/.env.production`, fill it in, delete the
lines you leave empty, and send it to Expo. Do the same with the `staging` file and `preview`:

```bash
cd mobile && eas env:push --environment production --path .env.production
```

```bash
cd mobile && eas env:push --environment preview --path .env.staging
```

Then set up Firebase for Android and the push key for iPhone:
[ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md#notifications-expo-and-firebase).

## Checking a build without phones

The **Mobile** workflow runs on GitHub when the app changes. It compiles the Android release app, checks what it
asks for and contains, then runs it on an emulator with 508 shops: opening, scrolling, no server, a slow one, little memory
and a crash. Its pictures and numbers are attached to the run. The iPhone app is compiled only when you ask, because GitHub's Mac
machines are often busy: **Actions → Mobile → Run workflow**. It takes about 90 minutes,
and needs a newer Xcode than 26.3: Expo's own code doesn't compile with that one. Neither replaces step 4 below.

## Each release

1. `npm run ci` passes.
2. Raise `version` in `mobile/app.json`. EAS raises the build number.
3. Build and try it on real phones against staging:

```bash
cd mobile && npx expo-doctor && eas build --profile preview --platform all
```

4. Test on an iPhone and on a cheap Android phone: sign in, order, pay, follow a rider, switch role, slow network, no
   network, location refused, notifications refused, large text, screen reader.
5. Deploy the API first. Older app versions stay in use for weeks, so an API change must keep working for them.
6. Build. Android gives an `.aab` for Google Play, and iOS an `.ipa` for the App Store:

```bash
cd mobile && eas build --profile production --platform android
```

```bash
cd mobile && eas build --profile production --platform ios
```

EAS makes and keeps the signing keys the first time: an upload key for Google Play App Signing, and a distribution
certificate and profile for Apple. Download a copy of the Android key with `eas credentials` and keep it safe.
Then send both:

```bash
cd mobile && eas submit --profile production --platform all
```

7. Release in steps on Google Play (10%, 50%, 100%) and with phased release on the App Store.

| Profile       | Server                | Test code and buttons | For        |
| ------------- | --------------------- | --------------------- | ---------- |
| `development` | Your computer         | Yes                   | Building   |
| `preview`     | Staging               | Yes                   | Testers    |
| `production`  | `EXPO_PUBLIC_API_URL` | No                    | The stores |

Preview and production builds stop if the API or site address isn't https, or `EAS_PROJECT_ID` or Android's Firebase file is
missing. Production also stops if the support number
is still the placeholder. Hiding test buttons is only tidiness: the production
**server** refuses the test code, test approvals and simulated positions.
