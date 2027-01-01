'use strict';
// The Media page: its pure helpers, its place in the dashboard, and the mock endpoints from one tap to a title that can
// be played. The phone's side is covered by MediaCoreTest; the real chain by tools/device-smoke.mjs (MODE=media).
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {createMockServer} = require('./dashboard-mock/server.cjs');
const html = fs.readFileSync('app/src/main/assets/dashboard.html', 'utf8').replace(/\r\n/g, '\n');
const kotlin = fs.readFileSync('app/src/main/java/dev/homedroid/Media.kt', 'utf8'), core = fs.readFileSync('app/src/main/java/dev/homedroid/MediaCore.kt', 'utf8');
const a = html.indexOf('// ---- Media helpers'), b = html.indexOf('// ---- End media helpers');
const page = html.slice(html.indexOf('// ---- Media ---'), html.indexOf('// ---- End media ---'));
const names = src => [...src.matchAll(/^(?:async )?(?:function|const) (\w+)/gm)].map(m => m[1]).join(',');
const ctx = vm.createContext({t: (s, ...v) => s.replace(/%(\d)/g, (m, i) => v[i - 1] ?? m)});
vm.runInContext(html.match(/^const rate = .*$/m)[0] + '\n' + html.slice(a, b) + `\nthis.api = {${names(html.slice(a, b))}};`, ctx);
const M = ctx.api, plain = x => JSON.parse(JSON.stringify(x));
const state = (over = {}) => ({kinds: ['movie', 'show', 'music'].map(id => ({id, available: true, chosen: false, ready: false})), plans: {}, ...over});

test('the page is wired into the dashboard and reachable on its own path', () => {
  assert.ok(a > 0 && b > a && page.length > 1000);
  assert.match(html, /<a title="Media" href="#media" data-tab="media">/);
  assert.match(html, /<section data-view="media" class="hidden">/);
  for (const id of ['mdSetup', 'mdFind', 'mdForm', 'mdQuery', 'mdKinds', 'mdHits', 'mdTitles', 'mdMore']) assert.ok(html.includes(`id="${id}"`), id);
  const used = new Set([...page.matchAll(/data-act="(md\w+)"/g)].map(m => m[1]));
  for (const act of used) assert.match(page, new RegExp(`^  (?:async )?${act}[(:]`, 'm'), act);
  assert.ok(used.size >= 9);
  assert.match(page, /registerPage\('media', renderMedia, 4000\);/);
  assert.match(fs.readFileSync('app/src/main/java/dev/homedroid/DirectLinksCore.kt', 'utf8'), /"media"/);
  assert.match(fs.readFileSync('app/src/main/java/dev/homedroid/DashboardActivity.kt', 'utf8'), /pages = setOf\([^)]*"media"/);
});

