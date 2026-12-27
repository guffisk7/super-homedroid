# Notes for the maintainer: Google Play Protect

What users see and can do is in [guides/play-protect.md](guides/play-protect.md). Sideloaded Super Homedroid builds can trigger Google Play Protect
warnings ("Blocked by Play Protect", "Unsafe app blocked", or a prompt to scan the app). This page
explains why, and what we do about it without removing any feature.

## Why it happens

Play Protect scores apps on signals, not on proof. Several apply to Super Homedroid:

1. **Permission combination.** Camera, microphone, boot start, full-screen intents, battery-optimization
   exemption, install-packages and all-files access in one app look like stalkerware to heuristics, even
   though each has a documented, user-visible use (see [permissions.md](permissions.md)).
2. **Downloaded and executed code.** Super Homedroid downloads and runs proot, an Alpine rootfs and app
   binaries after install. Anything that fetches and executes code gets extra scrutiny.
3. **Sideloading and low install base.** An app outside Google Play with few installs and no history
   has no reputation, and unknown signing identities are treated cautiously.
4. **Self-update.** `REQUEST_INSTALL_PACKAGES` (used by `Updater.kt`) is a classic dropper signal.

Super Homedroid keeps its single APK and every permission. What we do instead is disclose clearly, document
everything, and build reputation.

## What the app does in-app

Before every sensitive permission or special-access request (camera and microphone, camera only,
Nearby Wi-Fi devices, storage, battery optimization, full-screen intent) Super Homedroid shows a short
explanation with **Continue** and **Not now**. The copy lives in `disclosure_*` strings in every
catalogue, and the logic that picks the explanation is in `DisclosureCore.kt`. Self-update starts
from the web dashboard, which cannot show a phone screen itself. So while Android has not allowed
"Install unknown apps" for Super Homedroid, Settings, Updates in the dashboard shows the same kind of
explanation (it is used only for Super Homedroid's own updates, checked against `SHA256SUMS`, signed with the
same key; nothing else is installed) with a **Show on the phone** button. That asks the phone to show the
`INSTALL_UPDATES` disclosure and then open Android's setting. The check is local (`canRequestPackageInstalls()`),
with no network.

The manifest is kept minimal: every permission is used (see the audit notes in
[permissions.md](permissions.md)), old-Android-only permissions carry `maxSdkVersion`, internal
components are `exported="false"`, and backups are off so secrets are never copied off the phone.

## Steps for the maintainer

### (a) Android developer verification

See [google-registration.md](google-registration.md).

### (b) Report the false positive

Submit the release APK to Google for analysis through the official appeal route in Play Console Help
(look for the Play Protect appeals / "app flagged by Play Protect" help article and its form). Include:
the package name, the signing certificate SHA-256, the APK hash, the GitHub release URL, the source
repository, and a short explanation that the camera, microphone, boot, full-screen, battery and
install permissions each map to a visible feature (link [permissions.md](permissions.md)).
Repeat for each release that is flagged; a new version code is a new analysis.

### (c) Never rotate the release key

Reputation attaches to the signing certificate. Keep signing in CI (`.github/workflows/release.yml`)
with the same stable key, never sign releases locally, and never change the key unless it is
compromised. If you ever must, announce it and expect to start reputation and developer
verification over.

### (d) Build reputation (optional)

- Publish to a Google Play internal or closed testing track, which puts the package in Google's
  systems under a verified identity. Play's own policies on permissions (camera, microphone,
  all-files access, install packages, full-screen intent) then apply and each needs a declaration
  form; read them first, since some may not be grantable.
- Publish to F-Droid with reproducible builds, and keep GitHub releases with `SHA256SUMS`.
- Keep the changelog and permission documentation current.

### (e) Rules for root features

The opt-in root features are a Play Protect and trust risk if done carelessly. Keep these rules:

- Never bundle `su`, Magisk, a root exploit or any privilege-escalation code in the APK, in a
  downloaded app, or in a release asset.
- Only call a `su` binary that the user already installed, and only after the user turns the feature
  on explicitly. Default off; no root probing at startup, and no root call on any other path.
- Show a disclosure (same `disclosure_*` pattern) before the first `su` request, and let the user
  turn it off at any time.
- Do not add extra permissions or a second APK to support root.
