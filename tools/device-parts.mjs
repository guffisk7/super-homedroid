// Part of tools/device-smoke.mjs (MODE=parts): the programs inside the app, on the phone's own processor. Android's rules for
// them, the network interfaces it hides and the GPU are different on every phone, and an emulator has none of it.
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {fetch} from './device-http.mjs';

/** What the programs say of themselves, and FFmpeg at work, with the phone's own video chip. */
async function programs(k) {
  const lib = path.posix.join(path.posix.dirname(k.shell(`pm path ${k.pkg}`).trim().split('\n')[0].replace('package:', '')), 'lib');
  const dir = path.posix.join(lib, k.shell(`ls ${lib}`).trim().split('\n')[0]), run = args => k.tryShell(`${dir}/${args} 2>&1`);
  // Caddy says "unknown" when it is built from a source folder; it still has to start to say so.
  const said = {Caddy: /^(v[\d.]+|unknown|\(devel\))/m.exec(run('libcaddy.so version'))?.[0], cloudflared: /version ([\d.]+)/.exec(run('libcloudflared.so --version'))?.[1], FFmpeg: /ffmpeg version (\S+)/.exec(run('libffmpeg.so -hide_banner -version'))?.[1]};
  for (const [name, version] of Object.entries(said)) if (!version) throw new Error(`${name} doesn't start: ${run(`lib${name.toLowerCase()}.so ${name === 'Caddy' ? 'version' : '-version'}`).trim().slice(0, 300)}`);
  console.log(`ok   ${Object.entries(said).map(x => x.join(' ')).join(', ')} start`);
  const out = run('libffmpeg.so -hide_banner -f rawvideo -pix_fmt nv12 -s 1280x720 -r 30 -i /dev/zero -frames:v 120 -c:v h264_mediacodec -b:v 2M -f null -');
  const frames = [...out.matchAll(/frame=\s*(\d+)/g)].at(-1)?.[1];
  if (Number(frames) >= 110) console.log(`ok   FFmpeg made ${frames} pictures of H.264 with the phone's video chip (${/speed=\s*([\d.]+x)/.exec(out.split('frame=').at(-1))?.[1]})`);
  else throw new Error(`FFmpeg with the video chip: ${out.trim().split('\n').slice(-6).join(' | ').slice(0, 500)}`);
}

