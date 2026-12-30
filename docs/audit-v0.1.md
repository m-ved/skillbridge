# Audit of version 0.1

Made on 2026-12-29, before any change. The ten existing tests passed. Findings were reproduced with small skills and by running 0.1 over the 1,579 `SKILL.md` files of the repositories in [landscape.md](landscape.md).

| # | Severity | Finding | Evidence | Now |
| --- | --- | --- | --- | --- |
| 1 | Critical | `disable-model-invocation: true` was removed for every target, so manual-only skills could be started by the model. | 204 public skills set it. Codex 0.180.0 lists such a skill without its own policy file. | Native field, Codex file, or guard text with a warning |
| 2 | High | The source was "unknown" for most skills, so nothing was translated. | 1,384 of 1,548, including 48 of 63 in pstack | Scored evidence; 62 of 63 in pstack are detected and one is reported as mixed |
| 3 | High | Converting for the same platform removed settings and rewrote tool names. | Claude Code to Claude Code lost `context`, `hooks` and `allowed-tools`. | Copied byte for byte |
| 4 | High | Replacement corrupted URLs, links, calls and code in lists. | `https://x.dev/the available user-question mechanism` | Markdown segmenter; only plain mentions are edited |
| 5 | High | `.env` files were copied into exports, and `node_modules` was dropped, both without a message. | Reproduced | Both left out and reported |
| 6 | High | Host tools in bundled documents were ignored. | 52 public skills have them. | Explained in the notes |
| 7 | Medium | Every target got nearly the same file with generic advice, and the notes stacked up when converting twice. | `render()` in `compiler.js` | Notes only for what the skill uses; replaced on a second run |
| 8 | Medium | The text told the agent to read a report that was not in the skill. | Same | Removed |
| 9 | Medium | Valid real skills were refused, for example because of a numeric `version` in `metadata`. | 25 skills | Converted, with a note |
| 10 | Medium | Collections and dependencies between skills were not supported. | "No SKILL.md found at the source root" | Supported |
| 11 | Medium | Replacement text broke sentences. | "Use the the available read-only file inspection tool tool" | Removed, see [decision 3](decisions.md) |
| 12 | Medium | Any folder under `.claude` or `.github` decided the platform. | A checkout in `.claude/worktrees` | Only `<host>/skills` counts |
| 13 | Medium | `--strict` failed for fully portable skills. | "unknown-platform" was a warning. | Passes |
| 14 | Low | Hidden Unicode characters were not reported, and escape sequences reached the terminal. | Reproduced | Reported and neutralised |

What was sound and has been kept: refusing symlinks, staged writes that never overwrite, input limits, strict YAML, hashes in the report, not executing anything, and refusing to claim runtime support.

## Ten most important improvements, by impact

1. Keep invocation policy on every target (1). Done.
2. Recognise where skills come from (2, 12). Done.
3. Never corrupt or needlessly change text (3, 4, 11). Done.
4. Base output on cited facts about each target (7). Done.
5. Support collections and dependencies between skills (10). Done.
6. Handle credentials and hostile input safely (5, 14). Done.
7. Cover bundled documents and files outside the skill (6). Reported and explained; not bundled.
8. Import pinned GitHub sources. Done.
9. Prove results with real hosts and independent data. Loading is checked in three hosts; behaviour is not.
10. Document it so that others can maintain a platform. Done.

The roadmap is in [STATE.md](../STATE.md).
