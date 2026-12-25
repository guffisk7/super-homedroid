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
  freshrss: (m, user, password) => curl(`http://127.0.0.1:${m.port}/api/greader.php/accounts/ClientLogin?Email=${user}&Passwd=${password}`).includes('Auth='),
};
