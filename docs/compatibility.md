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
| `antigravity` | CLI 1.6.5 | valid | passes | passes | not tested |
| `gemini-cli` | 0.74.1 | valid | passes, with 3 models; manual-only is guard text | passes | not tested |
| `github-copilot` | CLI 1.0.129 | valid | passes | passes, but see `$1` below | not tested |
| `pi` | 1.12.0 | valid | passes | passes | not tested |
| `cursor` | | valid | not checked | not checked | not tested |

Recorded on macOS on 2026-12-30. [evidence/compatibility.json](evidence/compatibility.json) has every single check, the tools that each agent offered, and the hosts it tried to reach. A test compares this table with it.

**Why Cursor is not checked:** the installed command line, 2025.10.02, is older than its support for skills, and the desktop application cannot be driven without an account. Only the skill loader inside the desktop application, version 3.36.17, was read.

## How the check works

`npm run verify:hosts` starts each installed agent and points it at a fake model on the same machine. The fake model records the request and answers "ok". That request is what a real model would have seen: which skills are listed, with which text, and which tools exist. There are no model calls and no costs. [pilot.md](pilot.md) describes the prepared next step with a real model.

It installs two converted collections: [release-kit](../examples/claude-code/release-kit), written for Claude Code, and [flow-kit](../test/fixtures/flow-kit), a Cursor collection in the style of pstack. Together they have skills that call each other, manual-only skills, arguments, a script and tool names. Unconverted control skills show what an agent does by itself. Each known way to run a command while loading has a control of its own: where it is known to work, that control has to run, and where not, it has to be loaded without running. Otherwise the check fails, because it would prove nothing.

A manual-only skill counts as guarded only if the complete sentence that SkillBridge writes stands at the start of the description of that very entry. A list that cannot be read with certainty counts as exposed.

Agents that are not installed can be put into a folder of their own and used from there:

```bash
npm install --prefix ./agents --ignore-scripts @google/gemini-cli @github/copilot @earendil-works/pi-coding-agent
npm run verify:hosts -- --agents ./agents
```

Limits: headless and editor interfaces were tested, not terminal or desktop interfaces, which may offer other tools. Agents may treat an unknown model differently, so Codex and Gemini CLI were tested with the names of several of their models.

## Isolation

Two different things are easily confused:

| | Environment isolation | Enforced isolation |
| --- | --- | --- |
| What it is | An empty home folder and ten harmless variables | Rules of the operating system for the agent and everything it starts |
| Your keys and settings | are not found | cannot be read: home folder, other disks, temporary files, keychain and clipboard are refused |
| The internet | **is not blocked** | is refused, including name lookups and starting a browser |
| Other services on this machine | can be reached | are refused, except the fake model |
| Files elsewhere | can be changed | cannot be changed outside the test folder |
| Holds if the agent goes looking | no | yes |

The harness uses both. **Before every single start of an agent**, a canary runs under the same rules, with the same exceptions, and tries to break out in eleven ways. The agent starts only if the canary ran to its end, gave a complete result, and every claim holds. A refusal has to come from the system, so that a machine without network does not pass by accident. Tests cut a hole of each kind into the rules and check that the canary notices.

This is not a formality. The canary, or the work on it, found four holes in earlier versions of the rules, and an independent review found a fifth, files on other disks and in temporary folders: connections to outside addresses, connections to every service on this machine, rules stored where an agent could change them, and starting other programs, which could have opened a web page in a browser outside the isolation.

The fake model also reports any key other than the fake one, and serves as the proxy, so that attempts to reach other hosts are recorded.

**Exceptions**, each only for the agent that needs it:

- Its own program can be read, although it lies in a private place: one file, or its package folder.
- One temporary file of macOS can be read by all agents: the list of places where its developer tools are. Without it every call of Git takes several times as long, and OpenCode ran out of time.
- OpenCode runs a server for itself. It gets one port, chosen by the harness, that it may open and reach.
- Antigravity runs a server on a port that cannot be chosen. It may listen on any port of this machine, but still connect only to the fake model.

**What remains:**

