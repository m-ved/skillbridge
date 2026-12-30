# Compatibility

## Levels

"Supports" can mean very different things, so SkillBridge separates four claims:

1. **Format**: the output follows the Agent Skills specification. Tested for every target.
2. **Semantic**: tool names, settings and placeholders are translated or explained, using the sources below. Tested against expected output.
3. **Loads**: the installed product, run offline, finds the converted skill. `npm run verify:hosts` checks this.
4. **Behaviour**: a model follows the converted skill as intended. **Not verified for any platform.**

## Matrix

Facts were compared with their sources on 2026-12-29. Products change, so check the date in each platform file.

| Target | Format | Semantic | Loads | Checked with |
| --- | --- | --- | --- | --- |
| `universal` | yes | notes only | not applicable | `skills-ref`, see below |
| `claude-code` | yes | yes | yes | `claude plugin validate --strict`, 2.1.358 |
| `codex` | yes | yes | yes, and hides manual-only skills | `codex debug prompt-input`, 0.180.0 |
| `opencode` | yes | yes | yes | `opencode debug skill`, 1.17.11 |
| `cursor` | yes | yes | not checked | |
| `antigravity` | yes | yes | not checked | |
| `gemini-cli` | yes | yes | not checked | |
| `github-copilot` | yes | yes | not checked | |
| `pi` | yes | partly: core has no question, subagent, task-list or web tool | not checked | |

## How settings are carried over

| Setting | Kept natively by | Elsewhere |
| --- | --- | --- |
| `disable-model-invocation` | Claude Code, Cursor, GitHub Copilot, Pi, OpenCode V2, Codex (`agents/openai.yaml`) | guard text and a warning |
| `user-invocable: false` | Claude Code, GitHub Copilot, Antigravity (`disable-slash-command`) | recorded |
| `argument-hint` | Claude Code, GitHub Copilot | recorded |
| `paths` | Claude Code, Cursor | note and a warning |
| `disallowed-tools` | Claude Code | note and a warning |
| `context: fork` | Claude Code | note and a warning |
| `hooks` | Claude Code | warning |
| `allowed-tools` | the platform it was written for | never transferred |
| `when_to_use` | Claude Code | merged into the description |
| Other fields | the platform it was written for | moved to `metadata` if simple, otherwise recorded |

## Points that need care

- **Codex** ignores `disable-model-invocation` in `SKILL.md`. In 0.180.0, `policy.allow_implicit_invocation: false` in `agents/openai.yaml` removes the skill from the model's list, and the same key without `policy:` has no effect.
- **OpenCode** V1 and V2 use different names for the shell and subagent tools, so neither is written. Only the V2 documentation describes `disable-model-invocation`.
- **Cursor**: on the date above, its documentation address for skills redirected to `docs.grok.com`, under the name Grok Build. This project keeps the id `cursor`.
- **Claude Code**: `Grep` and `Glob` are absent by default on macOS, Linux and WSL, and the task-list tools depend on the model, so none of these names is written.

## Checks on public skills

On 2026-12-29 the compiler was run over the 1,579 `SKILL.md` files in the ten repositories that contain skills, out of those listed in [landscape.md](landscape.md). Those files are not part of this repository.

- 1,573 skills converted for all nine targets. The rest were one invalid YAML file, one root skill with 4,110 files, and four `SKILL.md` files nested inside other skills, which are treated as resources.
- `skills-ref`, the specification's reference validator, accepted all 680 universal results with distinct names in each repository.
- pstack's README lists 16 links between its skills in the rows that name them. SkillBridge found 15. It also found one that the table omits (`teach` uses `unslop`).
- pstack's maintainers wrote 59 Codex policy files by hand. Starting from the original Cursor version, SkillBridge generated all 59.

- Of 14,157 converted `SKILL.md` files, 424 had edits outside the notes and frontmatter. Every edit was a recorded tool rename.

These are checks of static analysis, not of behaviour.
