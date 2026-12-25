// How to tell whether a store app lets someone in, for tools/store-smoke.mjs and tools/device-smoke.mjs.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const curl = (...args) => { try { return execFileSync('curl', ['-sS', '-m', '20', ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}); } catch { return ''; } };
const status = (...args) => Number(curl('-o', os.devNull, '-w', '%{http_code}', ...args));
/** For each app with a generated login: whether [user] and [password] get in. */
export const LOGINS = {
  ntfy: (m, user, password) => status('-u', `${user}:${password}`, `http://127.0.0.1:${m.port}/smoke/auth`) === 200,
  gitea: (m, user, password) => status('-u', `${user}:${password}`, `http://127.0.0.1:${m.port}/api/v1/user`) === 200,
  linkding: (m, user, password) => {
    const jar = fs.mkdtempSync(path.join(os.tmpdir(), 'jar-')) + path.sep + 'c', url = `http://127.0.0.1:${m.port}/login/`;
    const token = /name="csrfmiddlewaretoken" value="([^"]+)"/.exec(curl('-c', jar, url))?.[1] || '';
    return status('-b', jar, '-c', jar, '-e', url, '--data-urlencode', `csrfmiddlewaretoken=${token}`, '--data-urlencode', `username=${user}`, '--data-urlencode', `password=${password}`, url) === 302;
  },
  actual: (m, user, password) => status('-H', 'Content-Type: application/json', '-d', JSON.stringify({loginMethod: 'password', password}), `http://127.0.0.1:${m.port}/account/login`) === 200,
  mealie: (m, user, password) => status('--data-urlencode', `username=${user}`, '--data-urlencode', `password=${password}`, `http://127.0.0.1:${m.port}/api/auth/token`) === 200,
  paperless: (m, user, password) => status('--data-urlencode', `username=${user}`, '--data-urlencode', `password=${password}`, `http://127.0.0.1:${m.port}/api/token/`) === 200,
  radicale: (m, user, password) => status('-u', `${user}:${password}`, '-X', 'PROPFIND', '-H', 'Depth: 0', `http://127.0.0.1:${m.port}/${user}/`) === 207,
  ezbookkeeping: (m, user, password) => status('-H', 'Content-Type: application/json', '-d', JSON.stringify({loginName: user, password}), `http://127.0.0.1:${m.port}/api/authorize.json`) === 200,
  // Only a password; getting in means being sent on to the list instead of back to the login page.
  changedetection: (m, user, password) => {
    const jar = fs.mkdtempSync(path.join(os.tmpdir(), 'jar-')) + path.sep + 'c', url = `http://127.0.0.1:${m.port}/login`;
    const token = /name="csrf_token" value="([^"]+)"/.exec(curl('-c', jar, url))?.[1] || '';
    curl('-b', jar, '-c', jar, '-e', url, '--data-urlencode', `csrf_token=${token}`, '--data-urlencode', `password=${password}`, '-o', os.devNull, url);
    return status('-b', jar, `http://127.0.0.1:${m.port}/`) === 200;
  },
  freshrss: (m, user, password) => curl(`http://127.0.0.1:${m.port}/api/greader.php/accounts/ClientLogin?Email=${user}&Passwd=${password}`).includes('Auth='),
};

// A photo of a bill that says "Electricity bill / Lighthouse 4711".
const BILL = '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';
const pause = ms => new Promise(r => setTimeout(r, ms));
/** What an app is for, where answering and letting people in doesn't show it. Each returns what it did, or throws. */
export const WORKS = {
  async paperless(m, user, password) {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bill-')), 'bill.png'), base = `http://127.0.0.1:${m.port}/api/documents/`, t = Date.now();
    fs.writeFileSync(file, Buffer.from(BILL, 'base64'));
    if (status('-u', `${user}:${password}`, '-F', `document=@${file}`, base + 'post_document/') !== 200) throw new Error('refused a document');
    while (Date.now() - t < 600_000) {
      try { if (JSON.parse(curl('-u', `${user}:${password}`, base + '?query=lighthouse')).count === 1) return `reads the text of a photo and finds it, after ${Math.round((Date.now() - t) / 1000)} s`; } catch {}
      await pause(3000);
    }
    throw new Error('did not find a word from an uploaded photo within 10 minutes');
  },
};
