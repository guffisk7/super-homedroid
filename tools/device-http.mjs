// fetch for the phone tests, on Node's plain HTTP client. Node's own fetch (seen in 24.22) ends the whole program when a
// server closes the connection right after a large answer, which the phone may do.
import http from 'node:http';
import https from 'node:https';

export function fetch(url, {method = 'GET', headers = {}, body, redirect = 'follow', signal} = {}, hops = 0) {
  return new Promise((resolve, reject) => {
    const to = new URL(url), data = body === undefined ? null : Buffer.from(body);
    const fail = e => reject(Object.assign(new TypeError(`fetch failed (${e.code || e.message})`), {cause: e}));
    const req = (to.protocol === 'https:' ? https : http).request(to, {method, headers: {...headers, ...(data ? {'Content-Length': data.length} : {})}, agent: false, signal, timeout: 600_000}, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c)).on('error', fail).on('end', () => {
        const status = res.statusCode, at = res.headers.location, all = Buffer.concat(chunks);
        if (redirect === 'follow' && at && [301, 302, 303, 307, 308].includes(status)) {
          return hops < 10 ? resolve(fetch(new URL(at, to), {headers, signal}, hops + 1)) : fail(new Error('too many redirects'));
        }
        resolve({ok: status >= 200 && status < 300, status, url: String(to), headers: {get: n => { const v = res.headers[n.toLowerCase()]; return v === undefined ? null : [v].flat().join(', '); }},
          text: async () => all.toString('utf8'), json: async () => JSON.parse(all.toString('utf8')), arrayBuffer: async () => all.buffer.slice(all.byteOffset, all.byteOffset + all.length)});
      });
    });
    req.on('timeout', () => req.destroy(new Error('timed out'))).on('error', fail).end(data);
  });
}
