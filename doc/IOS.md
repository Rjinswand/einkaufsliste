# Building the iOS App (Capacitor)

This document describes the iOS build of Listen: how the Capacitor iOS
project is set up in this repository and how the app is built by GitHub
Actions on a macOS runner – no Mac required locally.

See [ANDROID.md](ANDROID.md) for the equivalent Android build and
[CRYPTO.md](CRYPTO.md) for the cryptography (identical in the iOS build).

## Overview

- **App ID:** `app.einkaufsliste`, **name:** `Listen`
  (from [`../capacitor.config.json`](../capacitor.config.json))
- **Project:** generated Xcode project in [`../ios/`](../ios/)
  (`ios/App/App.xcodeproj`, scheme `App`)
- **Dependencies:** Capacitor 9 uses Swift Package Manager
  (`ios/App/CapApp-SPM/Package.swift`) instead of CocoaPods – the package
  is resolved by Xcode itself during the build
- **Web assets:** `npx cap sync ios` copies [`../public/`](../public/)
  into `ios/App/App/public/` (gitignored, regenerated on sync)
- **Origin:** `https://localhost` in the WebView – a secure context, so
  the Web Crypto API works as in the browser

## Building in GitHub Actions (the intended way)

The workflow [`../.github/workflows/ios.yml`](../.github/workflows/ios.yml)
builds the app on a `macos-latest` runner (Xcode preinstalled):

1. `npm ci` (Node 24)
2. `npx cap sync ios` – copy web assets, update SPM packages
3. `xcodebuild archive` (Release, `iphoneos`, **signing disabled**)
4. Package `Payload/App.app` as `.ipa` and upload it as the workflow
   artifact **`einkaufsliste-ios-ipa`** (14 days retention)

Runs on pushes to `main`, pull requests, and manually via
*Actions → iOS → Run workflow*. Note that macOS runners consume billed
minutes at a higher rate than Linux runners.

### What you get: an unsigned IPA

Because no Apple signing identity is available in CI, the archive is
built with `CODE_SIGNING_ALLOWED=NO` and the resulting `.ipa` is
**unsigned**. It is suitable for inspection and for installing via
sideloading tools (AltStore, Sideloadly, …) that re-sign the app with
your own Apple ID/team. It cannot be installed on a device as-is, and it
cannot be submitted to TestFlight/the App Store.

For a **signed** distribution build you additionally need:

1. An Apple Developer Program membership (for TestFlight/App Store) or a
   free/personal team (for sideloading).
2. A distribution certificate + provisioning profile exported from Xcode
   (on the CI side: base64-encoded `.p12` and `.mobileprovision` as
   GitHub Secrets), imported into a temporary keychain on the runner.
3. `xcodebuild archive` **without** `CODE_SIGNING_ALLOWED=NO`, plus an
   export options plist (`xcodebuild -exportArchive …`) to produce the
   signed `.ipa` (or let Fastlane/`xcodebuild -exportArchive` drive the
   App Store upload).

Until step 2 is set up, treat the workflow output as a "compile check +
unsigned IPA".

## Local development without a Mac

- `npx cap sync ios` and `npx cap copy ios` also work on Linux/Windows
  (they only copy assets and update `Package.swift`).
- Actually compiling/link/signing requires macOS with Xcode – that is
  exactly what the GitHub Action above provides.

## Repository layout / what is committed

From `ios/`, commit everything `git status` shows (the generated
`ios/.gitignore` already excludes build products, `Pods`,
`xcuserdata`, the copied `App/App/public` web assets, and generated
config files). Also commit `package.json`, `package-lock.json`,
`capacitor.config.json`, and `.github/workflows/ios.yml`.

After changing anything under `../public/`, run `npx cap sync ios`
(locally unnecessary for the CI build itself – the workflow syncs
before archiving – but it keeps the generated `Package.swift`/assets
consistent when committing).

## Connecting the app to the server

As with Android, the bundled assets call the API with relative paths
(`./api/...`), which inside the app resolve to `https://localhost` –
no server there. Point the WebView at your deployed server instead by
setting `server.url` in `capacitor.config.json`, then sync + rebuild
(see the "Connecting the app to the server" section in
[ANDROID.md](ANDROID.md#connecting-the-app-to-the-server)); the
`window.EINKAUFSLISTE_API_BASE` override in `public/js/api.js` works
the same way on iOS.

## Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| CI archive fails with signing errors | You removed the unsigned flags without a configured signing identity – either keep `CODE_SIGNING_ALLOWED=NO` or set up certificate/profile secrets (see above). |
| `Scheme App is not selected` | The scheme exists in the template but may not be shared. Run once on a Mac/Xcode: Product → Scheme → Manage Schemes → Shared, or pass `-target App` instead of `-scheme App`. The CI runner's `xcodebuild -list` output shows available schemes. |
| Web change not in the build | The workflow syncs before archiving; locally run `npx cap sync ios` and rebuild. |
| SPM package resolution fails | Runner network hiccup or upstream package issue – retry the run; `xcodebuild -resolvePackageDependencies` reproduces it standalone. |
| App opens but cannot sync | No server reachable from the WebView origin – configure `server.url` as described above. |
