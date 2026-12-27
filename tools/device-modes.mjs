// Longer looks at a real phone, for tools/device-smoke.mjs (MODE): its settings screens, Android's deepest sleep,
// and a stretch on battery. [k] is what that script offers: shell, tap, screen, shot, api and so on.
import fs from 'node:fs';
import {authority, totp} from './device-security.mjs';
import crypto from 'node:crypto';
import {fetch} from './device-http.mjs';

/** A text of the phone app, as its own resources have it. */
const str = (name, locale = '') => new RegExp(`<string name="${name}">([^<]*)</string>`)
  .exec(fs.readFileSync(new URL(`../app/src/main/res/values${locale}/strings.xml`, import.meta.url), 'utf8'))[1].replace(/\\(['"])/g, '$1');

/** Scrolls the page until [text] is well inside the screen. */
async function reach(k, text) {
  const [, w, h] = /(\d+)x(\d+)/.exec(k.shell('wm size')).map(Number);
  for (let i = 0; i < 25; i++) {
    const node = [...k.screen().matchAll(/<node [^>]*>/g)].map(m => m[0]).find(n => n.includes(`text="${text}"`));
    const y = node && Number(/bounds="\[\d+,(\d+)\]/.exec(node)[1]);
    if (y && y > h * 0.15 && y < h * 0.7) return;
    k.shell(`input swipe ${w >> 1} ${Math.round(h * 0.7)} ${w >> 1} ${Math.round(h * 0.4)} 500`);
    await k.sleep(700);
  }
  throw new Error(`"${text}" is not on the page`);
}

const restart = async k => { k.shell(`am force-stop ${k.pkg}`); await k.sleep(2000); k.shell(`am start -W -n ${k.pkg}/dev.homedroid.MainActivity`); await k.sleep(3000); };

export async function settingsScreens(k) {
  const {api, tap, shot, screen, until, sleep} = k, row = str('settings_two_step'), cert = str('settings_https_certificate');
  const shows = (what, seconds = 20) => until(`"${what}" on screen`, seconds, () => screen().includes(`text="${what}"`));
  await tap(str('nav_settings'));
  await reach(k, row);
  await shows(str('settings_two_step_is_off')); shot('two-step-off');
  await tap(row); shot('two-step-how');

  await tap(cert); await shows(str('settings_https_fingerprint')); await sleep(800); shot('certificate');
  const field = /<node [^>]*class="android.widget.EditText"[^>]*>/.exec(screen())?.[0] || '', shown = /text="([^"]*)"/.exec(field)?.[1];
  const pem = await authority(k.dashboard()), real = new crypto.X509Certificate(pem).fingerprint256;
  const site = (await api('security')).https.fingerprint;
  if (shown !== real || site !== real) throw new Error(`the fingerprints differ: phone ${shown}, dashboard ${site}, certificate ${real}`);
  k.shell('input keyevent KEYCODE_BACK'); await sleep(1000);
  console.log('ok   the phone app, the dashboard and the certificate show the same fingerprint');

  const {secret} = await api('security/two-step/begin', {password: k.password()});
  await api('security/two-step/confirm', {code: totp(secret, 0, k.clock())});
  await shows(str('settings_two_step_on'), 30);
  shot('two-step-on');
  await tap(row); await shows(str('settings_two_step_off')); await sleep(800); shot('two-step-turn-off');
  await tap(str('settings_turn_off')); await shows(str('settings_two_step_is_off')); shot('two-step-turned-off');
  if ((await api('login', {password: k.password()})).needCode || (await api('security')).twoStep.on) throw new Error('two-step login is still on');
  console.log('ok   two-step login can be turned off in the phone app, and the password alone works again');

  // The same rows in the dark, and from right to left, with the language chosen the way a person does.
  let now = '';
  for (const [locale, language, dark] of [['', '', true], ['-ar', 'settings_language_arabic', false], ['-de', 'settings_language_german', false], ['', 'settings_language_system', false]]) {
    k.shell(`cmd uimode night ${dark ? 'yes' : 'no'}`);
    await restart(k);
    await tap(str('nav_settings', now));
    if (language) {
      await tap(str('settings_language', now), 'text', 60, true);
      await tap(str(language, now), 'text', 30);
      now = locale; await sleep(3000); shot(`language-${locale.slice(1) || 'system'}`); await shows(str('nav_settings', now), 60); await sleep(1000);
      if (language.endsWith('system')) break;
    }
    const name = (locale.slice(1) || 'en') + (dark ? '-dark' : '');
    await shows(str('settings_language', now)); await sleep(1000);
    const [, w] = /(\d+)x/.exec(k.shell('wm size')).map(Number), [, left, right] = /bounds="\[(\d+),\d+\]\[(\d+)/.exec([...screen().matchAll(/<node [^>]*>/g)].map(x => x[0]).find(n => n.includes(`text="${str('nav_overview', now)}"`))).map(Number); // the first tab
    if ((locale === '-ar') !== (left + right > w)) throw new Error(`the page in ${locale || 'English'} faces the wrong way`);
    await reach(k, str('settings_two_step', now)); shot(`rows-${name}`);
    await tap(str('settings_https_certificate', now)); await until('the sheet', 20, () => screen().includes('class="android.widget.EditText"')); await sleep(800); shot(`certificate-${name}`);
    k.shell('input keyevent KEYCODE_BACK'); await sleep(800);
  }
  await restart(k);
}

/** The phone's Apps screen and an app's Manage sheet in every language the app offers. [app] is an installed app's name. */
export async function appsScreens(k, app) {
  const {tap, shot, screen, sleep} = k, seen = text => screen().includes(`text="${text}"`);
  const show = async (text, seconds = 30) => k.until(`"${text}" on screen`, seconds, () => seen(text));
  let now = '';
  const languages = [['', 'english'], ['-pt-rBR', 'portuguese'], ['-ar', 'arabic'], ['-es', 'spanish'], ['-ru', 'russian'], ['-uk', 'ukrainian'],
    ['-ko', 'korean'], ['-de', 'german'], ['-zh-rCN', 'chinese_simplified'], ['-zh-rTW', 'chinese']];
  for (const [locale, language] of languages) {
    const name = locale.slice(1) || 'en';
    await tap(str('nav_settings', now));
    await tap(str('settings_language', now), 'text', 60, true);
    await sleep(800);
    if (!seen(str(`settings_language_${language}`))) k.shell('input swipe 500 1800 500 900 400');
    await tap(str(`settings_language_${language}`), 'text', 30); now = locale;
    await show(str('nav_settings', now), 60); await sleep(2500);
    await tap(str('nav_apps', now)); await show(str('apps_connections_row', now)); await sleep(2500); shot(`apps-${name}`);
    await tap(str('apps_filter_installed', now)); await show(app); await sleep(1500);
    await tap(str('apps_manage', now)); await show(str('apps_run', now)); await sleep(800); shot(`manage-${name}`);
    for (const text of ['apps_clear', 'apps_remove']) if (!seen(str(text, now))) throw new Error(`${name}: "${str(text, now)}" is not in the sheet`);
    await tap(str('apps_clear', now)); await show(str('apps_clear_body', now)); await sleep(800); shot(`clear-${name}`);
    await tap(str('common_cancel', now)); await sleep(1200);
    await tap(str('apps_filter_all', now)); await sleep(800);
    console.log(`ok   the Apps screen in ${name}`);
  }
  await tap(str('nav_settings', now)); await tap(str('settings_language', now), 'text', 60, true); await tap(str('settings_language_system', now), 'text', 30); await sleep(3000);
}

/** Android's deepest sleep, forced while the cable is still in: is everything still there, and from the network too? */
export async function deepSleep(k, minutes, apps, ip) {
  const pid = k.shell(`pidof ${k.pkg}`).trim(), from = async (host, port) => { try { return (await fetch(`http://${host}:${port}/`, {redirect: 'manual', signal: AbortSignal.timeout(10_000)})).status; } catch (e) { return e.cause?.code || e.name; } };
  const near = ip ? await from(ip, 8800) : 'no address';
  console.log(`info from the computer over the network: ${near}`);
  k.shell('input keyevent KEYCODE_HOME; input keyevent KEYCODE_SLEEP; dumpsys battery unplug');
  await k.sleep(5000);
  console.log(`info ${k.shell('dumpsys deviceidle force-idle').trim().split('\n').pop()}; exempt from battery limits: ${k.tryShell('dumpsys deviceidle whitelist').includes(k.pkg)}`);
  const bad = [];
  let rounds = 0;
  for (const end = Date.now() + minutes * 60_000; Date.now() < end; await k.sleep(30_000)) {
    rounds++;
    for (const a of [{id: 'dashboard', here: k.dashboard(), port: 8800}, ...apps]) {
      const usb = await from('127.0.0.1', a.here), net = near === 200 ? await from(ip, a.port) : 200;
      if (usb >= 400 || net >= 400 || typeof usb !== 'number' || typeof net !== 'number') bad.push(`${a.id} (${usb}, over the network ${net})`);
    }
  }
  const state = k.shell('dumpsys deviceidle get deep').trim(), now = k.tryShell(`pidof ${k.pkg}`).trim();
  k.awake();
  console.log(`info the phone was in deep sleep: ${state}`);
  if (now !== pid) throw new Error(`Android ${now ? 'restarted' : 'stopped'} the app in deep sleep`);
  if (bad.length) throw new Error(`${bad.length} unanswered in ${rounds} rounds of deep sleep: ${[...new Set(bad)].slice(0, 12).join('; ')}`);
  console.log(`ok   everything answered in ${rounds} rounds during ${minutes} min of deep sleep${near === 200 ? ', over the network too' : ''}`);
}

const LOG = '/data/local/tmp/sh-battery.txt', SCRIPT = '/data/local/tmp/sh-battery.sh';
/** Leaves a small program on the phone that writes down, every minute, the battery and what still answers. */
export async function startRecorder(k, ports) {
  const program = `echo $$ > ${SCRIPT}.pid
while [ -f ${SCRIPT} ]; do
  b=$(dumpsys battery); v() { echo "$b" | grep -m1 "^  $1:" | tr -dc '0-9-'; }
  s=""; for p in ${ports.join(' ')}; do r=$( (printf 'GET / HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n'; sleep 1) | nc -w 20 127.0.0.1 $p 2>/dev/null | head -c 12 | tr -dc '0-9'); s="$s $p=\${r#1?}"; done
  echo "$(date +%s) level=$(v level) temp=$(v temperature) mv=$(v voltage) uah=$(v 'Charge counter') usb=$(echo "$b" | grep -c 'powered: true') doze=$(dumpsys deviceidle get deep) $(dumpsys power | grep -m1 -o 'mWakefulness=[A-Za-z]*') pid=$(pidof ${k.pkg} | tr ' ' ',')$s" >> ${LOG}
  sleep 57
done`;
  const text = Buffer.from(program).toString('base64');
  k.shell(`rm -f ${LOG} ${SCRIPT}; echo ${text} | base64 -d > ${SCRIPT}; dumpsys batterystats --reset > /dev/null; setsid nohup sh ${SCRIPT} > /dev/null 2>&1 < /dev/null &`);
  await k.sleep(15_000 + ports.length * 1500);
  const first = k.shell(`cat ${LOG}`).trim();
  if (!/level=\d+ .*pid=\d+/.test(first)) throw new Error(`the recorder on the phone does not write: ${first || 'nothing'}`);
  console.log(`info ${first}`);
}
export const peekRecorder = k => k.shell(`date +%s; wc -l < ${LOG}; tail -n 2 ${LOG}`).trim().replaceAll('\n', '\ninfo ');
/**
 * What Android itself wrote down since the cable came out: the battery, whether the app's process is still the one from
 * [since] (seconds), and why it ended if it is not. Says nothing about other apps.
 */
export function androidsNotes(k) {
  const now = Number(k.shell('date +%s')), pid = k.tryShell(`pidof ${k.pkg}`).trim(), uid = Number(/uid:(\d+)/.exec(k.shell(`pm list packages -U ${k.pkg}`))[1]);
  const user = `u0a${uid - 10000}`, note = l => console.log(`info ${l.trim()}`);
  note(`app process now: ${pid || 'none'}${pid ? `, running for ${k.tryShell(`ps -o etime= -p ${pid.split(' ')[0]}`).trim()}` : ''}; phone up for ${k.shell('cat /proc/uptime').split(' ')[0]} s`);
  const exits = k.tryShell(`dumpsys activity exit-info ${k.pkg}`).split('\n').filter(l => /timestamp=|reason=|description=/.test(l)).slice(0, 12);
  exits.forEach(note);
  const stats = k.tryShell('dumpsys batterystats --charged').split('\n');
  stats.filter(l => /^\s*(Time on battery|Time on battery screen off|Time on battery screen doze|Total run time|Discharge:|Screen off discharge|Screen doze discharge|Screen on discharge|Device (light|deep|full) .*(doze|idl)|Amount discharged|Estimated battery capacity|Start clock time|Screen on:|Wifi (total )?running|Battery level|Mobile .* active)/i.test(l)).slice(0, 30).forEach(note);
  const at = stats.findIndex(l => l.includes('Estimated power use'));
  if (at >= 0) stats.slice(at, at + 60).filter(l => /Capacity|Global|^\s+(screen|cpu|wifi|idle|ambient|cell)|mobile_radio/i.test(l) || l.includes(user)).slice(0, 16).forEach(note);
  const mine = stats.findIndex(l => l.trim() === `${user}:`);
  if (mine >= 0) stats.slice(mine, mine + 200).filter(l => /Wake lock .*homedroid|TOTAL wake|Wifi (Running|WakeLock|Scan|Sleep)|Wifi network|Foreground (activities|services)|Total cpu|Proc dev|Proc io|Total running|crash|anr/i.test(l)).slice(0, 16).forEach(note);
  // The level over time, one line for each percent.
  const history = k.tryShell('dumpsys batterystats --history').split('\n'), seen = [];
  for (const l of history) { const x = /^\s*(\+\S+|0).*?\s(\d{3})\s/.exec(l); if (x && seen.at(-1)?.[1] !== Number(x[2])) seen.push([x[1], Number(x[2])]); }
  note(`level over time: ${seen.map(s => `${s[1]}% ${s[0]}`).join(', ').slice(0, 3000)}`);
  note(`battery now: ${k.shell('dumpsys battery').split('\n').filter(l => /level|temperature|powered: true|Charge counter/.test(l)).map(l => l.trim()).join(', ')}`);
  note(`answers now: ${[8800, 9000, 5230, 5006].map(p => `${p}=${k.tryShell(`(printf 'GET / HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n'; sleep 2) | nc -w 20 127.0.0.1 ${p} 2>/dev/null | head -c 12`).trim()}`).join(', ')}; clock ${now}`);
}
export function stopRecorder(k) {
  const lines = k.tryShell(`cat ${LOG} 2>/dev/null`).trim().split('\n').filter(l => /^\d+ level=/.test(l));
  k.tryShell(`rm -f ${SCRIPT} ${LOG}; kill $(cat ${SCRIPT}.pid); rm -f ${SCRIPT}.pid`);
  return lines.map(l => ({at: Number(l.split(' ')[0]), ...Object.fromEntries([...l.matchAll(/(\w+)=(\S*)/g)].map(m => [m[1], m[2]])), line: l}));
}

/** What the recorder wrote while the cable was out. */
export function report(rows) {
  const out = rows.filter(r => r.usb === '0');
  if (out.length < 5) throw new Error(`the phone was on battery for only ${out.length} of ${rows.length} notes`);
  const a = out[0], b = out.at(-1), hours = (b.at - a.at) / 3600, gaps = out.slice(1).map((r, i) => r.at - out[i].at), long = gaps.filter(g => g > 150);
  const asleep = out.filter(r => r.mWakefulness !== 'Awake').length, doze = out.filter(r => r.doze === 'IDLE' || r.doze === 'IDLE_MAINTENANCE').length;
  console.log(`info on battery for ${hours.toFixed(2)} h (${out.length} notes): ${a.level}% to ${b.level}%, ${((a.level - b.level) / hours).toFixed(2)}% an hour, ${((a.uah - b.uah) / 1000 / hours).toFixed(0)} mA on average, up to ${Math.max(...out.map(r => r.temp)) / 10} C`);
  console.log(`info screen off in ${asleep} notes, deep sleep in ${doze}; the processor paused ${long.length} times for over 2.5 min, longest ${Math.max(0, ...gaps)} s`);
  for (let i = 0; i < out.length; i += Math.max(1, Math.floor(out.length / 24))) console.log(`info ${out[i].line}`);
  const pids = [...new Set(out.map(r => r.pid.split(',')[0]))], ports = Object.keys(a).filter(p => /^\d+$/.test(p)), silent = {};
  for (const r of out) for (const p of ports) if (!/^[234]\d\d/.test(r[p])) (silent[p] ||= []).push(new Date(r.at * 1000).toISOString().slice(11, 16));
  if (pids.length > 1 || !pids[0]) throw new Error(`Android stopped or restarted the app: processes ${pids.join(', ')}`);
  if (Object.keys(silent).length) throw new Error(`no answer on ${Object.entries(silent).map(([p, t]) => `${p} at ${t.slice(0, 20).join(' ')} UTC (${t.length} of ${out.length})`).join('; ')}`);
  console.log(`ok   on battery the app kept running and ${ports.join(', ')} answered every time`);
}
