// Part of tools/device-smoke.mjs (MODE=media): the media apps as one chain, from a title to a file in the library.
// What they search and download comes from this computer: a stand-in search site with two entries, a film that is free to
// share (Big Buck Bunny, CC BY 3.0, Blender Foundation) and an album made of silence. No torrent site is contacted.
// The names and years come from the apps' own servers (TMDb and MusicBrainz data), as for everyone.
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import {fetch} from './device-http.mjs';
import {terminal} from './device-parts.mjs';

const FILM = {url: 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4', tmdb: 10378, release: 'Big.Buck.Bunny.2008.480p.WEB-DL.x264-TEST'};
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

/** Installs [id] unless it is there, and waits until it answers. */
async function install(k, id) {
  const t = Date.now();
  if (!(await find(k, id)).installed) { await k.api(`modules/${id}/install`, {}); await k.job(`installing ${id}`, 30); }
  const url = await door(k, id);
  await k.until(`${id} answers`, 300, async () => { const r = await fetch(url + '/', {redirect: 'manual'}); if (r.status < 400 || r.status === 401) return true; throw new Error(`HTTP ${r.status}`); });
  const m = await find(k, id);
  console.log(`ok   ${id}: installed and answers after ${Math.round((Date.now() - t) / 1000)} s (${m.restarts || 0} restarts)`);
}

/** The API of Radarr, Sonarr, Lidarr or Prowlarr, once the login the dashboard shows for it works; [keys] is what the helper says of all keys. */
async function arr(k, id, keys) {
  const url = await door(k, id), v = ['prowlarr', 'lidarr'].includes(id) ? 'v1' : 'v3';
  await k.until(`signing in to ${id}`, 120, async () => {
    const c = await k.api(`modules/${id}/connection`);
    if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${c.password}`);
    const r = await fetch(`${url}/login`, {method: 'POST', redirect: 'manual', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({username: c.username, password: c.password, rememberMe: 'on'}).toString()});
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
    if (has && root.includes(HOLDS[id]) && known) return true;
    throw new Error(`downloader ${has}, folders ${root}, in Prowlarr ${known}`);
  });
  console.log(`ok   ${ids.join(', ')}: connected to qBittorrent, to their folders and to Prowlarr without any setting`);
}

const inPhone = async (k, command) => (await terminal(k, `clear; ${command}; echo "=$((6*7))="`, 60)).replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').replaceAll('\r', '').split('\n').filter(l => l.trim() && !/=42=|6\*7/.test(l)).map(l => `     ${l.trim().slice(0, 200)}`).join('\n');

async function film(k, apps, web) {
  const r = await fetch(FILM.url), data = Buffer.from(await r.arrayBuffer());
  if (!r.ok || data.length < 1e7) throw new Error(`the film from Blender: HTTP ${r.status}, ${data.length} bytes`);
  web.add('film', '2000', FILM.release, [{name: `${FILM.release}.mp4`, data}]);
  const found = await apps.radarr(`/movie/lookup/tmdb?tmdbId=${FILM.tmdb}`);
  console.log(`ok   Radarr finds ${found.title} (${found.year})`);
  const profile = (await apps.radarr('/qualityprofile')).find(p => p.name === 'Any'), t = Date.now();
  await apps.radarr('/movie', {...found, qualityProfileId: profile.id, rootFolderPath: HOLDS.radarr, monitored: true, minimumAvailability: 'released', addOptions: {searchForMovie: true}});
  let step = '';
  const done = await k.until('the film arrives in the library', 900, async () => {
    const m = (await apps.radarr(`/movie?tmdbId=${FILM.tmdb}`))[0], q = (await apps.radarr('/queue?includeMovie=false')).records[0];
    const now = q ? `${q.status} ${q.trackedDownloadState || ''} ${(q.statusMessages || []).flatMap(x => x.messages).join('; ')}`.trim() : m.hasFile ? 'filed' : 'searching';
    if (now !== step) { step = now; console.log(`     ${Math.round((Date.now() - t) / 1000)} s: ${step.slice(0, 200)}`); }
    if (m.hasFile) return m;
    throw new Error(step);
  });
  console.log(`ok   from the title to a filed movie in ${Math.round((Date.now() - t) / 1000)} s: ${done.movieFile?.relativePath}, ${Math.round(data.length / 1e6)} MB`);
}

async function album(k, apps, web) {
  const found = await k.until('Lidarr finds an artist', 180, async () => (await apps.lidarr(`/artist/lookup?term=${encodeURIComponent(ALBUM.artist)}`)).find(a => a.artistName === ALBUM.artist));
  console.log(`ok   Lidarr finds ${found.artistName}`);
  const [root] = await apps.lidarr('/rootfolder'), t = Date.now();
  const added = await apps.lidarr('/artist', {...found, qualityProfileId: root.defaultQualityProfileId, metadataProfileId: root.defaultMetadataProfileId, rootFolderPath: HOLDS.lidarr, monitored: true, addOptions: {monitor: 'none', searchForMissingAlbums: false}});
  const one = await k.until('Lidarr lists the albums', 420, async () => (await apps.lidarr(`/album?artistId=${added.id}`)).find(a => a.title === ALBUM.album && a.releases?.length));
  console.log(`ok   Lidarr lists ${one.title} (${(one.releaseDate || '').slice(0, 4)}) after ${Math.round((Date.now() - t) / 1000)} s`);
  const tracks = await k.until('the tracks', 120, async () => { const x = await apps.lidarr(`/track?albumId=${one.id}`); return x.length && x; });
  web.add('album', '3000', ALBUM.release, tracks.map(x => ({name: `${String(x.absoluteTrackNumber || x.trackNumber).padStart(2, '0')} - ${x.title.replace(/[^\w ,.'-]/g, '')}.mp3`,
    data: silence(x.duration / 1000, {TIT2: x.title, TPE1: ALBUM.artist, TPE2: ALBUM.artist, TALB: ALBUM.album, TRCK: `${x.absoluteTrackNumber || x.trackNumber}/${tracks.length}`, TYER: 2008})})));
  await apps.lidarr('/album/monitor', {albumIds: [one.id], monitored: true}, 'PUT');
  await apps.lidarr('/command', {name: 'AlbumSearch', albumIds: [one.id]});
  let step = '';
  await k.until('the album arrives in the library', 900, async () => {
    const s = (await apps.lidarr(`/album/${one.id}`)).statistics || {}, q = (await apps.lidarr('/queue')).records[0];
    const now = `${s.trackFileCount || 0} of ${tracks.length} tracks filed${q ? `, ${q.status} ${q.trackedDownloadState || ''} ${(q.statusMessages || []).flatMap(x => x.messages).join('; ')}` : ''}`.trim();
    if (now !== step) { step = now; console.log(`     ${Math.round((Date.now() - t) / 1000)} s: ${step.slice(0, 300)}`); }
    if (s.trackFileCount === tracks.length) return true;
    throw new Error(step);
  });
  console.log(`ok   Lidarr filed all ${tracks.length} tracks of ${ALBUM.album}`);
}

/** Installs the media apps and runs the chain. Returns the names of what failed. */
export async function checkMedia(k) {
  const failed = [], apps = {}, web = await site();
  const part = async (name, f) => { try { return await f() ?? true; } catch (e) { failed.push(name); console.log(`FAIL ${name}: ${e.message}`); return false; } };
  const ids = ['radarr', 'sonarr', 'lidarr'].filter(id => !process.env.MEDIA || process.env.MEDIA.split(' ').includes(id));
  try {
    for (const id of ['qbittorrent', 'prowlarr', ...ids]) await part(id, async () => {
      try { await install(k, id); } catch (e) { try { console.log((await k.api(`services/${id}/logs`)).lines.slice(-40).join('\n')); } catch { /* it never ran */ } throw e; }
    });
    const up = ids.filter(id => !failed.includes(id));
    await part('signing in', async () => { const keys = await inPhone(k, '/usr/local/lib/homedroid/media-stack keys'); for (const id of ['prowlarr', ...up]) { apps[id] = await arr(k, id, keys); console.log(`ok   ${id}: takes the login shown in the dashboard`); } });
    if (!await part('connections', () => connected(k, apps, up))) return failed;
    console.log(`info memory in MB: ${k.tryShell('ps -A -o NAME,RSS').split('\n').map(l => /^(Radarr|Sonarr|Lidarr|Prowlarr|qbittorrent-nox)\s+(\d+)/.exec(l.trim())).filter(Boolean).map(x => `${x[1]} ${Math.round(x[2] / 1024)}`).join(', ')}`);
    if (process.env.TRY) await part('the other build', async () => {
      // Whether another build starts at all in Android's sandbox: ten seconds after its start it has to say so.
      const [url, name] = process.env.TRY.split(' ');
      console.log(`info ${url.split('/').pop()}:\n${await inPhone(k, `rm -rf /tmp/try; mkdir /tmp/try; cd /tmp/try; wget -q -O a.tgz ${url} && tar xzf a.tgz && (timeout 25 ./${name}/${name} -nobrowser -data=/tmp/try/data 2>&1 | tail -12); rm -rf /tmp/try`)}`);
    });
    await part('the search site', async () => {
      web.add('none', '5000', 'Test.Show.S01E01.720p.WEB-DL.x264-TEST', [{name: 'a.txt', data: Buffer.from('test')}]);
      const form = (await apps.prowlarr('/indexer/schema')).find(x => x.implementation === 'Torznab');
      const set = {baseUrl: web.base, apiPath: '/api', apiKey: ''};
      await apps.prowlarr('/indexer?forceSave=true', {...form, name: 'Test', enable: true, appProfileId: 1, priority: 25, fields: form.fields.map(f => f.name in set ? {...f, value: set[f.name]} : f)});
      for (const id of up) await k.until(`${id} gets the search site`, 180, async () => (await apps[id]('/indexer')).some(x => /Test/.test(x.name)));
      console.log(`ok   one search site added in Prowlarr reaches ${up.join(', ')}`);
    });
    if (apps.radarr) await part('a movie', () => film(k, apps, web));
    if (apps.lidarr) await part('an album', () => album(k, apps, web));
    await part('space', async () => console.log(`info how the files are kept:\n${await inPhone(k, 'cd /media; du -sm . Downloads Movies Music; ls -la Downloads Movies/*/ | cut -c1-180 | head -30')}`));
  } finally { web.close(); }
  return failed;
}
