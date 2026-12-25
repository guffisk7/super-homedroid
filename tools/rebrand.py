#!/usr/bin/env python3
"""Turns a Homedroid source tree into a Super Homedroid one.

Super Homedroid is an independent fork (see NOTICE.md). This script holds every mechanical
difference: names, the application ID, the repository links and the upstream-only files. The
same script runs on each new upstream release, so a merge only conflicts where both projects
really changed the same thing. docs/UPSTREAM.md has the steps.

Needs git and cargo. Run it on a clean upstream checkout only, never on main:

    python3 tools/rebrand.py <checkout>

What it leaves alone on purpose: the Kotlin namespace (dev.homedroid), HTTP headers, cookies, and
names inside module data (.homedroid-password and so on). Nobody sees them, and changing them
would make every upstream merge harder.
"""
import re
import shutil
import subprocess
import sys
from pathlib import Path

REPO = "guffisk7/super-homedroid"
UPSTREAM = "sudiptacmd/homedroid"
APP_ID = "io.github.guffisk7.superhomedroid"

# Upstream's website, marketing, screenshots, release notes and READMEs describe Homedroid, not this app.
DROP = [
    "site", "tools/marketing", "tools/release-docs.mjs", "tests/release-docs.test.cjs",
    ".github/workflows/pages.yml", ".github/workflows/release-docs.yml",
    "docs/logo", "docs/promo", "docs/screenshots", "docs/design", "docs/walkthrough-preview.gif",
    "docs/releases", "README.md", "README.ar.md", "README.de.md", "README.zh-TW.md",
]

# Files whose text is rebranded. Everything else (LICENSE, THIRD_PARTY.md, CHANGELOG.md, the
# security reviews, native/) keeps upstream's words.
TEXT = [
    "app/src/", "desktop/", "tests/", "tools/", ".github/", "docs/guides/",
    "docs/permissions.md", "docs/permissions.de.md", "docs/i18n.md", "docs/desktop-protocol.md",
    "docs/architecture.svg", "AGENTS.md", "CONTRIBUTING.md",
]
KEEP = ["app/src/main/assets/module-icons/", "app/src/main/assets/vendor/", "tools/rebrand.py"]

W = "A-Za-z0-9_"
COMMENT = re.compile(r"^\s*(//|\*|/\*)")


def names(text: str) -> str:
    """The product name in prose, and the forms that are part of a path or an identifier."""
    # Folders and User-Agents: one word, because a space in a path breaks too many shell scripts.
    # A slash that opens or closes a JavaScript regular expression, as in match(x, /by Homedroid/), is no path.
    text = re.sub(rf"(?<=[/%\\])(?<![(,] /)Homedroid(?![{W}]| backups)(?<!\\nHomedroid)", "SuperHomedroid", text)
    text = re.sub(rf"(?<![{W}-])Homedroid(?=\\?/)(?!/[gimsuy]*(?:[),;]|\.test\(|\.exec\())", "SuperHomedroid", text)
    text = re.sub(r"(?<=[“„«])Homedroid(?=[”“»])", "SuperHomedroid", text)
    text = re.sub(r'(?<="User-Agent", ")Homedroid(?=")|(?<=USER_AGENT = ")Homedroid(?=")', "SuperHomedroid", text)
    text = text.replace("DIRECT-hd-Homedroid", "DIRECT-hd-SuperHomedroid")
    text = text.replace("HomedroidVirtualCamera", "SuperHomedroidVirtualCamera")
    # German joins compounds with hyphens throughout.
    text = re.sub(rf"(?<![{W}-])Homedroid(?=-[A-ZÄÖÜ])", "Super-Homedroid", text)
    # Prose. "\nHomedroid" and "\x1b[36mHomedroid" have a letter in front that is part of an escape.
    return re.sub(rf"(?:(?<![{W}-])|(?<=\\n)|(?<=\[36m))(?<!Super )Homedroid(?![{W}])", "Super Homedroid", text)


