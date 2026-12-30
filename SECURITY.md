# Security

## Threat model

A skill is untrusted input twice: its files are read by SkillBridge, and its instructions are later read by an agent that can act on your machine. SkillBridge protects the first step. **It cannot make the second one safe.**

## What SkillBridge does

- It never runs scripts, hooks or commands from a skill.
- It reads GitHub repositories over HTTPS from Git objects, without a checkout, submodules, hooks or filters.
- It refuses symlinks, special files, paths that leave the skill or are unsafe on some systems, names that collide on macOS and Windows, and skills over 50 MiB or 1,000 files.
- It parses YAML strictly and limits alias expansion.
- It writes only to a new folder that you choose, and never installs or overwrites.
- It never transfers permission grants to another agent, and reports every restriction or hook that a target will not enforce.
- It leaves out files that usually hold credentials, and masks recognised tokens in the frontmatter copied to the report.
- It neutralises control characters before printing.

## What it reports, as an aid to review

Invisible and bidirectional characters, recognised credential formats, downloads piped into an interpreter, and bundled scripts.

**These checks are not a malware scan.** They do not detect prompt injection written in plain language, malicious scripts, or credentials in unknown formats. "Ready" is about compatibility, never about safety. Read a skill before you give it to an agent.

Reports contain the skill's frontmatter, file names and findings. Review a report before you share it.

## Reporting a vulnerability

Use **Report a vulnerability** on the Security tab of the GitHub repository. Please do not open a public issue. Useful reports include a minimal skill that shows the problem. Fixes go into the latest version only.
