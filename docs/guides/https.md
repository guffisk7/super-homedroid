# HTTPS and two-step login

Without HTTPS, anyone on the same Wi-Fi can read what your browser sends to the phone, the dashboard password included.
Super Homedroid answers over HTTPS with no setup on the phone. Each device you use it from needs one step, once.

## Turn it on

1. Open the dashboard, then **Settings → Secure connection**, and download the certificate.
2. Install it on this device. The steps for Android, iPhone, Windows, Mac and Linux are under the button.
3. Open the secure address: the same one with `https://`, for example `https://192.168.1.23:8800`.
4. From the secure address you can switch on **HTTPS only**. The old address then leads to the secure one, and every
   other browser has to log in again.

To be sure you got the right certificate, compare its fingerprint with the one in the phone app, under
**Settings → HTTPS certificate**.

You can also skip the certificate: your browser then warns you, and you can go on. That still hides what you send from
anyone who only listens, but not from someone who poses as your phone.

## Apps

Every running app with a web page also answers over HTTPS on its own port plus 20000: Jellyfin on 8096 is
`https://<phone-ip>:28096`. Apps behind a Super Homedroid login (Syncthing, for example) use their own port for both. A
dashboard opened over HTTPS links to these addresses by itself.

Actual Budget and Vaultwarden work only over HTTPS, so their cards always open the secure address.

## Is the certificate safe to install?

The phone makes its own certificate authority, and its key never leaves the phone. The authority is limited to private
addresses (such as `192.168.x.x`, `10.x.x.x` and Tailscale's) and home names such as `.local` and `.lan`. Browsers refuse
it for any website, so it can't be used to impersonate your bank.

Uninstalling Super Homedroid deletes the authority. After installing it again, remove the old certificate from your
devices and install the new one.

## Two-step login

Under **Settings → Two-step login** you can have the dashboard ask for a code from an authenticator app after the
password.

- Set it up from the secure address (above), so nobody on your network sees the key behind the QR code.
- You get ten recovery codes. Each works once. Keep them somewhere other than your phone.
- "Don't ask for a code on this browser for 30 days" is on the login page.
- Turning it on signs out every other browser. Scripts can no longer use the password: make an API token under
  **Settings → API tokens** instead.
- Viewers are not asked for a code; they can't change anything.
- Lost everything? Turn it off in the phone app, under **Settings → Two-step login**.

It covers the dashboard and the logins Super Homedroid puts in front of apps. It does not cover SSH, or apps that have a
login of their own.