def identifiers(text: str) -> str:
    text = text.replace(UPSTREAM, REPO).replace("https://sudiptacmd.github.io/homedroid/", f"https://github.com/{REPO}")
    text = text.replace("_homedroid._tcp", "_superhomedroid._tcp")
    text = re.sub(r"(?<![\w-])homedroid(?=-(desktop|apks|diagnostics|vcam|\$version))", "super-homedroid", text)
    text = text.replace("homedroid_vcam", "super_homedroid_vcam").replace("70-homedroid-input", "70-super-homedroid-input")
    text = text.replace("http://homedroid:", "http://super-homedroid:")
    # The virtual camera is registered by class ID, so sharing upstream's would replace its camera.
    text = text.replace("6F3A82F0-5436-4C16-A591-888B064632A1", "B7D1E0C4-92A6-4F3B-8E57-3C1A6D90F2E8")
    text = text.replace("6F3A82F0_5436_4C16_A591_888B064632A1", "B7D1E0C4_92A6_4F3B_8E57_3C1A6D90F2E8")
    return text


def package(text: str) -> str:
    """The application ID where it means the installed app; class names keep the dev.homedroid namespace."""
    return re.sub(r"(?<![\w.])dev\.homedroid(?=\.cameratest|[^\w.]|\.?$|\.\s)", APP_ID, text, flags=re.M)


def once(root: Path, name: str, old: str, new: str, count: int = 1):
    """A one-off edit. Fails loudly when upstream changed the line, so nothing is skipped silently."""
    p = root / name
    text = p.read_text(encoding="utf-8")
    if text.count(old) != count:
        sys.exit(f"{name}: expected {count} of {old!r}, found {text.count(old)}")
    p.write_text(text.replace(old, new), encoding="utf-8", newline="")


def cut(root: Path, name: str, pattern: str, new: str = ""):
    p = root / name
    text, n = re.subn(pattern, new, p.read_text(encoding="utf-8"), flags=re.S | re.M)
    if n != 1:
        sys.exit(f"{name}: expected one match of {pattern!r}, found {n}")
    p.write_text(text, encoding="utf-8", newline="")


