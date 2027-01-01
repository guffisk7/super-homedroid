// Part of tools/device-smoke.mjs (MODE=media): the Media page as one chain, from one tap on a fresh phone to a title that
// can be played. The film is the page's own free one (Big Buck Bunny, CC BY 3.0, Blender Foundation). The album comes from
// this computer: a stand-in search site and files made of silence. No torrent site is contacted.
// The names and years come from the apps' own servers (TMDb and MusicBrainz data), as for everyone.
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import {fetch} from './device-http.mjs';
import {terminal} from './device-parts.mjs';

const ALBUM = {artist: 'Nine Inch Nails', album: 'The Slip', release: 'Nine Inch Nails - The Slip (2008) [MP3 320]'};

const bencode = v => typeof v === 'number' ? Buffer.from(`i${v}e`) : Buffer.isBuffer(v) ? Buffer.concat([Buffer.from(`${v.length}:`), v]) : typeof v === 'string' ? bencode(Buffer.from(v))
  : Array.isArray(v) ? Buffer.concat([Buffer.from('l'), ...v.map(bencode), Buffer.from('e')])
    : Buffer.concat([Buffer.from('d'), ...Object.keys(v).sort().flatMap(k => [bencode(k), bencode(v[k])]), Buffer.from('e')]);

/** A torrent of [files] ({name, data}) in a folder [name], which this computer hands out itself (a web seed). */
function torrent(name, files, seed) {
  const all = Buffer.concat(files.map(f => f.data)), size = 1 << 18, pieces = [];
  for (let i = 0; i < all.length; i += size) pieces.push(crypto.createHash('sha1').update(all.subarray(i, i + size)).digest());
  return bencode({'url-list': seed, info: {name, 'piece length': size, pieces: Buffer.concat(pieces), files: files.map(f => ({length: f.data.length, path: [f.name]}))}});
}

/** [seconds] of silence as an MP3 file with tags. */
function silence(seconds, tags) {
  const frame = Buffer.alloc(1044); frame.set([0xff, 0xfb, 0xe0, 0xc4]); // MPEG 1 layer III, 320 kbit/s, 44.1 kHz, joint stereo
  const text = (id, s) => { const b = Buffer.concat([Buffer.from([3]), Buffer.from(s)]), h = Buffer.alloc(10); h.write(id); h.writeUInt32BE(b.length, 4); return Buffer.concat([h, b]); };
  const body = Buffer.concat(Object.entries(tags).map(([k, v]) => text(k, String(v)))), n = body.length;
  const head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
  return Buffer.concat([head, body, ...Array(Math.ceil(seconds * 44100 / 1152)).fill(frame)]);
}