/** One command in the dashboard's own terminal. */
export function terminal(k, command, seconds = 20) {
  return new Promise((resolve, reject) => {
    const port = k.dashboard(), req = http.request({host: '127.0.0.1', port, path: '/api/terminal?cols=120&rows=30', headers: {cookie: k.cookie(), origin: `http://127.0.0.1:${port}`, host: `127.0.0.1:${port}`,
      Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64')}});
    let text = '';
    const done = setTimeout(() => { req.destroy(); resolve(text); }, seconds * 1000);
    req.on('response', r => { clearTimeout(done); reject(new Error(`the terminal: HTTP ${r.statusCode}`)); r.resume(); }).on('error', e => { clearTimeout(done); reject(e); });
    req.on('upgrade', (_, socket) => {
      socket.on('data', b => { text += b.toString('latin1'); if (/=42=/.test(text)) { clearTimeout(done); socket.destroy(); resolve(text); } }).on('error', () => {});
      const say = Buffer.from(command + '\r'), mask = crypto.randomBytes(4);
      const head = say.length < 126 ? [0x82, 0x80 | say.length] : [0x82, 0xfe, say.length >> 8, say.length & 255];
      setTimeout(() => socket.write(Buffer.concat([Buffer.from(head), mask, say.map((c, i) => c ^ mask[i & 3])])), 2500);
    });
    req.end();
  });
}

/** The terminal, and SSH from this computer with a key made for it; and one device that takes all it can get. */
async function shells(k) {
  const text = await terminal(k, 'echo "=$((6*7))="');
  if (!/=42=/.test(text)) throw new Error(`the terminal in the dashboard doesn't answer (${text.length} characters)`);
  console.log('ok   the terminal in the dashboard runs a command');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-key-')), key = path.join(dir, 'k');
  try { execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'phone-test', '-f', key]); } catch { console.log('info skipped SSH: this computer has no ssh-keygen'); return; }
  const port = k.forward((await k.api('settings')).sshPort || 8022);
  const ssh = () => execFileSync('ssh', ['-i', key, '-p', String(port), '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=no', '-o', `UserKnownHostsFile=${path.join(dir, 'hosts').replaceAll('\\', '/')}`, '-o', 'ConnectTimeout=15', 'phone@127.0.0.1', 'echo =$((6*7))='], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000});
  const refused = () => { try { ssh(); return false; } catch (e) { return /Permission denied/.test(String(e.stderr)); } };
  if (!refused()) throw new Error('SSH lets a key in that nobody allowed');
  const {fingerprint} = await k.api('ssh/keys', {key: fs.readFileSync(key + '.pub', 'utf8').trim(), name: 'phone-test'});
  try {
    if (!/=42=/.test(ssh())) throw new Error('SSH with an allowed key ran nothing');
    const banner = () => new Promise(resolve => { const s = net.connect(port, '127.0.0.1'); let got = false; s.on('data', () => { got = true; }).on('error', () => {}); setTimeout(() => resolve([s, got && !s.destroyed]), 4000); });
    const all = await Promise.all(Array.from({length: 50}, banner)), open = all.filter(x => x[1]).length;
    all.forEach(([s]) => s.destroy());
    if (open > 32 || open < 8) throw new Error(`one device got ${open} of the 64 SSH connections`);
    await k.sleep(3000);
    if (!/=42=/.test(ssh())) throw new Error('SSH after that');
    console.log(`ok   SSH: refuses an unknown key, lets an allowed one in, and gives one device ${open} connections at most`);
  } finally { await k.api(`ssh/keys?fingerprint=${encodeURIComponent(fingerprint)}`, undefined, 'DELETE'); fs.rmSync(dir, {recursive: true, force: true}); }
  if (!refused()) throw new Error('SSH still lets a removed key in');
}

/** Tailscale up to the point where someone would log in: that takes the network interfaces, DNS and its control server. */
async function tailscale(k) {
  await k.api('modules/tailscale/enable', {});
  try {
    const s = await k.until('Tailscale asks for a login', 120, async () => { const {status} = await k.api('tailscale'); if (status.state === 'NeedsLogin' && status.authUrl) return status; throw new Error(status.error || status.state); });
    await k.sleep(15_000);
    const d = (await k.api('services')).find(x => x.name === 'tailscaled');
    if (d?.state !== 'running' || d.restarts) throw new Error(`Tailscale: ${d?.state}, ${d?.restarts} restarts`);
    console.log(`ok   Tailscale ${s.version.split('-')[0]} runs, reaches its server and offers a login`);
  } finally { await k.api('modules/tailscale/disable', {}); }
}

