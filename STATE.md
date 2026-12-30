# Project state

For whoever continues this work, human or agent. Update it in the same commit as the change it describes.

**Updated:** 2026-12-30 · **Version:** 0.2.0, experimental pre-release · **Branch:** `main`

## Where things stand

- A [playground](docs/playground.md) runs the unchanged compiler in the browser. It works as a local preview and is not published. A workflow for GitHub Pages is prepared, which runs only by hand. Codex reviewed its security and Antigravity its use, and their findings were worked through. In Chrome, Safari and Firefox it gives the same report and files as the command line, byte for byte.
- The behaviour pilot was reworked in several rounds with Codex as the reviewer, see [docs/pilot.md](docs/pilot.md). The graders of sentences pass and fail only wording that they know, and leave the rest to a person. This was a review of the code, not a result: no live run has been made, and the maintainer has not approved one.
- The compiler reads a folder or a pinned GitHub commit and writes skills for nine targets. The flow is in [docs/architecture.md](docs/architecture.md).
- `writeExport` could be made to write outside its output folder by a program that passed malformed values. Codex reported it; it is fixed, see [decision 12](docs/decisions.md).
- Converted skills were checked in seven agents against a fake model: which skills and tools they offer, and what they do with the text. Only Cursor is missing. On macOS the system keeps the agents from everything but the fake model, and a canary proves that before every start, under the rules of that start. How a real model behaves was not checked anywhere. See [docs/compatibility.md](docs/compatibility.md).
- That check found that OpenCode runs some text while loading a skill, without asking. Exports for OpenCode are now safe, and `universal` is safe against every known mechanism of any host, see [decision 14](docs/decisions.md).
- Two independent reviews were worked through, and 0.2.0 was approved as an experimental pre-release. It is tagged `v0.2.0` on GitHub.
- There is no npm package. `"private": true` in `package.json` blocks `npm publish` until the maintainer decides otherwise.
- Commits use the maintainer's GitHub no-reply address. Check `git config user.email` in a new clone before committing.

### Verified in CI on 2026-12-30

[Run 52669071625](https://github.com/m-ved/skillbridge/actions/runs/52669071625), commit `6ab10c1`. Each job also ran `npm audit`, the syntax check, and a conversion with the packed and installed package.

| System | Node.js | Passed | Failed | Skipped |
| --- | --- | --- | --- | --- |
| Ubuntu | 20.20.2 | 219 | 0 | 4 |
| Ubuntu | 22.24.0 | 219 | 0 | 4 |
| Ubuntu | 24.24.0 | 219 | 0 | 4 |
| macOS | 24.24.0 | 222 | 0 | 1 |
| Windows | 24.24.0 | 219 | 0 | 4 |

Four tests need the enforced isolation of macOS and are skipped elsewhere. One test checks that its absence is reported, and is skipped on macOS. On the macOS runner, one of the holes that the tests cut, the one into the keychain, is left out. For later commits, see the [Actions page](https://github.com/m-ved/skillbridge/actions).

### Verified by hand on 2026-12-30

On macOS with Node.js 26.15.1. CI does not cover these, because the agents are not installed there:

| Check | Result |
| --- | --- |
| `npm run verify:hosts` with enforced isolation | 146 checks passed, none failed; 63 starts, each after a complete canary of 12 claims; every known load-time mechanism ran in its own control; in Claude Code 2.1.358, Codex 0.180.0, OpenCode 1.17.11, Antigravity CLI 1.6.5, Gemini CLI 0.74.1, GitHub Copilot CLI 1.0.129 and Pi 1.12.0 |
| 1,573 public skills for nine targets | 14,157 outputs; every edit to the instructions is a recorded rename or a form that reads the same; nothing in them runs while loading |
| `npm run pilot`, dry run in the real Codex with scripted replies | nine good performances passed, nine bad ones failed |
| `skills-ref` on universal output | 680 of 680 valid |

The last three agents were installed with `npm --prefix` into a temporary folder, not on the system.

**Not verified:** how a model behaves with a converted skill; Cursor; terminal and desktop interfaces; any agent on Linux or Windows.

### Continuous integration

`.github/workflows/ci.yml` runs for pull requests, for pushes to `main`, and by hand. A push to a branch without a pull request runs nothing.

## How to check your work

```bash
npm ci && npm run check && npm test
npm run verify:hosts            # uses the agents installed on your machine, with a fake model
```

After a change to detection or analysis, also run `inspect` on a few large public collections and read the findings. Most defects in 0.2 were found that way or by an independent review, and not by the first tests. See decision 10.

## Known limitations

- Detection and findings use patterns, so there are false alarms and misses. `host-path` is the most frequent finding and the least precise.
- Files outside a skill's folder are reported but not bundled.
- Links in bundled documents are not checked, only those in `SKILL.md`.
- Platform facts were read on 2026-12-29 and will age.
- In a GitHub URL, `/tree/<ref>/` accepts only a ref without a slash. The `owner/repo@feature/x` form accepts any.
- A skill name that exists for several hosts in one repository has to be selected by folder.

## Roadmap

See [ROADMAP.md](ROADMAP.md).
