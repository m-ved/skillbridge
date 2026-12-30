# Project state

For whoever continues this work, human or agent. Update it in the same commit as the change it describes.

**Updated:** 2026-12-29 · **Version:** 0.2.0, unreleased · **Branch:** `v0.2`; `main` holds 0.1.0 as received

## Where things stand

- The compiler reads a folder or a pinned GitHub commit and writes skills for nine targets. The flow is in [docs/architecture.md](docs/architecture.md).
- All tests pass locally on macOS with Node.js 26. **CI has never run**, so Node.js 20 to 24, Linux and Windows are untested.
- Loading was checked in Codex, OpenCode and Claude Code. Model behaviour was not checked anywhere. See [docs/compatibility.md](docs/compatibility.md).
- Nothing has been published: no remote repository, no npm package, no release. The maintainer decides on each of these.

## How to check your work

```bash
npm ci && npm run check && npm test
npm run verify:hosts            # uses the agents installed on your machine, offline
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

1. **Run CI** on a real remote, and fix what Linux, Windows and Node.js 20 show.
2. **Check loading** in Cursor, Gemini CLI, Antigravity, GitHub Copilot and Pi. Each needs an offline way to list skills.
3. **Bundle outside files** that a skill links to, with the links rewritten. This is the most common loss that is still only reported.
4. **Test behaviour** for a small set of skills: does the agent ask, delegate and stop where it should? It needs model calls, so it has to be optional and manual.
5. **Source mappings for commands and subagents** that belong to a skill, once a real collection needs them.

Later, if people ask for it: a configuration file for project-specific tool names, and an optional AI-assisted rewrite that produces a diff for review and never applies it by itself.

Not planned: installing, updating, a registry, telemetry, hook or MCP translation. The reasons are in [docs/landscape.md](docs/landscape.md) and [docs/decisions.md](docs/decisions.md).
