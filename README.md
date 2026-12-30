<div align="center">

# SkillBridge

**One skill. Many coding agents.**

Convert platform-specific agent skills into portable, reviewable skills — without an AI model, API key or account.

[![CI](https://github.com/m-ved/skillbridge/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/m-ved/skillbridge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-2EA043.svg)](LICENSE)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-43853D.svg)](https://nodejs.org/)
[![Release status](https://img.shields.io/badge/status-experimental%20v0.2-E8A23B.svg)](#release-status)

[Quick start](#quick-start) · [How it works](#how-it-works) · [Platforms](#platform-support) · [Evidence](#validated-with-real-agents) · [Contribute](#contribute)

</div>

![A platform-specific SKILL.md passes through the SkillBridge compiler, producing reviewable exports for Claude Code, Codex, Cursor, OpenCode, Gemini CLI, Antigravity, GitHub Copilot, Pi and Universal.](docs/assets/skillbridge-flow.svg)

SkillBridge is an open-source, local compiler for [Agent Skills](https://agentskills.io/specification). It translates what has an equivalent, explains what does not, and reports every known compatibility gap. Your original skill stays unchanged.

| **9** conversion targets | **1,573** public skills converted | **146** offline agent checks passed |
| :---: | :---: | :---: |
| 8 coding agents + Universal | 14,157 generated exports | 7 installed agents checked |

> [!NOTE]
> **Experimental v0.2:** Discovery and translation have been checked with seven real agents using a local fake model. **Real-model behaviour is not yet tested.** Cursor has a conversion adapter but has not been host-tested.

## Quick start

Requires Node.js 20+ and Git. Install directly from GitHub (SkillBridge is not on npm yet):

```bash
npm install -g git+https://github.com/m-ved/skillbridge.git#main
```

Convert a local skill or collection:

```bash
skillbridge convert ./my-skill --targets codex,cursor --output ./converted
```

Inspect first, if you want to see exactly what might change:

```bash
skillbridge inspect ./my-skill
skillbridge diff ./my-skill --target codex
```

**Try a real example from this repository:**

```bash
git clone https://github.com/m-ved/skillbridge.git
cd skillbridge
skillbridge convert examples/claude-code/release-kit --targets codex,cursor --output converted
```

<details>
<summary>Prefer running from source, without a global install?</summary>

```bash
git clone https://github.com/m-ved/skillbridge.git
cd skillbridge
npm ci
node src/cli.js --help
```

Use `node src/cli.js` in place of `skillbridge` in the examples.

</details>

SkillBridge can read GitHub repositories at a ref without checking them out. For a reproducible import, pin the ref to a commit:

```bash
skillbridge inspect owner/repo/skills@COMMIT_SHA
```

After conversion, review the changes and use `skillbridge targets` to find the agent's skill directory. SkillBridge never installs skills for you.

## Why SkillBridge?

A shared `SKILL.md` format makes skills easy to copy, but not necessarily portable. Different agents interpret tool names, placeholders and permissions differently.

| When you copy a skill unchanged… | SkillBridge helps by… |
| --- | --- |
| Wrong tool names can break workflows | Mapping supported tool names and explaining alternatives |
| Manual-only settings can be ignored | Preserving native restrictions where supported; warning when only a written guard is possible |
| Host-specific variables can remain unresolved | Adding guidance for unsupported placeholders and references |
| Previously harmless text can become executable | Disarming known load-time command syntax during cross-platform conversion |

**Copying a skill moves its files. Converting a skill adapts its instructions.** SkillBridge complements installers such as [`npx skills`](https://github.com/vercel-labs/skills): convert → review → install. [Compare the alternatives](docs/landscape.md).

## How it works

1. **Inspect** the source: identify the platform, settings, tool references, bundled files and dependencies.
2. **Translate** using platform mappings; keep the author's text wherever possible and add notes for features without direct equivalents.
3. **Export** a new folder per target, preserving resources and reporting incompatibilities in `conversion-report.json`.
4. **Review** the changes with `diff` before installing or using any exported skill.

### A concrete example: Claude Code → Codex

Claude Code uses this setting to keep a release skill manual-only:

```yaml
disable-model-invocation: true
```

Codex reads the equivalent policy from `agents/openai.yaml` instead:

```yaml
policy:
  allow_implicit_invocation: false
```

SkillBridge generates that policy file, adapts references and refuses to transfer the original tool permission grants. Where no reliable tool equivalent exists, it adds instructions instead of inventing a tool name.

<details>
<summary><strong>See the actual generated diff</strong> — ship-release skill</summary>

From the bundled [Claude Code release kit](examples/claude-code/release-kit/skills/ship-release/SKILL.md):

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

</details>

## Platform support

| Platform | Manual-only settings | Offline host checks |
| --- | --- | --- |
| Claude Code | Native | ✅ 2.1.358 |
| Codex | Native policy file | ✅ 0.180.0 |
| OpenCode | Native in V2; written guard for tested version | ✅ 1.17.11 |
| Antigravity | Native + written guard | ✅ CLI 1.6.4 |
| Gemini CLI | Written guard | ✅ 0.74.1 |
| GitHub Copilot | Native | ✅ CLI 1.0.129 |
| Pi | Native | ✅ 1.12.0 |
| Cursor | Native mapping | ⏳ Host checks pending |
| Agent Skills (universal) | Written guard | — Portable format |

All nine targets can also be read as source formats. A written guard is an instruction, **not** an enforced permission boundary. See [compatibility evidence and known limitations](docs/compatibility.md).

## Validated with real agents

SkillBridge distinguishes valid files, skill discovery, translation and actual model behaviour. The offline compatibility harness starts installed agents against a fake local model, records what they would send, and checks skill discovery, tool mappings and known load-time command triggers.

| Evidence | Result |
| --- | ---: |
| Offline checks across 7 agent hosts | 146 passed · 0 failed |
| Public skills converted for all nine targets | 1,573 / 1,579 |
| Generated files with unexplained edits | 0 / 14,157 |
| Universal exports accepted by the reference validator | 680 / 680 |
| CI test cases across Linux, macOS and Windows | 223 (1–4 platform-specific skips) |

[View the full methodology](docs/compatibility.md) · [Reproduce offline host checks](docs/compatibility.md#how-the-check-works) · [Read the planned behaviour pilot](docs/pilot.md)

## Commands

| Command | What it does |
| --- | --- |
| `skillbridge inspect <source>` | Analyse requirements, dependencies, license and findings |
| `skillbridge diff <source> --target codex` | Preview changes without writing |
| `skillbridge convert <source> --targets codex,cursor` | Write converted skills and a report |
| `skillbridge validate <source>` | Validate against the Agent Skills specification |
| `skillbridge targets` | List supported targets and their skill directories |

<details>
<summary>Advanced options</summary>

- `--targets all` converts to every supported target.
- `--universal` adds the portable universal target.
- `--strict` writes nothing when anything needs review.
- `--dry-run` previews without writing.
- `--json` prints a machine-readable report.
- `--help` lists all options.

</details>

## Release status

SkillBridge is currently experimental. It does **not** claim identical behaviour across models or agents. Findings come from pattern matching, which can miss unusual wording and produce false alarms.

- Real-model behaviour and Cursor host discovery/translation remain untested.
- Hooks, MCP servers, subagent definitions and commands outside a skill are not converted. Hooks declared in a skill are reported.
- Files outside a skill's folder are reported, not bundled. Bundled scripts are copied unchanged.
- SkillBridge is not a malware scanner. Read [SECURITY.md](SECURITY.md) and review every skill before using it.

[Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)

## Contribute

Agent tools and settings change quickly. Help make skill portability better by trying your own skills, reporting translation problems or improving a platform adapter.

- [Report a conversion problem or a platform change](https://github.com/m-ved/skillbridge/issues/new/choose)
- [Read the contributor guide](CONTRIBUTING.md)
- [Add or improve a platform adapter](docs/adapters.md)
- [Explore the architecture](docs/architecture.md) and [design decisions](docs/decisions.md)

If SkillBridge saves you from rewriting a skill for another agent, consider starring the repository.

## License

[MIT](LICENSE), for SkillBridge and its examples. Converted skills retain their original licenses; conversion does not grant redistribution rights. SkillBridge copies available license files and reports restrictive licenses. This project is independent and is not affiliated with the supported agent providers.
