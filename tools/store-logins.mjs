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
