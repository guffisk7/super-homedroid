// Installs the APK on an Android emulator or a test phone, starts the server the way a person does, and installs
// store apps through the dashboard's API. Unlike tools/store-smoke.mjs this is real Android: its kernel, its
// seccomp filter, its file permissions. It needs no root and only adb, curl and Node.
//
// It REMOVES Super Homedroid with all its data first, except with MODE=update or KEEP=1: never point it at a phone whose copy is in
// use. Nothing else on the phone is changed, and only the app's own screens and log lines are kept.
//
//   node tools/device-smoke.mjs <folder for screenshots and logs> [id ...]
//
// The ids are store apps, and vaultwarden, which works only over the phone's own HTTPS.
//
//   APK          the APK to install; without it, the newest build of main is fetched (tools/fetch-apk.mjs)
//   IDLE_MIN     minutes with the screen off before checking that everything still runs (default 5, 0 skips it)
//                With a PIN on the phone this is skipped, because nobody could start the next check after it.
//   UNLOCK_MIN   minutes to wait for someone to unlock a phone with a PIN (default 0)
//   KEEP         1: install over the copy that is there and go on with what it holds, as after a test that stopped half way
//   CUT          1: with MODE=media, switch the network off for a moment during the setup (an emulator always does)
//   PARTS        1: also try the programs inside the app on this phone's processor: Tailscale, SSH, FFmpeg and a small
//                AI model, which the phone downloads (470 MB, over Wi-Fi only) and deletes again
//   MODE         smoke (default); screens: the settings screens and Android's deepest sleep; apps: the Apps screen in every language,
//                with the first of the apps installed; unplug: install the apps, start
//                writing down the battery and stop there, for pulling the cable; replug: read what was written;
//                media: the Media page: one tap for the whole set, then a film and an album up to where they can be played;
//                peek: only look whether it is still being written;
//                update: install over the copy that is there, which keeps its data, and wait until all of it runs again.
//                Ends with 0 when that copy holds nothing but what MODE=media leaves behind, and with 5 when it holds more
//   ANDROID_SERIAL   which device, when several are connected
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {load} from './store.mjs';
import {fetch} from './device-http.mjs';
import {LOGINS, WORKS} from './store-logins.mjs';
import {checkClosed, checkHttpsOnly, checkSecurity, checkVaultwarden, secure} from './device-security.mjs';
import {checkMedia, leftBehind} from './device-media.mjs';
import {checkParts} from './device-parts.mjs';
import {androidsNotes, appsScreens, deepSleep, peekRecorder, report, settingsScreens, startRecorder, stopRecorder} from './device-modes.mjs';

const MODE = process.env.MODE || 'smoke';
const out = process.argv[2], ids = process.argv.slice(3).join(' ').split(' ').filter(Boolean);
if (!out) { console.error('usage: node tools/device-smoke.mjs <out> [id ...]'); process.exit(1); }
const PKG = 'io.github.guffisk7.superhomedroid', IDLE_MIN = Number(process.env.IDLE_MIN || 5);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => execFileSync('adb', a, {encoding: 'utf8', maxBuffer: 1 << 26});
const shell = command => adb('shell', command).replaceAll('\r', '');
const tryShell = command => { try { return shell(command); } catch (e) { return String(e.stdout || ''); } };
let password = '', dashboard = 0, cookie = '';

/** Exactly one device, so that nothing is ever installed on a phone nobody meant. */
function chooseDevice() {
  const devices = adb('devices').split('\n').slice(1).map(l => l.trim().split('\t')).filter(d => d.length === 2);
  if (process.env.ANDROID_SERIAL) return process.env.ANDROID_SERIAL;
  if (!devices.length) throw new Error('no phone found: check the cable and that USB debugging is on');
  if (devices.some(d => d[1] === 'unauthorized')) throw new Error('the phone does not trust this computer yet: unlock it and allow USB debugging');
  if (devices.length > 1) throw new Error(`${devices.length} devices are connected: leave only the test phone, or set ANDROID_SERIAL`);
  if (devices[0][1] !== 'device') throw new Error(`the phone is ${devices[0][1]}`);
  return devices[0][0];
}

