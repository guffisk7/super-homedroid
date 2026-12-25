'use strict';
// HTTPS and two-step login in the dashboard: which address an app opens on, what the settings say, and logging in with a code.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {createMockServer} = require('./dashboard-mock/server.cjs');

const html = fs.readFileSync('app/src/main/assets/dashboard.html', 'utf8');
const between = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, `${from} … ${to}`); return html.slice(a, b); };

function links(address, {node = null, ports = {8096: 28096, 5006: 25006, 8384: 8384}} = {}) {
  const u = new URL(address);
  const ctx = vm.createContext({node, location: {protocol: u.protocol, host: u.host, hostname: u.hostname},
    hostFor: () => node ? '192.168.1.77' : u.hostname === 'localhost' ? '127.0.0.1' : u.hostname.replace(/[[\]]/g, '')});
  vm.runInContext(between('const securePorts = {};', 'function ago(sec)') + '\nthis.api = {appUrl, secureSelf, notePorts};', ctx);
  ctx.api.notePorts(node, ports);
  return ctx.api;
}
test('apps open securely from a secure dashboard, and an app that needs HTTPS always does', () => {
  const plain = links('http://192.168.1.23:8800'), safe = links('https://192.168.1.23:8800');
  assert.equal(plain.appUrl(8096), 'http://192.168.1.23:8096');
  assert.equal(plain.appUrl(5006, true), 'https://192.168.1.23:25006');
  assert.equal(safe.appUrl(8096), 'https://192.168.1.23:28096');
  assert.equal(safe.appUrl(8384), 'https://192.168.1.23:8384', 'behind a login gate the port is the same');
  assert.equal(safe.appUrl(9999), 'http://192.168.1.23:9999', 'no secure port: a link that works');
  assert.equal(links('https://[fd00::1]:8800').appUrl(8096), 'https://[fd00::1]:28096');
  assert.equal(links('https://home.example.com').appUrl(8096), 'https://home.example.com:8096', 'a tunnel or proxy has its own certificate');
  assert.equal(links('http://localhost:8800').appUrl(5006, true), 'http://127.0.0.1:5006', 'the panel on the phone itself');
  assert.equal(links('https://192.168.1.23:8800', {node: 'other'}).appUrl(8096), 'http://192.168.1.77:8096', 'another phone has a certificate of its own');
});
test('only a page that came unencrypted over the network is offered the secure address', () => {
  assert.equal(links('http://192.168.1.23:8800').secureSelf(), 'https://192.168.1.23:8800/');
  assert.equal(links('http://phone.lan:8800').secureSelf('192.168.1.23', 8800), 'https://192.168.1.23:8800/', 'the certificate lacks that name');
  assert.equal(links('http://phone.lan:8800').secureSelf(), null, 'on the login page, where the address is not known');
  for (const a of ['https://192.168.1.23:8800', 'http://localhost:8800', 'http://127.0.0.1:8800', 'https://home.example.com']) assert.equal(links(a).secureSelf(), null, a);
});

const ui = vm.createContext({esc: s => String(s ?? '').replace(/</g, '&lt;'), icon: n => `<i-${n}/>`, ACT: {}, navigator: {userAgent: '', maxTouchPoints: 0}});
vm.runInContext(between('const CERT_STEPS', 'function paintSecurity(') + '\nthis.api = {certDevice, httpsHtml, twoStepHtml, CERT_STEPS};', ui);
test('the certificate steps open on the one for this device', () => {
  const at = (ua, touch = 0) => ui.api.CERT_STEPS[ui.api.certDevice(ua, touch)][0];
  assert.equal(at('Mozilla/5.0 (Linux; Android 15; Pixel 8)'), 'Android');
  assert.equal(at('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5), 'iPhone and iPad');
  assert.equal(at('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'iPhone and iPad', 'an iPad says it is a Mac');
  assert.equal(at('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'Mac');
  assert.equal(at('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Windows');
  assert.match(at('Mozilla/5.0 (X11; Linux x86_64)'), /^Linux/);
});
test('HTTPS only can be switched on the secure address alone', () => {
  const h = {secure: false, only: false, name: 'x', fingerprint: 'AB:CD'}, plain = ui.api.httpsHtml(h, 'https://phone/');
  assert.match(plain, /not encrypted/); assert.match(plain, /href="\/ca\.crt"/); assert.match(plain, /href="https:\/\/phone\/#settings"/); assert.doesNotMatch(plain, /httpsOnly/);
  const safe = ui.api.httpsHtml({...h, secure: true, only: true}, null);
  assert.match(safe, /data-act="httpsOnly"[^>]* checked/); assert.match(safe, /AB:CD/);
  assert.match(ui.api.httpsHtml(null, null), /not available/);
  const panel = ui.api.httpsHtml(h, null);
  assert.match(panel, /Nothing to change here/); assert.doesNotMatch(panel, /not encrypted|httpsOnly/, 'on the phone itself or behind a tunnel');
  assert.match(ui.api.twoStepHtml({on: false}), /twoStepOn/);
  assert.match(ui.api.twoStepHtml({on: true, recoveryLeft: 0, trusted: 0}), /No recovery codes left/);
  assert.doesNotMatch(ui.api.twoStepHtml({on: true, recoveryLeft: 3, trusted: 0}), /twoStepForget/);
});

test('the mock asks for a code like the phone does', async t => {
  const server = createMockServer({log: () => {}, delayMs: 15, jobStepMs: 1, stopMs: 80});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const call = async (route, body, cookie) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/${route}`, {method: body ? 'POST' : 'GET', headers: {'X-Homedroid-Request': '1', 'Content-Type': 'application/json', ...(cookie ? {Cookie: cookie} : {})}, body: body && JSON.stringify(body)});
    return {status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0]};
  };
  const {cookie} = await call('login', {password: 'demo'}), viewer = (await call('login', {password: 'viewer-demo-1'})).cookie;
  assert.equal((await call('security')).status, 401); assert.equal((await call('security', undefined, viewer)).status, 403);
  assert.equal((await call('security/https', {only: true}, cookie)).status, 409);
  assert.equal((await call('security/two-step/begin', {password: 'no'}, cookie)).status, 403);
  await call('security/two-step/begin', {password: 'demo'}, cookie);
  assert.equal((await call('security/two-step/confirm', {code: '1'}, cookie)).status, 400);
  const {recovery} = (await call('security/two-step/confirm', {code: '123456'}, cookie)).data;
  assert.equal(recovery.length, 10);
  const half = await call('login', {password: 'demo'});
  assert.deepEqual([half.status, half.data.needCode, half.cookie], [401, true, undefined]);
  assert.equal((await call('login', {password: 'wrong', code: '123456'})).data.needCode, undefined, 'a wrong password says nothing about codes');
  assert.equal((await call('login', {password: 'demo', code: recovery[0]})).status, 200);
  assert.equal((await call('login', {password: 'demo', code: recovery[0]})).status, 401, 'a recovery code works once');
  assert.equal((await call('login', {password: 'viewer-demo-1'})).status, 200, 'viewers need no code');
  assert.equal((await call('security/two-step/off', {password: 'demo', code: '123456'}, cookie)).data.twoStep.on, false);
  assert.equal((await call('login', {password: 'demo'})).status, 200);
});
test('the codes the phone check makes are the standard ones', async () => {
  const {totp} = await import('../tools/device-security.mjs');
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 0, 59_000), '287082');
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 0, 1111111109_000), '081804');
});
