# Compatibility

## Four different claims

"It works in X" can mean very different things. SkillBridge keeps them apart, and success at one level says nothing about the next.

| Level | Question | How it is checked |
| --- | --- | --- |
| **Files** | Is the output valid? | Tests, the specification's validator, and an agent's own validator where it has one |
| **Discovery** | Does the installed agent offer the right skills to a model, and keep manual-only ones away from it? | `npm run verify:hosts` |
| **Translation** | Do the tool names we write exist? Do arguments, notes and links arrive intact? Does anything run that should not? | `npm run verify:hosts` |
| **Behaviour** | Does a model do what the skill asks? | **Not tested for any platform** |

## Matrix

| Target | Version | Files | Discovery | Translation | Behaviour |
| --- | --- | --- | --- | --- | --- |
| `universal` | | valid | not applicable | not applicable | not tested |
| `claude-code` | 2.1.358 | valid | passes | passes | not tested |
| `codex` | 0.180.0 | valid | passes, with 5 models | passes | not tested |
| `opencode` | 1.17.11 | valid | passes; manual-only is guard text | passes, but see `$1` below | not tested |
| `antigravity` | CLI 1.6.4 | valid | passes | passes | not tested |
| `cursor` | | valid | not checked | not checked | not tested |
| `gemini-cli` | | valid | not checked | not checked | not tested |
| `github-copilot` | | valid | not checked | not checked | not tested |
| `pi` | | valid | not checked | not checked | not tested |

Recorded on macOS on 2026-12-30. [evidence/compatibility.json](evidence/compatibility.json) has every single check and the tools that each agent offered. A test compares this table with it.

**Why four are not checked:** Gemini CLI, the Copilot CLI and Pi are not installed on the test machine. The installed Cursor command line, 2025.10.02, is older than its support for skills, and the desktop application cannot be driven without an account. For Cursor, only the skill loader inside the desktop application, version 3.36.17, was read.

## How the check works

`npm run verify:hosts` starts each installed agent in an empty home folder and points it at a fake model on the same machine. The fake model records the request and answers "ok". That request is what a real model would have seen: which skills are listed, with which text, and which tools exist. There are no model calls, costs or accounts, and your own configuration is not read.

It installs two converted collections: [release-kit](../examples/claude-code/release-kit), written for Claude Code, and [flow-kit](../test/fixtures/flow-kit), a Cursor collection in the style of pstack. Together they have skills that call each other, manual-only skills, arguments, a script and tool names. Unconverted control skills show what an agent does by itself.

Limits: headless and editor interfaces were tested, not terminal or desktop interfaces, which may offer other tools. Agents may treat an unknown model differently. Codex was therefore tested with the names of five of its models.

## What real agents taught us

Each of these contradicted the documentation, or was missing from it, and now has a regression test in `test/hosts.test.js`.

- **OpenCode runs commands it finds in a skill, without asking**, when the user starts that skill. It takes everything between `!` and a backtick and the next backtick. So ``Prefer `assert_eq!` over `assert!` `` runs the word "over". Of 1,214 different public skills, 74 contain text that would run, and in 18 of them it is ordinary prose. SkillBridge now writes such code spans with wider delimiters, which read the same and do not run.
- **OpenCode fills in `$ARGUMENTS`, `$1` and so on**, also in code blocks and in our notes. The notes now avoid the literal form. A shell example that uses `$1` cannot be protected and is reported.
- **OpenCode 1.17.11 ignores `disable-model-invocation`.** Its V2 documentation describes the field. The guard text is needed.
- **Codex 0.180.0 never offered `update_plan`**, and says that `request_user_input` works only in Plan mode. Some models offer `request_user_input_async`. `spawn_agent` was missing for gpt-5.5. SkillBridge had taken these names from the source code; it now explains the tool and says "usually `spawn_agent`".
- **Codex ignores `disable-model-invocation` in `SKILL.md`**, and honours `policy.allow_implicit_invocation: false` in `agents/openai.yaml`.
- **Antigravity CLI 1.6.4 honours `disable-model-invocation`**, which its documentation does not mention. SkillBridge now writes it and keeps the guard text as well. It also has a checklist tool, `update_steps`.
- **Cursor** 3.36.17 reads `user-invocable` and `argument-hint`, which its documentation does not mention. Its documentation address redirected to `docs.grok.com` on 2026-12-29, under the name Grok Build. This project keeps the id `cursor`.
- **Claude Code** offers `AskUserQuestion` only where someone can answer. `Grep` and `Glob` are absent by default on macOS, Linux and WSL, and the task-list tools depend on the model, so none of these three is written.

## How settings are carried over

| Setting | Kept natively by | Elsewhere |
| --- | --- | --- |
| `disable-model-invocation` | Claude Code, Codex (`agents/openai.yaml`), Cursor, GitHub Copilot, Pi. With guard text as well: Antigravity, OpenCode | guard text and a warning |
| `user-invocable: false` | Claude Code, Cursor, GitHub Copilot, Antigravity (`disable-slash-command`) | recorded |
| `argument-hint` | Claude Code, Cursor, GitHub Copilot | recorded |
| `paths` | Claude Code, Cursor | note and a warning |
| `disallowed-tools` | Claude Code | note and a warning |
| `context: fork` | Claude Code | note and a warning |
| `hooks` | Claude Code | warning |
| `allowed-tools` | the platform it was written for | never transferred |
| `when_to_use` | Claude Code | merged into the description |
| Other fields | the platform it was written for | moved to `metadata` if simple, otherwise recorded |

## Checks on public skills

On 2026-12-29 the compiler was run over the 1,579 `SKILL.md` files in the ten repositories that contain skills, out of those listed in [landscape.md](landscape.md). Those files are not part of this repository.

- 1,573 skills converted for all nine targets. The rest were one invalid YAML file, one root skill with 4,110 files, and four `SKILL.md` files nested inside other skills, which are treated as resources.
- `skills-ref`, the specification's reference validator, accepted all 680 universal results with distinct names in each repository.
- pstack's README lists 16 links between its skills in the rows that name them. SkillBridge found 15. It also found one that the table omits (`teach` uses `unslop`).
- pstack's maintainers wrote 59 Codex policy files by hand. Starting from the original Cursor version, SkillBridge generated all 59.

- In 14,157 converted `SKILL.md` files, every edit outside the notes and frontmatter was a recorded tool rename or a wider code span delimiter. None of the OpenCode or universal files contained text that OpenCode would run.

These are checks of static analysis, not of behaviour.
