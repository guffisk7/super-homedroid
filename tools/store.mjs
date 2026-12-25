// The app store's list: checks store/modules/*.json, builds app/src/main/assets/store.json from them, and
// signs that file for publishing. No dependencies. See store/README.md.
//
//   node tools/store.mjs check            the definitions are valid and the built list matches them
//   node tools/store.mjs build            rebuild the list (its serial goes up by one when it changed)
//   node tools/store.mjs sign <out>       write the signed list; the private key is read from $STORE_KEY
//   node tools/store.mjs verify <file>    check a signed list against app/src/main/assets/store-keys.pem
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const FORMAT = 1;
// Mixed into what is signed, so a signature made for something else can never pass as one for the store.
export const CONTEXT = 'super-homedroid-store-1\n';
export const MAX_BYTES = 2 * 1024 * 1024;
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MODULES = path.join(ROOT, 'store/modules');
const ASSETS = path.join(ROOT, 'app/src/main/assets');
const LIST = path.join(ASSETS, 'store.json');
const KEYS = path.join(ASSETS, 'store-keys.pem');

const KEYS_ALLOWED = ['id', 'name', 'version', 'icon', 'website', 'description', 'port', 'openable', 'https', 'size', 'arches', 'images',
  'services', 'storage', 'connection', 'setupNotice', 'resources', 'translations', 'minApp'];
/** What an install consists of. A change to any of these is an update; a new description is not. */
const INSTALLED = ['version', 'port', 'openable', 'https', 'arches', 'images', 'services', 'storage', 'connection', 'setupNotice'];
const SERVICE_KEYS = ['name', 'image', 'run', 'args', 'env', 'binds', 'sysvipc'];
const LOCALES = ['pt-BR', 'ar', 'ru', 'de'];
const isText = (v, max) => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const isStrings = v => Array.isArray(v) && v.every(s => typeof s === 'string' && !s.includes('\0'));

