# Security

**Found a way in?** Please do not open a public issue. Use
[Report a vulnerability](https://github.com/guffisk7/super-homedroid/security/advisories/new); only the maintainer
sees it. Say which version you use, what an attacker needs, and how to repeat it.

Only the newest release gets fixes. Problems that also exist in [Homedroid](https://github.com/sudiptacmd/homedroid)
are worth reporting there as well.

## What to expect of it

- The dashboard has a password, limits wrong tries, and can ask for a second step. It starts out on plain HTTP:
  [switch to HTTPS](docs/guides/https.md).
- Installed apps are not isolated from each other. They run as one Android app, so install only what you trust.
- Do not forward the phone's ports on your router. Use Tailscale or a Cloudflare Tunnel.
