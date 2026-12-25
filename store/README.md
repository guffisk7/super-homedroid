# App store

The apps here are shown on the Modules page next to the built-in ones. Each is one file in `modules/`:
container images pinned by digest, and how to run them. They are data, not code: a store app has no install
script, runs nothing in Alpine, and can mount only its own data folder and a library folder of its own.
The rules are in `tools/store.mjs` (`problems`) and applied again on the phone (`StoreCore.kt`).

It is not a sandbox. Like every module, a store app runs with Super Homedroid's own access, so review an
image and its project before adding it.

## How the list reaches phones

1. `node tools/store.mjs build` turns `modules/` into `app/src/main/assets/store.json`, which ships in the
   APK. This list needs no network and no signature of its own.
2. On `main`, `.github/workflows/store.yml` runs every app (see below), signs the same file with the store
   key and puts it on the `store` branch as `index.json`.
3. A phone whose owner turned on "Look for new apps online" downloads that file once a day. It is used only
   if a key in `app/src/main/assets/store-keys.pem` signed it and its serial is higher than the list in use.

An installed app keeps the definition it was installed with until the user updates it, and stays usable if
it leaves the list. A change to what is installed (image, command, folders, port) shows as an update; a new
description shows at once.

Without `store-keys.pem` the phone uses only the list in the APK and does not offer to look online. Make the
key with `sh tools/make-store-key.sh`. Several public keys can be in the file, so a new key can take over.

## Adding or updating an app

1. Copy a file in `modules/`. Name the registry, the version tag and the digest of the multi-platform image:
   `sh tools/store-look.sh docker.io/owner/app:1.2`, or the Store workflow's "look" field.
2. Listen on a port above 1023 that no other app uses, on all addresses.
3. Do not leave the app open on first start. If it can take an admin password from a variable, use
   `{{secret}}` (24 random characters, made per phone) and add a `connection` with
   `"passwordFile": "@data/.secret"`. Otherwise set `"setupNotice": true` and say in the description that the
   first visitor becomes the administrator.
4. Turn off telemetry and update checks where the app has them.
5. Translate the description and note (pt-BR, ar, ru, de). `icon` is a name from the dashboard's own icons;
   do not add project logos.
6. `node tools/store.mjs build`, then on Linux with docker, `tools/build-host-proot.sh <dir>` once and
   `PROOT=<dir>/proot node tools/store-smoke.mjs <id>`.
   The smoke test starts the app twice with the same data, as a normal user under proot, and checks that the
   generated login works and a wrong one does not. It cannot show how an app behaves on Android: try it on a
   phone too.

## What Android lacks

Found by running apps on the emulator (`.github/workflows/emulator.yml`), not by the smoke test:

- Robust mutexes. uWSGI stops with "unable to make the mutex 'robust'"; `UWSGI_LOCK_ENGINE=ipcsem` with
  `"sysvipc": true` on the service avoids them.
- `sudo` and `service`. An image that starts helpers with them can hang: look for a setting that skips it.
- An init system. Images built on s6-overlay start with `/init`, which insists on being process 1. Give each of
  its programs a service of its own with `run` instead (see `paperless.json`).

Every app is also served over HTTPS, on its port plus 20000. An app whose page works only that way gets `"https": true`:
it should listen on 127.0.0.1, and the dashboard opens its secure address (see `actual.json`).
