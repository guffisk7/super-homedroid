# Installing: the warnings Android may show

Super Homedroid comes from GitHub, not from Google Play. Android is careful with such apps, so you may see one or more
of these.

## "Your phone is not allowed to install unknown apps from this source"

Tap **Settings** in that message and allow it for the browser or file manager you opened the file with. You can turn
it off again afterwards.

## Play Protect: "Unsafe app blocked" or "App scan recommended"

Tap **More details**, then **Install anyway**. On some phones the choice is to scan first; that is fine too.

Play Protect looks at what an app could do. This one can use the camera, start with the phone, read files you choose,
and download the apps you install, which together look suspicious to a machine. [What each permission is
for](../permissions.md) lists every one, and the camera, microphone and files stay off until you turn on something that
needs them.

## "Android can't verify the developer" or a one-day wait

From 2027, Google asks developers who share apps outside Google Play to register, one country and one source at a
time. If your phone says the developer isn't verified, Android offers an "advanced flow": you allow such apps once,
restart, and wait a day. The [release page](https://github.com/guffisk7/super-homedroid/releases/latest) says whether
the version you are installing is registered.

## Is this really the right file?

Download it only from the [release page](https://github.com/guffisk7/super-homedroid/releases/latest). Each release
lists the checksums of its files in `SHA256SUMS`, and the fingerprint of the key it is signed with:

```
1E:0B:42:5E:B5:94:1F:4E:6D:58:26:4A:FC:E5:3A:C7:40:3B:FF:3F:E4:40:A2:26:72:42:63:EF:08:3E:64:18
```

To compare a download on a computer: `sha256sum super-homedroid-*.apk` on Linux and Mac, or
`certutil -hashfile <file> SHA256` on Windows. Once it is installed, Android itself refuses an update signed with any
other key.
