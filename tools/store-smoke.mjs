// Runs store apps the way a phone does, on a Linux PC or CI runner: the image is unpacked into a folder and
// started under proot as fake root, with the mounts and variables from store/modules/<id>.json. Needs docker
// (only to download and unpack), proot and curl; must not run as root, because the app doesn't on a phone.
// It checks the definitions, not Android: a phone's kernel and seccomp filter can still differ.
//
//   node tools/store-smoke.mjs [id ...]     all apps when no id is given
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {load} from './store.mjs';

const START_MS = 240_000, HOST_ARCH = {x64: 'amd64', arm64: 'arm64'}[process.arch];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const docker = (...a) => execFileSync('docker', a, {encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit']}).trim();

function unpack(ref, dir) {
  docker('pull', '-q', '--platform', `linux/${HOST_ARCH}`, ref);
  const config = JSON.parse(docker('image', 'inspect', ref))[0].Config;
  const id = docker('create', '--platform', `linux/${HOST_ARCH}`, ref, 'none');
  fs.mkdirSync(dir, {recursive: true});
  execFileSync('sh', ['-c', 'docker export "$1" | tar -x -C "$2" --no-same-owner --exclude="dev/*"', 'sh', id, dir], {stdio: 'inherit'});
  docker('rm', id);
  execFileSync('chmod', ['-R', 'u+rwX', dir]);
  fs.rmSync(path.join(dir, 'etc/resolv.conf'), {force: true});
  fs.copyFileSync('/etc/resolv.conf', path.join(dir, 'etc/resolv.conf'));
  return config;
}

function start(m, s, dirs, configs, home, secret, log) {
  const rootfs = dirs[s.image], c = configs[s.image], shm = path.join(home, 'shm');
  fs.mkdirSync(shm, {recursive: true});
  const env = Object.fromEntries((c.Env || []).map(e => [e.slice(0, e.indexOf('=')), e.slice(e.indexOf('=') + 1)]));
  for (const [k, v] of Object.entries(s.env || {})) env[k] = v.replaceAll('{{secret}}', secret);
  const binds = (s.binds || []).map(([host, guest]) => {
    const dir = host === '@storage' ? path.join(home, 'storage') : path.join(home, host.slice('@data/'.length));
    fs.mkdirSync(dir, {recursive: true});
    return `${dir}:${guest}`;
  });
  const argv = [...(s.run ?? [...(c.Entrypoint || []), ...(c.Cmd || [])]), ...(s.args || [])];
  const envBin = ['usr/bin/env', 'bin/env'].find(p => { try { fs.lstatSync(path.join(rootfs, p)); return true; } catch { return false; } });
  const args = ['-0', '--link2symlink', '--kill-on-exit', '-r', rootfs, '-w', c.WorkingDir || '/root',
    '-b', '/dev', '-b', '/proc', '-b', '/sys', '-b', `${shm}:/dev/shm`, ...binds.flatMap(b => ['-b', b]),
    ...(envBin ? [`/${envBin}`, '-i', ...Object.entries(env).map(([k, v]) => `${k}=${v}`)] : []), ...argv];
  const out = fs.openSync(log, 'a');
  return spawn(process.env.PROOT || 'proot', args, {stdio: ['ignore', out, out], detached: true, env: {...(envBin ? {} : env), PATH: process.env.PATH, PROOT_TMP_DIR: os.tmpdir(), ...(process.env.PROOT_NO_SECCOMP ? {PROOT_NO_SECCOMP: '1'} : {})}});
}

function http(port, args = []) {
  try { return execFileSync('curl', ['-sSL', '-m', '10', '-w', '\n%{http_code}', ...args, `http://127.0.0.1:${port}/`], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}); } catch { return ''; }
}

async function answer(m, procs) {
  for (const until = Date.now() + START_MS; Date.now() < until; await sleep(2000)) {
    const dead = procs.find(p => p.exitCode !== null || p.signalCode !== null);
    if (dead) throw new Error(`stopped by itself (${dead.exitCode ?? dead.signalCode})`);
    const text = http(m.port), code = Number(text.slice(text.lastIndexOf('\n') + 1));
    if (code >= 200 && code < 400) return text.length;
  }
  throw new Error(`port ${m.port} did not answer within ${START_MS / 1000} s`);
}

async function stop(procs) {
  for (const p of procs) if (p.exitCode === null && p.signalCode === null) { try { process.kill(-p.pid, 'SIGTERM'); } catch {} }
  for (let i = 0; i < 20 && procs.some(p => p.exitCode === null && p.signalCode === null); i++) await sleep(500);
  for (const p of procs) { try { process.kill(-p.pid, 'SIGKILL'); } catch {} }
  await sleep(1000);
}

const curl = (...args) => { try { return execFileSync('curl', ['-sS', '-m', '20', ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}); } catch { return ''; } };
const status = (...args) => Number(curl('-o', '/dev/null', '-w', '%{http_code}', ...args));
/** For each app with a generated login: whether [user] and [password] get in. */
const LOGINS = {
  ntfy: (m, user, password) => status('-u', `${user}:${password}`, `http://127.0.0.1:${m.port}/smoke/auth`) === 200,
  gitea: (m, user, password) => status('-u', `${user}:${password}`, `http://127.0.0.1:${m.port}/api/v1/user`) === 200,
  linkding: (m, user, password) => {
    const jar = fs.mkdtempSync(path.join(os.tmpdir(), 'jar-')) + '/c', url = `http://127.0.0.1:${m.port}/login/`;
    const token = /name="csrfmiddlewaretoken" value="([^"]+)"/.exec(curl('-c', jar, url))?.[1] || '';
    return status('-b', jar, '-c', jar, '-e', url, '--data-urlencode', `csrfmiddlewaretoken=${token}`, '--data-urlencode', `username=${user}`, '--data-urlencode', `password=${password}`, url) === 302;
  },
  freshrss: (m, user, password) => curl(`http://127.0.0.1:${m.port}/api/greader.php/accounts/ClientLogin?Email=${user}&Passwd=${password}`).includes('Auth='),
};

