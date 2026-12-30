# Project state

For whoever continues this work, human or agent. Update it in the same commit as the change it describes.

**Updated:** 2026-12-30 · **Version:** 0.2.0, unreleased · **Branch:** `v0.2`; `main` holds 0.1.0 as received

## Where things stand

- The compiler reads a folder or a pinned GitHub commit and writes skills for nine targets. The flow is in [docs/architecture.md](docs/architecture.md).
- `writeExport` could be made to write outside its output folder by a program that passed malformed values. Codex reported it; it is fixed, see [decision 12](docs/decisions.md).
- Converted skills were checked in Claude Code, Codex, OpenCode and Antigravity against a fake model: which skills and tools they offer, and what they do with the text. How a real model behaves was not checked anywhere. See [docs/compatibility.md](docs/compatibility.md).
- That check found that OpenCode runs some text while loading a skill, without asking. Exports for OpenCode and `universal` are now safe, see [decision 14](docs/decisions.md).
- The code is in a **private** repository, `m-ved/skillbridge`. `v0.2` is a draft pull request, [#1](https://github.com/m-ved/skillbridge/pull/1), awaiting independent review.
- There is no npm package and no release. Merging, making the repository public and publishing are decisions for the maintainer. `"private": true` in `package.json` blocks `npm publish` until then.
- Commits use the maintainer's GitHub no-reply address. Check `git config user.email` in a new clone before committing.

### Verified in CI on 2026-12-30

[Run 52660920749](https://github.com/m-ved/skillbridge/actions/runs/52660920749), commit `dc53488`. Each job also ran `npm audit`, the syntax check, and a conversion with the packed and installed package.

| System | Node.js | Tests passed | Skipped |
| --- | --- | --- | --- |
| Ubuntu | 20.20.2 | 178 of 178 | 0 |
| Ubuntu | 22.24.0 | 178 of 178 | 0 |
| Ubuntu | 24.24.0 | 178 of 178 | 0 |
| macOS | 24.24.0 | 178 of 178 | 0 |
| Windows | 24.24.0 | 178 of 178 | 0 |

For later commits, see the checks on the pull request.

### Verified by hand on 2026-12-30

On macOS with Node.js 26.15.1. CI does not cover these, because the agents are not installed there:

| Check | Result |
| --- | --- |
| `npm run verify:hosts` | no failed check in Claude Code 2.1.358, Codex 0.180.0 (five models), OpenCode 1.17.11 and Antigravity CLI 1.6.4; two runs gave identical results |
| 1,573 public skills for nine targets | 14,157 outputs; every edit to the instructions is a recorded rename or a wider code span; none contains text that OpenCode would run, unless it was written for OpenCode |
| `skills-ref` on universal output | 680 of 680 valid |

**Not verified:** how a model behaves with a converted skill; discovery and translation in Cursor, Gemini CLI, GitHub Copilot and Pi; terminal and desktop interfaces; any agent on Linux or Windows.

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

Next, in order:

1. **Finish the independent review** of the pull request.
2. **Check the other four agents.** Gemini CLI, the Copilot CLI and Pi have to be installed, and Cursor needs a current command line. All of them need the maintainer's approval first.
3. **Test behaviour** with real models, for a few skills: does the agent ask, delegate, stop and leave manual-only skills alone? It costs money or quota, so it needs approval, stays optional and never runs in CI.
4. **Bundle outside files** that a skill links to, with the links rewritten. This is the most common loss that is still only reported.
5. **Source mappings for commands and subagents** that belong to a skill, once a real collection needs them.

Later, if people ask for it: a configuration file for project-specific tool names, and an optional AI-assisted rewrite that produces a diff for review and never applies it by itself.

Not planned: installing, updating, a registry, telemetry, hook or MCP translation. The reasons are in [docs/landscape.md](docs/landscape.md) and [docs/decisions.md](docs/decisions.md).
