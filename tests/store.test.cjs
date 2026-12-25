// Run with node --test tests/store.test.cjs (no dependencies).
// The app store: its definitions and built list, the signing tool, and its part of the Modules page.
// The phone's side is app/src/test/java/dev/homedroid/StoreCoreTest.kt.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
const {createMockServer} = require('./dashboard-mock/server.cjs');

const tool = import('../tools/store.mjs');
const html = fs.readFileSync('app/src/main/assets/dashboard.html', 'utf8');
const script = html.split('<script>')[1].split('</script>')[0];
const listText = fs.readFileSync('app/src/main/assets/store.json', 'utf8');
const list = JSON.parse(listText);

test('the list in the app is what the definitions build', async () => {
  const s = await tool;
  assert.equal(s.current(s.load()), listText, 'run node tools/store.mjs build');
  assert.equal(list.format, s.FORMAT);
  assert.ok(Buffer.byteLength(listText) < s.MAX_BYTES);
  assert.ok(list.modules.length >= 8);
  assert.ok(list.modules.every(m => /^[0-9a-f]{16}$/.test(m.rev)));
});

test('only a change to what is installed makes a new revision, and any change a new serial', async () => {
  const s = await tool, modules = s.load();
  const reworded = modules.map((m, i) => i ? m : {...m, description: 'Other words.'});
  const bumped = modules.map((m, i) => i ? m : {...m, version: '99'});
  assert.equal(s.rev(reworded[0]), s.rev(modules[0]));
  assert.notEqual(s.rev(bumped[0]), s.rev(modules[0]));
  assert.equal(JSON.parse(s.current(reworded, listText)).serial, list.serial + 1);
  assert.equal(JSON.parse(s.current(modules, null)).serial, 1);
});

