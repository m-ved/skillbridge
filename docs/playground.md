# Playground

**Status: plan, nothing built.** A web page where you enter a public repository, choose an agent, see what would change, and download the converted skills.

## Decision: the compiler runs in the visitor's browser

There is no server. The page loads the existing compiler and runs it in a [web worker](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API).

| | In the browser (chosen) | On a server |
| --- | --- | --- |
| Untrusted repositories | Stay in one tab of the visitor who asked for them | All run on our machine |
| Local files | There are none | `convert()` prefers a local path, so a typed `docs/assets` would read the folder of the server |
| Abuse and costs | Nothing to overload or pay for | Needs limits, isolation, monitoring |
| Hosting | Any static page | A machine that has `git` |

### Why this is not a second conversion engine

The files in `src/` are copied by a build script that changes **only import lines**: `node:path`, `node:crypto`, `node:fs` and `yaml` point to browser versions, and `sources/` to a reader for GitHub. The script fails if any other line would differ. Nothing in `src/` is edited.

A prototype confirmed it on 2026-12-30 in Chrome, against the command line at the same commits, with all nine targets:

| Collection | Skills | Converted files | Same report and files | Time |
| --- | --- | --- | --- | --- |
| obra/superpowers/skills | 15 | 864 | byte for byte | 2.4 s |
| anthropics/skills/skills | 19 | 4,302 | byte for byte | 14 s |
| garrytan/gstack | 69 | 7,679 | byte for byte | 46 s, 94 MB |

Each took two requests to the GitHub API, which allows 60 an hour without an account. File contents come from `raw.githubusercontent.com`, which does not count towards that.

## What the page does

1. **Source.** `owner/repo`, with a folder and a ref if wanted, or a GitHub URL. Read by the existing `parseGitHubSource`. Three examples to click.
2. **Targets.** One or more of the nine, with the label and folder of each platform file.
3. **Overview.** Every skill with *ready* or *review* for each target, and the exact commit.
4. **Skill.** Before and after, from the existing `unifiedDiff`, generated files, and the findings with their lines.
5. **Download.** A ZIP with the folder layout of the command line and `conversion-report.json`, and the command that gives the same result.

Not in the first version: private repositories, accounts, uploads, saved results, editing, statistics.

## Untrusted repositories

A repository can contain anything, so everything in it is only ever data.

| Risk | Measure |
| --- | --- |
| Code from a repository runs | Nothing is run, imported or evaluated. A content security policy allows scripts from the page itself only. |
| Text from a skill becomes part of the page | It is inserted as text only. A test forbids `innerHTML` and its relatives. |
| Hidden or reversing characters mislead the reader | Shown as visible codes by the existing `printable`. |
| Data leaves the browser | The policy allows two addresses, `api.github.com` and `raw.githubusercontent.com`. No analytics, fonts or scripts of others, no tokens. |
| A repository is huge, or built to be slow | At most 1,500 files and 25 MB, beside the limits of the compiler. The worker is stopped after 60 seconds or by a button. |
| The content changes while it is read | The ref is resolved to a commit first, and only that commit is read. |
| A dangerous path in the ZIP | Every name passes the existing `isValidName` and `unsafePath` again before it is written. |
| A link starts something | A link can fill in the form. Only a click loads anything. |
| "Ready" is taken for "safe" | The page says next to the download that this is not a malware scan, and lists scripts, warnings and restricted licenses. |

**What remains:** a harmful skill is still harmful after a conversion. The visitor's browser contacts GitHub directly, so GitHub sees their address.

## Files

| New | Purpose | Lines, roughly |
| --- | --- | --- |
| `playground/index.html`, `style.css`, `app.js` | The page | 450 |
| `playground/worker.js`, `github.js`, `zip.js` | Reader, limits and download | 200 |
| `playground/shims/` | Browser versions of the four Node modules | 80 |
| `scripts/playground.js` | Build and a local preview on 127.0.0.1 | 80 |
| `test/playground.test.js` | See below | 200 |

No new dependency. `package.json` gets one script. The package on npm would not contain the page, because `files` does not list it.

## Steps

1. **Engine.** Build script, browser modules, reader, worker. *Done when* the golden outputs and the three collections above are identical, and a test proves that only import lines differ.
2. **Page.** Form, overview, diff, findings, with keyboard use, small screens, light and dark. *Done when* it works with a normal, a broken, a hostile and a too large repository.
3. **Download and review.** ZIP, checked by unpacking it and comparing it with the command line. An independent review of the security table.
4. **Publishing.** Separate, and only if the maintainer approves it.

## Tests that decide

- Browser modules give the same results as those of Node.js, with random input as well.
- The built compiler gives the same golden files as `src/`.
- A fixture with script tags, event handlers, reversing characters and `../` paths shows as text and never reaches the ZIP as a path.
- Limits and the stop button end a run, and the page says why.
