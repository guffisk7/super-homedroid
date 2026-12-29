<p align="center"><img src="docs/logo/super-homedroid-mark.svg" width="120" alt=""></p>

# Super Homedroid

Turn an old Android phone into a home server. One app, no root, no Termux, no Docker.

![The dashboard's Home page: running apps as lit windows, the phone's battery and memory](docs/screenshots/home.webp)

A phone in a drawer has a processor, storage, Wi-Fi and its own battery. Super Homedroid runs real self-hosted
apps on it, such as Jellyfin, Immich, Home Assistant and Paperless, and gives you a dashboard to look after them
from any browser.

- **45 apps to install with a tap,** and your own container images. They run on Alpine Linux inside the app.
- **It keeps going.** Apps that crash are restarted, the server starts with the phone, and it runs with the screen off.
- **Ask for a film, a show or an album** and watch it arrive. One tap sets up the six or seven apps it takes.
- **A dashboard for the rest:** files, terminal, backups, domains, logs, and sites deployed from Git.
- **Safe on your network.** HTTPS for the dashboard and every app, and two-step login.
- **From anywhere,** through Tailscale or a Cloudflare Tunnel, without opening ports on your router.
- **It uses the phone:** camera, on-phone AI, Wi-Fi repeater, infrared remote, a macro pad for your computer.
- **No tracking.** No account, no ads, no analytics.

![The Media page: four titles on their way, from looking for one to ready to play](docs/screenshots/media.webp)

![The Apps page: apps to install, sorted by what they are for](docs/screenshots/store.webp)

