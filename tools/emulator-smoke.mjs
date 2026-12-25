// Installs the APK on a rooted emulator, starts the server the way a person does, and installs store apps
// through the dashboard's API. Unlike tools/store-smoke.mjs this is real Android: its kernel, its seccomp filter,
// its file permissions. Everything on the emulator's copy of the app is replaced: never point it at a phone in use.
//
//   node tools/emulator-smoke.mjs <apk> <folder for screenshots and logs> [id ...]
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {load} from './store.mjs';
import {LOGINS} from './store-logins.mjs';

const [apk, out, ...ids] = process.argv.slice(2);
if (!apk || !out) { console.error('usage: node tools/emulator-smoke.mjs <apk> <out> [id ...]'); process.exit(1); }
const PKG = 'io.github.guffisk7.superhomedroid', PASSWORD = 'emulator-smoke-1', PORT = 18800;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => execFileSync('adb', a, {encoding: 'utf8', maxBuffer: 1 << 26});
const shell = command => adb('shell', command);
const shot = name => fs.writeFileSync(path.join(out, name + '.png'), execFileSync('adb', ['exec-out', 'screencap', '-p'], {maxBuffer: 1 << 26}));
async function until(what, seconds, check) {
  let last;
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(2000)) {
    try { const v = await check(); if (v) return v; last = undefined; } catch (e) { last = e; }
  }
  throw new Error(`${what}: not within ${seconds} s${last ? ` (${last.message})` : ''}`);
}

