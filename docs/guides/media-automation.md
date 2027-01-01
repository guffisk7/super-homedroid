# Movies, shows and music

Ask for a movie, a show or an album, and the phone looks for it, downloads it and files it, ready to play:

1. You type a title on the **Media** page.
2. **Radarr** (movies), **Sonarr** (shows) or **Lidarr** (music) searches the sites **Prowlarr** knows about and picks
   the best release that fits your quality.
3. **qBittorrent** downloads it.
4. The app renames it and files it in `Movies`, `Shows` or `Music`. **Jellyfin** plays it, and **Navidrome** the music.

Sonarr keeps watching for new episodes of the shows you follow, and Radarr for movies that
weren't out yet when you asked.

## The quick way: the Media page

1. Open **Media**, in the phone app under Quick actions or in the dashboard's menu.
2. Choose movies, shows, music or all three. The page says how much storage and memory the apps take, and warns
   when that is a lot for your phone.
3. Press **Set it up**. The page installs the apps one after the other and connects them. This takes a few minutes, and
   you can close the page meanwhile.
4. Press **Get the film** to see it work: Big Buck Bunny, a short film that is free to share (62 MB, © 2008 Blender
   Foundation, CC BY 3.0), takes every step.
5. Open **Jellyfin** and **Navidrome** once and create your logins there. The libraries are waiting.
6. Add the search sites you may use in **Prowlarr** (Indexers → Add Indexer). Super Homedroid comes with none.

From then on the search box is all you need. Each title shows whether it is being looked for, downloaded, filed or ready,
and a download also shows its speed and the time left.
For a show you choose the latest season, all episodes, or only new ones from now on.

**Quality** has three steps, and they apply to movies, shows and music:

| | Movies and shows | Music |
| --- | --- | --- |
| Save space | Up to 720p | MP3 and the like |
| Good | Up to 1080p | MP3 and the like, the best of them |
| Best | Up to 4K | Without loss (FLAC) where there is one |

A better file replaces a worse one until this quality is reached, and no further. Recordings from a cinema and whole
discs are never taken, and of two equal files the one in H.264 wins, because nearly every device plays it without
converting. The choice is a quality profile called "Super Homedroid" in Radarr, Sonarr and Lidarr. Your own profiles
stay as they are.

## The apps one by one

You can also install them yourself. In the phone app or the dashboard, open **Apps** and install, in any order:

| App | What it does | Port |
| --- | --- | --- |
| Jellyfin | Plays the library | 8096 |
| qBittorrent | Downloads | 8081 |
| Prowlarr | Your indexers (torrent sites), in one place | 9696 |
| Radarr | Movies | 7878 |
| Sonarr | TV shows | 8989 |
| Lidarr | Music | 8686 |
| Navidrome | Plays the music, also in Subsonic apps | 4533 |
| Jellyseerr (Seerr) | Search and request page for you and your family | 5055 |

You don't need all of them. Radarr or Sonarr with qBittorrent is enough to automate downloads;
Prowlarr saves you adding each indexer twice; Seerr is a page where family and friends ask for things.

Sonarr, Seerr and Jellyfin need a 64-bit phone (ARM64). Prowlarr, Radarr and Lidarr also run on 32-bit ARM.

Super Homedroid installs **Sonarr 5**, which is still Sonarr's test release. Sonarr 4 can't run on
Android: it is built on .NET 6, which doesn't start inside Android's app sandbox. Sonarr 5 uses a
newer .NET and works the same way for everything described here. Super Homedroid moves to the
stable Sonarr 5 when it comes out; your shows and settings carry over.
Each of Prowlarr, Radarr, Sonarr and Lidarr uses about 150 to 300 MB of memory while running, Seerr
about 200 MB. A phone with 4 GB runs movies or shows well; for all of it, 6 GB is comfortable.

## What Super Homedroid connects for you

When the apps start, Super Homedroid connects them, and it checks again every few minutes for apps
you install later. Each connection is made only once: anything you change in the apps
afterwards is kept, and a connection you delete stays deleted until you add it back
yourself.

- **Radarr** gets qBittorrent as its download client (category `radarr`) and `/media/Movies`
  as its root folder.
- **Sonarr** gets qBittorrent (category `tv-sonarr`) and `/media/Shows`.
- **Lidarr** gets qBittorrent (category `lidarr`) and `/media/Music`.
- **Prowlarr** gets Radarr, Sonarr and Lidarr as apps (full sync, so every indexer you add to Prowlarr
  appears in all of them) and qBittorrent for grabs you make in Prowlarr itself.
- **aria2**, the lighter torrent client, is added the same way to all four
  when it is installed, instead of or beside qBittorrent. It has no categories, so everything it
  downloads goes to `/media/Downloads`, where the others pick it up.
- **Prowlarr** also gets **FlareSolverr** as an indexer proxy, if you have installed it (see
  below).
- **Jellyfin** gets a **Movies**, a **Shows** and a **Music** library on those folders. It picks them up the
  next time it starts, which happens when an app is installed.
- **Navidrome** plays the `Music` folder when the Media page installs it. If you installed it yourself, choose that
  folder as its storage in the phone app.
- **Seerr** gets Radarr and Sonarr, with the `HD-1080p` profile, as soon as you have finished
  its setup wizard (see below).