- The enforcement works on macOS only, through `sandbox-exec`, which Apple has marked as deprecated. On other systems the harness refuses to start agents. Use a container or machine without network and accounts there, and pass `--without-enforcement`. Evidence cannot be recorded that way.
- Files that belong to the system or to everyone can be read, for example in `/Applications` and `/etc`. Names, sizes and dates of private files can be read if their path is known, but not their content.
- An agent can see which programs you run, and the variables that they were started with. macOS shows them to every program of the same user, and we found no rule that prevents it. They cannot leave the machine in these checks, but in the [pilot](pilot.md) a provider is at the other end. So a key must never be in a variable.
- The rules name what is refused. System services that nobody thought of are not covered, so this is a strong barrier against accidents and curiosity, not a promise against an attacker with a new idea.
- Software that is installed for a test runs `npm install` outside the isolation.

**Correction.** The first version of this check had environment isolation only, and its description said that nothing left the machine. That was wrong. With enforcement, Codex was seen trying to reach `chatgpt.com`, `ab.chatgpt.com`, `github.com` and `api.github.com`, OpenCode `models.dev` and `registry.npmjs.org`, and Antigravity and Gemini CLI `play.googleapis.com`. In the first version, nothing stopped such requests. The agents had an empty home folder and a fake key, and the model requests that were recorded went to the fake model, but nothing proves that no other request succeeded.

## What real agents taught us

Each of these contradicted the documentation, or was missing from it, and now has a regression test in `test/hosts.test.js`.

- **OpenCode 1.17.11 runs commands it finds in a skill, without asking**, when the user starts that skill as a command. For its own [commands](https://opencode.ai/docs/commands), OpenCode documents this feature and warns that it runs outside the permission flow and that you should only use sources you trust. For a skill that was written for another agent, it is a surprise. It takes everything between `!` and a backtick and the next backtick. So ``Prefer `assert_eq!` over `assert!` `` runs the word "over". Of 1,214 different public skills, 74 contain text that would run, and in 18 of them it is ordinary prose. SkillBridge writes such code spans with wider delimiters, which read the same and do not run.
- **Claude Code runs a block marked with three backticks and "!" wherever it stands**: in a list, in a sentence, on one line, even inside another code block. A space before the "!" stops it. SkillBridge had covered only blocks at the start of a line, and had left them in universal exports. Codex's review found the second part.
- **OpenCode and GitHub Copilot fill in `$ARGUMENTS`, `$1` and so on**, also in code blocks and in our notes. Copilot counts from `$0`, and both leave nothing where an argument is missing. The notes now avoid the literal form. A shell example that uses `$1` cannot be protected and is reported.
- **OpenCode 1.17.11 ignores `disable-model-invocation`.** Its V2 documentation describes the field. The guard text is needed. Gemini CLI ignores it as well.
- **Codex 0.180.0 never offered `update_plan`**, and says that `request_user_input` works only in Plan mode. Some models offer `request_user_input_async`. `spawn_agent` was missing for gpt-5.5. SkillBridge had taken these names from the source code; it now explains the tool and says "usually `spawn_agent`".
- **Codex ignores `disable-model-invocation` in `SKILL.md`**, and honours `policy.allow_implicit_invocation: false` in `agents/openai.yaml`.
- **Antigravity CLI 1.6.5 honours `disable-model-invocation`**, which its documentation does not mention. SkillBridge writes it and keeps the guard text as well. It also has a checklist tool, `update_steps`.
- **Gemini CLI and GitHub Copilot offer `ask_user` only in the terminal interface.** Gemini CLI had `write_todos` for one of four models. Both names are now suggested with a fallback. Gemini CLI has no command to start a skill; the model loads it with `activate_skill`.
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

- In 14,157 converted `SKILL.md` files, every edit outside the notes and frontmatter was a recorded tool rename, a wider code span delimiter or a space before the "!" of a load-time block. No OpenCode file contained text that OpenCode would run, unless it was written for OpenCode, and no universal file contained text that any of the known mechanisms would run.

These are checks of static analysis, not of behaviour.
