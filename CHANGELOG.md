# Changelog

Changes in Homedroid before the fork are in [docs/CHANGELOG-homedroid.md](docs/CHANGELOG-homedroid.md).

## 0.2.2 (2027-01-01)

- Installing and updating apps copes with a bad moment of the network: a download that breaks off is tried again, twice at
  most, and one that stands still is given up after a minute instead of 15. Until now a single break ended the install, and
  the one-tap setup of the Media page was left incomplete until you pressed "Try again".
- When an install fails, the message says why, such as "Download failed" with the address, instead of "install script exited
  with 1".

## 0.2.1 (2027-01-01)

- The Media page shows how fast a download is and how long it still takes, and says when nobody is sending it.
- The free film arrives faster. It now comes from this project's release page and from the Internet Archive together, and
  from either one when the other doesn't answer. Until now it came from the Internet Archive alone, which took 16 minutes
  in a test.
- "Look again" for the free film fetches it once more, also without a search site.

## 0.2.0 (2026-12-29)

- New: **Media**. Type a movie, a show or an album and watch it go from searching to downloading to ready to play, in the
  dashboard and in the phone app. One tap installs and connects all the apps it takes, after checking that the phone has
  room for them.
- New: **Lidarr** finds and files music. Jellyfin gets a Music library, and Navidrome plays the same folder.
- Three steps of quality instead of long lists: Save space, Good or Best. A better file replaces a worse one only until
  that quality is reached, and files that play without converting come first.
- Radarr, Sonarr and Lidarr give the files clear names, and each album its own folder. This applies to new installs.
- Jellyfin no longer gets a Downloads library beside Movies, Shows and Music, which showed every film twice. One that is
  there already stays; you can remove it in Jellyfin.
- "Try it with a free film" sends Big Buck Bunny through the whole chain, so you can see it work before adding anything.
- Finished downloads are removed once they have been shared back, for three days at most, so that a film doesn't stay on a
  microSD card twice. This applies to new installs of qBittorrent.
- The guide for movies, shows and music is rewritten around the new page, in English and German.
- Fixed: with the newer qBittorrent that 0.1.4 brought, Radarr, Sonarr and Prowlarr were no longer connected to it by
  themselves. They are now, a few minutes after the update. The `torrent` command works again once qBittorrent is updated
  or installed anew.

## 0.1.5 (2026-12-28)

- Faster AI on the phone: on Auto, the model writes with the phone's fast cores and reads with most of the others, instead of
  half of the cores for both. In tests on a Moto G82, both were about 16% faster. The benchmark now measures what the
  model really uses.
- A graphics chip whose driver is too old for llama.cpp is no longer offered, and when one fails in the benchmark, the AI
  page says why.
- Fixed: a log line in the benchmark's output could make a working graphics chip count as failed.
- The AI page's status line is translated and no longer squeezed on small screens, and Arabic shows model names in order.
- Newer build tools and libraries, also in Super Homedroid Desktop.

## 0.1.4 (2026-12-27)

- Security: newer versions of the programs inside, which close published security holes: Caddy 2.11.9, Tailscale 1.106.8,
  cloudflared 2026.12.2, FFmpeg 9.1, llama.cpp 1.1.1, the SSH server's library, Alpine 3.25.1, and the JSON library of
  Super Homedroid Desktop.
- Security: one device can no longer take all places of the SSH server with connections that say nothing.
- New: Login history under Settings lists who logged in, wrong passwords, and changes to passwords, two-step login and API
  tokens. "Log out all other browsers" ends every other login.
- The dashboard now runs only the scripts it came with, so text from a file name or a log can never act as one.
- A password you reveal in the phone app stays out of screenshots, recordings and the app switcher.
- Releases are signed on a machine that runs no other code, and carry a list of everything inside them (SBOM).

## 0.1.3 (2026-12-27)

- Security: a device on your network could keep the dashboard from answering by holding many slow connections open; each
  address now gets a limited share. The fix comes from Homedroid 2.1.1. Here it also covers the HTTPS addresses of
  apps, and connections that never finish their TLS handshake.
- Fix apps losing access to their files when the experimental chroot was turned off, and keep a log of its steps (from
  Homedroid 2.1.1).
- 32-bit ARM: try another way to read the time when Alpine's clock is wrong (from Homedroid 2.1.1, unconfirmed on a phone).

## 0.1.2 (2026-12-27)

- Settings, on the phone and in the dashboard, links to a page on how to support the project. Everything stays free, and
  nothing asks for money while you use it.
- A new guide to the warnings Android may show when you install the app.

## 0.1.1 (2026-12-27)

- Home lists what is left to set up: background running, HTTPS, two-step login and backups. Each line goes away once
  it is done, and the list can be hidden.
- One word for one thing: the dashboard's Modules page is now Apps, like on the phone. Addresses and the API are unchanged.
- The phone's Apps screen speaks all ten languages. In the dashboard, the descriptions of all built-in apps and the
  Customize panel are now in Portuguese, Arabic, Russian and German too.
- With "HTTPS only" on, the phone app, Home and the MCP page show `https://` addresses.
- Fixed: the request log's table fell apart, Home's facts ran off narrow screens in Russian and Portuguese, the
  Customize panel's close button was out of reach on phones in German, and adding a phone to the cluster could leave
  an error behind.
- Better with a keyboard or a screen reader: scrolling areas can be reached, links in text are underlined, and pale
  text has more contrast. In Arabic, sizes such as 96.0 MB read in the right order.
- A tidier Network page.
- Questions, app requests and phone reports have their own issue forms.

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
