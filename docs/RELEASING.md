# Building and releasing

GitHub Actions builds the APKs on every push to `main` (Build, then the `apk-arm64-v8a` or `apk-armeabi-v7a`
artifact, kept for five days). They are signed with a throwaway key, so they are for testing only.

One more check is started by hand: Emulator installs the app in a virtual phone and uses it. The same script runs on
a real phone plugged into your own computer: `node tools/device-smoke.mjs`. Never connect that computer to GitHub as a
runner: in a public repository, a stranger's pull request could then run programs on it.

## Release

1. Once: make the keys with `sh tools/make-keys.sh` (on Windows, double-click `tools/make-keys.cmd`) and add the one
   secret it copies. Then put the store's public key, which the Store workflow prints, in
   `app/src/main/assets/store-keys.pem`.
2. Set the version in `app/build.gradle.kts`, and write `docs/releases/v<version>.md`.
3. Run the Release workflow with "rehearse" on, which does everything but publish.
4. Push the tag `v<version>`, or publish an empty release with that new tag on GitHub: the workflow adds the files
   and the notes. GitHub Actions builds, signs and publishes the release.

Android asks for the app to be registered with Google once: see [google-registration.md](google-registration.md).

[UPSTREAM.md](UPSTREAM.md) explains how new Homedroid releases are merged.
