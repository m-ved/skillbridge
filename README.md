# SkillBridge

**Compile an agent skill written for one coding agent so that it makes sense in another.**

The [Agent Skills](https://agentskills.io/specification) format is shared by many agents, so a `SKILL.md` written for Claude Code or Cursor usually *loads* elsewhere. What it *says* often does not carry over:

- It names tools the other agent does not have (`AskUserQuestion`, `AskQuestion`).
- It relies on placeholders that nothing fills in (`$ARGUMENTS`, `${CLAUDE_SKILL_DIR}`).
- It sets options the other agent ignores. The worst case is `disable-model-invocation: true`, which marks a skill such as "deploy" as *manual only*. Codex ignores it in `SKILL.md`, so the agent may start the skill by itself.

SkillBridge translates what has a documented equivalent, explains the rest to the agent in a short note, and tells you what was lost.

> **Status: 0.2, experimental.** SkillBridge analyses text. It does not run skills, and "ready" means that no known problem was found, not that a model will behave the same.

## How it differs from an installer

[`npx skills`](https://github.com/vercel-labs/skills) and similar tools answer "where does this skill go?" and copy it there. SkillBridge answers "what has to change for it to work there?" and writes the result to a folder for you to review. Use both: convert, review, then install. [docs/landscape.md](docs/landscape.md) compares the alternatives, including cases where you should use one of them instead.

## Before and after

[`ship-release`](examples/claude-code/release-kit/skills/ship-release/SKILL.md) is a manual-only Claude Code skill. `skillbridge diff examples/claude-code/release-kit --target codex` shows, for Codex:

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

The manual-only setting moved to the file where Codex looks for it. Codex has no dependable name for a question tool, so the text stays and a note explains it. The permission grant (`allowed-tools`) was deliberately not transferred. A skill that needs no changes is copied byte for byte.

## Install

Requires Node.js 20 or later, and `git` for GitHub sources. SkillBridge is not on npm yet, so run it from a clone:

```bash
git clone <this repository>
cd skillbridge
npm ci
npm link      # optional: puts `skillbridge` on your PATH
```

Without `npm link`, write `node src/cli.js` instead of `skillbridge`.

## Use

```bash
# What does this skill rely on, and how would each agent cope?
skillbridge inspect ./my-skill

# Preview the edits for one target
skillbridge diff ./my-skill --target codex

# Convert a folder of skills
skillbridge convert ./skills --targets codex,cursor,antigravity --output ./converted

# Convert a GitHub repository, pinned to a commit
skillbridge convert owner/repo/skills@<commit> --universal
```

| Command | Purpose |
| --- | --- |
| `inspect <source>` | Origin, requirements, dependencies, license, and findings for every target |
| `diff <source> --target <t>` | Unified diff of `SKILL.md` and any generated file |
| `convert <source>` | Write `<output>/<target>/<skill>/` and `conversion-report.json` |
| `validate <source>` | Check against the Agent Skills specification |
| `targets` | Supported platforms and their skill folders |

`convert --strict` fails, and writes nothing, when anything needs review, which suits CI. `--dry-run` never writes. `--json` prints the full report. `skillbridge --help` lists every option.

SkillBridge never installs anything. To use a result, copy the skill folders you want into the target's skill folder.

## Platform support

| Platform | Tool names | Manual-only setting | Checked in the real agent |
| --- | --- | --- | --- |
| Agent Skills (universal) | none, by design | guard text | not applicable |
| Claude Code | yes | native | discovery and translation |
| Codex | few, they depend on the model | native, `agents/openai.yaml` | discovery and translation |
| OpenCode | yes | native in V2, plus guard text | discovery and translation |
| Antigravity | yes | native, plus guard text | discovery and translation |
| Gemini CLI | yes | guard text | discovery and translation |
| GitHub Copilot | yes | native | discovery and translation |
| Pi | file and shell tools | native | discovery and translation |
| Cursor | yes | native | not yet |

Every platform can be read as a source as well. *Guard text* is an instruction in the description and body. An agent can ignore it, so SkillBridge reports it as a warning. *Checked* means that the installed agent, connected to a fake model, offered the right skills and tools (`npm run verify:hosts`). **How a real model behaves with a converted skill is untested for every platform.** [docs/compatibility.md](docs/compatibility.md) has versions, evidence and limits.

## Limitations

- Findings come from pattern matching. Unusual wording is missed, and some findings are false alarms.
- Hooks, MCP servers, subagent definitions and commands outside a skill are not converted. Skills that use hooks are reported.
- Files outside a skill's folder are reported, not bundled.
- Scripts are copied unread by any interpreter and unmodified. A script that calls one host's command line still does.
- It is not a security scanner. Read [SECURITY.md](SECURITY.md) before converting skills you do not trust.

## Contribute

Agents change their tools and settings often, so the most useful contribution is keeping one platform file correct. Each is a small data file with links to its sources; start with [docs/adapters.md](docs/adapters.md). A real skill that converts badly also makes a good issue.

[CONTRIBUTING.md](CONTRIBUTING.md) · [Architecture](docs/architecture.md) · [Decisions](docs/decisions.md) · [Project state](STATE.md) · [Changelog](CHANGELOG.md)

## License

MIT, for SkillBridge and its examples. A converted skill keeps its own license, and converting it does not give you permission to redistribute it. SkillBridge copies the license file it finds and warns about restrictive ones, but it cannot give legal advice. This project is not affiliated with any of the products it supports.
