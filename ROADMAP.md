# Roadmap

What comes next, in order. Nothing here has a date. If you want to work on something, open an issue first, so that nobody does it twice.

## Next

1. **Test behaviour with real models.** Does an agent ask, stop and reach the next skill where a converted skill tells it to, and more often than with a plain copy? A pilot in three stages is [prepared](docs/pilot.md) and has not been run.
2. **Check Cursor.** It is the only supported agent that has not been checked. It needs a current command line, and probably an account.
3. **Bundle files from outside a skill's folder** when the skill links to them, with the links rewritten. This is the most common loss that is still only reported.
4. **Publish on npm**, once the points above have shown nothing serious.

5. **Publish the [playground](docs/playground.md)**, if the maintainer decides to. It works as a local preview: `npm run playground`.

## Good places to start

- **Compare a platform file with its product's current documentation.** They were all checked on 2026-12-29 and they age. See [docs/adapters.md](docs/adapters.md).
- **Run `npm run verify:hosts`** with a newer version of an agent and tell us what changed.
- **Try your own skills**, and report wrong or noisy findings. `host-path` is the most frequent finding and the least precise.
- **Check links in bundled documents.** So far only links in `SKILL.md` are checked.
- **Enforce the isolation of the agent checks on Linux.** It works on macOS only.

## Later, if people ask for it

- Commands and subagent definitions that belong to a skill.
- Project-specific tool names from a configuration file.
- An optional rewrite with a model, which shows a diff for review and never applies it by itself.

## Not planned

Installing and updating skills, a registry, telemetry, and translating hooks or MCP servers. Other tools do these well, see [docs/landscape.md](docs/landscape.md).
