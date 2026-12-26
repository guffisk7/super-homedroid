<p align="center"><img src="docs/logo/super-homedroid-mark.svg" width="120" alt=""></p>

# Super Homedroid

Turn an old Android phone into a home server. One app, no root, no Termux, no Docker.

![The dashboard's Home page: running apps as lit windows, the phone's battery and memory](docs/screenshots/home.webp)

![The Modules page: apps to install, sorted by what they are for](docs/screenshots/store.webp)

Super Homedroid is an independent fork of [Homedroid](https://github.com/sudiptacmd/homedroid) by
Sudipta Goswami and contributors. It starts from Homedroid 2.1.0 and goes its own way from there.
It is unofficial and not affiliated with Homedroid.

> **Status: early.** 0.1.0 is the first release. It is Homedroid 2.1.0 with a new identity, an app store, a new
> dashboard, HTTPS and two-step login. Expect rough edges, and keep backups of what matters.

## Install

1. On the phone, open the [newest release](https://github.com/guffisk7/super-homedroid/releases/latest) and download the
   file for it. Most phones since 2017 take **arm64-v8a**, older ones **armeabi-v7a**. Not sure? **universal** fits all.
2. Open the file. Android asks once whether your browser may install apps, and
   [Play Protect may warn](docs/guides/play-protect.md).
3. In the app, press **Start server**, and allow it to run in the background when it asks.
4. On a computer in the same network, open the address the app shows and log in with the password from the app.

Then [switch to HTTPS](docs/guides/https.md). Keep the phone on a charger, somewhere it stays cool. In a
power cut it goes on: a moto g82 with three apps used 13% of its battery in six hours.

## What it does

- Runs 27 built-in self-hosted apps, more from its [app store](#from-the-app-store), and your own container
  images, on Alpine Linux inside the app.
- Restarts what crashes, starts on boot, and keeps running with the screen off.
- Gives you a web dashboard for apps, files, terminal, backups, domains, logs and Git deployments.
- Reaches you anywhere through Tailscale or a Cloudflare Tunnel.
- Encrypts itself and its apps on your own network, and can ask for a code at login.
- Uses the phone itself: camera, on-phone AI, Wi-Fi repeater, IR blaster, MacroPads.
- Joins several phones into a cluster.

Needs Android 8 or newer. Some apps need a 64-bit phone.

## Plan

1. ~~An app store that loads signed modules without an app update.~~ Done.
2. ~~A new dashboard.~~ Done: a new Home, Modules page and look.
3. More integrations. Under way: seventeen store apps so far.
4. ~~HTTPS and two-step login.~~ Done.
5. ~~The first release.~~ Done: 0.1.0.

## Modules

Memory is typical idle use. CPU is what to expect while the module is busy.

### Built in

| Module | Memory | CPU |
| --- | --- | --- |
| SSH & SFTP | about 10 MB | low |
| Web hosting | 40–60 MB | low |
| Cloudflare Tunnel | 30–60 MB | low |
| Tailscale | 40–80 MB | medium |
| IPCam | 50–120 MB | medium |
| On-phone AI | model size + 0.3–1 GB | high |
| Wake on LAN | under 1 MB | low |
| IR blaster | under 1 MB | low |
| Battery guard | under 1 MB | low |
| Wi-Fi repeater | 10–30 MB | medium |
| Network tools | about 5 MB | low |
| Cloudflare solver | 20–40 MB idle, 100–250 MB while checking | medium |

### Apps

| App | Memory | CPU |
| --- | --- | --- |
| Jellyfin | 200–450 MB | high |
| Navidrome | 45–60 MB | low |
| Audiobookshelf | 115–125 MB | low |
| qBittorrent | 40–150 MB | medium |
| aria2 | 10–30 MB | low |
| Prowlarr | 150–200 MB | low |
| Radarr | 180–300 MB | low |
| Sonarr | 200–300 MB | low |
| Jellyseerr (Seerr) | 190–300 MB | low |
| HolyArrs | 90–200 MB | low |
| Home Assistant | 300–500 MB | medium |
| Eclipse Mosquitto | 5–15 MB | low |
| Immich | 0.8–1.5 GB | high |
| AdGuard Home | 40–100 MB | low |
| Mail server (Stalwart) | 80–200 MB | low |
| Syncthing | 40–150 MB | medium |
| Vaultwarden | 30–90 MB | low |
| Minecraft (Paper) | up to 1 GB heap + Java overhead | high |
| filex | 70–200 MB | medium |
| n8n | 400–650 MB | medium |
| Node-RED | 110–150 MB | low |
| Romm | 450–800 MB | medium |
| Fireshare | 200–400 MB | medium |
| OpenTubeX Sync | 20–40 MB | low |
| YTPTube | 135–400 MB | medium |
| opencode | 340–600 MB | medium |
| BrightBean Studio | 220–450 MB | medium |

### From the app store

These come with the app too. If you turn on "Look for new apps online" on the Modules page, the phone also
gets new ones between updates, from a list signed by this project. [How the store works, and how to add an
app](store/README.md).

| Store app | Memory | CPU |
| --- | --- | --- |
| Actual Budget | 150–300 MB | low |
| changedetection.io | 110–250 MB | low |
| ezBookkeeping | 30–80 MB | low |
| FreshRSS | 40–100 MB | low |
| Gitea | 120–250 MB | low |
| Homebox | 50–120 MB | low |
| IT Tools | 10–30 MB | low |
| Kavita | 300–550 MB | low |
| linkding | 120–200 MB | low |
| Mealie | 240–400 MB | low |
| Memos | 40–100 MB | low |
| ntfy | 30–60 MB | low |
| Paperless-ngx | 600–1100 MB | high |
| Radicale | 40–80 MB | low |
| SearXNG | 100–250 MB | low |
| Uptime Kuma | 120–200 MB | low |
| Vikunja | 40–100 MB | low |

## Good to know

- **It is a separate app from Homedroid.** It has its own ID and signing key, so it does not replace
  Homedroid or read its data. Both use the same ports: run only one of the two servers at a time.
- **Modules are not isolated from each other.** They all run as the same Android app, so install only
  what you trust.
- **The dashboard starts out on plain HTTP.** [Switch to HTTPS](docs/guides/https.md), which takes one step per device,
  and use Tailscale or a Cloudflare Tunnel from outside.
- [What each permission is for](docs/permissions.md) and [why Play Protect may warn](docs/guides/play-protect.md).

## Build it

GitHub Actions builds the APKs on every push to `main` (Build, then the `apk-arm64-v8a` or `apk-armeabi-v7a`
artifact, kept for five days). They are signed with a throwaway key, so they are for testing only.

Two more checks are started by hand: Emulator installs the app in a virtual phone, and Phone does the same on
a real test phone (`tools/connect-phone.cmd`, `tools/device-smoke.mjs`).

On your own computer, with JDK 21, Go, the Android SDK and the NDK (Linux or WSL):

```sh
native/build-all.sh arm64-v8a
./gradlew assembleRelease
node tools/test.mjs
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the details, including a mock server for working on the
dashboard without a phone.

### Release

1. Once: make the keys with `sh tools/make-keys.sh` (on Windows, double-click `tools/make-keys.cmd`) and add the one
   secret it copies. Then put the store's public key, which the Store workflow prints, in
   `app/src/main/assets/store-keys.pem`.
2. Set the version in `app/build.gradle.kts`, and write `docs/releases/v<version>.md`.
3. Run the Release workflow with "rehearse" on, which does everything but publish.
4. Push the tag `v<version>`, or publish an empty release with that new tag on GitHub: the workflow adds the files
   and the notes. GitHub Actions builds, signs and publishes the release.

[docs/UPSTREAM.md](docs/UPSTREAM.md) explains how new Homedroid releases are merged.

## Credits and licence

Built on **Homedroid** by **Sudipta Goswami** and its contributors; see [NOTICE.md](NOTICE.md) and
[their changelog](docs/CHANGELOG-homedroid.md). Super Homedroid is free software under the
[GNU General Public License v3.0](LICENSE). Bundled components keep their own licences, listed in
[THIRD_PARTY.md](THIRD_PARTY.md).