if (process.getuid() === 0) { console.error('Run this as a normal user: apps never run as root on a phone.'); process.exit(1); }
const wanted = new Set(process.argv.slice(2)), failed = [];
for (const m of load().filter(m => !wanted.size || wanted.has(m.id))) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), `store-${m.id}-`)), log = path.join(work, 'log'), home = path.join(work, 'data');
  const dirs = {}, configs = {}, secret = 'Smoke2Test3Secret4Value5x';
  let procs = [];
  try {
    for (const [key, ref] of Object.entries(m.images)) { dirs[key] = path.join(work, `image-${key}`); configs[key] = unpack(ref, dirs[key]); }
    // Twice with the same data: the second start is the one every phone restart repeats.
    for (const round of ['first', 'second']) {
      const t = Date.now();
      procs = m.services.map(s => start(m, s, dirs, configs, home, secret, log));
      const size = await answer(m, procs);
      const mb = spawnSync('du', ['-sm', work], {encoding: 'utf8'}).stdout.split('\t')[0];
      console.log(`ok   ${m.id}: ${round} start answered on ${m.port} after ${Math.round((Date.now() - t) / 1000)} s (${size} bytes, ${mb} MB on disk)`);
      if (m.connection) {
        const probe = LOGINS[m.id];
        if (!probe) throw new Error('has a login but no login check in tools/store-smoke.mjs');
        const ok = probe(m, m.connection.username, secret), wrong = probe(m, m.connection.username, 'wrong-password');
        if (!ok || wrong) throw new Error(`login check: right password ${ok ? 'accepted' : 'refused'}, wrong password ${wrong ? 'accepted' : 'refused'}`);
        console.log(`ok   ${m.id}: signs in with the generated password only`);
      }
      await stop(procs); procs = [];
      if (http(m.port)) throw new Error('something still answers after it was stopped');
    }
  } catch (e) {
    failed.push(m.id);
    console.log(`FAIL ${m.id}: ${e.message}`);
    console.log(spawnSync('tail', ['-n', '60', log], {encoding: 'utf8'}).stdout);
  } finally { await stop(procs); }
}
if (failed.length) { console.error(`Failed: ${failed.join(', ')}`); process.exit(1); }
