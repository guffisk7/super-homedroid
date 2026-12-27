// Finds out how the on-phone AI runs fastest on a phone: with how many of the processor's cores, and why it can't use
// the graphics chip, or with which of llama.cpp's switches it could.
// It runs the release's AI runtime by itself over adb, outside the app: Super Homedroid isn't needed, opened or changed.
// Everything goes into one folder in /data/local/tmp, which is removed at the end.
//
//   node tools/device-ai.mjs <folder for the results>
//
//   PARTS        what to try (default "cores chip")
//   RELEASE      whose AI runtime to test (default v0.1.4)
//   OLD_RELEASE  whose runtime to compare with when nothing helps (default v0.1.3, with llama.cpp v0.5.0)
//   TRY_SECONDS  the longest one measurement may take (default 300)
//   LLAMA_ENV    more switches for llama.cpp on every run, as A=1,B=2
//   SEARCH       1: try every switch also when the chip works without any
//   ANDROID_SERIAL   which device, when several are connected
//
// The results folder gets the model (470 MB, kept for a second run), what the driver says about itself (gpu.json) and
// the full output of each try. The driver's log lines are kept only when they are about graphics.
import {execFileSync, spawn} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import {fetch} from './device-http.mjs';

const out = process.argv[2];
if (!out) { console.error('usage: node tools/device-ai.mjs <out>'); process.exit(1); }
fs.mkdirSync(out, {recursive: true});
const REPO = 'guffisk7/super-homedroid', RELEASE = process.env.RELEASE || 'v0.1.4', OLD = process.env.OLD_RELEASE || 'v0.1.3';
const PARTS = (process.env.PARTS || 'cores chip').split(' '), PKG = 'io.github.guffisk7.superhomedroid';
const DIR = '/data/local/tmp/sh-gpu', PORT = 18099;
const MODEL = {url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
  bytes: 491400032, sha256: '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'};