/** What is on screen, but only when it is the app: another app's or the lock screen's texts are nobody's business. */
function screen() {
  const said = shell('rm -f /data/local/tmp/sh-ui.xml; uiautomator dump /data/local/tmp/sh-ui.xml 2>&1; true');
  const xml = tryShell('cat /data/local/tmp/sh-ui.xml 2>/dev/null; rm -f /data/local/tmp/sh-ui.xml');
  if (!xml) throw new Error(said.trim());
  if (!xml.includes(`package="${PKG}"`)) {
    if (EMULATOR && xml.includes('System UI isn')) shell('am force-stop com.android.systemui; input keyevent KEYCODE_BACK');
    const front = /mCurrentFocus=.*?([\w.]+)(?:\/[\w.$]+)?\}/.exec(tryShell('dumpsys window | grep mCurrentFocus'))?.[1] || 'nothing';
    throw new Error(`something else is in front of the app: ${front}, screen ${/mWakefulness=(\w+)/.exec(tryShell('dumpsys power | grep mWakefulness='))?.[1] || '?'}`);
  }
  return xml;
}
const texts = xml => [...xml.matchAll(/text="([^"]+)"/g)].map(m => m[1]).filter(t => !password || t !== password);
function shot(name) {
  // Only the app: when its screen can't be read, Android still says whose window is in front.
  try { screen(); } catch (e) {
    const front = tryShell('dumpsys window | grep -E "mCurrentFocus|mFocusedApp"').trim();
    console.log(`info ${name}: ${e.message}; ${front.replace(/\s+/g, ' ')}`);
    if (!new RegExp(`mCurrentFocus=.*${PKG.replaceAll('.', '\\.')}`).test(front)) return;
  }
  const png = execFileSync('adb', ['exec-out', 'screencap', '-p'], {maxBuffer: 1 << 26});
  fs.writeFileSync(path.join(out, name + '.png'), png);
  if (process.env.SHOTS_IN_LOG) console.log(`::group::Screenshot ${name}\n${png.toString('base64').replace(/.{8000}/g, '$&\n')}\n::endgroup::`);
}
async function until(what, seconds, check) {
  let last;
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(2000)) {
    try { const v = await check(); if (v) return v; last = undefined; } catch (e) { if (e.final) throw e; last = e; }
  }
  throw new Error(`${what}: not within ${seconds} s${last ? ` (${last.message})` : ''}`);
}