/** The stand-in search site (Torznab, which Prowlarr speaks) and the server the downloads come from. */
async function site() {
  const releases = [], files = new Map(), asked = [];
  const xml = s => `<?xml version="1.0" encoding="UTF-8"?>${s}`, esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let base = '';
  const server = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), cats = (u.searchParams.get('cat') || '').split(',').filter(Boolean);
    const send = (type, body, status = 200, headers = {}) => { r.writeHead(status, {'Content-Type': type, 'Content-Length': body.length, ...headers}); r.end(q.method === 'HEAD' ? undefined : body); };
    if (u.pathname === '/api') {
      asked.push(u.search);
      if (u.searchParams.get('t') === 'caps') return send('application/xml', Buffer.from(xml('<caps><server title="Test"/><limits max="100" default="100"/><searching><search available="yes" supportedParams="q"/><tv-search available="yes" supportedParams="q,season,ep"/><movie-search available="yes" supportedParams="q"/><audio-search available="yes" supportedParams="q,artist,album"/></searching><categories><category id="2000" name="Movies"/><category id="3000" name="Audio"/><category id="5000" name="TV"/></categories></caps>')));
      const hits = releases.filter(x => !cats.length || cats.some(c => c.slice(0, 1) === x.cat.slice(0, 1)));
      const items = hits.map(x => `<item><title>${esc(x.title)}</title><guid>${base}/t/${x.id}.torrent</guid><pubDate>${new Date(Date.now() - 864e5).toUTCString()}</pubDate><size>${x.size}</size><link>${base}/t/${x.id}.torrent</link><category>${x.cat}</category><enclosure url="${base}/t/${x.id}.torrent" length="${x.size}" type="application/x-bittorrent"/><torznab:attr name="category" value="${x.cat}"/><torznab:attr name="seeders" value="50"/><torznab:attr name="peers" value="60"/></item>`);
      return send('application/rss+xml', Buffer.from(xml(`<rss version="2.0" xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel><title>Test</title>${items.join('')}</channel></rss>`)));
    }
    const data = files.get(decodeURIComponent(u.pathname));
    if (!data) return send('text/plain', Buffer.from('no'), 404);
    const range = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range || '');
    if (!range) return send('application/octet-stream', data, 200, {'Accept-Ranges': 'bytes'});
    const from = Number(range[1]), to = Math.min(range[2] ? Number(range[2]) : data.length - 1, data.length - 1);
    send('application/octet-stream', data.subarray(from, to + 1), 206, {'Content-Range': `bytes ${from}-${to}/${data.length}`});
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  base = `http://127.0.0.1:${port}`;
  execFileSync('adb', ['reverse', `tcp:${port}`, `tcp:${port}`]);
  return {base, asked, close: () => { server.close(); try { execFileSync('adb', ['reverse', '--remove', `tcp:${port}`]); } catch { /* the phone is gone */ } },
    add(id, cat, title, list) {
      const t = torrent(title, list, `${base}/w/`);
      for (const f of list) files.set(`/w/${title}/${f.name}`, f.data);
      files.set(`/t/${id}.torrent`, t);
      releases.push({id, cat, title, size: list.reduce((n, f) => n + f.data.length, 0)});
    }};
}

const find = async (k, id) => (await k.api('modules')).apps.find(a => a.id === id);
const doors = {};
/** The page of app [id] from this computer. */
const door = async (k, id) => `http://127.0.0.1:${doors[id] ||= k.forward((await find(k, id)).port)}`;

/** What the phone's install log says about installs that failed: the last lines of each. */
async function whyFailed(k) {
  const log = (await k.api('job')).log || [], out = [];
  log.forEach((l, i) => { if (/── failed/.test(l)) { let a = i; while (a > 0 && !/── (Installing|Updating) /.test(log[a])) a--; out.push(...log.slice(Math.max(a, i - 12), i + 1)); } });
  if (out.length) console.log(`     the install log:\n${out.map(l => `       ${l.slice(0, 260)}`).join('\n')}`);
}

/** One tap: the whole set, as the page installs it. */
async function setUp(k) {
  const before = await k.api('media'), all = 'movie,show,music', plan = before.plans[all], t = Date.now();
  console.log(`     the page says: ${plan.missing.join(', ')}; ${plan.diskMb} MB of storage, ${plan.ramMb} MB of memory, ${plan.fits}`);
  await whyFailed(k);
  await k.api('media/install', {kinds: all});
  let step = '', back = null;
  const s = await k.until('the set is installed', 2400, async () => {
    const m = await k.api('media');
    if (!m.setup) return m;
    const now = m.setup.app ? `${m.setup.app} (${m.setup.done + 1} of ${m.setup.all})` : 'connecting';
    if (now !== step) { step = now; console.log(`     ${Math.round((Date.now() - t) / 1000)} s: ${step}`); }
    // The network goes away for a moment while something is downloaded. The set has to arrive all the same.
    if (k.cut && back === null && /^Prowlarr/.test(step)) { k.shell('svc wifi disable; svc data disable'); back = Date.now() + 12_000; console.log('     the network is off'); }
    if (back && Date.now() > back) { back = 0; k.shell('svc wifi enable; svc data enable'); console.log('     the network is on again'); }
    if (!m.setup.running) throw Object.assign(new Error(m.setup.failed.map(f => `${f.name}: ${f.error}`).join('; ')), {final: true});
    throw new Error(step);
  });
  if (k.cut) {
    const again = ((await k.api('job')).log || []).filter(l => /Trying again in/.test(l)).length;
    if (!again) throw new Error('nothing had to be tried again although the network was off');
    console.log(`ok   the network went away for 12 s while it installed; ${again} more ${again > 1 ? 'tries' : 'try'} and it went on`);
  }
  const down = s.apps.filter(a => a.state !== 'running');
  if (down.length) throw new Error(`not running: ${down.map(a => `${a.id} ${a.state}`).join(', ')}`);
  console.log(`ok   one tap installs and connects ${s.apps.length} apps in ${Math.round((Date.now() - t) / 1000)} s`);
}

