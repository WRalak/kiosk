# Releasing the mobile app

One app, `co.ke.kiosk.app`, for customers, businesses and riders. You need an Expo account, an Apple Developer account
and a Google Play developer account.

## Once

```bash
npm install -g eas-cli
```

```bash
cd apps/mobile && eas login && eas init
```

`eas init` prints a project id. The config file is code, so it can't save the id itself: set `EAS_PROJECT_ID` for
every EAS environment, along with `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SITE_URL` (where the privacy policy is) and, for Android,
`GOOGLE_MAPS_ANDROID_API_KEY`. For example:

```bash
eas env:create --environment production --name EXPO_PUBLIC_API_URL --value https://api.your-domain --visibility plaintext
```

For push notifications, add an FCM v1 key and an APNs key when EAS asks (`eas credentials`).

## Each release

1. `npm run ci` passes, and your real number is in `SUPPORT_PHONE` in `packages/shared/src/constants.ts`.
2. Raise `version` in `apps/mobile/app.json`. EAS raises the build number.
3. Build and try it on real phones against staging:

```bash
cd apps/mobile && npx expo-doctor && eas build --profile preview --platform all
```

4. Test on an iPhone and on a cheap Android phone: sign in, order, pay, follow a rider, switch role, slow network, no
   network, location refused, notifications refused, large text, screen reader.
5. Deploy the API first. Older app versions stay in use for weeks, so an API change must keep working for them.
6. Build. Android gives an `.aab` for Google Play, and iOS an `.ipa` for the App Store:

```bash
cd apps/mobile && eas build --profile production --platform android
```

```bash
cd apps/mobile && eas build --profile production --platform ios
```

EAS makes and keeps the signing keys the first time: an upload key for Google Play App Signing, and a distribution
certificate and profile for Apple. Download a copy of the Android key with `eas credentials` and keep it safe.
Then send both:

```bash
cd apps/mobile && eas submit --profile production --platform all
```

7. Release in steps on Google Play (10%, 50%, 100%) and with phased release on the App Store.

| Profile       | Server                | Test code and buttons | For        |
| ------------- | --------------------- | --------------------- | ---------- |
| `development` | Your computer         | Yes                   | Building   |
| `preview`     | Staging               | Yes                   | Testers    |
| `production`  | `EXPO_PUBLIC_API_URL` | No                    | The stores |

The production profile stops if the API or site address isn't https, `EAS_PROJECT_ID` is missing, or the support number
is still the placeholder. Hiding test buttons is only tidiness: the production
**server** refuses the test code, test approvals and simulated positions.