/** Taps the control whose [attribute] is [value], once it has stopped moving: screens slide in. [under]: a heading says the same. */
async function tap(value, attribute = 'text', seconds = 120, under = false) {
  let last = '';
  const node = await until(`"${value}" on screen`, seconds, () => {
    const xml = screen(), found = [...xml.matchAll(/<node [^>]*>/g)].map(m => m[0]).filter(n => n.includes(`${attribute}="${value}"`)).at(under ? -1 : 0);
    const still = found && found === last;
    last = found;
    if (still) return found;
    if (found) throw new Error('it keeps moving');
    throw new Error('it shows: ' + texts(xml).slice(0, 25).join(' | '));
  });
  const [, x1, y1, x2, y2] = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node).map(Number);
  shell(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`);
}

const locked = () => /(mDreamingLockscreen|isStatusBarKeyguard|mShowingLockscreen)=true/.test(tryShell('dumpsys window'));
/** Screen on and past a lock that only needs a swipe. One with a PIN stays: that is its owner's to open. */
const needsPin = () => /deviceLocked=1/.test(tryShell('dumpsys trust'));
async function wake() {
  const end = Date.now() + Number(process.env.UNLOCK_MIN || 0) * 60_000;
  if (needsPin() && Date.now() < end) {
    console.log(`info waiting up to ${process.env.UNLOCK_MIN} min for someone to unlock the phone`);
    while (needsPin() && Date.now() < end) await sleep(10_000);
  }
  shell('input keyevent KEYCODE_WAKEUP');
  for (let i = 0; i < 20; i++) {
    shell('wm dismiss-keyguard; input keyevent KEYCODE_MENU; true'); await sleep(1500);
    if (!locked()) return;
  }
  // Why, without anything personal: only Android's own flags.
  const flags = [...new Set((tryShell('dumpsys window') + tryShell('dumpsys trust') + tryShell('dumpsys power'))
    .match(/\b(mDreamingLockscreen|isStatusBarKeyguard|mShowingLockscreen|mShowing|isKeyguardShowing|showing|occluded|secure|mIsShowing|mOccluded|deviceLocked|strongAuthRequired|mWakefulness)=\w+/g) || [])];
  throw new Error(`the phone is locked: turn its screen lock off for the tests, or unlock it and run this again (${flags.join(', ')})`);
}

/** Whether the app's window in front stays out of screenshots and the app switcher (FLAG_SECURE). */
function onlyHere() {
  let ours = false;
  return tryShell('dumpsys window windows').split('\n').some(l => { if (/Window #\d+ /.test(l)) ours = l.includes(PKG); return ours && /\bfl=.*\bSECURE\b|\bSECURE\b.*\bpfl=/.test(l); });
}

/** The generated password, read from the app's own "Dashboard login" sheet. */
async function readPassword() {
  await tap('Password', 'text', 60);
  await until('the password dialog', 30, () => screen().includes('text="Dashboard login"'));
  await tap('Show password', 'content-desc', 30);
  const field = await until('the password', 30, () => {
    const nodes = [...screen().matchAll(/<node [^>]*>/g)].map(m => m[0]), edit = nodes.find(n => n.includes('class="android.widget.EditText"')) || '';
    const text = /text="([^"]*)"/.exec(edit);
    if (text?.[1] && !/^\u2022+$/.test(text[1]) && edit.includes('password="false"')) return text;
    // Never the text itself: this is printed.
    throw new Error(`field: ${edit.replace(/text="([^"]*)"/, (_, t) => `text=(${t.length} characters)`)}; buttons: ${nodes.map(n => /content-desc="([^"]+)"/.exec(n)?.[1]).filter(Boolean).join(' | ')}`);
  });
  if (!onlyHere()) { failed.push('screenshots'); console.log('FAIL a password in plain sight can be photographed by other apps'); }
  password = field[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
  if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${password}`);
  shell('input keyevent KEYCODE_BACK'); await sleep(1000);
}

/** A free port on this computer that leads to [port] on the phone: the computer may use that number itself. */
const forward = port => Number(adb('forward', 'tcp:0', `tcp:${port}`).trim());

async function api(route, body, method = body ? 'POST' : 'GET') {
  const r = await fetch(`http://127.0.0.1:${dashboard}/api/${route}`, {method, headers: {cookie, 'Content-Type': 'application/json', 'X-Homedroid-Request': '1'}, body: body && JSON.stringify(body)});
  const text = await r.text();
  if (!r.ok) throw new Error(`${route}: HTTP ${r.status} ${text.slice(0, 200)}`);
  // A new session after logging in, and after turning two-step login on.
  if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
  return text ? JSON.parse(text) : null;
}
const find = async id => (await api('modules')).apps.find(a => a.id === id);
async function job(what, minutes) {
  await sleep(1500);
  const done = await until(what, minutes * 60, async () => { const j = await api('job'); return !j.running && j; });
  if (done.error) throw new Error(`${what}: ${done.error}\n${(done.log || []).slice(-25).join('\n')}`);
}
async function answers(m) {
  m.here ||= forward(m.port);
  await until(`${m.name} on port ${m.port}`, EMULATOR ? 240 : 600, async () => (await fetch(`http://127.0.0.1:${m.here}/`)).status < 400);
}
async function startServer() {
  await wake();
  const open = () => shell(`am start -W -n ${PKG}/dev.homedroid.MainActivity`);
  open();
  // The screen can be redrawn under an open dialog, which closes it; and a phone that has only just booted may put its
  // home screen over the app. Then once more.
  for (let i = 0; !password; i++) try { await readPassword(); } catch (e) { if (i === 3) throw e; shell('input keyevent KEYCODE_WAKEUP'); open(); }
  // It starts by itself when the phone has only just booted.
  const button = await until('the start button', 60, () => /text="(Start|Stop) server"/.exec(screen()));
  if (button[1] === 'Start') await tap('Start server');
  dashboard ||= forward(8800);
  await until('the dashboard', 180, () => api('login', {password}));
}