> **This is young software.** 0.1.0 came out in December 2026. It has been tested the most on one phone, a moto g82 with
> Android 13. Keep a copy of anything you can't lose, and [tell us how it runs on
> yours](https://github.com/guffisk7/super-homedroid/issues/new?template=phone_report.yml).

## Why not just Homedroid?

Super Homedroid starts from [Homedroid](https://github.com/sudiptacmd/homedroid), which did the hard part: running real
server apps on a phone without root. These are the reasons for a version of its own:

| | Super Homedroid | Homedroid 2.1.1 |
| --- | --- | --- |
| Apps to install with a tap | **45** | 27 |
| Films, shows and music from one search box | **Yes,** set up with one tap | Films and shows, app by app |
| New apps without updating the whole app | **Yes,** from a signed list | No |
| HTTPS on your home network | **Built in,** for the dashboard and every app | Through Tailscale or your own domain |
| Two-step login | **Yes,** with any authenticator app | No |
| Shows what is left to set up | **Yes,** on Home | No |
| The phone's Apps screen in your language | **Fully,** in ten languages | In parts |

Among the 18 added apps are Lidarr, Paperless-ngx, Actual Budget, Mealie, FreshRSS, Uptime Kuma, Gitea, Kavita and
SearXNG.

Homedroid is older, has many more users, and has been tried on far more phones. If that matters most to you, it is the
better choice today. Its fixes are merged here too.

## Install

You need Android 8 or newer. Some apps need a 64-bit phone.

1. On the phone, open the [newest release](https://github.com/guffisk7/super-homedroid/releases/latest) and download the
   file for it. Most phones since 2017 take **arm64-v8a**, older ones **armeabi-v7a**. Not sure? **universal** fits all.
2. Open the file. Android asks once whether your browser may install apps, and
   [Play Protect may warn](docs/guides/play-protect.md).
3. In the app, press **Start server**, and allow it to run in the background when it asks.
4. On a computer in the same network, open the address the app shows and log in with the password from the app.

Home then lists what is left to do, such as [switching to HTTPS](docs/guides/https.md) and scheduling backups.

Keep the phone on a charger, somewhere it stays cool. In a power cut it goes on: a moto g82 with three apps used 13% of
its battery in six hours.

## Apps

Memory is typical idle use. CPU is what to expect while the app is busy. A phone with 4 GB runs a handful of the
smaller ones.

**Films, music and books**

| App | What it does | Memory | CPU |
| --- | --- | --- | --- |
| Jellyfin | Your films, shows and music, streamed to any device | 200–450 MB | high |
| Navidrome | Your music, in a browser or a Subsonic app | 45–60 MB | low |
| Audiobookshelf | Audiobooks and podcasts | 115–125 MB | low |
| Kavita | E-books, comics and manga | 300–550 MB | low |
| Fireshare | A gallery for game clips | 200–400 MB | medium |
| Romm | A library for retro games | 450–800 MB | medium |
| Minecraft (Paper) | A Minecraft Java server | up to 1 GB heap + Java overhead | high |

**Downloads**

| App | What it does | Memory | CPU |
| --- | --- | --- | --- |
| qBittorrent | Torrents, with a web page | 40–150 MB | medium |
| aria2 | Torrents in 10 MB of memory | 10–30 MB | low |
| YTPTube | Videos from YouTube and other sites | 135–400 MB | medium |
| Radarr | Finds and files films | 180–300 MB | low |
| Sonarr | Finds and files shows | 200–300 MB | low |
| Lidarr | Finds and files music | 200–300 MB | low |
| Prowlarr | One list of indexers for all three | 150–200 MB | low |
| Jellyseerr (Seerr) | A page to ask for films and shows | 190–300 MB | low |
| HolyArrs | Does the work of Radarr, Sonarr, Lidarr and Prowlarr | 90–200 MB | low |

**Files, photos and passwords**

| App | What it does | Memory | CPU |
| --- | --- | --- | --- |
| Immich | Backs up the photos on your phones | 0.8–1.5 GB | high |
| Syncthing | Keeps folders in sync | 40–150 MB | medium |
| filex | Files and sharing links in the browser | 70–200 MB | medium |
| Paperless-ngx | Scanned letters you can search | 600–1100 MB | high |
| Vaultwarden | A Bitwarden password manager | 30–90 MB | low |

**Home and network**

| App | What it does | Memory | CPU |
| --- | --- | --- | --- |
| Home Assistant | Home automation | 300–500 MB | medium |
| Eclipse Mosquitto | MQTT for smart home devices | 5–15 MB | low |
| Node-RED | Wire devices and services together | 110–150 MB | low |
| AdGuard Home | Blocks ads for the whole network | 40–100 MB | low |
| Homebox | What you own, and where it is | 50–120 MB | low |

**Everyday**

| App | What it does | Memory | CPU |
| --- | --- | --- | --- |
| Actual Budget | A monthly budget | 150–300 MB | low |
| ezBookkeeping | What you spend and earn | 30–80 MB | low |
| Mealie | Recipes and shopping lists | 240–400 MB | low |
| Vikunja | To-do lists and boards | 40–100 MB | low |
| Memos | Quick notes | 40–100 MB | low |
| Radicale | Calendars and contacts | 40–80 MB | low |
| linkding | Bookmarks | 120–200 MB | low |
| FreshRSS | News from feeds | 40–100 MB | low |
| SearXNG | Private web search | 100–250 MB | low |
| Mail server (Stalwart) | Your own email | 80–200 MB | low |

**Tools**

| App | What it does | Memory | CPU |
| --- | --- | --- | --- |
| Uptime Kuma | Tells you when a site goes down | 120–200 MB | low |
| changedetection.io | Tells you when a page changes | 110–250 MB | low |
| ntfy | Notifications from your scripts | 30–60 MB | low |
| n8n | Automation with a visual editor | 400–650 MB | medium |
| Gitea | Your own Git server | 120–250 MB | low |
| IT Tools | Converters and generators | 10–30 MB | low |
| opencode | An AI coding agent | 340–600 MB | medium |
| BrightBean Studio | Plans social media posts | 220–450 MB | medium |
| OpenTubeX Sync | Sync for the OpenTubeX app | 20–40 MB | low |

New apps can also arrive between updates: turn on "Look for new apps online" on the Apps page. Only a list signed by this
project counts. [How that works, and how to add an app](store/README.md).

### Part of Super Homedroid

| Part | What it does | Memory | CPU |
| --- | --- | --- | --- |
| SSH & SFTP | A shell and file transfer | about 10 MB | low |
| Web hosting | Your own sites, with Caddy | 40–60 MB | low |
| Cloudflare Tunnel | Puts a service on the internet | 30–60 MB | low |
| Tailscale | Private access from anywhere | 40–80 MB | medium |
| On-phone AI | Chat with a model that runs on the phone | model size + 0.3–1 GB | high |
| IPCam | The phone as a security camera | 50–120 MB | medium |
| Wi-Fi repeater | Shares the phone’s connection | 10–30 MB | medium |
| IR blaster | The phone as a remote control | under 1 MB | low |
| Wake on LAN | Starts your computers | under 1 MB | low |
| Battery guard | Switches the charger with a smart plug | under 1 MB | low |
| Network tools | Ping, scans and speed tests | about 5 MB | low |
| Cloudflare solver | Gets indexers past browser checks | 20–40 MB idle, 100–250 MB while checking | medium |

## Good to know

- **Apps are not isolated from each other.** They all run as the same Android app, so install only what you trust.
- **The dashboard starts out on plain HTTP.** [Switching to HTTPS](docs/guides/https.md) takes one step per device.
- **It is not Homedroid.** It has its own ID and signing key, so it installs next to Homedroid and can't read its data.
  Both use the same ports: run only one of the two servers at a time.
- [What each permission is for](docs/permissions.md), and [why Play Protect may warn](docs/guides/play-protect.md).

## Guides

[HTTPS](docs/guides/https.md) · [Vaultwarden](docs/guides/vaultwarden.md) · [Films, shows and music](docs/guides/media-automation.md) ·
[Mail](docs/guides/mail.md) · [Deploy from Git](docs/guides/deploy-hooks.md) · [AI assistants (MCP)](docs/guides/mcp.md) ·
[MacroPads](docs/guides/macropads.md) · [Wi-Fi repeater](docs/guides/wifi-repeater.md) ·
[Infrared remote](docs/guides/ir-blaster.md) · [Root](docs/guides/root.md)

## Help and contributing

[Report a bug, ask a question or request an app](https://github.com/guffisk7/super-homedroid/issues/new/choose).
[CONTRIBUTING.md](CONTRIBUTING.md) explains how to build it, work on the dashboard without a phone, add an app or
translate it. Security problems go [here](SECURITY.md) instead.

It is free, without ads or locked features. [How to support the project](docs/supporting.md).

## Credits and licence

Super Homedroid is an independent fork of [Homedroid](https://github.com/sudiptacmd/homedroid) by **Sudipta Goswami** and
its contributors. It starts from Homedroid 2.1.0, includes the fixes of 2.1.1, and goes its own way from there: a new dashboard, an app store, HTTPS
and two-step login so far. It is unofficial and not affiliated with Homedroid. See [NOTICE.md](NOTICE.md) and
[their changelog](docs/CHANGELOG-homedroid.md).

It is free software under the [GNU General Public License v3.0](LICENSE). Bundled components keep their own licences,
listed in [THIRD_PARTY.md](THIRD_PARTY.md).
