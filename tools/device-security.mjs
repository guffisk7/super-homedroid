// The HTTPS and two-step login part of tools/device-smoke.mjs: real certificates, a real phone.
import crypto from 'node:crypto';
import https from 'node:https';
import tls from 'node:tls';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
/** The code an authenticator app would show, [steps] times 30 seconds from now. */
export function totp(secret, steps = 0, now = Date.now()) {
  const bits = [...secret].map(c => B32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2))), counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000) + steps));
  const h = crypto.createHmac('sha1', key).update(counter).digest(), at = h[19] & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** One request over HTTPS that accepts only the phone's own authority. */
export function secure(ca, port, path = '/', {host = '127.0.0.1', method = 'GET', headers = {}, body} = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request({host, port, path, method, ca, headers: {...headers, ...(body ? {'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body)} : {})}, agent: false, timeout: 15_000}, res => {
      const chunks = [], cert = res.socket.getPeerCertificate(), protocol = res.socket.getProtocol();
      res.on('data', c => chunks.push(c)).on('end', () => resolve({status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString(), cert, protocol})).on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timed out'))).on('error', reject).end(body);
  });
}

/** The authority to install, as the dashboard hands it out, in the form Node wants. */
export async function authority(port) {
  const res = await fetch(`http://127.0.0.1:${port}/ca.crt`);
  if (!res.ok) throw new Error(`/ca.crt: HTTP ${res.status}`);
  const der = Buffer.from(await res.arrayBuffer());
  return `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
}

/** Checks both, and leaves two-step login off again. [clock]: the phone's time in ms, which its codes go by. */
export async function checkSecurity({port, password, api, clock}) {
  const ca = await authority(port), page = await secure(ca, port);
  if (page.status !== 200 || !page.text.includes('Super Homedroid')) throw new Error(`the page over HTTPS: ${page.status}`);
  const status = await api('status');
  for (const ip of status.ips) if (!page.cert.subjectaltname.includes(`IP Address:${ip}`) && /^(10|192\.168|172\.(1[6-9]|2\d|3[01])|100)\./.test(ip)) throw new Error('the certificate lacks one of the phone\'s addresses');
  await new Promise((resolve, reject) => {
    const s = tls.connect({host: '127.0.0.1', port}, () => reject(new Error('a computer without the certificate accepted it')));
    s.on('error', e => /self.signed|issuer/i.test(e.message + e.code) ? resolve() : reject(e));
  });
  const old = await secure(ca, port, '/favicon.svg');
  const login = body => secure(ca, port, '/api/login', {method: 'POST', body: JSON.stringify({password, ...body}), headers: {'X-Homedroid-Request': '1'}});
  const first = await login({}), cookie = String(first.headers['set-cookie']);
  if (first.status !== 200 || !/^homedroid_session_https=.*Secure/.test(cookie)) throw new Error('logging in over HTTPS');
  console.log(`ok   HTTPS on the dashboard's own port, with the phone's certificate (${page.protocol}, ${old.status}), and refused without it`);

  // On, with a code from an authenticator; from then on the password alone is not enough, and a code works once.
  const {secret} = await api('security/two-step/begin', {password});
  const {recovery} = await api('security/two-step/confirm', {code: totp(secret, 0, clock())});
  const half = await login({}), wrong = await login({code: '000000'}), next = totp(secret, 1, clock());
  const good = await login({code: next, remember: true}), again = await login({code: next}), saved = await login({code: recovery[0]});
  const known = String(good.headers['set-cookie']).match(/homedroid_known=[0-9a-f]+/)?.[0];
  const remembered = await secure(ca, port, '/api/login', {method: 'POST', body: JSON.stringify({password}), headers: {'X-Homedroid-Request': '1', cookie: known || ''}});
  const token = await secure(ca, port, '/api/status', {headers: {authorization: `Bearer ${password}`}});
  await api('security/two-step/off', {password, code: recovery[1]});
  const got = [half, wrong, good, again, saved, remembered, token].map(r => r.status).join(' ');
  if (got !== '401 401 200 401 200 200 401' || !JSON.parse(half.text).needCode) throw new Error(`two-step login answered ${got}`);
  if ((await login({})).status !== 200) throw new Error('logging in after turning two-step login off');
  console.log('ok   two-step login: asks for a code, takes each once, takes a recovery code, remembers a browser, and turns off');
  return ca;
}

/** "HTTPS only", seen from the network and not from the phone itself. [plain]: a plain HTTP request to the phone's own address. */
export async function checkHttpsOnly({ca, port, password, plain}) {
  const headers = {'X-Homedroid-Request': '1'};
  const first = await secure(ca, port, '/api/login', {method: 'POST', body: JSON.stringify({password}), headers});
  let cookie = String(first.headers['set-cookie']).split(';')[0];
  const set = async only => { const r = await secure(ca, port, '/api/security/https', {method: 'POST', body: JSON.stringify({only}), headers: {...headers, cookie}}); if (r.status !== 200) throw new Error(`HTTPS only: HTTP ${r.status} ${r.text}`); if (r.headers['set-cookie']) cookie = String(r.headers['set-cookie']).split(';')[0]; }; // turning it on signs everyone else out
  const seen = async () => { const out = []; for (const p of ['/', '/api/status', '/ca.crt']) out.push(await plain(p)); return out; };
  const lead = r => `${/^HTTP\/1\.1 (\d+)/.exec(r)?.[1] ?? JSON.stringify(r.slice(0, 120))}${/^location: https:/im.test(r) ? ' to https' : ''}`;
  const before = (await seen()).map(lead);
  await set(true);
  let during; try { during = (await seen()).map(lead); } finally { await set(false); }
  if (before.join() !== '200,401,200' || during.join() !== '302 to https,403,200') throw new Error(`HTTPS only: ${before} before, ${during} during`);
  console.log('ok   HTTPS only: plain HTTP leads to the secure address, and the certificate can still be downloaded');
}

/** Vaultwarden: the web vault, the first step of a sign-in as its page sends it, and the admin page's own login. */
export async function checkVaultwarden(ca, port) {
  const at = `https://127.0.0.1:${port}`, headers = {origin: at, referer: `${at}/`};
  const page = await secure(ca, port), config = JSON.parse((await secure(ca, port, '/api/config')).text);
  if (page.status !== 200 || !/vault|bitwarden/i.test(page.text)) throw new Error(`Vaultwarden's page: ${page.status}`);
  const step = await secure(ca, port, '/identity/accounts/prelogin', {method: 'POST', headers, body: JSON.stringify({email: 'someone@example.com'})});
  if (step.status !== 200 || !/kdf/i.test(step.text)) throw new Error(`Vaultwarden's sign-in: ${step.status} ${step.text.slice(0, 200)}`);
  const admin = await secure(ca, port, '/admin', {headers});
  if (admin.status >= 500 || !/token/i.test(admin.text)) throw new Error(`Vaultwarden's admin page: ${admin.status}`);
  console.log(`ok   Vaultwarden: its vault, sign-in and admin page answer over HTTPS (version ${config.version})`);
}