/** Memory of everything the app runs, its programs under proot included, and how hot the phone is. */
const memory = () => Math.round(tryShell('ps -A -o USER,RSS').split('\n').map(l => l.trim().split(/\s+/)).filter(l => l[0] === user).reduce((n, l) => n + Number(l[1]), 0) / 1024);
async function vitals(when) {
  const s = await api('status');
  console.log(`info ${when}: battery ${s.battery}% at ${s.batteryTemp} C${s.hot ? ' (too hot)' : ''}, ${s.ramFreeMb} of ${s.ramTotalMb} MB memory free, the app uses about ${memory()} MB, ${s.storageFreeMb} MB storage free`);
}

const DONE = Symbol('done'); // the other modes end early
const version = () => /versionName=(\S+)/.exec(tryShell(`dumpsys package ${PKG}`))?.[1] || '';
let inUse = false;
/** After installing over version [from]: everything that was installed runs again. */
async function afterUpdate(from) {
  console.log(`ok   ${from ? `updated from ${from} to ${version()}, and the data is still there` : `installed ${version()}: there was no copy before`}`);
  const here = async () => (await api('modules')).apps.filter(a => a.installed && a.kind !== 'core'), t = Date.now();
  await until('all its apps run again', 900, async () => {
    const off = (await here()).filter(a => a.enabled && a.state !== 'running');
    if (off.length) throw new Error(off.map(a => `${a.id} ${a.state}`).join(', '));
    return true;
  });
  const apps = (await here()).map(a => a.id);
  // The apps themselves take a little longer to answer than their programs to run.
  const media = await until('the Media page', 300, async () => { const m = await api('media'); if (m.items.some(i => i.stage === 'away') || apps.includes('prowlarr') && m.sources === null) throw new Error('its apps do not answer yet'); return m; });
  const titles = media.items.map(i => `${i.title}: ${i.stage}`);
  console.log(`ok   everything runs again after ${Math.round((Date.now() - t) / 1000)} s: ${apps.join(', ') || 'no apps'}; on the Media page: ${titles.join(', ') || 'nothing'}`);
  inUse = !leftBehind(apps, media);
  console.log(`info this copy ${inUse ? 'holds more than' : 'holds only'} what this test left behind`);
}
const wanted = load().filter(m => !ids.length || ids.includes(m.id)), failed = [];
fs.mkdirSync(out, {recursive: true});
/** Undoes a forced sleep: safe to call at any time. */
const awake = () => { tryShell('dumpsys deviceidle unforce; dumpsys battery reset'); };
const kit = {pkg: PKG, shell, tryShell, screen, tap, shot, until, sleep, api, awake, password: () => password, cookie: () => cookie, dashboard: () => dashboard, forward, job, clock: () => Date.now()};
/** Installs [m] and waits for it, without the closer look the smoke test takes. */
async function add(m) { await api(`modules/${m.id}/install`, {}); await job(`installing ${m.name}`, 45); await answers(m); console.log(`ok   ${m.id}: installed and answers`); }