/** A small language model on the phone: the runtime of this release, the download, an answer, and the GPU. */
async function ai(k) {
  if (!/\bdev wlan/.test(k.tryShell('ip route get 1.1.1.1'))) { console.log('info skipped the AI: the phone is not on Wi-Fi, and the model is 470 MB'); return; }
  await k.api('modules/ai/enable', {});
  const model = (await k.api('ai')).catalog.find(m => m.id === 'qwen2.5-0.5b');
  try {
    if (process.env.RUNTIME_FILE) {
      // The runtime of a version that isn't released yet, the way the dashboard's "Install from a file" sends it.
      const r = await fetch(`http://127.0.0.1:${k.dashboard()}/api/ai/runtime/upload`, {method: 'POST', headers: {cookie: k.cookie(), 'Content-Type': 'application/gzip', 'X-Homedroid-Request': '1'},
        body: fs.readFileSync(process.env.RUNTIME_FILE), signal: AbortSignal.timeout(300_000)});
      if (!r.ok) throw new Error(`the AI runtime from a file: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    } else { await k.api('ai/runtime/install', {}); await k.job('installing the AI runtime', 10); }
    const after = await k.api('ai');
    if (!after.runtimeInstalled || after.runtimeOutdated) throw new Error('the AI runtime is not the one of this release');
    console.log(`ok   the AI runtime is installed; GPU: ${after.devices.map(d => d.name).join(', ') || 'none it can use'}`);
    if (!model.downloaded) {
      await k.api('ai/download', {id: model.id});
      await k.until('the model', 40 * 60, async () => { const {download: d} = await k.api('ai'); if (d?.state === 'running') throw new Error(`${d.done ?? d.bytes ?? '?'} bytes`); if (d?.error) throw new Error(d.error); return (await k.api('ai')).files.some(f => f.file === model.file); });
    }
    await k.api('ai/settings', {localModel: model.file});
    await k.until('the model to load', 180, async () => { const s = await k.api('ai'); if (s.localState === 'ready') return true; throw new Error(`${s.localState} ${s.localError || ''}`); });
    const id = (await k.api('ai')).models.find(m => m.id.startsWith('local/')).id;
    const chat = async () => {
      const t = Date.now(), r = await fetch(`http://127.0.0.1:${k.dashboard()}/api/ai/chat`, {method: 'POST', headers: {cookie: k.cookie(), 'Content-Type': 'application/json', 'X-Homedroid-Request': '1'},
        body: JSON.stringify({model: id, temperature: 0, max_tokens: 60, messages: [{role: 'user', content: 'What is the capital of France? Answer in one sentence.'}]}), signal: AbortSignal.timeout(180_000)});
      const raw = await r.text(), text = raw.split('\n').filter(l => l.startsWith('data: {')).map(l => JSON.parse(l.slice(6)).choices?.[0]?.delta?.content || '').join('');
      if (!r.ok || !/Paris/.test(text)) throw new Error(`the model's answer: HTTP ${r.status} ${(text || raw).slice(0, 200)}`);
      return [text.trim(), ((Date.now() - t) / 1000).toFixed(1)];
    };
    const [text, seconds] = await chat();
    console.log(`ok   the AI on the phone answers after ${seconds} s: ${text}`);
    await k.api('ai/benchmark', {}); await k.job('the AI benchmark', 25);
    const b = (await k.api('ai')).benchmark, speed = x => x ? `${x.pp?.toFixed(0)} read, ${x.tg?.toFixed(1)} written` : 'did not run';
    if (!b?.cpu) throw new Error('the AI benchmark has no result for the processor');
    console.log(`ok   AI speed in tokens per second: processor ${speed(b.cpu)}; GPU ${speed(b.gpu)}${b.failed ? ` (${b.failed.map(x => `${x.name}: ${x.why || 'no reason given'}`).join('; ')})` : ''}`);
    await k.until('the model to load again', 180, async () => (await k.api('ai')).localState === 'ready');
    console.log(`ok   and it still answers after that (${(await chat())[1]} s)`);
  } finally {
    await k.api('ai/settings', {localModel: ''}); await k.sleep(2000);
    await k.api(`ai/files/${encodeURIComponent(model.file)}`, undefined, 'DELETE').catch(() => {});
    await k.api('ai/runtime/remove', {}); await k.api('modules/ai/disable', {});
  }
}

/** Each part on its own: one that fails says so, and the rest is still tried. Returns the names of those that failed. */
export async function checkParts(k) {
  const failed = [];
  for (const [name, part] of Object.entries({programs, shells, tailscale, ai})) try { await part(k); } catch (e) { failed.push(name); console.log(`FAIL ${name}: ${e.message}`); }
  return failed;
}
