'use strict';
// The Media page of the simulation (Media.kt): one tap installs the set, titles go from searching to ready.
const zlib = require('node:zlib');
const F = require('./fixtures.cjs');
const fail = (code, message) => { throw Object.assign(new Error(message), {code}); };
const KINDS = {movie: 'radarr', show: 'sonarr', music: 'lidarr'};
const SET = {qbittorrent: ['qBittorrent', 8081, 60, 95], prowlarr: ['Prowlarr', 9696, 230, 175], radarr: ['Radarr', 7878, 250, 240], sonarr: ['Sonarr', 8989, 260, 250],
  lidarr: ['Lidarr', 8686, 270, 250], jellyfin: ['Jellyfin', 8096, 420, 325], navidrome: ['Navidrome', 4533, 215, 52]};
const needs = kinds => ['qbittorrent', 'prowlarr', ...Object.keys(KINDS).filter(k => kinds.includes(k)).map(k => KINDS[k]), 'jellyfin', ...(kinds.includes('music') ? ['navidrome'] : [])];
const LIBRARY = {
  movie: [
    {ref: '10378', title: 'Big Buck Bunny', year: 2008, by: '', about: 'A rabbit with a kind heart meets three bullies of the forest and gives them what they deserve.'},
    {ref: '45745', title: 'Sintel', year: 2010, by: '', about: 'A lonely young woman looks for the baby dragon she once nursed back to health.'},
    {ref: '133701', title: 'Tears of Steel', year: 2012, by: '', about: 'A group of warriors and scientists gathers in Amsterdam to save the world from destructive robots.'},
    {ref: '775', title: 'A Trip to the Moon', year: 1902, by: '', about: 'Professor Barbenfouillis and five of his colleagues travel to the moon in a capsule fired from a giant cannon.'},
  ],
  show: [{ref: '170551', title: 'Pioneer One', year: 2010, by: '', about: 'An object falls from the sky and spreads radiation over Montana.'}],
  music: [
    {ref: '0b2f2d5e-1c5a-3b7b-9c5e-1f2a3b4c5d6e', title: 'The Slip', year: 2008, by: 'Nine Inch Nails', about: ''},
    {ref: '1b2f2d5e-1c5a-3b7b-9c5e-1f2a3b4c5d6e', title: 'Ghosts I–IV', year: 2008, by: 'Nine Inch Nails', about: ''},
  ],
};
/** A small picture in the title's own colour, as a PNG. */
function cover(ref) {
  const w = 60, h = 90, seed = [...ref].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7), rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) row[1 + x * 3 + c] = Math.round(70 + 70 * Math.sin((seed + c * 120) * Math.PI / 180 + y / 40) + (((x - 30) ** 2 + (y - 38) ** 2) < 260 ? 70 : 0));
    rows.push(row);
  }
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(F.crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
const createMedia = () => ({kinds: [], level: 'good', items: [], setup: null, sources: 0});
const installed = (p, id) => !!p.apps.find(a => a.def.id === id)?.installed;

function state(m, p) {
  const all = Object.keys(KINDS), plans = {};
  for (let bits = 1; bits < 8; bits++) {
    const kinds = all.filter((_, i) => bits >> i & 1), set = needs(kinds), missing = set.filter(id => !installed(p, id)), sum = (ids, i) => ids.reduce((n, id) => n + SET[id][i], 0);
    const diskMb = sum(missing, 2), ramMb = sum(set, 3);
    plans[kinds.join(',')] = {apps: set.map(id => SET[id][0]), missing: missing.map(id => SET[id][0]), diskMb, ramMb, fits: !missing.length ? 'ok' : m.freeMb < diskMb + 3000 ? 'space' : ramMb > m.ramTotalMb * 0.4 ? 'memory' : 'ok'};
  }
  return {
    kinds: all.map(id => ({id, available: true, chosen: m.kinds.includes(id), ready: m.kinds.includes(id) && installed(p, KINDS[id])})), level: m.level, plans, freeMb: m.freeMb, ramTotalMb: m.ramTotalMb,
    apps: needs(all).map(id => ({id, name: SET[id][0], port: SET[id][1], https: false, installed: installed(p, id), enabled: true, state: installed(p, id) ? 'running' : 'missing'})),
    setup: m.setup, sources: installed(p, 'prowlarr') ? m.sources : null, items: m.items.map(({step, ...i}) => i),
  };
}
/** Moves a title on by one step each time, as far as it gets: without a search site only the free film arrives. */
function follow(m, i, ctx) {
  const go = i.demo || m.sources > 0;
  Object.assign(i, {stage: go ? 'searching' : 'source', percent: undefined, speed: undefined, seconds: undefined, have: 0});
  if (!go) return;
  const steps = [{stage: 'downloading', percent: 20, speed: 1_940_000, seconds: 26}, {stage: 'downloading', percent: 70, speed: 2_310_000, seconds: 9}, {stage: 'filing', percent: undefined, speed: undefined, seconds: undefined}, {stage: 'ready', have: i.all}];
  const next = () => { const s = steps.shift(); if (!s || !m.items.includes(i)) return; Object.assign(i, s); ctx.later(next, ctx.stepMs); };
  ctx.later(next, ctx.stepMs);
}
function add(m, kind, hit, demo, ctx) {
  m.items = m.items.filter(i => !(i.kind === kind && i.ref === hit.ref));
  const i = {kind, ref: hit.ref, title: hit.title, year: hit.year, by: hit.by, poster: true, at: Date.now(), demo, have: 0, all: kind === 'movie' ? 1 : 10};
  m.items.unshift(i);
  follow(m, i, ctx);
}

/** [p] is the phone the request is for. */
function route(m, p, rest, method, b, url, res, send, ctx) {
  m.freeMb ??= 42_000; m.ramTotalMb ??= 7600;
  const what = rest.join('/'), kind = b.kind || url.searchParams.get('kind'), ready = k => m.kinds.includes(k) && installed(p, KINDS[k]);
  if (method === 'GET' && !what) return send(res, state(m, p));
  if (method === 'GET' && what === 'poster') return send(res, cover(url.searchParams.get('ref') || ''), 200, {'Content-Type': 'image/png'});
  if (what === 'search' || what === 'add') {
    if (!KINDS[kind]) fail(400, 'Choose movies, shows or music');
    if (!ready(kind)) fail(409, `Install ${SET[KINDS[kind]][0]} first`);
  }
  if (method === 'GET' && what === 'search') {
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    if (q.length < 2) fail(400, 'Type at least two letters');
    return send(res, {results: LIBRARY[kind].filter(x => `${x.title} ${x.by}`.toLowerCase().includes(q)).map(x => ({kind, ...x, poster: true, have: 'no'}))});
  }
  if (method !== 'POST') return false;
  if (what === 'install') {
    const kinds = Object.keys(KINDS).filter(k => String(b.kinds || '').split(',').includes(k));
    if (!kinds.length) fail(400, 'Choose movies, shows or music');
    if (m.setup?.running) fail(409, 'Another install is running');
    if (state(m, p).plans[kinds.join(',')].fits === 'space') fail(409, 'Not enough free space for these apps');
    m.kinds = Object.keys(KINDS).filter(k => m.kinds.includes(k) || kinds.includes(k));
    const todo = needs(kinds).filter(id => !installed(p, id)), all = todo.length;
    const step = n => {
      if (n === all) { m.setup = {app: null, done: all, all, running: true, percent: null, failed: []}; return ctx.later(() => { m.setup = null; }, ctx.stepMs); }
      m.setup = {app: SET[todo[n]][0], done: n, all, running: true, percent: 40, failed: []};
      ctx.later(() => { const a = p.apps.find(x => x.def.id === todo[n]); a.installed = a.enabled = true; F.serviceNames(a.def).forEach(name => F.bump(p, name)); step(n + 1); }, ctx.stepMs);
    };
    step(0);
    return send(res, {ok: true});
  }
  if (what === 'add') {
    if (b.episodes !== undefined && !['latest', 'all', 'new'].includes(b.episodes)) fail(400, 'Choose which episodes to get');
    const hit = LIBRARY[kind].find(x => x.ref === b.ref) || fail(404, `${SET[KINDS[kind]][0]} can't find this title`);
    add(m, kind, hit, false, ctx);
    return send(res, {ok: true});
  }
  if (what === 'demo') { if (!ready('movie')) fail(409, 'Install Radarr first'); add(m, 'movie', LIBRARY.movie[0], true, ctx); return send(res, {ok: true}); }
  if (what === 'quality') { if (!['small', 'good', 'best'].includes(b.level)) fail(400, 'Choose one of the three qualities'); m.level = b.level; return send(res, {ok: true, later: []}); }
  if (what === 'again' || what === 'remove') {
    const i = m.items.find(x => x.kind === b.kind && x.ref === b.ref) || fail(404, "That title isn't on the list any more");
    if (what === 'remove') m.items = m.items.filter(x => x !== i); else follow(m, i, ctx);
    return send(res, {ok: true});
  }
  return false;
}
module.exports = {createMedia, route, LIBRARY};
