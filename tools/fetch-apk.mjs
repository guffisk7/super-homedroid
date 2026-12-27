// Gets the APK for a phone from the newest build of main (.github/workflows/build.yml), for tools/device-smoke.mjs.
// Downloads are kept, so trying the same build again costs nothing. Needs GH_TOKEN with read access to Actions, but not for a release.
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The path of the APK for [abi]. BUILD_RUN picks another build than the newest good one, or a release: v0.1.0. */
export async function fetchApk(abi) {
  const repo = process.env.GITHUB_REPOSITORY || 'guffisk7/super-homedroid', headers = {'X-GitHub-Api-Version': '2022-11-28', ...(process.env.GH_TOKEN ? {Authorization: `Bearer ${process.env.GH_TOKEN}`} : {})};
  const get = async route => {
    const r = await fetch(`https://api.github.com/repos/${repo}/actions/${route}`, {headers});
    if (!r.ok) throw new Error(`GitHub: ${route}: HTTP ${r.status}`);
    return r;
  };
  let run = process.env.BUILD_RUN;
  if (/^v\d/.test(run || '')) return fromRelease(repo, run, abi, headers);
  if (!run) run = (await (await get('workflows/build.yml/runs?branch=main&status=success&per_page=1')).json()).workflow_runs[0]?.id;
  if (!run) throw new Error('main has no good build yet');
  const all = (await (await get(`runs/${run}/artifacts`)).json()).artifacts.filter(a => !a.expired);
  const artifact = all.find(a => a.name === `apk-${abi}`) || all.find(a => a.name === 'super-homedroid-apks');
  if (!artifact) throw new Error(`build ${run} has no APK for ${abi} any more: run Build again`);
  const root = path.join(process.env.RUNNER_TOOL_CACHE || path.join(os.homedir(), '.cache'), 'super-homedroid-apk'), dir = path.join(root, String(artifact.id));
  if (!fs.existsSync(dir)) {
    fs.rmSync(root, {recursive: true, force: true}); // one build is enough to keep
    const tmp = dir + '.part', zip = path.join(tmp, 'a.zip');
    fs.mkdirSync(tmp, {recursive: true});
    fs.writeFileSync(zip, Buffer.from(await (await get(`artifacts/${artifact.id}/zip`)).arrayBuffer()));
    // Windows' own tar opens zip files; the one that comes with Git does not.
    if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', zip, '-C', tmp]);
    else execFileSync('unzip', ['-q', zip, '-d', tmp]);
    fs.rmSync(zip);
    fs.renameSync(tmp, dir);
  }
  const apk = fs.readdirSync(dir).find(f => f.endsWith('.apk') && f.includes(abi));
  if (!apk) throw new Error(`build ${run} has no APK for ${abi}`);
  console.log(`info ${apk} from build ${run}`);
  return path.join(dir, apk);
}

/** The published file, checked against the release's own SHA256SUMS. */
async function fromRelease(repo, tag, abi, headers) {
  const get = async (url, accept) => {
    const r = await fetch(url, {headers: {...headers, Accept: accept}});
    if (!r.ok) throw new Error(`GitHub: release ${tag}: HTTP ${r.status}`);
    return r;
  };
  const release = await (await get(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, 'application/vnd.github+json')).json();
  const read = async name => {
    const asset = release.assets.find(a => name.test(a.name));
    if (!asset) throw new Error(`release ${tag} has no file like ${name}`);
    return {name: asset.name, bytes: Buffer.from(await (await get(asset.url, 'application/octet-stream')).arrayBuffer())};
  };
  const apk = await read(new RegExp(`${abi}.*\\.apk$`)), sums = (await read(/^SHA256SUMS$/)).bytes.toString();
  const sum = crypto.createHash('sha256').update(apk.bytes).digest('hex');
  if (!sums.split('\n').some(l => l.startsWith(sum) && l.trim().endsWith(apk.name))) throw new Error(`${apk.name} is not the file in SHA256SUMS`);
  const file = path.join(fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'apk-')), apk.name); // a folder nobody else can have prepared
  fs.writeFileSync(file, apk.bytes);
  console.log(`info ${apk.name} from release ${tag}, SHA-256 ${sum}`);
  return file;
}