/** Why [m] can't be in the store, one line per problem. The phone applies the same rules (StoreCore.kt). */
export function problems(m, taken = {ids: new Set(), ports: new Map()}) {
  const out = [], bad = text => out.push(`${m?.id || '?'}: ${text}`);
  for (const k of Object.keys(m)) if (!KEYS_ALLOWED.includes(k) && k !== 'smoke') bad(`unknown field "${k}"`);
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(m.id || '') || m.id.startsWith('custom-')) bad('id must be 2-40 lowercase letters, numbers or hyphens');
  if (taken.ids.has(m.id)) bad('this id is already used');
  if (!isText(m.name, 60)) bad('name');
  if (!/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/.test(m.version || '')) bad('version');
  if (!/^[a-z0-9-]{1,32}$/.test(m.icon || '')) bad('icon');
  if (!/^https:\/\/[^\s"<>]{3,200}$/.test(m.website || '')) bad('website must be an https address');
  if (!isText(m.description, 400)) bad('description');
  if (!Number.isInteger(m.port) || m.port < 1024 || m.port > 65535) bad('port must be 1024-65535');
  if (taken.ports.has(m.port)) bad(`port ${m.port} is already used by ${taken.ports.get(m.port)}`);
  if (m.https !== undefined && m.https !== true) bad('https');
  if (!isText(m.size, 20)) bad('size');
  if (!Array.isArray(m.arches) || !m.arches.length || m.arches.some(a => !['arm64', 'arm', 'amd64'].includes(a))) bad('arches');
  const images = Object.entries(m.images || {});
  if (!images.length) bad('images');
  for (const [key, ref] of images) {
    if (!/^[a-z0-9]{1,20}$/.test(key)) bad(`image key "${key}"`);
    if (!/^[a-z0-9.-]+\.[a-z]+\/[a-z0-9._/-]+(:[\w.-]+)?@sha256:[0-9a-f]{64}$/.test(ref)) bad(`image "${key}" must name its registry and be pinned by digest`);
  }
  if (!Array.isArray(m.services) || !m.services.length) bad('services');
  const names = new Set();
  for (const s of m.services || []) {
    for (const k of Object.keys(s)) if (!SERVICE_KEYS.includes(k)) bad(`unknown service field "${k}"`);
    if (!/^[a-z0-9]{1,20}$/.test(s.name || '') || names.has(s.name)) bad(`service name "${s.name}"`);
    names.add(s.name);
    if (!Object.hasOwn(m.images || {}, s.image)) bad(`service "${s.name}" must run in one of the images`);
    if (s.run !== undefined && (!isStrings(s.run) || !s.run[0]?.startsWith('/') || s.run[0].includes('='))) bad(`service "${s.name}": run must start with an absolute path`);
    if (s.args !== undefined && !isStrings(s.args)) bad(`service "${s.name}": args`);
    for (const [k, v] of Object.entries(s.env || {})) if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || typeof v !== 'string' || v.includes('\0')) bad(`service "${s.name}": env ${k}`);
    for (const b of s.binds || []) {
      const [host, guest] = b;
      if (!isStrings(b) || b.length !== 2) { bad(`service "${s.name}": binds`); continue; }
      if (host !== '@storage' && !/^@data\/[a-z0-9][a-z0-9_-]{0,31}$/.test(host)) bad(`service "${s.name}" may only mount @data/<folder> or @storage`);
      if (host === '@storage' && !m.storage) bad(`service "${s.name}" mounts @storage without "storage"`);
      if (!goodGuestPath(guest)) bad(`service "${s.name}" can't mount over ${guest}`);
    }
  }
  if (m.storage && (!goodGuestPath(m.storage.path) || !isText(m.storage.label, 40) || Object.keys(m.storage).some(k => !['path', 'label'].includes(k)))) bad('storage');
  if (m.connection && (!isText(m.connection.username, 60) || !/^@data\/[A-Za-z0-9._/-]+$/.test(m.connection.passwordFile || '') || m.connection.passwordFile.split('/').includes('..'))) bad('connection');
  const r = m.resources;
  if (!r || !isText(r.ram, 40) || !['low', 'medium', 'high'].includes(r.cpu) || !isText(r.note, 200)) bad('resources');
  for (const l of LOCALES) if (!isText(m.translations?.[l]?.description, 400) || !isText(m.translations?.[l]?.note, 200)) bad(`translation ${l}`);
  for (const l of Object.keys(m.translations || {})) if (!LOCALES.includes(l)) bad(`unknown language ${l}`);
  if (m.minApp !== undefined && (!Number.isInteger(m.minApp) || m.minApp < 1)) bad('minApp');
  return out;
}

/** An absolute path that hides nothing the program or the phone needs. */
function goodGuestPath(p) {
  if (typeof p !== 'string' || !/^\/[A-Za-z0-9._/-]+$/.test(p) || p.endsWith('/') || p.includes('//') || p.split('/').some(x => x === '..' || x === '.')) return false;
  const top = p.split('/')[1];
  return !['proc', 'sys', 'dev', 'system', 'apex', 'vendor', 'product'].includes(top) && !p.startsWith('/mnt/homedroid') && !p.startsWith('/data/data')
    && !['/etc', '/bin', '/sbin', '/usr', '/lib', '/lib64', '/var', '/opt', '/home', '/root', '/tmp', '/run', '/mnt'].includes(p);
}

export const rev = m => crypto.createHash('sha256').update(JSON.stringify(INSTALLED.map(k => m[k] ?? null))).digest('hex').slice(0, 16);

