# Taking in a new Homedroid release

Super Homedroid follows its own plan, but Homedroid's fixes are worth having. Three lines of history
keep that cheap:

| Branch | Holds |
| --- | --- |
| Homedroid's tags | Upstream, untouched. |
| `rebranded` | Each upstream release after `tools/rebrand.py`: only names, IDs, links and removed files differ. |
| `main` | Our work. `rebranded` is merged into it. |

Both sides of a merge are already rebranded, so git only reports a conflict where both projects
changed the same thing.

## Steps

Start with a clean checkout, `git` and `cargo` installed. Replace `v2.2.0` with the new tag.

```sh
git remote add upstream https://github.com/sudiptacmd/homedroid    # first time only
git fetch --no-tags upstream refs/tags/v2.2.0
new=$(git rev-parse 'FETCH_HEAD^{commit}')

git switch -c rebranded 1159a7f                                     # only if the branch does not exist
git show main:tools/rebrand.py > /tmp/rebrand.py
git switch rebranded
git merge -s ours --no-commit "$new"
git read-tree -u --reset "$new"
python3 /tmp/rebrand.py .
git add -A
git commit -m "Rebrand Homedroid 2.2.0 as Super Homedroid"

git switch main
git merge rebranded
```

`1159a7f` is Homedroid 2.1.0 after the script. For later releases, start the branch from the newest commit named
"Rebrand Homedroid …" in the history of `main`. The branch does not have to be pushed: `main` holds its commits.

`--no-tags` matters: Homedroid's tags (`v1.0.0` and so on) would mix with ours.

The script stops with a message when upstream changed a line it edits by hand, or when a link to
upstream is left over. Fix the script on
`main`, reset `rebranded` with `git merge --abort`, and run the steps again.

## Before pushing

- `app/build.gradle.kts` conflicts every time, because both projects change the version. Keep ours.
- Run `node tools/test.mjs`.
- Credit the release in `CHANGELOG.md`.

Single fixes can be taken with `git cherry-pick -x <commit>`, which records where they came from.
