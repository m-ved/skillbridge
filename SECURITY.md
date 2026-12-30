# Security

## Threat model

A skill is untrusted input twice: its files are read by SkillBridge, and its instructions are later read by an agent that can act on your machine. SkillBridge protects the first step. **It cannot make the second one safe.**

## What SkillBridge does

- It never runs scripts, hooks or commands from a skill.
- It reads GitHub repositories over HTTPS from Git objects, without a checkout, submodules, hooks or filters.
- It refuses symlinks, special files, paths that leave the skill or are unsafe on some systems, names that collide on macOS and Windows, and skills over 50 MiB, 1,000 files, or 1 MiB of `SKILL.md`.
- It parses YAML strictly and limits alias expansion.
- It writes only to a new folder that you choose, and never installs or overwrites. The library function `writeExport` enforces this for any input, not only for the output of `convert`.
- It disarms text that Claude Code or OpenCode would run while loading a skill, without changing what it says. OpenCode documents that it does this outside its permission flow. It can also hit ordinary prose; see [docs/compatibility.md](docs/compatibility.md). A skill that stays on its own platform is not changed.
- It never transfers permission grants to another agent, and reports every restriction or hook that a target will not enforce.
- It leaves out files that usually hold credentials, and masks recognised tokens in the report.
- It neutralises control characters before printing.

## What it reports, as an aid to review

Text files are scanned up to their first 1 MiB; longer ones are reported.

Invisible and bidirectional characters, recognised credential formats, downloads piped into an interpreter, and bundled scripts.

**These checks are not a malware scan.** They do not detect prompt injection written in plain language, malicious scripts, or credentials in unknown formats. "Ready" is about compatibility, never about safety. Read a skill before you give it to an agent.

Reports contain the skill's frontmatter, file names and findings. Review a report before you share it.

## Reporting a vulnerability

Use **Report a vulnerability** on the Security tab of the GitHub repository. Please do not open a public issue. Useful reports include a minimal skill that shows the problem. Fixes go into the latest version only. This is a small volunteer project without a bounty.

A weakness in one of the supported agents should go to that project, by its own rules. Some of them do not accept reports written by a language model.