/** Every definition, in id order, after checking them against each other and the built-in catalogue. */
export function load(dir = MODULES) {
  const builtIn = JSON.parse(fs.readFileSync(path.join(ASSETS, 'apps.json'), 'utf8'));
  // Super Homedroid's own ports: SSH, dashboard, web, cluster, terminal, AI, FlareSolverr-compatible solver, iperf3.
  const own = [8022, 8023, 8080, 8090, 8091, 8191, 8800, 8801, 5201, 5432, 6379, 2019];
  const taken = {ids: new Set(builtIn.map(a => a.id)), ports: new Map(own.map(p => [p, 'Super Homedroid']))};
  for (const a of builtIn) { taken.ports.set(a.port, a.name); if (a.gate) taken.ports.set(a.gate.internalPort, a.name); }
  const found = [], list = [];
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    const m = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (file !== `${m.id}.json`) found.push(`${file}: the file must be named after the id`);
    found.push(...problems(m, taken));
    taken.ids.add(m.id); taken.ports.set(m.port, m.name);
    list.push(m);
  }
  if (found.length) throw new Error(found.join('\n'));
  return list;
}

export function render(modules, serial) {
  const list = modules.map(m => {
    const out = Object.fromEntries(KEYS_ALLOWED.filter(k => m[k] !== undefined).map(k => [k, m[k]]));
    return {...out, rev: rev(m)};
  });
  return JSON.stringify({format: FORMAT, serial, modules: list}, null, 1) + '\n';
}

/** The list for the definitions as they are now: the saved one when nothing changed, else with the next serial. */
export function current(modules = load(), saved = fs.existsSync(LIST) ? fs.readFileSync(LIST, 'utf8') : null) {
  const serial = saved ? JSON.parse(saved).serial : 0;
  return saved && render(modules, serial) === saved ? saved : render(modules, serial + 1);
}

export function sign(payload, privateKey) {
  const bytes = Buffer.from(payload);
  const key = crypto.createPrivateKey(privateKey);
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new Error('The store key must be an EC P-256 key');
  const signature = crypto.sign('sha256', Buffer.concat([Buffer.from(CONTEXT), bytes]), key);
  return JSON.stringify({payload: bytes.toString('base64'), signature: signature.toString('base64')}) + '\n';
}

/** The signed text, or an error. [keys] is a PEM file that may hold several public keys, so one can replace another. */
export function verify(envelope, keys) {
  const o = JSON.parse(envelope), payload = Buffer.from(o.payload, 'base64'), data = Buffer.concat([Buffer.from(CONTEXT), payload]);
  const pems = keys.match(/-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----/g) || [];
  if (!pems.some(pem => crypto.verify('sha256', data, pem, Buffer.from(o.signature, 'base64')))) throw new Error('The signature does not match');
  return payload.toString('utf8');
}

function main([command, file]) {
  if (command === 'check') {
    const modules = load();
    if (!fs.existsSync(LIST) || current(modules) !== fs.readFileSync(LIST, 'utf8')) throw new Error('store.json is out of date: run node tools/store.mjs build');
    console.log(`${modules.length} store apps are fine`);
  } else if (command === 'build') {
    const text = current();
    if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('The list is larger than the phone accepts');
    fs.writeFileSync(LIST, text);
    const o = JSON.parse(text);
    console.log(`store.json: ${o.modules.length} apps, serial ${o.serial}`);
  } else if (command === 'sign') {
    if (!file) throw new Error('usage: node tools/store.mjs sign <out>');
    if (!process.env.STORE_KEY) throw new Error('STORE_KEY is not set');
    const payload = fs.readFileSync(LIST, 'utf8');
    if (current() !== payload) throw new Error('store.json is out of date: run node tools/store.mjs build');
    const envelope = sign(payload, process.env.STORE_KEY);
    // Never publish something phones would refuse.
    if (verify(envelope, fs.readFileSync(KEYS, 'utf8')) !== payload) throw new Error('The signed list does not read back');
    fs.writeFileSync(file, envelope);
    console.log(`Signed serial ${JSON.parse(payload).serial}`);
  } else if (command === 'verify') {
    const o = JSON.parse(verify(fs.readFileSync(file, 'utf8'), fs.readFileSync(KEYS, 'utf8')));
    console.log(`Good signature: ${o.modules.length} apps, serial ${o.serial}`);
  } else throw new Error('usage: node tools/store.mjs check | build | sign <out> | verify <file>');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
