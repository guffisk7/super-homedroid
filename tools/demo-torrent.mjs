// Makes app/src/main/assets/big-buck-bunny.torrent, the file behind "Try it with a free film" on the Media page.
//
//   node tools/demo-torrent.mjs            download the film once and write the file
//   node tools/demo-torrent.mjs --check    also fail if the file in the repository is a different one
//
// Big Buck Bunny is © 2008 Blender Foundation, https://peach.blender.org, CC BY 3.0. The torrent only holds the
// film's checksums and its address at the Internet Archive (https://archive.org/details/BigBuckBunny_124), which keeps
// it since 2011. It names no tracker and is marked private, so a phone downloads the film from there and from nobody else.
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';

const FILM = 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4';
const NAME = 'Big.Buck.Bunny.2008.360p.WEB-DL.H.264-Blender.mp4';
const PIECE = 1 << 19;
const OUT = new URL('../app/src/main/assets/big-buck-bunny.torrent', import.meta.url);

const str = b => { b = Buffer.isBuffer(b) ? b : Buffer.from(b); return Buffer.concat([Buffer.from(`${b.length}:`), b]); };
const int = n => Buffer.from(`i${n}e`);
const dict = o => Buffer.concat([Buffer.from('d'), ...Object.keys(o).sort().flatMap(k => [str(k), o[k]]), Buffer.from('e')]);

const res = await fetch(FILM);
if (!res.ok) throw new Error(`${FILM} answered ${res.status}`);
const pieces = [];
let hash = createHash('sha1'), inPiece = 0, length = 0;
for await (let part of res.body) {
  length += part.length;
  while (part.length) {
    const take = Math.min(PIECE - inPiece, part.length);
    hash.update(part.subarray(0, take));
    part = part.subarray(take);
    if ((inPiece += take) === PIECE) { pieces.push(hash.digest()); hash = createHash('sha1'); inPiece = 0; }
  }
}
if (inPiece) pieces.push(hash.digest());
if (Number(res.headers.get('content-length')) !== length) throw new Error('The download was cut off');

const torrent = dict({
  comment: str('Big Buck Bunny (c) 2008 Blender Foundation, peach.blender.org, CC BY 3.0'),
  info: dict({length: int(length), name: str(NAME), 'piece length': int(PIECE), pieces: str(Buffer.concat(pieces)), private: int(1)}),
  'url-list': str(FILM),
});
console.log(`${length} bytes, ${pieces.length} pieces, torrent ${torrent.length} bytes, sha256 ${createHash('sha256').update(torrent).digest('hex')}`);
if (process.argv.includes('--check')) {
  if (!torrent.equals(await readFile(OUT))) throw new Error('app/src/main/assets/big-buck-bunny.torrent is not the one made from the film');
} else await writeFile(OUT, torrent);
if (process.argv.includes('--print')) console.log('BASE64 ' + torrent.toString('base64'));
