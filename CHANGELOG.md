# Changelog

Changes in Homedroid before the fork are in [docs/CHANGELOG-homedroid.md](docs/CHANGELOG-homedroid.md).

## 0.1.0 (2026-12-26)

First version of Super Homedroid, built on Homedroid 2.1.0.

- New name, logo, application ID (`io.github.guffisk7.superhomedroid`) and signing key. It installs
  as a separate app and does not replace Homedroid or read its data.
- App updates and the on-phone AI runtime come from this repository's releases.
- Its own names where the two apps could be confused: storage folders (`SuperHomedroid`,
  `Super Homedroid backups`), tailnet host name, Wi-Fi network, cluster discovery, the desktop
  companion and its virtual camera.
- Credits to Homedroid in the phone's Settings and the dashboard's Settings.
- App store: apps that are described by data alone (`store/modules/`) and can reach phones without an app
  update. There are seventeen: Actual Budget, changedetection.io,
  ezBookkeeping, FreshRSS, Gitea, Homebox, IT Tools, Kavita, linkding, Mealie, Memos, ntfy, Paperless-ngx,
  Radicale, SearXNG, Uptime Kuma and Vikunja.
  Looking for new apps online is off until you turn it on, and only a list signed by this project counts.
- A new Home in the dashboard: one sentence that says what is wrong and offers the fix, your apps as windows of
  a house (lit when they run, dark when they are off), and a drawing of the phone filled to its battery level.
  The old blocks can be added back under Edit layout.
- The Modules page lists what is installed first. Apps you can add are small tiles below, sorted by what they
  are for, and Not installed shows only those.
- New colours and a heading font (Rubik) for the default light and dark themes, menu groups that fold, and
  Backups under Files & Data.
- HTTPS for the dashboard and every app, with a certificate the phone makes itself and that is only good for private
  addresses. HTTPS only can be switched on. See [the guide](docs/guides/https.md).
- Two-step login with an authenticator app, recovery codes and browsers that are remembered for 30 days.
- Vaultwarden opens at home without a tunnel.
- The phone app is mirrored when Arabic is chosen on a phone in another language, and choosing a language no longer leaves
  the screen without focus.
- The dashboard translates sentences that are redrawn while the page is open.
- `tools/device-smoke.mjs`: installs the app on an emulator or a test phone and uses it, without root.
- `tools/rebrand.py` and `docs/UPSTREAM.md` for taking in new Homedroid releases.
