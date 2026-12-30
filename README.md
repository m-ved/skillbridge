<div align="center">

# SkillBridge

**One skill. Many coding agents.**

Move your agent skills between Claude Code, Codex, Cursor and five more,<br>without silently losing what makes them safe.

### [▶ Try SkillBridge in your browser](https://m-ved.github.io/skillbridge/)

Nothing to install, no account. Paste a public GitHub repository and see what changes.

[![CI](https://github.com/m-ved/skillbridge/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/m-ved/skillbridge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-2EA043.svg)](LICENSE)
[![Status: experimental](https://img.shields.io/badge/status-experimental%20v0.2-E8A23B.svg)](#what-is-tested-and-what-is-not)

![25-second video: a deploy skill says "only when I ask". Copied to Codex, the rule is ignored and the skill is offered to the AI. Converted with one SkillBridge command, it is hidden until you ask.](https://raw.githubusercontent.com/m-ved/skillbridge/refs/heads/media/skillbridge.gif)

</div>

## Try it

**In your browser:** open the **[SkillBridge Playground](https://m-ved.github.io/skillbridge/)**, choose your agents, read every change, and download the result.

<a href="https://m-ved.github.io/skillbridge/">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/m-ved/skillbridge/refs/heads/media/playground-dark.png">
  <img alt="The SkillBridge Playground: a field for a public GitHub repository, the agents to convert for, and an example where 2 skills for 3 platforms make 6 conversions, 5 ready and 1 to review." src="https://raw.githubusercontent.com/m-ved/skillbridge/refs/heads/media/playground-light.png">
</picture>
</a>

<details>
<summary>See how it shows the changes to one skill</summary>
<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/m-ved/skillbridge/refs/heads/media/playground-changes-dark.png">
  <img alt="The page of one skill, converted from Claude Code to Codex. It lists what was kept and what to know, and shows the files before and after, side by side." src="https://raw.githubusercontent.com/m-ved/skillbridge/refs/heads/media/playground-changes-light.png">
</picture>

</details>

It runs the same code as the command line, inside your browser. No server of ours sees what you enter; your browser asks GitHub directly. [How it works](docs/playground.md)

**In your terminal:** this changes nothing on your computer.

```bash
npx github:m-ved/skillbridge inspect obra/superpowers/skills
```

## The problem

A **skill** is a `SKILL.md` file that teaches a coding agent a task, such as "review my code" or "publish a release". Many agents read the same file format, so copying a skill from one to another looks like it works.

But each agent has its own settings and tool names, and it usually **ignores what it does not know, without telling you**:

![Copying a deploy skill from Claude Code to Codex loses the setting "only when I ask", so the agent may deploy on its own. Converting it with SkillBridge moves the setting to where Codex looks, so the skill stays hidden until you ask.](docs/assets/copy-vs-convert.svg)

This is not rare. About **1 in 8** of the public skills we looked at (204 of 1,579) use this "only when I ask" setting.

## What SkillBridge does

It rewrites the skill for the agent you choose, and shows you every change:

![Shortened terminal output: SkillBridge converts a skill for Codex, writes the manual-only setting to agents/openai.yaml, and reports what could not be transferred.](docs/assets/terminal-demo.svg)

| In your skill | What happens to it |
| --- | --- |
| 🔒 "Only run when I ask" | Kept, in the form the new agent understands. If it has none, you get a warning. |
| 🛠️ Names of tools | Renamed if the new agent has the same tool. Otherwise a short note explains what to use. |
| 🔑 Permission to run commands without asking | **Never** passed on. The new agent asks you again. |
| 🧩 Links to other skills | Checked. You are told if one is missing. |
| ⚠️ Text that another agent would run as a command | Made harmless. It still reads the same. |

It runs on your computer. **No AI, no account, no API key, no telemetry.**

## Use it in three steps

You need [Node.js](https://nodejs.org/) 20 or later and Git.

**1. Look.** What does this skill need, and how would each agent cope?

```bash
npx github:m-ved/skillbridge inspect ./my-skill
```

**2. Convert.** The result goes to a new folder. Your original is not touched.

```bash
npx github:m-ved/skillbridge convert ./my-skill --targets codex,cursor
```

**3. Review and copy.** Read the result, then copy it to your agent's skill folder. This lists the folders:

```bash
npx github:m-ved/skillbridge targets
```

`./my-skill` can also be a folder with many skills, or a GitHub repository such as `owner/repo/skills`.

<details>
<summary>Install it, so that you can just type <code>skillbridge</code></summary>

```bash
npm install -g git+https://github.com/m-ved/skillbridge.git#v0.2.0
```

SkillBridge is not on npm yet.

</details>

<details>
<summary>See a real conversion, line by line</summary>

This is the [example release skill](examples/claude-code/release-kit/skills/ship-release/SKILL.md) from the picture above. Lines with `-` are removed and lines with `+` are added:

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

## Which agents?

| Agent | "Only when I ask" stays in force | Checked in the real agent |
| --- | --- | --- |
| Claude Code | ✅ yes | ✅ 2.1.358 |
| Codex | ✅ yes | ✅ 0.180.0 |
| Antigravity | ✅ yes | ✅ CLI 1.6.5 |
| GitHub Copilot | ✅ yes | ✅ CLI 1.0.129 |
| Pi | ✅ yes | ✅ 1.12.0 |
| OpenCode | ⚠️ as a written reminder | ✅ 1.17.11 |
| Gemini CLI | ⚠️ as a written reminder | ✅ 0.74.1 |
| Cursor | ⏳ set, but not checked | ⏳ not yet |
| Agent Skills (universal) | ⚠️ as a written reminder | one version for all agents |

You can convert from any of them to any other. A *written reminder* is a sentence in the skill. The agent can ignore it, so SkillBridge warns you.

## What is tested, and what is not

**Tested:** we started seven real agents, connected them to a stand-in for the AI model, and looked at what they would have sent to it. Did they find the right skills? Did "only when I ask" hold? Did anything run that should not? All **146 checks passed**. We also converted **1,573 of 1,579** public skills and accounted for every edit.

**Not tested yet:** what a real AI model does with a converted skill. "Ready" means that we found no problem, not that the skill will behave the same. That is why this is version 0.2 and called experimental.

[How we tested, with every limit](docs/compatibility.md)

## Questions

**Is this an installer?** No. Tools like [`npx skills`](https://github.com/vercel-labs/skills) copy a skill to the right folder. SkillBridge changes what is *inside*, so that it makes sense there. Use both. [More alternatives](docs/landscape.md)

**Does it run anything from the skill?** Never. It only reads and writes text.

**Is a converted skill safe?** SkillBridge is not a virus scanner. Read a skill before you give it to an agent, converted or not. [Security](SECURITY.md)

**What can it not convert?** Hooks, MCP servers, subagent definitions, and files outside the skill's folder. Hooks inside a skill and links to outside files are reported.

**Can it be wrong?** Yes. It looks for patterns, so it can miss unusual wording and raise false alarms. [Tell us](https://github.com/m-ved/skillbridge/issues/new/choose) when it does.

<details>
<summary>All commands and options</summary>

| Command | What it does |
| --- | --- |
| `inspect <source>` | Shows what a skill needs, and what every agent makes of it |
| `diff <source> --target codex` | Shows the changes without writing anything |
| `convert <source> --targets codex,cursor` | Writes the converted skills and a report |
| `validate <source>` | Checks a skill against the [Agent Skills](https://agentskills.io/specification) specification |
| `targets` | Lists the agents and their skill folders |

`--targets all` converts for every agent. `--strict` writes nothing if anything needs a look, which suits automatic checks. `--dry-run` never writes. `--json` prints a report for programs. `--help` lists the rest.

</details>

## Help out

Agents change all the time, and you probably know yours better than we do.

- 🐛 [Report a skill that converts badly](https://github.com/m-ved/skillbridge/issues/new/choose). It is the most useful thing you can do.
- 🔧 [Update an agent's file](docs/adapters.md). Each is one small file, mostly a list of names.
- 🗺️ [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [How it works inside](docs/architecture.md) · [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE), for SkillBridge and its examples. Converted skills retain their original licenses; conversion does not grant redistribution rights. SkillBridge copies available license files and reports restrictive licenses. This project is independent and is not affiliated with the supported agent providers.
