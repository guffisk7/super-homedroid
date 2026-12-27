// Prints what a release is made of (a CycloneDX 1.5 SBOM), so that anyone can check it for known security holes:
//
//   node tools/sbom.mjs > sbom.json                       after native/build-all.sh; needs Go
//   osv-scanner scan --sbom sbom.json                     or grype sbom:sbom.json
//
// The Go programs say themselves which libraries they were built from (`go version -m`). The rest comes from the files
// that pin it, so there is no second list to forget.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const found = (text, pattern, what) => { const m = pattern.exec(text); if (!m) throw new Error(`no version of ${what}`); return m[1]; };

/** The libraries in the output of `go version -m`; a "=>" line replaces the one before it. */
export function goModules(text) {
  const list = [];
  const toolchain = /: go([\d.]+)/.exec(text)?.[1];
  if (toolchain) list.push({name: 'stdlib', version: toolchain, purl: `pkg:golang/stdlib@${toolchain}`});
  for (const line of text.split('\n')) {
    const [, kind, name, version] = line.split('\t');
    if (kind === '=>') list.pop();
    if ((kind === 'dep' || kind === '=>') && /^v\d/.test(version || '')) list.push({name, version, purl: `pkg:golang/${name}@${version}`});
  }
  return list;
}

/** The crates in a Cargo.lock that come from crates.io. */
export function crates(lock) {
  return lock.split('[[package]]').slice(1).filter(p => /^source = "registry/m.test(p)).map(p => {
    const name = found(p, /^name = "(.+)"/m, 'a crate'), version = found(p, /^version = "(.+)"/m, name);
    return {name, version, purl: `pkg:cargo/${name}@${version}`};
  });
}

/** What is built from source or shipped as it is, with the version from the file that pins it. */
export function pinned() {
  const go = read('native/versions.env'), proot = read('native/build-proot.sh'), xterm = read('THIRD_PARTY.md');
  const github = (name, repo, version) => ({name, version, purl: `pkg:github/${repo}@${version}`});
  return [
    github('caddy', 'caddyserver/caddy', found(go, /^CADDY_VERSION=(.+)$/m, 'Caddy')),
    github('cloudflared', 'cloudflare/cloudflared', found(go, /^CLOUDFLARED_VERSION=(.+)$/m, 'cloudflared')),
    github('tailscale', 'tailscale/tailscale', found(go, /^TAILSCALE_VERSION=(.+)$/m, 'Tailscale')),
    github('llama.cpp', 'ggml-org/llama.cpp', found(read('native/build-llama.sh'), /^LLAMA_TAG=(.+)$/m, 'llama.cpp')),
    github('proot', 'termux/proot', `v${found(proot, /PROOT_VERSION:-([\d.]+)/, 'proot')}`),
    github('ffmpeg', 'FFmpeg/FFmpeg', `n${found(read('native/build-ffmpeg.sh'), /FFMPEG_VERSION:-([\d.]+)/, 'FFmpeg')}`),
    (v => ({name: 'talloc', version: v, purl: `pkg:generic/talloc@${v}`}))(found(proot, /TALLOC_VERSION:-([\d.]+)/, 'talloc')),
    (v => ({name: 'xterm.js', version: v, purl: `pkg:npm/%40xterm/xterm@${v}`}))(found(xterm, /^\| xterm\.js[^|]*\| ([\d.]+)/m, 'xterm.js')),
  ];
}

export function sbom(components, version) {
  const unique = [...new Map(components.map(c => [c.purl, c])).values()].sort((a, b) => a.purl < b.purl ? -1 : 1);
  return {
    bomFormat: 'CycloneDX', specVersion: '1.5', version: 1,
    metadata: {component: {type: 'application', 'bom-ref': 'super-homedroid', name: 'Super Homedroid', version, licenses: [{license: {id: 'GPL-3.0-only'}}]}},
    components: unique.map(c => ({type: 'library', 'bom-ref': c.purl, ...c})),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const libs = path.join(root, 'app/src/main/jniLibs');
  const programs = fs.readdirSync(libs).flatMap(abi => ['sshd', 'caddy', 'cloudflared', 'tailscaled'].map(n => path.join(libs, abi, `lib${n}.so`)));
  const modules = programs.flatMap(p => {
    const list = goModules(execFileSync('go', ['version', '-m', p], {encoding: 'utf8'}));
    if (list.length < 3) throw new Error(`${p} doesn't say what it was built from`);
    return list;
  });
  const version = found(read('app/build.gradle.kts'), /versionName = "(.+)"/, 'the app');
  console.log(JSON.stringify(sbom([...pinned(), ...modules, ...crates(read('desktop/Cargo.lock'))], version), null, 1));
}