test('definitions that could run anything but their own images are refused', async () => {
  const s = await tool, good = s.load()[0];
  assert.deepEqual(s.problems(good), []);
  const service = change => ({...good, services: [{...good.services[0], ...change}]});
  for (const [bad, reason] of [
    [{...good, install: 'sh'}, /unknown field "install"/],
    [{...good, id: 'custom-x'}, /id must/],
    [{...good, port: 80}, /port/],
    [{...good, images: {server: 'docker.io/a/b:latest'}}, /pinned by digest/],
    [{...good, images: {server: 'a/b@sha256:' + 'a'.repeat(64)}}, /name its registry/],
    [service({image: undefined}), /run in one of the images/],
    [service({run: ['-b', '/']}), /absolute path/],
    [service({binds: [['/sdcard', '/x']]}), /may only mount/],
    [service({binds: [['@data/x', '/proc']]}), /can't mount over/],
    [service({binds: [['@storage', '/x']]}), /without "storage"/],
    [{...good, translations: {}}, /translation de/],
  ]) assert.match(s.problems(bad).join('\n'), reason);
  assert.match(s.problems(good, {ids: new Set([good.id]), ports: new Map([[good.port, 'Jellyfin']])}).join('\n'), /already used by Jellyfin/);
});

test('a signed list reads back only with its own key and unchanged', async () => {
  const s = await tool, pair = () => crypto.generateKeyPairSync('ec', {namedCurve: 'P-256'});
  const a = pair(), b = pair(), pub = k => k.publicKey.export({type: 'spki', format: 'pem'}), priv = k => k.privateKey.export({type: 'pkcs8', format: 'pem'});
  const envelope = s.sign(listText, priv(a));
  assert.equal(s.verify(envelope, pub(a)), listText);
  assert.equal(s.verify(envelope, pub(b) + pub(a)), listText);
  assert.throws(() => s.verify(envelope, pub(b)), /does not match/);
  const changed = JSON.stringify({...JSON.parse(envelope), payload: Buffer.from(listText.replace('"serial":', '"serial": 9')).toString('base64')});
  assert.throws(() => s.verify(changed, pub(a)), /does not match/);
  assert.throws(() => s.sign(listText, crypto.generateKeyPairSync('ec', {namedCurve: 'P-384'}).privateKey.export({type: 'pkcs8', format: 'pem'})), /P-256/);
});

function page() {
  const slice = script.slice(script.indexOf('// ---- Modules'), script.indexOf('const findMod ='));
  const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
  const ctx = vm.createContext({esc, icon: n => `<i-${n}/>`, badge: String, appUrl: p => `http://phone:${p}`, GUIDES: {}, tailscaleInfo: () => '', localizeModuleNotice: () => null,
    setupNoticeHtml: () => '', moduleConnectionLocale: () => 'de', navigator: {language: 'de'}, $: () => ({}), $$: () => []});
  return vm.runInContext(slice + `
    ({moduleAvatar, storeBar, storeText, STORE_GLYPHS, MODULE_LOGOS})`, ctx);
}

test('store apps bring their own icon and texts, and unknown icons fall back', () => {
  const p = page(), sprite = new Set([...html.matchAll(/id="i-([a-z0-9-]+)"/g)].map(m => m[1]));
  for (const g of p.STORE_GLYPHS) assert.ok(sprite.has(g), `no icon i-${g}`);
  for (const m of list.modules) {
    assert.ok(p.STORE_GLYPHS.has(m.icon), `${m.id}: icon ${m.icon}`);
    assert.match(p.moduleAvatar(m.id, m.icon), new RegExp(`<i-${m.icon}/>`));
    for (const l of ['pt-BR', 'ar', 'ru', 'de']) assert.equal(p.storeText({store: m}, l).description, m.translations[l].description);
    assert.equal(p.storeText({store: m}, 'es'), undefined);
  }
  assert.match(p.moduleAvatar('later', 'from-a-newer-list'), /<i-modules\/>/);
  assert.equal(p.storeText({id: 'jellyfin'}, 'de'), undefined);
});

test('the online switch explains itself and shows what the last look found', () => {
  const {storeBar} = page(), base = {available: true, online: false, checking: false, checkedAt: 0, error: null, newer: 0};
  assert.equal(storeBar(undefined), '');
  assert.equal(storeBar({...base, available: false}), '');
  assert.match(storeBar(base), /data-act="storeOnline"/);
  assert.match(storeBar({...base, online: true}), /once a day[\s\S]*data-act="storeCheck"[\s\S]*data-act="storeOffline"/);
  assert.match(storeBar({...base, online: true, checking: true}), /Looking for new apps…[\s\S]*data-act="storeCheck" disabled/);
  assert.match(storeBar({...base, online: true, error: '<b>x'}), /Couldn't look for new apps: &lt;b&gt;x/);
  assert.match(storeBar({...base, newer: 2}), /need a newer Super Homedroid/);
});

test('mock: store apps are listed, install like others, and the switch works', async t => {
  const server = createMockServer({log() {}, jobStepMs: 1, delayMs: 5, stopMs: 1});
  await new Promise(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(base + '/api/login', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({password: 'demo'})});
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const call = (path, body) => fetch(base + '/api/' + path, {method: body ? 'POST' : 'GET', headers: {cookie, 'Content-Type': 'application/json'}, body: body && JSON.stringify(body)});
  const modules = async () => (await call('modules')).json();
  const first = await modules(), memos = first.apps.find(a => a.id === 'memos');
  assert.deepEqual([memos.store.version, memos.installed, memos.custom], [list.modules.find(m => m.id === 'memos').version, false, false]);
  assert.ok(memos.resources.ram);
  assert.equal(first.apps.find(a => a.id === 'jellyfin').store, undefined);
  assert.deepEqual([first.store.serial, first.store.online], [list.serial, false]);
  assert.equal((await call('modules/store', {online: 'yes'})).status, 400);
  assert.equal((await (await call('modules/store', {online: true})).json()).store.online, true);
  assert.equal((await (await call('modules/store', {online: false})).json()).store.online, false);
  assert.equal((await call('modules/memos/install', {})).status, 200);
});