const SECONDS = Number(process.env.TRY_SECONDS || 300), ALWAYS = Object.fromEntries((process.env.LLAMA_ENV || '').split(',').filter(Boolean).map(x => x.split('=')));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => execFileSync('adb', a, {encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe']}).replaceAll('\r', '');
const shell = command => { try { return adb('shell', command); } catch (e) { return String(e.stdout || ''); } };

/** Saves [url] as [file], checking its [sha256]; one already there with that hash is kept. */
async function download(url, file, sha256, hops = 0) {
  const hashOf = async f => { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(f)) h.update(c); return h.digest('hex'); };
  if (!hops && fs.existsSync(file) && await hashOf(file) === sha256) return;
  const next = await new Promise((resolve, reject) => https.get(url, {agent: false, headers: {'User-Agent': 'super-homedroid-test'}}, res => {
    if ([301, 302, 303, 307, 308].includes(res.statusCode)) { res.resume(); return resolve(new URL(res.headers.location, url)); }
    if (res.statusCode !== 200) { res.resume(); return reject(new Error(`${new URL(url).host} answered ${res.statusCode}`)); }
    const total = Number(res.headers['content-length']) || 0, to = fs.createWriteStream(file);
    let done = 0, told = 0;
    res.on('data', c => { done += c.length; if (total > 1e8 && done - told > total / 5) { told = done; console.log(`     ${Math.round(done / 1e6)} of ${Math.round(total / 1e6)} MB`); } });
    res.on('error', reject); res.pipe(to).on('error', reject).on('finish', () => resolve(null));
  }).on('error', reject));
  if (next) { if (hops > 9) throw new Error('too many redirects'); return download(next, file, sha256, hops + 1); }
  if (await hashOf(file) !== sha256) throw new Error(`${path.basename(file)} is damaged: its checksum is wrong`);
}

/** Puts the AI runtime of [release] on the phone; returns its folder there. */
async function runtime(release, abi) {
  const base = `https://github.com/${REPO}/releases/download/${release}/`, name = `llama-runtime-${abi}.tar.gz`;
  const sums = await (await fetch(base + 'SHA256SUMS')).text(), sha = sums.split('\n').map(l => l.trim().split(/\s+\*?/)).find(x => x[1] === name)?.[0];
  if (!sha) throw new Error(`${release} lists no checksum for ${name}`);
  const file = path.join(out, `${release}-${name}`), dir = `${DIR}/${release}`;
  await download(base + name, file, sha);
  adb('push', file, `${DIR}/runtime.tar.gz`);
  const said = adb('shell', `mkdir -p ${dir} && tar xzf ${DIR}/runtime.tar.gz -C ${dir} && chmod 755 ${dir}/llama-* && rm ${DIR}/runtime.tar.gz && ls ${dir}`);
  if (!said.includes('llama-bench')) throw new Error(`the runtime of ${release} didn't unpack: ${said.trim()}`);
  return dir;
}

/** The app's own way to start a runtime program (LlamaRuntime.argv), with llama.cpp's switches [env] in front. */
const command = (dir, program, args, env = {}) => [`/system/bin/env LD_LIBRARY_PATH=${dir}:/vendor/lib64:/system/lib64`,
  ...Object.entries({...ALWAYS, ...env}).map(([k, v]) => `${k}=${v}`), process64 ? '/system/bin/linker64' : '/system/bin/linker', `${dir}/${program}`, ...args].join(' ');
let process64 = true, tries = 0, lastReason = '';

/** Runs a program to its end; its whole output goes to a file of its own. */
async function run(label, dir, program, args, env, seconds, cwd = dir) {
  shell('logcat -c');
  const started = Date.now(), text = await new Promise(resolve => {
    const p = spawn('adb', ['shell', `cd ${cwd} && timeout -s KILL ${seconds} ${command(dir, program, args, env)} 2>&1; echo "EXIT=$?"`], {stdio: ['ignore', 'pipe', 'pipe']});
    let all = ''; p.stdout.on('data', b => { if (all.length < 5e6) all += b; }); p.stderr.on('data', b => { all += b; });
    p.on('error', e => resolve(`${all}\n${e.message}`)); p.on('close', () => resolve(all.replaceAll('\r', '')));
  });
  const code = Number(/EXIT=(\d+)\s*$/.exec(text)?.[1] ?? -1), seconds_ = Math.round((Date.now() - started) / 1000);
  // The driver's own words, and where a crash happened; nothing of other apps.
  const driver = code === 0 ? '' : shell('logcat -d -v brief').split('\n').filter(l => /adreno|kgsl|vulkan|gsl_|mali|llama|ggml/i.test(l)).slice(-80).join('\n');
  fs.writeFileSync(path.join(out, `${String(++tries).padStart(2, '0')}-${label.replace(/[^\w.-]+/g, '-')}.txt`),
    `${label}\n${JSON.stringify(env || {})} ${program} ${args.join(' ')}\nexit ${code} after ${seconds_} s\n\n${text}\n${driver && `--- the phone's log ---\n${driver}\n`}`);
  return {code, text, seconds: seconds_};
}

/** The lines that say why, without the lists of what was loaded. */
const why = r => r.text.split('\n').filter(l => l.trim() && !/^(load_backend|EXIT=|warning: asserts)/.test(l)).filter((l, i, a) => /error|fail|abort|lost|terminat|what\(\)|assert|not support|exceed|out of|invalid|segmentation|killed/i.test(l) || i >= a.length - 2)
  .slice(-6).map(l => `       ${l.slice(0, 220)}`).join('\n');

/** llama-bench's rows. Log lines can stand before, after and between them (LlamaBackendsCore.benchJson). */
function rowsOf(text) {
  const lines = text.split('\n');
  return JSON.parse(lines.slice(lines.findIndex(l => l.trim() === '[')).filter(l => /^\s*[[\]{}",]/.test(l)).join('\n'));
}

/** llama-bench as the app runs it, only shorter; null when it failed. */
async function bench(label, dir, args, env = {}, cwd = dir) {
  const r = await run(label, dir, 'llama-bench', ['-m', `${DIR}/model.gguf`, '-p', '128', '-n', '24', '-r', '1', '-o', 'json', ...args], env, SECONDS, cwd);
  let speed = null;
  if (r.code === 0) try {
    const rows = rowsOf(r.text);
    speed = {read: rows.find(x => x.n_prompt > 0)?.avg_ts, write: rows.find(x => x.n_gen > 0)?.avg_ts};
  } catch { r.text += '\nits results could not be read'; }
  // Mostly the same words again; the files have them all.
  const reason = speed ? '' : why(r), again = reason === lastReason; if (reason) lastReason = reason;
  console.log(speed ? `ok   ${label}: reads ${speed.read.toFixed(1)}, writes ${speed.write.toFixed(1)} tokens/s (${r.seconds} s)`
    : `no   ${label}: ${r.code === 137 ? `stopped after ${r.seconds} s` : `exit ${r.code} after ${r.seconds} s`}${again ? ', for the same reason' : `\n${reason}`}`);
  return speed;
}

/** Speed is worth nothing if the words are wrong: two questions, one of them long enough to be read in several steps. */
async function answers(label, dir, args, env = {}, cwd = dir) {
  const pid = shell(`cd ${cwd} && (${command(dir, 'llama-server', ['-m', `${DIR}/model.gguf`, '-c', '2048', '--port', String(PORT), '-np', '1', ...args], env)} > ${DIR}/server.txt 2>&1 < /dev/null & echo $!)`).trim();
  try {
    adb('forward', `tcp:${PORT}`, `tcp:${PORT}`);
    let up = false;
    for (const end = Date.now() + 180_000; !up && Date.now() < end; await sleep(2000)) {
      up = await fetch(`http://127.0.0.1:${PORT}/health`, {signal: AbortSignal.timeout(5000)}).then(r => r.ok, () => false);
      if (!up && !shell(`kill -0 ${pid} 2>&1 && echo alive`).includes('alive')) break;
    }
    if (!up) throw new Error(`the server didn't start\n${why({text: shell(`cat ${DIR}/server.txt`)})}`);
    const ask = async content => {
      const r = await fetch(`http://127.0.0.1:${PORT}/v1/chat/completions`, {method: 'POST', headers: {'Content-Type': 'application/json'}, signal: AbortSignal.timeout(180_000),
        body: JSON.stringify({temperature: 0, max_tokens: 40, messages: [{role: 'user', content}]})});
      const j = await r.json(); return (j.choices?.[0]?.message?.content || JSON.stringify(j).slice(0, 200)).trim();
    };
    const one = await ask('What is the capital of France? Answer in one sentence.');
    const two = await ask(`Read this. ${'The house stands by the river, and the shed behind it is dry and full of tools. '.repeat(4)}The cat in the house is called Milo. ${'The door of the shed is locked, and the key hangs by the stairs. '.repeat(8)}What is the name of the cat?`);
    const right = /Paris/.test(one) && /Milo/i.test(two);
    console.log(`${right ? 'ok  ' : 'no  '} ${label}, its answers: "${one.replace(/\s+/g, ' ').slice(0, 120)}" / "${two.replace(/\s+/g, ' ').slice(0, 80)}"`);
    return right;
  } catch (e) { console.log(`no   ${label}, its answers: ${e.message}`); return false; }
  finally {
    shell(`kill ${pid}; sleep 1; kill -9 ${pid} 2>/dev/null`); try { adb('forward', '--remove', `tcp:${PORT}`); } catch { /* it was never there */ }
    fs.writeFileSync(path.join(out, `${String(++tries).padStart(2, '0')}-${label.replace(/[^\w.-]+/g, '-')}-server.txt`), shell(`cat ${DIR}/server.txt`));
  }
}

/** Reading and writing speed with different numbers of cores, all of them or only the fast ones, waiting asleep or awake. */
async function cores(dir) {
  const speed = shell('cd /sys/devices/system/cpu && for c in cpu[0-9]*; do echo "$c $(cat $c/cpufreq/cpuinfo_max_freq 2>/dev/null)"; done').split('\n')
    .map(l => /^cpu(\d+) (\d*)/.exec(l)).filter(Boolean).map(m => ({core: Number(m[1]), mhz: Math.round(Number(m[2]) / 1000)})).sort((x, y) => x.core - y.core);
  const top = Math.max(...speed.map(c => c.mhz)), fast = speed.filter(c => c.mhz === top).map(c => c.core), n = speed.length;
  console.log(`info cores in MHz: ${speed.map(c => c.mhz || '?').join(' ')}`);
  for (const g of ['top-app', 'foreground', 'background', 'system-background', 'restricted']) { const c = shell(`cat /dev/cpuset/${g}/cpus 2>/dev/null`).trim(); if (/^[\d,-]+$/.test(c)) console.log(`info Android lets ${g} programs use cores ${c}`); }
  // Where Android keeps the app and what it started, if it runs.
  const of = shell(`for p in $(pgrep -f ${PKG}); do echo "$(grep Cpus_allowed_list /proc/$p/status 2>/dev/null | cut -f2) $(grep cpuset /proc/$p/cgroup 2>/dev/null | cut -d: -f3) $(cat /proc/$p/comm 2>/dev/null)"; done`).split('\n').filter(l => /^[\d,-]+ /.test(l));
  const count = {}; for (const l of of) count[l] = (count[l] || 0) + 1;
  for (const [l, k] of Object.entries(count).slice(0, 12)) console.log(`info the app's programs: ${k} x cores ${l}`);
  const threads = [...new Set([1, 2, Math.floor(n / 2), n - 2, n])].filter(x => x > 0).sort((x, y) => x - y);
  const table = async (label, args) => {
    const r = await run(label, dir, 'llama-bench', ['-m', `${DIR}/model.gguf`, '-p', '128', '-n', '32', '-r', '2', '-o', 'json', '-ngl', '0', '-dev', 'none', ...args], {}, SECONDS, `${dir}/.cpu`);
    let rows; try { rows = rowsOf(r.text); } catch { console.log(`no   ${label}: exit ${r.code}\n${why(r)}`); return; }
    const by = {};
    for (const x of rows) (by[`${x.n_threads} threads, ${x.poll ? 'awake' : 'asleep'}`] ||= {})[x.n_prompt > 0 ? 'read' : 'write'] = x.avg_ts;
    for (const [k, v] of Object.entries(by)) console.log(`ok   ${label}, ${k}: reads ${v.read?.toFixed(1)}, writes ${v.write?.toFixed(1)} tokens/s`);
  };
  // As the app's server runs (asleep) and as its benchmark does (awake).
  await table('all cores', ['-t', threads.join(','), '--poll', '0']);
  await table('all cores', ['-t', threads.join(','), '--poll', '50']);
  if (fast.length < n) await table(`only the fast cores ${fast.join(' ')}`, ['-t', String(fast.length), '--poll', '0', '-C', '0x' + fast.reduce((m, c) => m + 2 ** c, 0).toString(16)]);
  await table('once more, now that it is warm', ['-t', String(Math.floor(n / 2)), '--poll', '0']);
}

const VULKAN = {
  'one job at a time': {GGML_VK_SERIALIZE_SUBMISSIONS: 1}, 'smaller jobs': {GGML_VK_MAX_NODES_PER_SUBMIT: 4}, 'no half precision': {GGML_VK_DISABLE_F16: 1},
  'no integer dot product': {GGML_VK_DISABLE_INTEGER_DOT_PRODUCT: 1}, 'no joined steps': {GGML_VK_DISABLE_FUSION: 1}, 'no reordering': {GGML_VK_DISABLE_GRAPH_OPTIMIZE: 1},
  'no background copies': {GGML_VK_DISABLE_ASYNC: 1}, 'no quantized vectors': {GGML_VK_DISABLE_MMVQ: 1}, 'no host memory': {GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM: 1},
  'small blocks of memory': {GGML_VK_SUBALLOCATION_BLOCK_SIZE: 134217728}, 'no reuse of descriptors': {GGML_VK_DISABLE_DESCRIPTOR_REUSE: 1},
  'graphics queue': {GGML_VK_ALLOW_GRAPHICS_QUEUE: 1}, 'no flash attention': {args: ['-fa', '0']}, 'small batches': {args: ['-ub', '32', '-b', '32']},
};
const together = names => names.reduce((a, n) => { const {args = [], ...env} = VULKAN[n]; return {env: {...a.env, ...env}, args: [...a.args, ...args]}; }, {env: {}, args: []});

/** The fewest switches that make [device] work, or null. */
async function search(dir, device) {
  const names = Object.keys(VULKAN), go = async (label, use) => { const {env, args} = together(use); return bench(`${device}, ${label}`, dir, ['-ngl', '999', '-dev', device, ...args], env); };
  // A try that hangs takes five minutes, and nobody should have to watch a phone for hours.
  const end = Date.now() + 25 * 60_000, all = await go('every switch', names);
  let best = null;
  for (const n of names) { if (Date.now() > end) break; const s = await go(n, [n]); if (s && (!best || s.write > best.speed.write)) best = {use: [n], speed: s}; }
  if (best || !all) return best;
  let use = names;
  for (const n of names) { const fewer = use.filter(x => x !== n); if (Date.now() < end && fewer.length && await go(`without ${n}`, fewer)) use = fewer; }
  return {use, speed: await go('the switches that are needed', use)};
}

/** Tries every graphics chip that llama.cpp finds. */
async function chip(dir, cpu) {
  const listed = await run('the list of chips', dir, 'llama-server', ['--list-devices'], {}, 90);
  const gpus = listed.text.split('\n').map(l => /^\s{2,}([A-Za-z]\w*):\s+(.+)$/.exec(l)).filter(Boolean);
  console.log(gpus.length ? `info it finds ${gpus.map(g => `${g[1]}: ${g[2]}`).join('; ')}` : `no   it finds no graphics chip (exit ${listed.code})\n${why(listed)}`);
  for (const l of listed.text.split('\n').filter(l => /ggml_opencl|ggml_vulkan/.test(l)).slice(0, 12)) console.log(`     ${l.slice(0, 200)}`);

  // llama.cpp keeps quiet about a part it couldn't load. Asked to load it first, Android's linker says why.
  if (!gpus.some(g => /OpenCL/.test(g[1]))) {
    const said = shell(`cd ${dir} && LD_LIBRARY_PATH=${dir}:/vendor/lib64:/system/lib64 LD_PRELOAD=${dir}/libggml-opencl.so /system/bin/linker64 ${dir}/llama-bench --version 2>&1 | head -5`).trim();
    console.log(`info OpenCL: ${/CANNOT LINK|cannot|not found/i.test(said) ? said.slice(0, 300) : 'it loads, but finds no chip it can use'}; the phone's own: ${shell('ls /vendor/lib64/libOpenCL.so /system/vendor/lib64/libOpenCL.so 2>/dev/null').trim().split('\n')[0] || 'none'}`);
  }
  for (const [, id] of gpus) {
    const plain = ['-ngl', '999', '-dev', id];
    let found = null, speed = await bench(`${id}, as the app does it`, dir, plain);
    // A chip that llama.cpp refuses outright needs a newer driver, not other switches.
    if (!speed && /Unsupported device|does not support 16-bit/.test(lastReason) && !process.env.SEARCH) { console.log(`info ${id}: its driver is too old for llama.cpp`); continue; }
    if (/^Vulkan/.test(id) && (!speed || process.env.SEARCH)) found = await search(dir, id);
    if (speed) found = {use: [], speed};
    if (!found) {
      await bench(`${id}, only two layers`, dir, ['-ngl', '2', '-dev', id]);
      const old = await runtime(OLD, abi).catch(e => { console.log(`info no older runtime: ${e.message}`); });
      if (old) { await bench(`${id}, the engine of ${OLD}`, old, plain); shell(`rm -rf ${old}`); }
      console.log(`info ${id}: nothing helped`); continue;
    }
    const {env, args} = together(found.use);
    const right = await answers(`${id}${found.use.length ? `, ${found.use.join(' + ')}` : ''}`, dir, ['-ngl', '999', '--device', id, ...args.map(a => a === '0' ? 'off' : a)], env);
    console.log(`info ${id}: works${found.use.length ? ` with ${found.use.join(' + ')}` : ''}, ${right ? 'right' : 'WRONG'} answers, writes ${found.speed.write.toFixed(1)} tokens/s against ${cpu ? cpu.write.toFixed(1) : '?'} on the processor`);
  }
}

const devices = adb('devices').split('\n').slice(1).map(l => l.trim().split('\t')).filter(d => d.length === 2);
if (!process.env.ANDROID_SERIAL && (devices.length !== 1 || devices[0][1] !== 'device')) { console.error(`one ready phone is needed; found: ${devices.map(d => d[1]).join(', ') || 'none'}`); process.exit(2); }
process.env.ANDROID_SERIAL ||= devices[0][0];
const prop = p => shell(`getprop ${p}`).trim(), abi = prop('ro.product.cpu.abi');
process64 = abi.includes('64');
console.log(`info ${prop('ro.product.model')}, Android ${prop('ro.build.version.release')}, ${abi}, chip ${prop('ro.board.platform')}, Vulkan driver ${prop('ro.hardware.vulkan') || '?'}`);
try {
  shell(`rm -rf ${DIR}; mkdir -p ${DIR}`);
  const facts = shell('cmd gpu vkjson');
  fs.writeFileSync(path.join(out, 'gpu.json'), facts);
  for (const d of (() => { try { return JSON.parse(facts).devices || []; } catch { return []; } })()) {
    const p = d.properties || {}, v = n => `${n >>> 22}.${(n >>> 12) & 1023}.${n & 4095}`, l = p.limits || {};
    console.log(`info ${p.deviceName}: Vulkan ${v(p.apiVersion)}, driver ${v(p.driverVersion)}, largest buffer ${Math.round((l.maxStorageBufferRange || 0) / 1048576)} MB, shared memory ${l.maxComputeSharedMemorySize}, workgroup ${l.maxComputeWorkGroupInvocations}`);
  }
  console.log('info getting the model and the AI runtime');
  await download(MODEL.url, path.join(out, 'model.gguf'), MODEL.sha256);
  const dir = await runtime(RELEASE, abi);
  adb('push', path.join(out, 'model.gguf'), `${DIR}/model.gguf`);
  // As the app does it: a run on the processor starts where only the processor's own parts are found.
  shell(`mkdir -p ${dir}/.cpu && cd ${dir}/.cpu && ln -s ../libggml-cpu*.so .`);
  const cpuArgs = ['-ngl', '0', '-dev', 'none'];
  const cpu = await bench('the processor', dir, cpuArgs, {}, `${dir}/.cpu`);
  await answers('the processor', dir, ['-ngl', '0', '--device', 'none'], {}, `${dir}/.cpu`);

  if (PARTS.includes('cores')) await cores(dir);
  if (PARTS.includes('chip')) await chip(dir, cpu);
} finally { shell(`rm -rf ${DIR}`); }