def specials(root: Path):
    src = "app/src/main/java/dev/homedroid/"
    # Upstream's video guides live on its website.
    cut(root, "app/src/main/assets/dashboard.html", r"^const VIDEO_GUIDES = .*?\nconst videoGuideLink = [^\n]*\n",
        "const videoGuideLink = () => ''; // no video guides yet\n")
    dash = root / "app/src/main/assets/dashboard.html"
    text, n = re.subn(r'<a class="btn ghost sm" href="https://homedroid\.seltiv\.com/[^"]*"[^>]*>Video guide</a>', "", dash.read_text(encoding="utf-8"))
    if n != 4:
        sys.exit(f"dashboard.html: expected 4 video guide links, found {n}")
    dash.write_text(text, encoding="utf-8", newline="")
    for guide in (root / "docs/guides").glob("*.md"):
        text = guide.read_text(encoding="utf-8")
        guide.write_text(re.sub(r"^\*\*Video:\*\*.*homedroid\.seltiv\.com.*\n\n?", "", text, flags=re.M), encoding="utf-8", newline="")
    # Default names for this phone: tailnet, Wi-Fi Direct network and disk folder.
    once(root, src + "Config.kt", '"tailscale_hostname", null) ?: "homedroid"', '"tailscale_hostname", null) ?: "super-homedroid"')
    once(root, "app/src/main/assets/dashboard.html", "f.hostname.value || 'homedroid'", "f.hostname.value || 'super-homedroid'")
    once(root, src + "RepeaterCore.kt", 'ifEmpty { "Super Homedroid" }', 'ifEmpty { "SuperHomedroid" }', 2)
    once(root, "app/src/main/assets/dashboard.html", "(tail || 'Super Homedroid').slice(0, 22).trim() || 'Super Homedroid'",
         "(tail || 'SuperHomedroid').slice(0, 22).trim() || 'SuperHomedroid'")
    once(root, src + "RootDisksCore.kt", 'const val HOME_DIR = "Super Homedroid"', 'const val HOME_DIR = "SuperHomedroid"')
    # Sentences about that folder name it exactly, in every language.
    text, n = re.subn(r"^      (?:hOwn|ownTitle): .*$", lambda m: re.sub(
        r"Super Homedroid(?= folder)|(?<=pasta )Super Homedroid|(?<=مجلد )Super Homedroid|(?<=папку )Super Homedroid|Super-Homedroid(?=-Ordner)",
        "SuperHomedroid", m[0]), dash.read_text(encoding="utf-8"), flags=re.M)
    if n != 10:
        sys.exit(f"dashboard.html: expected 10 lines about the disk folder, found {n}")
    dash.write_text(text, encoding="utf-8", newline="")
    # Still list phones that run the original in network discovery; pairing only works between equals.
    once(root, src + "NetworkDiscovery.kt", '"_superhomedroid._tcp"', '"_superhomedroid._tcp", "_homedroid._tcp"')
    # The settings screen of the screen saver is named by application ID and class.
    once(root, "app/src/main/res/xml/dock_dream.xml", f'"{APP_ID}/dev.homedroid.DockSettings"', f'"{APP_ID}/dev.homedroid.DockSettings"')
    once(root, "app/build.gradle.kts", '"dev.homedroid.cameratest" else "dev.homedroid"', f'"{APP_ID}.cameratest" else "{APP_ID}"')
    once(root, "settings.gradle.kts", 'rootProject.name = "homedroid"', 'rootProject.name = "super-homedroid"')
    # No website: drop the workflow steps, the link and the tests that serve it.
    for flow in ("release", "desktop"):
        cut(root, f".github/workflows/{flow}.yml", r"\n(?:      #[^\n]*\n)+      - name: Update the website and prepare the docs branch\n.*\Z", "")
    cut(root, ".github/workflows/release.yml", r"^  actions: write #[^\n]*\n")
    cut(root, ".github/workflows/desktop.yml", r"^      actions: write #[^\n]*\n")
    cut(root, ".github/ISSUE_TEMPLATE/config.yml", r"^  - name: Super Homedroid website\n    url:[^\n]*\n    about:[^\n]*\n")
    cut(root, "tests/i18n.test.cjs", r'^test\("website locale routes expose a scalable language selector".*?^\}\);\n\n')
    once(root, "tests/resources.test.cjs", "[['README.md', 'README'], ['site/index.html', 'website']]", "[['README.md', 'README']]")


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    root = Path(sys.argv[1]).resolve()
    if APP_ID in (root / "app/build.gradle.kts").read_text(encoding="utf-8"):
        sys.exit("this tree is already rebranded; run the script on a clean upstream checkout")
    for name in DROP:
        p = root / name
        if p.is_dir():
            shutil.rmtree(p)
        elif p.exists():
            p.unlink()
        else:
            print(f"note: {name} is gone upstream; remove it from DROP")
    files = subprocess.run(["git", "-C", str(root), "ls-files", "-z"], capture_output=True, check=True).stdout.decode().split("\0")
    changed = 0
    for name in filter(None, files):
        p = root / name
        if not p.is_file() or p.is_symlink() or not name.startswith(tuple(TEXT)) or name.startswith(tuple(KEEP)):
            continue
        try:
            old = p.read_bytes().decode("utf-8")
        except UnicodeDecodeError:
            continue  # an image or another binary
        new = identifiers(old)
        if name.endswith(".kt"):
            # Kotlin comments aren't shown to anyone, so they stay as upstream wrote them.
            new = "".join(line if COMMENT.match(line) else names(line) for line in new.splitlines(keepends=True))
            if "/main/" not in name:
                new = new.replace("dev.homedroid.cameratest", APP_ID + ".cameratest")
        else:
            new = package(names(new))
        if new != old:
            p.write_bytes(new.encode("utf-8"))
            changed += 1
    specials(root)
    left = subprocess.run(["git", "-C", str(root), "grep", "-nIE", "sudiptacmd|seltiv", "--", "app", "desktop", ".github", "docs/guides", "tests", "tools",
                           ":!app/src/main/assets/module-icons/LICENSES.txt"], capture_output=True, text=True).stdout
    if left:
        sys.exit("links to upstream are left:\n" + "\n".join(line[:200] for line in left.splitlines()))
    # Upstream's changelog stays readable next to ours, with everyone it credits.
    log = (root / "CHANGELOG.md").read_text(encoding="utf-8")
    log = re.sub(r"\]\((docs/releases|README\.md)", rf"](https://github.com/{UPSTREAM}/blob/main/\1", log)
    (root / "docs/CHANGELOG-homedroid.md").write_text(log, encoding="utf-8", newline="")
    (root / "CHANGELOG.md").unlink()
    # CI checks the Rust formatting, and longer names move line breaks.
    subprocess.run(["cargo", "fmt", "--all"], cwd=root / "desktop", check=True)
    print(f"rebranded {changed} files")


if __name__ == "__main__":
    main()
