#!/usr/bin/env bash
# bash scripts/check-apk.sh <release.apk> <customer|business|rider>
# What a finished Android build may ask for, and that nothing secret is inside it.
set -euo pipefail
apk=$1 app=$2
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
work=$(mktemp -d)
"$tools/aapt2" dump badging "$apk" > "$work/badging"
"$tools/aapt2" dump xmltree --file AndroidManifest.xml "$apk" > "$work/manifest"
unzip -q "$apk" -d "$work/apk"
bad=0
no() { echo "✗ $1"; bad=1; }
grep '^uses-permission' "$work/badging" | sort -u
for p in ACCESS_BACKGROUND_LOCATION READ_CONTACTS RECORD_AUDIO SYSTEM_ALERT_WINDOW READ_EXTERNAL_STORAGE \
  WRITE_EXTERNAL_STORAGE READ_MEDIA_IMAGES READ_MEDIA_VIDEO READ_PHONE_STATE \
  FOREGROUND_SERVICE USE_BIOMETRIC USE_FINGERPRINT; do
  if grep -q "uses-permission.*android.permission.$p'" "$work/badging"; then no "asks for $p"; fi
done
if [ "$app" != customer ] && ! grep -q "uses-permission.*android.permission.VIBRATE'" "$work/badging"; then no 'can’t vibrate for new work'; fi
if [ "$app" = customer ] && grep -q "uses-permission.*android.permission.CAMERA'" "$work/badging"; then no 'asks for CAMERA'; fi
if ! grep -q "^package: name='ke.kiosk.$app" "$work/badging"; then no "isn't KIOSK $app"; fi
if grep -q 'application-debuggable' "$work/badging"; then no 'can be debugged'; fi
if grep -E 'usesCleartextTraffic.*=true' "$work/manifest"; then no 'allows unencrypted connections'; fi
if ! grep -qE 'allowBackup.*=false' "$work/manifest"; then no 'lets the phone back up its data'; fi
# Names of the server's settings, and the shapes of keys.
if grep -rlaE 'MPESA_(CONSUMER|PASSKEY|INITIATOR)|DARAJA_|SESSION_PEPPER|ADMIN_SERVICE_TOKEN|ADMIN_SESSION_SECRET|postgres(ql)?://|S3_SECRET|-----BEGIN [A-Z ]*PRIVATE KEY' \
  "$work/apk"; then no 'has a server setting or key inside'; fi
ls -l "$apk" | awk '{printf "Size: %.1f MB\n", $5/1048576}'
rm -rf "$work"
[ $bad = 0 ] && echo '✓ Permissions, encryption, backups and contents are as they should be'
exit $bad