/** Taps the control showing [text], as uiautomator sees the screen. */
async function tap(text) {
  const xml = await until(`"${text}" on screen`, 90, () => {
    const said = shell('rm -f /data/local/tmp/ui.xml; uiautomator dump /data/local/tmp/ui.xml 2>&1; true');
    let dump;
    try { dump = shell('cat /data/local/tmp/ui.xml'); } catch { throw new Error(said.trim()); }
    if (dump.includes(`text="${text}"`)) return dump;
    // The emulator's own System UI can be too slow without a graphics card and puts a box over everything.
    if (dump.includes('System UI isn')) shell('am force-stop com.android.systemui; input keyevent KEYCODE_BACK');
    throw new Error('it shows: ' + [...dump.matchAll(/text="([^"]+)"/g)].map(m => m[1]).slice(0, 25).join(' | '));
  });
  const [, x1, y1, x2, y2] = new RegExp(`text="${text}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`).exec(xml).map(Number);
  shell(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`);
}

let cookie = '';
async function api(route, body) {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/${route}`, {method: body ? 'POST' : 'GET', headers: {cookie, 'Content-Type': 'application/json', 'X-Homedroid-Request': '1'}, body: body && JSON.stringify(body)});
  const text = await r.text();
  if (!r.ok) throw new Error(`${route}: HTTP ${r.status} ${text.slice(0, 200)}`);
  if (route === 'login') cookie = r.headers.get('set-cookie').split(';')[0];
  return text ? JSON.parse(text) : null;
}
const find = async id => (await api('modules')).apps.find(a => a.id === id);
async function job(what, minutes) {
  await sleep(1500);
  const done = await until(what, minutes * 60, async () => { const j = await api('job'); return !j.running && j; });
  if (done.error) throw new Error(`${what}: ${done.error}\n${(done.log || []).slice(-25).join('\n')}`);
}
async function answers(m) {
  adb('forward', `tcp:${m.port}`, `tcp:${m.port}`);
  await until(`${m.name} on port ${m.port}`, 240, async () => (await fetch(`http://127.0.0.1:${m.port}/`)).status < 400);
}
async function startServer() {
  shell(`am start -W -n ${PKG}/dev.homedroid.MainActivity`);
  await tap('Start server');
  adb('forward', `tcp:${PORT}`, 'tcp:8800');
  await until('the dashboard', 120, () => api('login', {password: PASSWORD}));
}

const wanted = load().filter(m => !ids.length || ids.includes(m.id)), failed = [];
fs.mkdirSync(out, {recursive: true});
try {
  adb('root'); adb('wait-for-device');
  try { adb('uninstall', PKG); } catch {}
  adb('install', '-g', apk);
  shell('settings put global hide_error_dialogs 1; logcat -G 8M; logcat -c');
  // A password this script knows; the app encrypts it on first read, as it does for one left by an old version.
  const prefs = `/data/data/${PKG}/shared_prefs`, uid = shell(`stat -c %u /data/data/${PKG}`).trim();
  shell(`mkdir -p ${prefs} && echo '<?xml version="1.0" encoding="utf-8"?><map><string name="dashboard_password">${PASSWORD}</string></map>' > ${prefs}/config.xml && chown -R ${uid}:${uid} ${prefs} && chmod 771 ${prefs} && chmod 660 ${prefs}/config.xml && restorecon -R ${prefs}`);
  await startServer();
  await sleep(3000); shot('home');
  const first = await api('modules');
  console.log(`ok   the server runs: ${first.apps.length} apps, ${first.apps.filter(a => a.store).length} from the store (list ${first.store.serial}, online ${first.store.online})`);
  if (first.apps.filter(a => a.store).length !== load().length) throw new Error('some store apps are missing');

  for (const m of wanted) {
    try {
      const t = Date.now();
      await api(`modules/${m.id}/install`, {});
      await job(`installing ${m.name}`, 20);
      await answers(m);
      const x = await find(m.id);
      if (x.state !== 'running' || x.update?.status !== 'current' || x.store.version !== m.version) throw new Error(`unexpected state: ${JSON.stringify({state: x.state, update: x.update, version: x.store?.version})}`);
      console.log(`ok   ${m.id}: installed and answers on ${m.port} after ${Math.round((Date.now() - t) / 1000)} s (${x.restarts || 0} restarts)`);
      if (m.connection) {
        const c = await api(`modules/${m.id}/connection`);
        if (!LOGINS[m.id](m, c.username, c.password) || LOGINS[m.id](m, c.username, 'wrong-password')) throw new Error('the login under Connection details does not work, or a wrong one does');
        console.log(`ok   ${m.id}: signs in with the login under Connection details only`);
      }
    } catch (e) {
      failed.push(m.id);
      console.log(`FAIL ${m.id}: ${e.message}`);
      for (const s of m.services) { try { console.log((await api(`services/${m.id}-${s.name}/logs`)).lines.slice(-40).join('\n')); } catch {} }
    }
  }

  // Android can kill the app at any time: everything has to come back, as installed.
  const kept = wanted.filter(m => !failed.includes(m.id));
  shell(`am force-stop ${PKG}`); await sleep(3000);
  await startServer();
  for (const m of kept) {
    try {
      await answers(m);
      const x = await find(m.id);
      if (!x.installed || x.update?.status !== 'current') throw new Error('is not as it was installed');
    } catch (e) { failed.push(m.id); console.log(`FAIL ${m.id} after a restart: ${e.message}`); }
  }
  if (kept.every(m => !failed.includes(m.id))) console.log(`ok   ${kept.length} apps come back after the app was killed`);

  if (kept.length) {
    const m = kept[0];
    await api(`modules/${m.id}/remove`, {deleteData: true});
    await job(`removing ${m.name}`, 5);
    if ((await find(m.id)).installed) throw new Error(`${m.id} is still installed`);
    const left = shell(`ls /data/data/${PKG}/files/store/installed /data/data/${PKG}/files/images`);
    if (new RegExp(`^${m.id}[-.]`, 'm').test(left)) throw new Error(`${m.id} left files behind:\n${left}`);
    console.log(`ok   ${m.id}: removed without leftovers`);
  }
  shell(`am start -W -n ${PKG}/dev.homedroid.AppsActivity`); await sleep(4000); shot('apps');
} catch (e) {
  failed.push('server');
  console.log(`FAIL ${e.message}`);
  try { shot('failure'); } catch {}
}
fs.writeFileSync(path.join(out, 'logcat.txt'), adb('logcat', '-d', '-t', '6000'));
const crash = adb('logcat', '-b', 'crash', '-d');
if (crash.includes(PKG)) { failed.push('crash'); console.log(`FAIL the app crashed:\n${crash.slice(-6000)}`); }
const stuck = adb('logcat', '-d').split('\n').filter(l => l.includes(`ANR in ${PKG}`));
if (stuck.length) { failed.push('not responding'); console.log(`FAIL the app stopped responding:\n${stuck.join('\n')}`); }
if (failed.length) { console.error(`Failed: ${[...new Set(failed)].join(', ')}`); process.exit(1); }
