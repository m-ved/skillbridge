# Changelog

This project follows [Semantic Versioning](https://semver.org). Before 1.0, minor versions may contain breaking changes.

## Unreleased

### Added

- The [playground](https://m-ved.github.io/skillbridge/): a web page around the same compiler. `npm run playground` runs it on your own computer. It shows reports and differences for public repositories and makes a ZIP. It is not part of the package.

### Changed

- The playground has a new design: one panel instead of cards, a ruled table of skills and platforms, and what needs a review directly above the comparison. It does the same as before.

## 0.2.0 (2026-12-30, pre-release)

### Added

- Collections: every skill in a folder or plugin, links between them, and `--skill` to choose.
- GitHub sources: `owner/repo[/path][@ref]` and URLs, with the exact commit in the report.
- `diff` command, `--universal`, `--json`, and a readable report by default.
- `disable-model-invocation` is kept on every target: natively, in Codex's `agents/openai.yaml`, or as guard text with a warning.
- Tool names, supported settings and skill folders for each target, with their sources.
- Findings for bundled documents, files outside the skill, missing skills, licenses, credentials, hidden characters and piped downloads.
- `npm run verify:hosts` checks converted skills in seven agents against a fake model, and records evidence. On macOS, the system enforces that they reach nothing else, and a canary proves it before every start.
- `npm run pilot` rehearses a small behaviour pilot in Codex. It has not been run with a real model.

### Changed

- Codex: `request_user_input` and `update_plan` are no longer written, because its sessions do not offer them. Antigravity: `disable-model-invocation` and `update_steps` are written. Cursor: `user-invocable` and `argument-hint` are kept. Gemini CLI and GitHub Copilot: `ask_user` is suggested, not asserted, and Copilot's own handling of `$ARGUMENTS` is taken into account.
- **Breaking:** the default target is `universal`, not all targets. Use `--targets all` for the old behaviour.
- **Breaking:** `inspect` and `convert` print text. Use `--json` for JSON, whose format is now `schemaVersion: 2`.
- **Breaking:** the library entry point exports `convert`, `inspect`, `validate` and `writeExport` instead of `compileSkill` and `inspectSkill`.
- Tools without a documented name on the target are explained in a note and no longer paraphrased in the text.
- Skills that need no change are copied byte for byte.
- A skill that was converted before keeps its notes, and its manual-only setting is recognised.
- `validate` reports every problem, including fields outside the specification.

### Security

- Load-time blocks of Claude Code are disarmed wherever they stand, and in universal exports too. Universal exports are safe against every known way in which a host runs text of a skill.
- Text that OpenCode would run while loading a skill is kept from running, in OpenCode and universal exports. Before, a harmless Cursor or Codex skill could run a command there.
- `writeExport` refuses targets, names and file paths that would leave the output folder. Before, a program that passed its own values could write elsewhere. The command line was not affected.

### Fixed

- The problems listed in [docs/audit-v0.1.md](docs/audit-v0.1.md).

## 0.1.0

First implementation: one local skill, Cursor and Claude Code tool names, nine similar outputs.