let EMULATOR = false, user = '', since = '', stayOn = '';
try {
  process.env.ANDROID_SERIAL = chooseDevice();
  EMULATOR = shell('getprop ro.boot.qemu').trim() === '1' || process.env.ANDROID_SERIAL.startsWith('emulator-');
  const prop = n => shell(`getprop ${n}`).trim(), abi = prop('ro.product.cpu.abi');
  console.log(`info ${prop('ro.product.manufacturer')} ${prop('ro.product.model')}, Android ${prop('ro.build.version.release')}, ${abi}, kernel ${shell('uname -r').trim()}`);
  since = shell("date '+%m-%d %H:%M:%S.000'").trim();
  if (MODE === 'peek') { console.log(`info ${peekRecorder(kit)}`); androidsNotes(kit); throw DONE; }
  awake();
  await wake();
  if (MODE === 'replug') {
    const before = Number(shell('date +%s')), pid = shell(`pidof ${PKG}`).trim();
    androidsNotes(kit);
    const rows = stopRecorder(kit);
    user = 'u0_a' + (Number(/uid:(\d+)/.exec(shell(`pm list packages -U ${PKG}`))[1]) - 10000);
    const uses = tryShell('dumpsys batterystats --charged').split('\n'), at = uses.findIndex(l => l.includes('Estimated power use'));
    console.log(uses.slice(at, at + 14).filter(l => /Capacity|Global|UID|Uid|screen|cpu|wifi/i.test(l) && (!/U[Ii][Dd]/.test(l) || l.includes(user.replace('_', '')))).map(l => `info ${l.trim()}`).join('\n'));
    // Some phones end everything started over the cable when it comes out, the recorder too. Then Android's notes have to do.
    if (rows.filter(r => r.usb === '0').length >= 5) report(rows);
    else if (rows.length && rows.at(-1).pid === pid) console.log(`ok   the app is still the process it was ${((before - rows.at(-1).at) / 3600).toFixed(1)} h ago (the minute notes ended with the cable)`);
    else throw new Error(`the app was process ${rows.at(-1)?.pid ?? 'unknown'} and is ${pid || 'gone'}`);
    await startServer();
    for (const m of wanted) if ((await find(m.id)).installed) { await answers(m); console.log(`ok   ${m.id}: ${(await find(m.id)).restarts || 0} restarts`); }
    await vitals('after the time on battery');
    throw DONE;
  }
  const apk = process.env.APK || await (await import('./fetch-apk.mjs')).fetchApk(abi);
  const before = tryShell(`pm path ${PKG}`).trim() && version(), update = MODE === 'update', keep = update || process.env.KEEP === '1';
  if (before && !keep) { adb('uninstall', PKG); console.log('info removed the copy that was installed'); }
  try { adb('install', ...(keep ? ['-r'] : []), '-g', apk); } catch (e) {
    const said = `${e.stdout || ''}${e.stderr || ''}`;
    if (said.includes('USER_RESTRICTED')) throw new Error('the phone refused the install: on Xiaomi, turn on "Install via USB" and "USB debugging (Security settings)" in Developer options');
    throw new Error(`install: ${said.trim().slice(-300)}`);
  }
  user = 'u0_a' + (Number(/uid:(\d+)/.exec(shell(`pm list packages -U ${PKG}`))[1]) - 10000);
  tryShell(`cmd locale set-app-locales ${PKG} --locales en-US 2>/dev/null`); // this script looks for English texts
  if (EMULATOR) shell('settings put global hide_error_dialogs 1');
  stayOn = shell('settings get global stay_on_while_plugged_in').trim();
  shell('svc power stayon true');
  await startServer();
  if (update) { await afterUpdate(before); await vitals('after the update'); throw DONE; }
  await sleep(3000); shot('home'); await vitals('server only');
  const first = await api('modules');
  console.log(`ok   the server runs: ${first.apps.length} apps, ${first.apps.filter(a => a.store).length} from the store (list ${first.store.serial}, online ${first.store.online})`);
  if (first.apps.filter(a => a.store).length !== load().length) throw new Error('some store apps are missing');

  const ahead = Number(shell('date +%s')) * 1000 - Date.now(); kit.clock = () => Date.now() + ahead;
  if (MODE === 'media') { kit.cut = EMULATOR || process.env.CUT === '1'; failed.push(...await checkMedia(kit)); await vitals('all media apps running'); throw DONE; }
  if (MODE !== 'smoke') {
    if (MODE === 'screens') { const night = shell('cmd uimode night').trim().split(' ').pop(); try { await settingsScreens(kit); } finally { tryShell(`cmd uimode night ${night}`); } await startServer(); }
    for (const m of wanted) await add(m);
    if (MODE === 'apps') { await appsScreens(kit, wanted[0].name); throw DONE; }
    const ip = (await api('status')).ips.find(x => /^\d+(\.\d+){3}$/.test(x));
    if (MODE === 'screens') { if (IDLE_MIN > 0) await deepSleep(kit, IDLE_MIN, wanted.map(m => ({id: m.id, here: m.here, port: m.https ? m.port + 20000 : m.port})), ip); }
    else { await startRecorder(kit, [8800, ...wanted.map(m => m.port)]); shell('input keyevent KEYCODE_HOME; input keyevent KEYCODE_SLEEP'); console.log('ok   ready: the cable can come out now'); }
    throw DONE;
  }

  // The page itself, and every font and script it asks for: the server only hands out files it knows.
  const page = await (await fetch(`http://127.0.0.1:${dashboard}/`)).text();
  const parts = [...new Set([...page.matchAll(/['"](\/vendor\/[\w.-]+)\?v=/g)].map(x => x[1]))];
  for (const f of parts) { const r = await fetch(`http://127.0.0.1:${dashboard}${f}`); if (!r.ok || !(await r.arrayBuffer()).byteLength) throw new Error(`the dashboard misses ${f} (${r.status})`); }
  console.log(`ok   the dashboard is served, with its ${parts.length} fonts and scripts`);
  const drift = Number(shell('date +%s')) * 1000 - Date.now();
  await checkClosed({port: dashboard, password, api});
  await api('login', {password}); // that check logged everyone out
  const ca = await checkSecurity({port: dashboard, password, api, clock: () => Date.now() + drift});
  const own = (await api('status')).ips.find(ip => /^\d+(\.\d+){3}$/.test(ip));
  if (own) { await checkHttpsOnly({ca, port: dashboard, password, plain: p => shell(`(printf 'GET ${p} HTTP/1.1\\r\\nHost: ${own}:8800\\r\\nConnection: close\\r\\n\\r\\n'; sleep 2) | nc -w 5 ${own} 8800 2>&1 | head -c 400`)});
    if (await api('status').then(() => true, () => false)) throw new Error('HTTPS only left an older session signed in');
    await api('login', {password});
    console.log('ok   HTTPS only signs out the sessions from before'); }
  else console.log('info skipped HTTPS only: the phone has no address on a network');
  if (!ids.length || ids.includes('vaultwarden')) {
    try {
      await api('modules/vaultwarden/install', {});
      await job('installing Vaultwarden', 20);
      const door = forward(28000);
      await until('Vaultwarden over HTTPS', 90, async () => (await secure(ca, door)).status === 200);
      await checkVaultwarden(ca, door);
      await api('modules/vaultwarden/remove', {deleteData: true});
      await job('removing Vaultwarden', 5);
    } catch (e) { failed.push('vaultwarden'); console.log(`FAIL Vaultwarden: ${e.message}`); }
  }

  for (const m of wanted) {
    try {
      const t = Date.now(), before = memory();
      await api(`modules/${m.id}/install`, {});
      await job(`installing ${m.name}`, EMULATOR ? 20 : 45);
      await answers(m);
      const x = await find(m.id);
      if (x.state !== 'running' || x.update?.status !== 'current' || x.store.version !== m.version) throw new Error(`unexpected state: ${JSON.stringify({state: x.state, update: x.update, version: x.store?.version})}`);
      console.log(`ok   ${m.id}: installed and answers on ${m.port} after ${Math.round((Date.now() - t) / 1000)} s (${x.restarts || 0} restarts)`);
      const door = forward(m.port + 20000), safe = await until(`${m.name} over HTTPS`, 30, async () => { const r = await secure(ca, door); return r.status < 400 && r; });
      const plain = await fetch(`http://127.0.0.1:${door}/x`, {redirect: 'manual'});
      if (plain.status !== 302 || plain.headers.get('location') !== `https://127.0.0.1:${door}/x`) throw new Error(`plain HTTP on the secure port: ${plain.status}`);
      console.log(`ok   ${m.id}: also over HTTPS on ${m.port + 20000} (${safe.status}, ${safe.text.length} characters)`);
      if (m.connection) {
        const c = await api(`modules/${m.id}/connection`);
        const at = {...m, port: m.here};
        if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${c.password}`);
        if (!LOGINS[m.id](at, c.username, c.password) || LOGINS[m.id](at, c.username, 'wrong-password')) throw new Error('the login under Connection details does not work, or a wrong one does');
        console.log(`ok   ${m.id}: signs in with the login under Connection details only`);
        if (WORKS[m.id]) console.log(`ok   ${m.id}: ${await WORKS[m.id](at, c.username, c.password)}`);
      }
      await sleep(15000);
      console.log(`info ${m.id}: uses about ${memory() - before} MB of memory`);
    } catch (e) {
      failed.push(m.id);
      console.log(`FAIL ${m.id}: ${e.message}`);
      for (const s of m.services) { try { console.log((await api(`services/${m.id}-${s.name}/logs`)).lines.slice(-40).join('\n')); } catch {} }
    }
  }

  await vitals(`${wanted.length - failed.length} store apps running`);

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

  let gone;
  if (kept.length) {
    const m = gone = kept[0];
    await api(`modules/${m.id}/remove`, {deleteData: true});
    await job(`removing ${m.name}`, 5);
    if ((await find(m.id)).installed) throw new Error(`${m.id} is still installed`);
    console.log(`ok   ${m.id}: removed`);
  }
  if (process.env.PARTS === '1') failed.push(...await checkParts(kit));
  shell(`am start -W -n ${PKG}/dev.homedroid.MainActivity`); await sleep(4000); shot('home-with-apps');

  // In a drawer with the screen off is how an old phone spends its life, and when Android likes to stop things.
  const alive = wanted.filter(m => !failed.includes(m.id) && m !== gone); // the screen may lock now, so nothing after this needs it
  if (IDLE_MIN > 0 && /\bsecure=true/.test(tryShell('dumpsys window'))) console.log('info skipped the check with the screen off: the phone has a PIN and would lock');
  else if (IDLE_MIN > 0) {
    const pid = shell(`pidof ${PKG}`).trim(), counted = async () => Object.fromEntries((await api('modules')).apps.map(a => [a.id, a.restarts || 0]));
    const before = await counted();
    shell('input keyevent KEYCODE_HOME; input keyevent KEYCODE_SLEEP');
    await sleep(IDLE_MIN * 60_000);
    const now = tryShell(`pidof ${PKG}`).trim();
    if (now !== pid) { failed.push('screen off'); console.log(`FAIL Android ${now ? 'restarted' : 'stopped'} the app within ${IDLE_MIN} min of the screen going off`); }
    else {
      const after = await counted(), died = alive.filter(m => after[m.id] > before[m.id]);
      for (const m of alive) await answers(m);
      if (died.length) { failed.push('screen off'); console.log(`FAIL with the screen off these had to be restarted: ${died.map(m => m.id).join(', ')}`); }
      else console.log(`ok   everything kept running for ${IDLE_MIN} min with the screen off`);
      await vitals('after that');
    }
  }
} catch (e) {
  if (e !== DONE) { failed.push('server');
  console.log(`FAIL ${e.message}`);
  try { shot('failure'); } catch {} }
}
if (MODE !== 'unplug' && MODE !== 'peek') awake();
if (stayOn) tryShell(/^\d+$/.test(stayOn) ? `settings put global stay_on_while_plugged_in ${stayOn}` : 'settings delete global stay_on_while_plugged_in');
if (since) {
  // Only what concerns the app: the rest of the log is the phone owner's.
  const log = (...a) => { try { return adb('logcat', '-d', ...a, '-T', since).split('\n').filter(l => !password || !l.includes(password)); } catch { return []; } };
  const pid = tryShell(`pidof ${PKG}`).trim().split(' ')[0];
  if (pid) fs.writeFileSync(path.join(out, 'logcat.txt'), log(`--pid=${pid}`).join('\n'));
  const crash = log('-b', 'crash'), at = crash.findIndex(l => l.includes(`Process: ${PKG}`) || l.includes(`>>> ${PKG}`));
  if (at >= 0) { failed.push('crash'); console.log(`FAIL the app crashed:\n${crash.slice(at, at + 40).join('\n')}`); }
  const about = log('-b', 'all').filter(l => l.includes(PKG) || l.includes('dev.homedroid'));
  const stuck = about.filter(l => l.includes('ANR in'));
  if (stuck.length) { failed.push('not responding'); console.log(`FAIL the app stopped responding:\n${stuck.join('\n')}`); }
  const killed = about.filter(l => /am_kill|am_low_memory|lowmemorykiller|Killing \d+/.test(l) && !l.includes('stop ')).slice(-10);
  if (failed.length && killed.length) console.log(`info Android ended processes of the app:\n${killed.join('\n')}`);
}
if (failed.length) { console.error(`Failed: ${[...new Set(failed)].join(', ')}`); process.exit(1); }
if (inUse) process.exit(5);