/** The API of Radarr, Sonarr, Lidarr or Prowlarr, once the login the dashboard shows for it works; [keys] is what the helper says of all keys. */
async function arr(k, id, keys) {
  const url = await door(k, id), v = ['prowlarr', 'lidarr'].includes(id) ? 'v1' : 'v3';
  await k.until(`signing in to ${id}`, 120, async () => {
    const c = await k.api(`modules/${id}/connection`);
    if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${c.password}`);
    const r = await fetch(`${url}/login`, {method: 'POST', redirect: 'manual', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({username: c.username, password: c.password, rememberMe: 'true'}).toString()});
    if (r.status === 302 && !/loginFailed/.test(r.headers.get('location') || '')) return true;
    throw new Error(`its login is refused (${r.status})`);
  });
  const key = new RegExp(`${id}: ([0-9a-f]{32})`, 'i').exec(keys)?.[1];
  if (!key) throw new Error(`no API key for ${id}`);
  if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${key}`);
  return async (path, body, method = body ? 'POST' : 'GET') => {
    const r = await fetch(`${url}/api/${v}${path}`, {method, headers: {'X-Api-Key': key, 'Content-Type': 'application/json'}, body: body && JSON.stringify(body), signal: AbortSignal.timeout(120_000)});
    const text = await r.text();
    if (!r.ok) throw new Error(`${id} ${path.split('?')[0]}: HTTP ${r.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
}

const HOLDS = {radarr: '/media/Movies', sonarr: '/media/Shows', lidarr: '/media/Music'};

/** The app connected everything by itself: the downloader and the folder in each, and all of them in Prowlarr. */
async function connected(k, apps, ids) {
  for (const id of ids) await k.until(`${id} is connected`, 420, async () => {
    const has = (await apps[id]('/downloadclient')).some(c => c.implementation === 'QBittorrent'), root = (await apps[id]('/rootfolder')).map(f => f.path.replace(/\/$/, ''));
    const known = (await apps.prowlarr('/applications')).some(a => a.implementation.toLowerCase() === id);
    if (has && root.includes(HOLDS[id]) && known) {
      const [c] = await apps[id]('/downloadclient');
      if (!c.removeCompletedDownloads) throw new Error('finished downloads stay for ever');
      return true;
    }
    throw new Error(`downloader ${has}, folders ${root}, in Prowlarr ${known}`);
  });
  console.log(`ok   ${ids.join(', ')}: connected to qBittorrent, to their folders and to Prowlarr without any setting`);
}

/** What [command] prints inside Alpine; the dashboard's terminal itself opens Android's shell. No single quotes in it. */
const inPhone = async (k, command) => (await terminal(k, `clear; alpine -c '${command}'; echo "=$((6*7))="`, 90)).replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').replaceAll('\r', '').split('\n').filter(l => l.trim() && !/=42=|6\*7/.test(l)).map(l => `     ${l.trim().slice(0, 200)}`).join('\n');

/** Waits for a title on the page to be ready to play and prints its way there. */
async function arrives(k, ref, seconds) {
  const t = Date.now();
  let step = '';
  return k.until('it is ready to play', seconds, async () => {
    const i = (await k.api('media')).items.find(x => x.ref === ref);
    if (!i) throw new Error('it is not on the list');
    const now = [i.stage, i.stage === 'downloading' ? `${i.percent}%${i.speed ? ` ${Math.round(i.speed / 1024)} KB/s ${i.seconds} s left` : ''}` : '', i.all > 1 ? `${i.have} of ${i.all}` : '', i.why || ''].filter(Boolean).join(' ');
    if (now !== step) { step = now; console.log(`     ${Math.round((Date.now() - t) / 1000)} s: ${step.slice(0, 250)}`); }
    if (i.stage === 'ready') return Math.round((Date.now() - t) / 1000);
    throw new Error(step);
  });
}

async function film(k, apps) {
  const hits = (await k.api(`media/search?kind=movie&q=${encodeURIComponent('big buck bunny')}`)).results, hit = hits.find(h => h.ref === '10378');
  if (!hit) throw new Error(`the search has ${hits.map(h => h.title).join(', ') || 'nothing'}`);
  const cover = await fetch(`http://127.0.0.1:${k.dashboard()}/api/media/poster?kind=movie&ref=10378`, {headers: {cookie: k.cookie()}}), bytes = (await cover.arrayBuffer()).byteLength;
  console.log(`ok   search finds ${hit.title} (${hit.year}); its cover: HTTP ${cover.status} ${cover.headers.get('content-type')} ${bytes} bytes`);
  await k.api('media/demo', {});
  console.log(`ok   the free film is ready to play after ${await arrives(k, '10378', 1500)} s`);
  const m = (await apps.radarr('/movie?tmdbId=10378'))[0];
  console.log(`     ${m.path}/${m.movieFile?.relativePath}, ${m.movieFile?.quality?.quality?.name}, ${m.movieFile?.mediaInfo?.resolution} ${m.movieFile?.mediaInfo?.videoCodec}`);
}

async function quality(k, apps) {
  const cut = async id => { const p = (await apps[id]('/qualityprofile')).find(x => x.name === 'Super Homedroid'); if (!p) throw new Error(`${id} has no profile`); return p.items.find(i => (i.items.length ? i.id : i.quality.id) === p.cutoff)?.name || p.items.find(i => i.quality?.id === p.cutoff)?.quality.name; };
  const seen = {};
  for (const level of ['small', 'best', 'good']) {
    const {later} = await k.api('media/quality', {level});
    if (later.length) throw new Error(`${later} didn't take it`);
    seen[level] = [await cut('radarr'), await cut('sonarr'), await cut('lidarr')].join(' / ');
  }
  console.log(`ok   quality reaches all three: small stops at ${seen.small}; good at ${seen.good}; best at ${seen.best}`);
}

async function album(k, apps, web) {
  const hits = (await k.api(`media/search?kind=music&q=${encodeURIComponent(`${ALBUM.artist} ${ALBUM.album}`)}`)).results;
  const hit = hits.find(h => h.title === ALBUM.album && h.by === ALBUM.artist);
  if (!hit) throw new Error(`the search has ${hits.map(h => `${h.by}: ${h.title}`).join(', ') || 'nothing'}`);
  await k.api('media/add', {kind: 'music', ref: hit.ref});
  console.log(`ok   Lidarr takes ${hit.title} by ${hit.by} (${hit.year})`);
  const one = await k.until('Lidarr reads the album', 420, async () => (await apps.lidarr(`/album?foreignAlbumId=${hit.ref}`)).find(a => a.releases?.length));
  const tracks = await k.until('the tracks', 120, async () => { const x = await apps.lidarr(`/track?albumId=${one.id}`); return x.length && x; });
  web.add('album', '3000', ALBUM.release, tracks.map(x => ({name: `${String(x.absoluteTrackNumber || x.trackNumber).padStart(2, '0')} - ${x.title.replace(/[^\w ,.'-]/g, '')}.mp3`,
    data: silence(x.duration / 1000, {TIT2: x.title, TPE1: ALBUM.artist, TPE2: ALBUM.artist, TALB: ALBUM.album, TRCK: `${x.absoluteTrackNumber || x.trackNumber}/${tracks.length}`, TYER: 2008})})));
  // Reading the artist is done now: only this one album may be wanted.
  await k.until('only this album is wanted', 300, async () => {
    const wanted = (await apps.lidarr(`/album?artistId=${one.artistId}`)).filter(a => a.monitored).map(a => a.title);
    if (wanted.length === 1 && wanted[0] === ALBUM.album) return true;
    throw new Error(`wanted: ${wanted.join(', ') || 'none'}`);
  });
  await k.api('media/again', {kind: 'music', ref: hit.ref});
  console.log(`ok   the album is ready to play after ${await arrives(k, hit.ref, 1200)} s, ${tracks.length} tracks`);
}

async function show(k) {
  const {results} = await k.api(`media/search?kind=show&q=${encodeURIComponent('Pioneer One')}`), hit = results.find(h => h.title === 'Pioneer One');
  if (!hit) throw new Error(`the search has ${results.map(h => h.title).join(', ') || 'nothing'}`);
  await k.api('media/add', {kind: 'show', ref: hit.ref, episodes: 'latest'});
  const i = await k.until('the show is on the list', 60, async () => (await k.api('media')).items.find(x => x.ref === hit.ref));
  await k.api('media/remove', {kind: 'show', ref: hit.ref});
  if ((await k.api('media')).items.some(x => x.ref === hit.ref)) throw new Error('it stays on the list');
  console.log(`ok   ${hit.title} (${hit.year}) goes on the list (${i.stage}) and off again`);
}

/** Jellyfin and Navidrome really have them: their first login is made, then their own search is asked. */
async function players(k) {
  const user = 'test', password = crypto.randomBytes(12).toString('hex');
  if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${password}`);
  else console.log(`      the login this test makes for Jellyfin and Navidrome: ${user} / ${password}`);
  const jf = await door(k, 'jellyfin'), who = 'MediaBrowser Client="test", Device="test", DeviceId="test", Version="1"';
  const call = async (path, body, token) => {
    const r = await fetch(jf + path, {method: body === undefined ? 'GET' : 'POST', headers: {'Content-Type': 'application/json', Authorization: who + (token ? `, Token="${token}"` : '')}, body: body && JSON.stringify(body)}), text = await r.text();
    if (!r.ok) throw new Error(`Jellyfin ${path.split('?')[0]}: HTTP ${r.status}`);
    return text ? JSON.parse(text) : null;
  };
  await k.until('Jellyfin answers', 300, () => call('/Startup/User'));
  await call('/Startup/User', {Name: user, Password: password});
  await call('/Startup/Complete', {});
  const token = (await call('/Users/AuthenticateByName', {Username: user, Pw: password})).AccessToken;
  const libraries = (await call('/Library/VirtualFolders', undefined, token)).map(l => l.Name).sort().join(', ');
  await call('/Library/Refresh', {}, token);
  const has = type => k.until(`Jellyfin shows the ${type}`, 420, async () => (await call(`/Items?recursive=true&includeItemTypes=${type}`, undefined, token)).Items[0]);
  await has('Movie');
  const movie = await k.until('Jellyfin fetches the film\'s details', 240, async () => (await call('/Items?recursive=true&includeItemTypes=Movie&fields=ProviderIds,Path', undefined, token)).Items.find(x => x.ProviderIds?.Tmdb && x.ImageTags?.Primary));
  const all = (await call('/Items?recursive=true&includeItemTypes=Movie', undefined, token)).Items.map(x => x.Name);
  if (all.length !== 1) throw new Error(`Jellyfin has the film ${all.length} times: ${all.join(', ')} (libraries ${libraries})`);
  console.log(`ok   Jellyfin has the libraries ${libraries} and shows ${movie.Name} (${movie.ProductionYear ?? '?'}) once, with its poster: ${movie.Path}`);
  const album = await has('MusicAlbum');
  if (!album.Name.startsWith(ALBUM.album)) throw new Error(`Jellyfin calls the album ${album.Name}`);
  console.log(`ok   Jellyfin shows the album ${album.Name}`);
  const nd = await door(k, 'navidrome'), json = {'Content-Type': 'application/json'};
  const made = await (await fetch(`${nd}/auth/createAdmin`, {method: 'POST', headers: json, body: JSON.stringify({username: user, password})})).json();
  if (!made.token) throw new Error('Navidrome took no first login');
  const name = await k.until('Navidrome shows the album', 420, async () => {
    const r = await fetch(`${nd}/api/album`, {headers: {'X-ND-Authorization': `Bearer ${made.token}`}});
    return (await r.json())[0]?.name;
  });
  console.log(`ok   Navidrome plays the same folder and shows ${name}`);
}

/** Whether a phone with these [apps] and this answer of api/media holds only what this chain leaves behind, or nothing at all. */
export function leftBehind(apps, media) {
  if (!apps.length && !media.items.length) return true;
  const set = new Set(media.apps.map(a => a.id));
  return apps.every(id => set.has(id)) && media.sources === 1 && media.items.some(i => i.title === ALBUM.album && i.by === ALBUM.artist)
    && media.items.every(i => i.demo || i.title === ALBUM.album && i.by === ALBUM.artist);
}

/** Runs the chain. Returns the names of what failed. */
export async function checkMedia(k) {
  const failed = [], apps = {}, web = await site(), ids = ['radarr', 'sonarr', 'lidarr'];
  const part = async (name, f) => { try { return await f() ?? true; } catch (e) { failed.push(name); console.log(`FAIL ${name}: ${e.message}`); return false; } };
  try {
    if (!await part('one tap', () => setUp(k))) {
      if (k.cut) k.tryShell('svc wifi enable; svc data enable');
      await whyFailed(k).catch(() => {});
      for (const id of ['prowlarr', ...ids]) try { console.log((await k.api(`services/${id}/logs`)).lines.slice(-25).join('\n')); } catch { /* it never ran */ }
    }
    await part('signing in', async () => { const keys = await inPhone(k, '/usr/local/lib/homedroid/media-stack keys'); if (!/prowlarr: /i.test(keys)) throw new Error(`the keys: ${keys.slice(0, 600)}`); for (const id of ['prowlarr', ...ids]) { apps[id] = await arr(k, id, keys); console.log(`ok   ${id}: takes the login shown in the dashboard`); } });
    if (!await part('connections', () => connected(k, apps, ids))) return failed;
    const memory = k.tryShell('ps -A -o NAME,RSS').split('\n').map(l => /^(Radarr|Sonarr|Lidarr|Prowlarr|qbittorrent-nox|jellyfin|navidrome)\s+(\d+)/.exec(l.trim())).filter(Boolean).map(x => [x[1], Math.round(x[2] / 1024)]);
    console.log(`info memory in MB: ${memory.map(x => x.join(' ')).join(', ')}; together ${memory.reduce((n, x) => n + x[1], 0)}`);
    await part('the free film', () => film(k, apps));
    await part('quality', () => quality(k, apps));
    await part('a show', () => show(k));
    await part('the search site', async () => {
      // Each app refuses a site that has nothing of its kind.
      for (const [id, cat, title] of [['m', '2000', 'Test.Movie.2001.720p.WEB-DL.x264-TEST'], ['s', '5000', 'Test.Show.S01E01.720p.WEB-DL.x264-TEST'], ['a', '3000', 'Test Artist - Test Album (2001) [MP3 320]']]) web.add(id, cat, title, [{name: 'a.txt', data: Buffer.from('test')}]);
      const form = (await apps.prowlarr('/indexer/schema')).find(x => x.implementation === 'Torznab');
      const set = {baseUrl: web.base, apiPath: '/api', apiKey: ''};
      await apps.prowlarr('/indexer?forceSave=true', {...form, name: 'Test', enable: true, appProfileId: 1, priority: 25, fields: form.fields.map(f => f.name in set ? {...f, value: set[f.name]} : f)});
      for (const id of ids) await k.until(`${id} gets the search site`, 180, async () => (await apps[id]('/indexer')).some(x => /Test/.test(x.name)));
      console.log(`ok   one search site added in Prowlarr reaches ${ids.join(', ')}`);
    });
    await part('an album', () => album(k, apps, web));
    await part('space', async () => console.log(`info how the files are kept:\n${await inPhone(k, 'cd /media; du -sm . Downloads Movies Music; ls -la Downloads Movies/*/ | cut -c1-170 | head -30; ls -d Music/*/*; ls Music/*/* | head -5')}`));
    await part('the players', () => players(k));
  } finally { web.close(); }
  return failed;
}
