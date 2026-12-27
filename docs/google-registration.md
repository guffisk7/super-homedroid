# Registering the app with Google

For the maintainer. From 2027, Android phones ask people to go through a restart and a one-day wait before they can
install, or update, an app whose developer isn't registered. Google's own pages are the ones to trust when they
differ from this one: [overview](https://developer.android.com/developer-verification),
[account](https://developer.android.com/developer-verification/guides/full-distribution),
[packages](https://developer.android.com/developer-verification/guides/android-developer-console).

## 1. The account

At [android.google.com/developerconsole/developers](https://android.google.com/developerconsole/developers), sign up for
**full distribution** as an **individual**. (The free, limited kind stops at a small number of phones.) It costs $25 once
and asks for a photo ID, a proof of address, an email address and a phone number. The name has to match the ID.

## 2. The app

Under **Packages**, choose **Register package name**:

| Field | Value |
| --- | --- |
| Package name | `io.github.guffisk7.superhomedroid` |
| SHA-256 certificate fingerprint | `1E:0B:42:5E:B5:94:1F:4E:6D:58:26:4A:FC:E5:3A:C7:40:3B:FF:3F:E4:40:A2:26:72:42:63:EF:08:3E:64:18` |

If the console offers no key to choose, use **Add key** and paste the fingerprint.

## 3. The proof, if it asks for a signed APK

1. Copy the snippet the console shows.
2. On GitHub: **Actions, Google registration, Run workflow**, paste the snippet, and run it. It takes about a minute.
3. Open the finished run, download **registration-apk**, unzip it, and upload the APK in it to the console.

That APK is empty apart from the snippet: it only shows that whoever holds the release key also holds the account.
Don't install or publish it. An email says when the package is registered.

## Afterwards

Say in the next release's notes that it is registered. A new signing key would need registering again, so never change
it without need.
