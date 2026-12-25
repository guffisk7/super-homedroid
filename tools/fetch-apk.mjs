// Gets the APK for a phone from the newest build of main (.github/workflows/build.yml), for tools/device-smoke.mjs.
// Downloads are kept, so trying the same build again costs nothing. Needs GH_TOKEN with read access to Actions.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The path of the APK for [abi]. BUILD_RUN picks another build than the newest good one. */
export async function fetchApk(abi) {
  const repo = process.env.GITHUB_REPOSITORY || 'guffisk7/super-homedroid', headers = {Authorization: `Bearer ${process.env.GH_TOKEN}`, 'X-GitHub-Api-Version': '2022-11-28'};
  const get = async route => {
    const r = await fetch(`https://api.github.com/repos/${repo}/actions/${route}`, {headers});
    if (!r.ok) throw new Error(`GitHub: ${route}: HTTP ${r.status}`);
    return r;
  };
  let run = process.env.BUILD_RUN;
  if (!run) run = (await (await get('workflows/build.yml/runs?branch=main&status=success&per_page=1')).json()).workflow_runs[0]?.id;
  if (!run) throw new Error('main has no good build yet');
  const all = (await (await get(`runs/${run}/artifacts`)).json()).artifacts.filter(a => !a.expired);
  const artifact = all.find(a => a.name === `apk-${abi}`) || all.find(a => a.name === 'super-homedroid-apks');
  if (!artifact) throw new Error(`build ${run} has no APK for ${abi} any more: run Build again`);
  const root = path.join(process.env.RUNNER_TOOL_CACHE || os.tmpdir(), 'super-homedroid-apk'), dir = path.join(root, String(artifact.id));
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
