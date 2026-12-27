# Security

**Found a way in?** Please do not open a public issue. Use
[Report a vulnerability](https://github.com/guffisk7/super-homedroid/security/advisories/new); only the maintainer
sees it. Say which version you use, what an attacker needs, and how to repeat it. The release notes name you if you want.

Only the newest release gets fixes. Problems that also exist in [Homedroid](https://github.com/sudiptacmd/homedroid)
are worth reporting there as well.

## What protects the phone

- **Getting in.** The API answers nothing without a login. After five wrong passwords an address waits 15 minutes.
  Two-step login is optional, and SSH takes keys only.
- **Seeing who got in.** Settings, Login history lists logins, wrong passwords and changes to them, with address and
  browser. One button logs out every other browser.
- **In the browser.** The dashboard runs only the scripts it came with, can't be put inside another website, and
  refuses requests that come from one.
- **On the phone.** Passwords and tokens are encrypted with a key in Android's keystore. Android's backup leaves the
  app out. A password you reveal in the app stays out of screenshots and the app switcher.
- **On the way.** HTTPS for the dashboard and every app, with a certificate the phone makes itself. It can only vouch
  for addresses on home networks.
- **Nothing is sent to us.** No accounts, no statistics, no crash reports. [permissions.md](docs/permissions.md) says
  what each Android permission is for.

## What it can't do

- It starts out on plain HTTP: [switch to HTTPS](docs/guides/https.md) and turn on two-step login. Home reminds you.
- Installed apps are not isolated from each other. They run as one Android app, so install only what you trust.
- Do not forward the phone's ports on your router. Use Tailscale or a Cloudflare Tunnel.
- An old phone that gets no more Android updates has holes that no app can close. Keep it off the open internet.

## Checking a download

Every release is built by GitHub Actions from the tagged source, and signed on a machine that runs no other code.

- `SHA256SUMS` lists the checksum of each file. The app checks it, and the signature, before it updates itself.
- The certificate that signs the APKs has this SHA-256 fingerprint, shown by `apksigner verify --print-certs`:
  `1E:0B:42:5E:B5:94:1F:4E:6D:58:26:4A:FC:E5:3A:C7:40:3B:FF:3F:E4:40:A2:26:72:42:63:EF:08:3E:64:18`
- `gh attestation verify <file> --repo guffisk7/super-homedroid` proves which source and workflow a file came from
  (from 0.1.4 on, for releases made since this repository is public).
- `super-homedroid-<version>.cdx.json` lists what is inside, for scanners like osv-scanner and grype (from 0.1.4 on).

The libraries inside are checked against the known security holes every week and before each release.