test('the page knows the kinds, stages and qualities the phone uses', () => {
  const kinds = [...core.matchAll(/^        (?:MOVIE|SHOW|MUSIC)\("(\w+)"/gm)].map(m => m[1]);
  assert.deepEqual(kinds, Object.keys(plain(M.MD_KINDS)));
  assert.deepEqual([...core.matchAll(/^        (?:SMALL|GOOD|BEST)\("(\w+)"/gm)].map(m => m[1]), plain(M.mdLevels).map(l => l[0]));
  const stages = new Set([...(core + kotlin).matchAll(/put\("stage", "(\w+)"\)/g)].map(m => m[1]));
  assert.ok(stages.size >= 8);
  const said = new Set();
  for (const stage of stages) { const s = M.mdSays({kind: 'movie', stage, why: 'x', percent: 3}); assert.ok(s, stage); said.add(s); }
  assert.equal(said.size, stages.size, 'each stage says something of its own');
  for (const path of ['install', 'add', 'again', 'remove', 'quality', 'demo']) { assert.ok(kotlin.includes(`listOf("${path}")`), path); assert.ok(page.includes(`media/${path}`), path); }
});

test('says how far a title is, with its episodes or tracks', () => {
  assert.equal(M.mdSays({kind: 'movie', stage: 'downloading', percent: 42, have: 0, all: 1}), 'Downloading: 42%');
  assert.equal(M.mdSays({kind: 'show', stage: 'downloading', percent: 5, have: 3, all: 10}), 'Downloading: 5% · 3 of 10 episodes');
  assert.equal(M.mdSays({kind: 'music', stage: 'ready', have: 10, all: 10}), 'Ready to play');
  assert.equal(M.mdSays({kind: 'music', stage: 'waiting', have: 4, all: 10}), 'Nothing found yet. The phone keeps looking. · 4 of 10 tracks');
  assert.equal(M.mdSays({kind: 'movie', stage: 'stuck', why: 'No files found', have: 0, all: 1}), 'Needs your help: No files found');
});

test('says how fast a download is and how long it takes', () => {
  const says = o => M.mdSays({kind: 'movie', stage: 'downloading', percent: 42, have: 0, all: 1, ...o}).replace(/\u00a0/g, ' ');
  assert.equal(says({speed: 1887437, seconds: 492}), 'Downloading: 42% · 1.8 MB/s · 9 min left');
  assert.equal(says({speed: 71680, seconds: 59}), 'Downloading: 42% · 70 KB/s · less than a minute left');
  assert.equal(says({speed: 71680, seconds: 3600}), 'Downloading: 42% · 70 KB/s · 1 h 0 min left');
  assert.equal(says({speed: 71680, seconds: 3541}), 'Downloading: 42% · 70 KB/s · 1 h 0 min left', 'never 60 minutes');
  assert.equal(says({speed: 12, seconds: 200000}), 'Downloading: 42% · 12 B/s · more than a day left');
  assert.equal(says({stalled: true}), 'Downloading: 42% · nobody is sending it right now');
  assert.equal(says({kind: 'show', all: 10, have: 3, speed: 1048576, seconds: 120}), 'Downloading: 42% · 1.0 MB/s · 2 min left · 3 of 10 episodes');
  assert.equal(M.mdSays({kind: 'movie', stage: 'filing', speed: 5, seconds: 5}), M.mdSays({kind: 'movie', stage: 'filing'}), 'only while it downloads');
  for (const bad of ['<b>', null, -1, NaN]) assert.equal(says({speed: bad, seconds: bad}), 'Downloading: 42%');
});

test('draws the way of a title in four steps', () => {
  const done = i => (M.mdSteps(i).match(/class="done"/g) || []).length;
  assert.deepEqual(['searching', 'downloading', 'filing', 'ready'].map(stage => done({stage, percent: 50})), [0, 1, 2, 4]);
  assert.match(M.mdSteps({stage: 'downloading', percent: 50}), /--p:50%/);
  assert.match(M.mdSteps({stage: 'downloading', percent: '"><b>'}), /--p:3%/, 'only a number gets into the style');
  assert.match(M.mdSteps({stage: 'searching'}), /now busy/);
  assert.doesNotMatch(M.mdSteps({stage: 'source'}), /busy/, 'nothing moves while nothing is looked for');
  assert.match(M.mdSteps({stage: 'stuck'}), /md-steps stuck/);
});

test('picks what fits the phone when the page opens the first time', () => {
  const plan = fits => ({fits});
  assert.deepEqual(plain(M.mdFirstPick(state({plans: {'movie,show,music': plan('ok')}}))), ['movie', 'show', 'music']);
  assert.deepEqual(plain(M.mdFirstPick(state({plans: {'movie,show,music': plan('memory'), 'movie,music': plan('memory'), movie: plan('ok')}}))), ['movie']);
  assert.deepEqual(plain(M.mdFirstPick(state({plans: {movie: plan('space')}}))), ['movie']);
  const small = state({plans: {'movie,music': plan('ok')}}); small.kinds[1].available = false;
  assert.deepEqual(plain(M.mdFirstPick(small)), ['movie', 'music'], 'a phone Sonarr has no version for');
  assert.equal(M.mdKey(['music', 'movie']), 'movie,music', 'in the order the phone names its plans by');
  assert.equal(M.mdSetupPercent({done: 1, all: 4, percent: 50}), 38);
  assert.equal(M.mdSetupPercent({done: 0, all: 0}), 100);
});

test('text from the phone and the web is escaped, and every phrase has its translations', () => {
  for (const raw of ['x.title', 'i.title', 'x.by', 'i.by', 'x.about', 'f.name', 'f.error', 'a.name']) assert.doesNotMatch(page, new RegExp('\\$\\{' + raw.replace('.', '\\.') + '\\}'), raw);
  const rows = html.slice(html.indexOf('// ---- rows begin'), html.indexOf('// ---- rows end'));
  const said = [...(html.slice(a, b) + page).matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map(m => m[1]);
  assert.ok(said.length > 25);
  for (const s of said) assert.ok(rows.includes(`\n  ['${s}', '`), s);
});

async function phone(t) {
  const server = createMockServer({log() {}, jobStepMs: 15, delayMs: 15, stopMs: 15});
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const headers = {Authorization: 'Bearer demo', 'Content-Type': 'application/json'};
  const call = async (path, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, {method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body)}); return {status: r.status, type: r.headers.get('content-type'), data: await r.json().catch(() => null)}; };
  const until = async check => { for (let n = 0; n < 400; n++) { const v = await check((await call('media')).data); if (v) return v; await new Promise(r => setTimeout(r, 15)); } throw new Error('not in time'); };
  return {call, until};
}

test('mock: one tap installs the set, and a title goes from asked for to ready', async t => {
  const {call, until} = await phone(t);
  assert.equal((await call('media/search?kind=movie&q=sintel')).status, 409, 'not before Radarr is there');
  assert.equal((await call('media/install', {kinds: 'books'})).status, 400);
  assert.equal((await call('media/install', {kinds: 'movie,show,music'})).status, 200);
  assert.equal((await call('media/install', {kinds: 'movie'})).status, 409, 'one at a time');
  const s = await until(x => !x.setup && x);
  assert.ok(s.apps.every(x => x.installed) && s.kinds.every(k => k.ready));
  assert.equal(s.sources, 0, 'it comes with no search site');
  const {results} = (await call('media/search?kind=movie&q=sintel')).data;
  assert.equal(results[0].title, 'Sintel');
  assert.equal((await call(`media/poster?kind=movie&ref=${results[0].ref}`)).type, 'image/png');
  await call('media/add', {kind: 'movie', ref: results[0].ref});
  assert.equal((await call('media')).data.items[0].stage, 'source', 'it waits for a search site');
  await call('media/demo', {});
  await until(x => x.items.find(i => i.demo)?.stage === 'ready');
  assert.equal((await call('media/remove', {kind: 'movie', ref: results[0].ref})).status, 200);
  assert.equal((await call('media')).data.items.length, 1);
  assert.equal((await call('media/remove', {kind: 'movie', ref: results[0].ref})).status, 404);
});

test('mock: takes only the three qualities and the known ways to fetch episodes', async t => {
  const {call, until} = await phone(t);
  await call('media/install', {kinds: 'show'});
  await until(x => !x.setup);
  assert.equal((await call('media/quality', {level: 'huge'})).status, 400);
  assert.equal((await call('media/quality', {level: 'best'})).status, 200);
  assert.equal((await call('media')).data.level, 'best');
  assert.equal((await call('media/add', {kind: 'show', ref: '170551', episodes: 'some'})).status, 400);
  assert.equal((await call('media/add', {kind: 'show', ref: '170551', episodes: 'latest'})).status, 200);
  assert.equal((await call('media/search?kind=music&q=slip')).status, 409, 'Lidarr was not chosen');
});
