# SkillBridge

**Write an agent skill once. Take it to every coding agent, and know exactly what changes on the way.**

[![CI](https://github.com/m-ved/skillbridge/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/m-ved/skillbridge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

SkillBridge is a local command line tool that converts agent skills between Claude Code, Codex, Cursor, OpenCode, Antigravity, Gemini CLI, GitHub Copilot and Pi. It needs no account, no API key and no model, and it sends no telemetry.

> **Experimental, 0.2.** The conversion is checked in seven real agents, up to the point where a model would take over. How real models behave with converted skills has **not** been tested yet.

## The problem

All of these agents read the same `SKILL.md` format, so a copied skill *loads*. What it *says* often does not carry over:

- **Safety settings vanish.** `disable-model-invocation: true` marks a skill such as "deploy" as manual only. Codex, Gemini CLI and OpenCode 1.x ignore it, so the model may start the skill by itself. 204 of 1,579 public skills that we looked at use this setting.
- **Tools have other names.** `AskUserQuestion` and `AskQuestion` exist in one agent each.
- **Placeholders stay empty.** In most agents nothing fills in `$ARGUMENTS` or `${CLAUDE_SKILL_DIR}`.
- **Harmless text can run.** Some agents execute text in a skill that is plain prose in another.

SkillBridge translates what has an equivalent, explains the rest to the agent in a short note, and tells you what was lost.

## Try it

You need Node.js 20 or later and Git. SkillBridge is not on npm yet, so install it from this repository:

```bash
npm install -g git+https://github.com/m-ved/skillbridge.git#v0.2.0
```

The examples below use the skills in this repository, so clone it to follow along:

```bash
git clone https://github.com/m-ved/skillbridge.git
cd skillbridge

# What does a skill rely on, and how would each agent cope?
skillbridge inspect examples/claude-code/release-kit

# Preview the changes for one agent
skillbridge diff examples/claude-code/release-kit --target codex

# Write converted skills to a new folder
skillbridge convert examples/claude-code/release-kit --targets codex,cursor --output converted
```

It also reads GitHub repositories, without checking anything out: `skillbridge inspect owner/repo/skills@ref`.

Nothing is ever installed for you. Review the output, then copy the skill folders you want into the agent's skill folder, which `skillbridge targets` lists.

## Before and after

[`ship-release`](examples/claude-code/release-kit/skills/ship-release/SKILL.md) is a manual-only skill for Claude Code. For Codex, `diff` shows:

```diff
--- ship-release/SKILL.md
+++ codex/ship-release/SKILL.md
@@ -1,11 +1,19 @@
 ---
 name: ship-release
 description: Tag and publish a release after the checks pass.
-argument-hint: "[version]"
-disable-model-invocation: true
-allowed-tools: Bash(git *) Read
-version: 1.0
+metadata:
+  version: "1.0"
 ---
+
+<!-- skillbridge:begin -->
+**Compatibility notes** (converted from Claude Code for Codex)
+
+- `AskUserQuestion`: Claude Code's user-question tool. Use the equivalent here; if there is none, ask the user in your reply and wait for the answer.
+- `$ARGUMENTS`: replace with the text the user gave with the request. Ask if it is missing.
+- `${CLAUDE_SKILL_DIR}`: replace with the absolute path of the folder that holds this SKILL.md.
+- `/write-notes`: other skills. Codex writes them as `$write-notes`.
+<!-- skillbridge:end -->
+
 # Ship a release
 
 Release version: $ARGUMENTS
--- /dev/null
+++ codex/ship-release/agents/openai.yaml
@@ -0,0 +1,2 @@
+policy:
+  allow_implicit_invocation: false
```

- The manual-only setting moved to the file where Codex looks for it.
- Codex has no dependable name for a question tool, so the text stays and a note explains it.
- The permission grant, `allowed-tools`, was left out on purpose. Grants never cross from one agent to another.
- A skill that needs no change is copied byte for byte.

## Platform support

| Platform | Tool names | Manual-only setting | Checked in the real agent |
| --- | --- | --- | --- |
| Claude Code | yes | native | yes, 2.1.358 |
| Codex | few, they depend on the model | native, `agents/openai.yaml` | yes, 0.180.0 |
| OpenCode | yes | native in V2, plus guard text | yes, 1.17.11 |
| Antigravity | yes | native, plus guard text | yes, CLI 1.6.4 |
| Gemini CLI | yes | guard text | yes, 0.74.1 |
| GitHub Copilot | yes | native | yes, CLI 1.0.129 |
| Pi | file and shell tools | native | yes, 1.12.0 |
| Cursor | yes | native | not yet |
| Agent Skills (universal) | none, by design | guard text | not applicable |

Every platform works as a source and as a target. *Guard text* is a written instruction not to start the skill unasked. An agent can ignore it, so SkillBridge reports it as a warning.

## Evidence

"Checked in the real agent" means that the installed agent was started against a fake model on the same machine. We recorded what it would have sent to a real one: which skills it offers, whether manual-only skills stay hidden, which tools exist, and whether anything runs that should not.

| What | Result |
| --- | --- |
| Checks in seven real agents, offline | 146 passed, 0 failed |
| Public skills converted for nine targets | 1,573 of 1,579 |
| Converted files with an edit that is not accounted for | 0 of 14,157 |
| Universal results accepted by the specification's validator | 680 of 680 |
| Tests in CI on Linux, macOS and Windows | 223, of which 1 to 4 are skipped depending on the system |

[docs/compatibility.md](docs/compatibility.md) has versions, methods and every known limit. `npm run verify:hosts` repeats the agent checks on your Mac.

## Limitations

- **Model behaviour is untested.** "Ready" means that no known problem was found, not that a model will do the same thing.
- Findings come from pattern matching. Unusual wording is missed, and some findings are false alarms.
- Hooks, MCP servers, subagent definitions and commands outside a skill are not converted. Skills with hooks are reported.
- Files outside a skill's folder are reported, not bundled. Scripts are copied unchanged.
- It is not a security scanner. Read [SECURITY.md](SECURITY.md) before you convert skills that you do not trust.

## Not an installer

[`npx skills`](https://github.com/vercel-labs/skills) and similar tools answer "where does this skill go?" and copy it there. SkillBridge answers "what has to change for it to work there?" They work well together: convert, review, install. [docs/landscape.md](docs/landscape.md) compares related projects, including cases where you should use one of them instead.

## Commands

| Command | Purpose |
| --- | --- |
| `inspect <source>` | Origin, requirements, dependencies, license, and findings for every target |
| `diff <source> --target <t>` | Unified diff of `SKILL.md` and any generated file |
| `convert <source>` | Write `<output>/<target>/<skill>/` and `conversion-report.json` |
| `validate <source>` | Check against the Agent Skills specification |
| `targets` | Supported platforms and their skill folders |

`convert --strict` fails, and writes nothing, when anything needs review, which suits CI. `--dry-run` never writes. `--json` prints the full report. `skillbridge --help` lists every option.

## Contribute

Agents rename tools and change settings all the time, so the most useful help is also the easiest: keep one platform file correct. Each is a small data file with links to its sources.

- [Report a skill that converts badly, or a platform that changed](https://github.com/m-ved/skillbridge/issues/new/choose)
- [CONTRIBUTING.md](CONTRIBUTING.md) and the [platform guide](docs/adapters.md)
- [Roadmap](ROADMAP.md) · [Architecture](docs/architecture.md) · [Decisions](docs/decisions.md) · [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE), for SkillBridge and its examples. A converted skill keeps its own license, and converting it does not give you permission to redistribute it. SkillBridge copies the license file it finds and warns about restrictive ones, but it cannot give legal advice. This project is not affiliated with any of the products it supports.
