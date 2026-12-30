# Related projects

Reviewed on 2026-12-29 from their repositories. Corrections are welcome.

| Project | What it does well | What it leaves open | License |
| --- | --- | --- | --- |
| [vercel-labs/skills](https://github.com/vercel-labs/skills) | Installs skills for more than 70 agents, with lock files, updates and search. | Copies skills; does not adapt them. | MIT |
| [rulesync](https://github.com/dyoshikawa/rulesync) | Generates rules, commands, MCP, hooks, permissions, subagents and skills for dozens of tools from one source. Detailed knowledge of frontmatter. | Does not translate tool names in skill instructions. Meant for configuration that you own. | MIT |
| [acplugin](https://github.com/TokenRollAI/acplugin) | Converts whole Claude Code plugins to five platforms, including hooks, MCP and agents. | Claude Code as the only source. Settings a target lacks become HTML comments. | MIT (package.json) |
| [agent-skill-porter](https://github.com/skill-mill/agent-skill-porter) | Two-way sync between seven agents. Converts argument placeholders, file references and load-time commands. | Does not translate tool names in instructions. | MIT (package.json) |
| [pstack mirror](https://github.com/backnotprop/pstack) | A Cursor collection made portable by hand, with a mapping document per agent. | Manual work, for one collection. | MIT |
| [superpowers](https://github.com/obra/superpowers) | Skills written in terms of actions, with a tool table per agent. | Needs authors to write portably from the start. | MIT |
| [gstack](https://github.com/garrytan/gstack), [ECC](https://github.com/affaan-m/ECC), [cursor/plugins](https://github.com/cursor/plugins) | Large real collections. | Used here as test material. | MIT; MIT; per plugin |
| [anthropics/skills](https://github.com/anthropics/skills) | Reference skills with scripts and documents. | Used here as test material. | per skill, mostly Apache-2.0 |
| [Agent Skills](https://agentskills.io/specification) | The common format, and a reference validator. | Does not define tools, arguments or invocation policy. | Apache-2.0 |

## Is SkillBridge different enough?

Yes, in one place: **the instructions**. Every converter above handles files and frontmatter. None reads the text to find which tools it depends on, which sibling skills it needs, or which files it expects outside its folder, and none reports what a target would silently ignore. pstack and superpowers show that the need is real, because their maintainers write those mappings by hand.

Use something else when:

- you want to install or update skills: use `skills`;
- you keep one set of rules, MCP servers and hooks for your own project: use rulesync;
- you are converting a whole Claude Code plugin, including hooks and MCP servers: use acplugin.

## What we adopted

- From pstack and superpowers: explain host names in a short table instead of rewriting every sentence.
- From rulesync and pstack: `disable-model-invocation` belongs in Codex's `agents/openai.yaml`.
- From `skills`: record the exact commit of a source.

No code or skill text was copied from these projects.

## Out of scope

Installing, updating, a registry, synchronising configuration, translating hooks or MCP servers, and rewriting scripts.
