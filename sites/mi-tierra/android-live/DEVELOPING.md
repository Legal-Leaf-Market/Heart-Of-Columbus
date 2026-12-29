# HOC Driver: how to make the next version

Start here if you are a person or an AI assistant picking up this app. It covers where everything is, how to change it, and how a new version reaches the phone. `README.md` beside this file covers what the app may and may not do.

**This repository is public.** Never put the signing key, a password, the private Drive link, an APK, customer details or a real address in a file, commit, issue or pull request.

## How it fits together

| Part | Where | How it updates |
| --- | --- | --- |
| Driver page: everything the driver sees | `../driver.html`, `../app/driver*.mjs`, `../app/staff-session.mjs`, `../brand/driver.css` | Live a few minutes after a merge to `main`. No new APK. |
| Android app: GPS, floating button, face and fingerprint unlock, update notice | `app/src/main/java/shop/heartofcolumbus/driver/` | Needs a new version, signed and installed. |
| Update notice | `../driver-app-release.json` | Live after a merge. Off while `enabled` is false. |
| Orders, mileage and pay | `../supabase/*.sql` | Never change the live database without Jacob's explicit approval. |

Merging anything under `sites/mi-tierra` to `main` publishes to `mitierra.heartofcolumbus.shop` at once. The `live` branch rule in the root `CLAUDE.md` is for the main site only.

`../android/` is the retired training app. Leave it alone.

### Android files

- `MainActivity.java`: the web view, page limits and lifecycle
- `LivePolicy.java`: which addresses and messages are allowed
- `NativeGps.java`, `GpsService.java`: tracking behind other apps, the notification and the floating button
- `SignInVault.java`: the encrypted sign-in behind face, fingerprint or PIN
- `UpdateChecker.java`, `ReleasePolicy.java`: the update notice
- `verify.sh`: checks a finished APK

### How the page and the app talk

The app offers the page two message channels, and only at the exact driver address:

- `HOCNativeLocation`: GPS positions and the floating button. See `../app/driver-gps-source.mjs`.
- `HOCNativeVault`: `status`, `open`, `save:<token>` and `clear`. See `../app/driver-vault.mjs`.

The page must keep working in a plain browser and in older app versions, where a channel may be missing.

## Rules to keep

- One signing key, forever. It is on Jacob's Windows PC with a backup. Never make a second one, and never ask for the key or its password. A different key cannot update the installed app.
- Never change the app ID `shop.heartofcolumbus.driver`.
- Never save the password. Never upload or save raw GPS positions. Only the mileage total the driver reviews is saved.
- No fake orders in the live system. Tests use `../tests/fixtures/driver-sim.mjs`.
- No visible dashes in anything a person reads (root `CLAUDE.md`).
- Jacob approves every merge and every release.

## Make a change

1. Branch from the latest `main`. Check open pull requests first, so two assistants do not change the same thing.
2. Decide whether the page alone can do it. If so, skip the Android steps.
3. For an Android change, raise `versionCode` by one and set `versionName` in `app/build.gradle`. A new permission must also go in `verify.sh` and `README.md`.
4. Run the checks, open a draft pull request with the results, and say plainly what has not been tested on a phone.

### Checks

Page, from `sites/mi-tierra` (Node 22; the browser test needs Playwright with Chromium):

```bash
node --test tests/*.test.mjs
```

```bash
NODE_PATH=$(npm root -g) node tests/driver-browser.cjs
```

Android, from this folder. It needs JDK 17, Gradle 8.10.2, and an Android SDK with `platforms;android-35` and `build-tools;35.0.0`. Set `ANDROID_HOME` to the SDK folder.

```bash
gradle :app:assembleRelease :app:lintRelease
```

```bash
./verify.sh app/build/outputs/apk/release/app-release-unsigned.apk unsigned
```

GitHub runs these too (`.github/workflows/hoc-delivery-network.yml`) when Actions is available on the account.

## Release a new Android version

**The assistant:**

1. Ask Jacob in private for the Drive link. Build from the exact commit with `-PhocUpdateDriveUrl=<link>`. Without the link, that version can never show update notices.
2. Run `verify.sh`, then give Jacob the unsigned APK directly, named `HOC-Driver-LIVE-<version>-UNSIGNED-FOR-SIGNING.apk`, with its SHA-256.
3. Give Jacob the signing line below with both the version and the hash filled in. Keep it on one line, because blocks pasted line by line break.
4. If the page changed too, get Jacob's approval to merge. Say which half has to go first.

**Jacob:**

1. Save the unsigned APK to Downloads on the Windows PC and paste the signing line into PowerShell.
2. Upload the signed APK to the same Drive file with **Manage versions**. Never make a new file, because the app opens that exact link.
3. Install it over the old version without uninstalling, then run the phone checks in `README.md`.

```powershell
$v="VERSION"; $h="UNSIGNED_SHA256"; $k="$env:LOCALAPPDATA\HeartOfColumbus\Signing\hoc-driver-release.p12"; $a="$env:LOCALAPPDATA\HeartOfColumbus\Tools\android-15\apksigner.bat"; $i="$HOME\Downloads\HOC-Driver-LIVE-$v-UNSIGNED-FOR-SIGNING.apk"; $o="$HOME\Downloads\HOC-Driver-$v.apk"; if (-not (Test-Path $i)) { "STOP: unsigned APK is not in Downloads" } elseif ((Get-FileHash $i).Hash -ne $h) { "STOP: wrong APK" } else { & $a sign --ks $k --ks-type PKCS12 --ks-key-alias hoc-driver-release --out $o $i; if ($LASTEXITCODE -eq 0) { & $a verify --verbose --print-certs $o; Get-FileHash $o | Format-List } else { "STOP: signing failed" } }
```

The signer certificate SHA-256 must always be `64eac47d32af9c0a3f8622e9f00e22991edf9b8a3a1b2b421ada6a40c5e04ba6`. This fingerprint is public and is not the key.

**Turning on the update notice:** do this only after the signed file works on a phone and is in the Drive slot. Fill in `../driver-app-release.json`, then get Jacob's approval to merge:

```json
{"schema":1,"enabled":true,"version_code":0,"version_name":"VERSION","app_id":"shop.heartofcolumbus.driver","signer_sha256":"SIGNER_SHA256","apk_sha256":"SIGNED_APK_SHA256"}
```

Phones already on that version see nothing. Older ones get a notice that opens Drive. The app never installs anything by itself.

## Version history

Add a row for every release.

| Version | Code | What changed | Status |
| --- | --- | --- | --- |
| 1.0.0 | 1 | First live app | Signed, installed, working (2026-12-28) |
| 1.1.0 | 2 | Background GPS, floating button | Signed, installed as an update, working (2026-12-28) |
| 1.2.0 | 3 | Remember me with face, fingerprint or PIN | Built. Not yet signed or tested on a phone |

Background: issue #244, and pull requests #247, #248 and #249.