- **Radarr, Sonarr and Lidarr** give the files clear names when they file them, and each album its own folder.

Everything is in the shared **Media** folder, so if you moved the media library to a microSD
card or USB drive, the downloads and the library go there too.

## First steps

1. **Find your logins.** Prowlarr, Radarr, Sonarr and Lidarr start with a login made for you. Their cards in **Apps**
   show it under connection details.
2. **Add indexers in Prowlarr.** Indexers → Add Indexer. After saving, they show up in Radarr, Sonarr and
   Lidarr within a minute (Settings → Indexers).
3. **Set up Seerr.** Open it and choose **Jellyfin**. Sign in with your Jellyfin account and
   enter `127.0.0.1` as the address and `8096` as the port. Pick the libraries to sync and
   finish the wizard; you can skip the Radarr and Sonarr step, Super Homedroid adds them for you a
   few seconds after the wizard ends.
4. **Ask for something.** Search in Seerr and press Request. Watch it appear in Radarr's or
   Sonarr's queue, in qBittorrent, and then in Jellyfin.

## Cloudflare solver: indexers behind a Cloudflare check

Some indexers sit behind a Cloudflare "checking your browser" page, and Prowlarr reports them
as blocked. Prowlarr can hand such requests to a FlareSolverr-style service. Super Homedroid has one
built in: the **Cloudflare solver** app (Apps, turn it on). It opens the page in this
phone's own WebView, waits for the check to pass and gives Prowlarr the cookies and User-Agent
it needs. Nothing is downloaded and no second browser runs in Alpine.

1. Turn on **Cloudflare solver** in Apps.
2. Within a few minutes Prowlarr gets a **FlareSolverr** proxy (host `http://127.0.0.1:8191/`)
   and a tag called `flaresolverr` (Settings → Indexers).
3. Super Homedroid gives every indexer in Prowlarr that tag, once each, because Prowlarr only sends an
   indexer through a proxy when both have the same tag. You don't have to tag anything. An
   indexer you add later gets the tag within about 15 seconds, so you can leave the Tags field of
   the Add Indexer form empty.
   The proxy is only used when a site actually answers with a Cloudflare check, so indexers
   without one behave exactly as before, and the tag doesn't stop an indexer syncing to Radarr
   and Sonarr (the apps Super Homedroid sets up have no tags).

If you want an indexer never to use the solver, remove its `flaresolverr` tag: Super Homedroid
remembers it tagged that indexer and won't put the tag back.

> [!IMPORTANT]
> **Adding a new indexer that sits behind a Cloudflare check?** Prowlarr tests it when you add it,
> before Super Homedroid can tag it (the indexer doesn't exist yet), so the first **Save** is refused with
> "blocked by CloudFlare Protection". Either:
> 1. press **Save** a second time without changing anything: Prowlarr then saves it anyway. Wait about
>    15 seconds for the tag and press **Test** on the indexer; or
> 2. type `flaresolverr` into the form's **Tags** field before the first Save, and the first test passes.

It only listens on this phone (the loopback address) and only accepts public web addresses, so
nothing on your network can use it. It contacts a site only when Prowlarr asks it to, and its
**Logs** button on the app's card shows each request and whether the check was passed. It works with a Cloudflare check that passes by itself.
Checks that need a person to click, and sites that block the request outright, still fail, as
they do with FlareSolverr, and Cloudflare changes its checks often. It needs the phone's WebView
(Android System WebView or Chrome), which every current phone has. It runs one check at a time.

## Good to know

- **Disk space.** A filed movie takes no extra space in the app's own storage: the download and the library
  share one file. A microSD card or USB drive can't do that, so there a movie takes space twice for as long as
  qBittorrent shares it. qBittorrent stops sharing once it has given as much as it took, after three days at most, and
  the finished download is then removed. If you installed qBittorrent before 0.2.0, set this yourself (Options →
  BitTorrent → Seeding Limits). If a site asks you to share for longer, raise it there.
- **API keys.** Each app's key is under Settings → General. In the terminal, type `alpine` and then
  `/usr/local/lib/homedroid/media-stack keys` to see all of them.
- **Updates.** These apps don't update themselves; their built-in updater is off. Use
  **Update** on the app in Super Homedroid when a new Super Homedroid release brings newer versions.
- **qBittorrent login.** Its Web UI asks for a password on every connection, including from the
  phone itself. Super Homedroid generates one (user `admin`), shows it on the qBittorrent card and uses
  it for Radarr, Sonarr, Lidarr, Prowlarr and the `torrent` command. If you change it in qBittorrent, put the
  new one in `/var/lib/qbittorrent/.homedroid-webui` and in those apps' download client settings.
- **Reconnect.** To have Super Homedroid make a connection again, delete its marker in the terminal
  and wait a few minutes, for example
  `rm /var/lib/radarr/.homedroid-linked-qbittorrent` for Radarr's qBittorrent connection.
- **From outside your home.** Through Tailscale the apps work as they do at home. Don't publish
  Prowlarr, Radarr, Sonarr or Lidarr on the internet with a Cloudflare tunnel; Seerr is the one meant
  for other people.

Use these apps for content you have the right to download.
