// Makes app/src/main/assets/big-buck-bunny.torrent, the file behind "Try it with a free film" on the Media page.
//
//   node tools/demo-torrent.mjs              download the film once and write the torrent file
//   node tools/demo-torrent.mjs --check      fail if the torrent file in the repository is a different one
//   node tools/demo-torrent.mjs --film dist  put the film itself into dist, if this is the release that carries it
//
// Big Buck Bunny is (c) 2008 Blender Foundation, https://peach.blender.org, CC BY 3.0, which allows passing it on. The
// torrent only holds the film's checksums and two addresses: our own release page, which is fast, and the Internet
// Archive (https://archive.org/details/BigBuckBunny_124), which keeps the film since 2011 and steps in when the first one
// doesn't answer. It names no tracker and is marked private, so a phone downloads the film from there and from nobody else.
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';

const FILM = 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4';
/** The one release that has the film among its files. Later ones needn't: the address stays. */
const RELEASE = '0.2.1', FILE = 'big-buck-bunny-360p.mp4';
const SOURCES = [`https://github.com/guffisk7/super-homedroid/releases/download/v${RELEASE}/${FILE}`, FILM];
const NAME = 'Big.Buck.Bunny.2008.360p.WEB-DL.H.264-Blender.mp4';
const PIECE = 1 << 19;
const OUT = new URL('../app/src/main/assets/big-buck-bunny.torrent', import.meta.url);

const str = b => { b = Buffer.isBuffer(b) ? b : Buffer.from(b); return Buffer.concat([Buffer.from(`${b.length}:`), b]); };
const int = n => Buffer.from(`i${n}e`);
const list = a => Buffer.concat([Buffer.from('l'), ...a.map(str), Buffer.from('e')]);
const dict = o => Buffer.concat([Buffer.from('d'), ...Object.keys(o).sort().flatMap(k => [str(k), o[k]]), Buffer.from('e')]);
const sha1 = b => createHash('sha1').update(b).digest();

const into = process.argv.includes('--film') ? process.argv[process.argv.indexOf('--film') + 1] : null;
if (into) {
  const version = /versionName = "(.*)"/.exec(await readFile(new URL('../app/build.gradle.kts', import.meta.url), 'utf8'))[1];
  if (version !== RELEASE) { console.log(`The film is a file of ${RELEASE}, not of ${version}`); process.exit(0); }
}
async function download() {
  for (let n = 1; ; n++) try {
    const res = await fetch(FILM);
    if (!res.ok) throw new Error(`${FILM} answered ${res.status}`);
    const film = Buffer.from(await res.arrayBuffer());
    if (Number(res.headers.get('content-length')) !== film.length) throw new Error('The download was cut off');
    return film;
  } catch (e) { if (n === 4) throw e; await new Promise(r => setTimeout(r, n * 10_000)); }
}
const film = await download(), pieces = [];
for (let i = 0; i < film.length; i += PIECE) pieces.push(sha1(film.subarray(i, i + PIECE)));
const torrent = dict({
  comment: str('Big Buck Bunny (c) 2008 Blender Foundation, peach.blender.org, CC BY 3.0'),
  info: dict({length: int(film.length), name: str(NAME), 'piece length': int(PIECE), pieces: str(Buffer.concat(pieces)), private: int(1)}),
  'url-list': list(SOURCES),
});
console.log(`${film.length} bytes, ${pieces.length} pieces, torrent ${torrent.length} bytes, sha256 ${createHash('sha256').update(torrent).digest('hex')}`);
if (into || process.argv.includes('--check')) {
  if (!torrent.equals(await readFile(OUT))) throw new Error('app/src/main/assets/big-buck-bunny.torrent is not the one made from the film');
  if (into) await writeFile(path.join(into, FILE), film);
} else await writeFile(OUT, torrent);
