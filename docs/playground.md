# Playground

A web page that shows what changes when a skill moves to another agent. Enter a public repository, choose agents, read the report and the differences, and download the converted skills.

**Status:** complete as a local preview. It is not published anywhere.

```bash
npm ci
npm run playground        # http://127.0.0.1:4173, for this computer only
npm run playground:build  # only the files, in playground/dist
```

## The compiler runs in the visitor's browser

There is no server, no account, no key and no statistics. The page runs the compiler in a [web worker](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API).

| | In the browser (chosen) | On a server |
| --- | --- | --- |
| Untrusted repositories | Stay in one tab of the visitor who asked for them | All run on our machine |
| Local files | There are none | `convert()` prefers a local path, so a typed `docs/assets` would read the folder of the server |
| Abuse and costs | Nothing to overload or pay for | Needs limits, isolation, monitoring |

### It is not a second compiler

`scripts/playground/build.js` copies `src/` and changes **only where imports point**: `node:path`, `node:crypto` and the like lead to small browser versions, `yaml` to the browser version of the locked dependency, and `sources/index.js` to a reader for GitHub. Only lines at the start of a file can be imports, every one has one allowed replacement, and the build stops at any other difference.

Tests convert the same Git commits in a real browser and with the command line, and compare the report and every file of the ZIP byte for byte. They need no network, because a local repository plays GitHub. To compare real repositories:

```bash
node scripts/playground/live.js obra/superpowers/skills
```

Checked on 2026-12-30 with all nine targets, in Chrome on macOS:

| Collection | Skills | Converted files | Same as the command line | Time |
| --- | --- | --- | --- | --- |
| obra/superpowers/skills | 15 | 864 | yes | 2.3 s |
| anthropics/skills/skills | 19 | 4,302 | yes | 4.7 s |
| garrytan/gstack/guard | 1 | 27 | yes | 1.2 s |

## Untrusted repositories

A repository can contain anything, so everything in it is only ever data.

| Risk | Measure |
| --- | --- |
| Code from a repository runs | Nothing is run, imported or evaluated. The content security policy allows scripts of the page only, and the browser refuses to turn text into markup or scripts. |
| Text becomes part of the page | One function makes every element that holds text, and it can only insert text. A test forbids the alternatives. |
| Hidden or reversing characters mislead the reader | They are shown as visible codes. In a file name, signs that cannot be seen stop the ZIP. |
| Data leaves the browser | The page and its worker can reach `api.github.com` and `raw.githubusercontent.com`, and nothing else. |
| The answer of GitHub is wrong or cut off | Every file has to have the size that the commit lists, and its hash, which a browser can compute on `https` and on this computer. A list that is not complete gives no result. |
| A license or manifest cannot be read | The compiler could go on without it. The page does not, because the result would look complete. |
| A repository is huge, or built to be slow | See the limits below. |
| A name leaves the folder of the ZIP | Every target, skill name and path is checked again when the ZIP is written. |
| The command for a shell contains a name from the repository | There is a command only if the name needs no quotes in any shell. |
| A link starts something | It only fills in the form. |
| "Ready" is taken for "safe" | The page says next to the result that it is not. |

| Limit | |
| --- | --- |
| Download | 1,500 files or 25 MB, 16 at a time, 20 seconds for each request, one new attempt after a failure |
| List of files | 100,000 entries or 40 MB |
| Result | 15,000 files or 100 MB before they are packed |
| Time | 90 seconds to check a repository, 30 seconds for any other task, and a Stop button |
| Shown | 200 skills, 25 findings at a time, about 3,000 lines or 400,000 characters of a file. The download has everything. |

GitHub allows 60 requests an hour to visitors without an account, and one check needs two, or more if one fails. File contents do not count.

**What remains:** a harmful skill is still harmful after a conversion. The visitor's browser contacts GitHub directly, so GitHub sees their address. The limits bound the download and the result, not the memory of the browser.

## Parts

| | |
| --- | --- |
| `playground/index.html`, `style.css`, `app.js`, `theme.js` | The page. In `app.js`, everything with text is made by `h()`. |
| `playground/engine/` | The worker, its client, the reader for GitHub, the ZIP writer, and the limits |
| `playground/engine/browser/` | Browser versions of the Node.js modules that the compiler imports |
| `scripts/playground/` | Build, local preview, drivers for Chrome, Safari and Firefox without dependencies, and the comparison over the network |

`npm test` runs the tests in a browser last and alone, because some others check how long something takes. `test/playground.test.js` runs everywhere. `test/playground-browser.test.js` needs Chrome, Chromium or Edge and Node.js 22, and is skipped without them. `CHROME_PATH` chooses a browser.

CI runs both with Chrome on Linux, macOS and Windows. `test/playground-drivers.test.js` repeats the comparison, the rules for the network, the page and its layout in **Safari** on macOS and **Firefox** on Linux, with the drivers that belong to them. It asks a local stand-in for GitHub, and runs only where `PLAYGROUND_DRIVERS` names a browser, because Safari has to be allowed to be driven first. Those computers cannot take pictures of Safari, so its look was checked by hand with the WebKit of macOS.

Not tested: phones and tablets themselves, only windows of their size, and screen readers with a person.

## Publishing

**Not published.** That is a decision of the maintainer. The page would be at `https://m-ved.github.io/skillbridge/`, and it works below such an address: 121 files with 484 KB, no server, no costs on GitHub Pages for a public repository.

[The workflow](../.github/workflows/playground.yml) runs only when somebody starts it by hand on `main`. It runs all tests first, with the comparison in Chrome, and stops if there is no Chrome or a test fails. Merging or pushing never publishes.

Before the first time:

1. Check that CI passed on `main`, with Safari and Firefox.
2. In the settings of the repository, under **Pages**, choose **GitHub Actions** as the source.
3. Under **Environments > github-pages**, add yourself as a required reviewer, so that every publication needs your approval.
4. Start the workflow, open the address, and check one of the examples.
5. Then link it from the README and the description of the repository.

To take it back, choose **Unpublish site** under **Pages**. To return to an older version, revert the commit and start the workflow again.

Two things differ from a server of our own. GitHub Pages cannot send `frame-ancestors`, so another website could show the page in a frame. There is no account and nothing to click by mistake, so little could come of it. And GitHub logs the visits, as for every page it hosts, although the playground itself counts nothing.

Not planned for now: private repositories, uploads, editing, saved results.
