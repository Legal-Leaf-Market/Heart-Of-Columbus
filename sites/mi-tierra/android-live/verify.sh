#!/usr/bin/env bash
# Checks a built HOC Driver release APK. Usage: verify.sh <apk> unsigned|signed [expected signer SHA-256]
set -euo pipefail
apk=$1; want=$2; signer=${3:-}; here=$(cd "$(dirname "$0")" && pwd); tools="$ANDROID_HOME/build-tools/35.0.0"
fail(){ echo "FAIL: $1" >&2; exit 1; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
src="$here/app/src/main/java/shop/heartofcolumbus/driver"
javac -d "$work" "$src/LivePolicy.java" "$src/ReleasePolicy.java" "$here"/tests/*.java
java -cp "$work" shop.heartofcolumbus.driver.LivePolicyTest; java -cp "$work" shop.heartofcolumbus.driver.ReleasePolicyTest
badging=$("$tools/aapt" dump badging "$apk")
grep -q "^package: name='shop.heartofcolumbus.driver' " <<<"$badging" || fail 'app ID'
! grep -q 'application-debuggable' <<<"$badging" || fail 'debuggable'
permissions=$("$tools/aapt" dump permissions "$apk" | sed -n "s/^uses-permission: name='\([^']*\)'.*/\1/p" | sort | tr '\n' ' ')
expected='android.permission.ACCESS_COARSE_LOCATION android.permission.ACCESS_FINE_LOCATION android.permission.FOREGROUND_SERVICE android.permission.FOREGROUND_SERVICE_LOCATION android.permission.INTERNET android.permission.POST_NOTIFICATIONS android.permission.SYSTEM_ALERT_WINDOW android.permission.USE_BIOMETRIC '
[[ ${permissions/shop.heartofcolumbus.driver.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION /} == "$expected" ]] || fail "permissions: $permissions"
manifest=$("$tools/aapt" dump xmltree "$apk" AndroidManifest.xml)
for flag in allowBackup usesCleartextTraffic; do grep -E "android:$flag\(" <<<"$manifest" | grep -q '0x0$' || fail "$flag"; done
! grep -rn 'addJavascriptInterface\|evaluateJavascript\|Log\.' "$src" || fail 'unexpected bridge or log call'
[[ -z $(unzip -Z1 "$apk" | grep '^assets/' || true) ]] || fail 'bundled web assets'
if [[ $want == signed ]]; then
 certs=$("$tools/apksigner" verify --min-sdk-version 26 --print-certs "$apk"); [[ $(grep -c 'certificate SHA-256 digest' <<<"$certs") == 1 ]] || fail 'signer count'
 [[ -n $signer ]] && { grep -q "SHA-256 digest: $signer" <<<"$certs" || fail 'different signer'; }
else ! "$tools/apksigner" verify --min-sdk-version 26 "$apk" >/dev/null 2>&1 || fail 'expected an unsigned file'; fi
grep '^package:' <<<"$badging"; echo "permissions: $permissions"; sha256sum "$apk"; echo "PASS: $want release"
