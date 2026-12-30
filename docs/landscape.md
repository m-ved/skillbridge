# Related projects

Reviewed on 2026-12-30 from their repositories. Corrections are welcome.

| Project | What it does well | What it leaves open | License |
| --- | --- | --- | --- |
| [SkCC](https://github.com/Nexa-Language/Skill-Compiler) | A skill compiler from research, with a typed intermediate form and output for four agents. Adds safety instructions. The only project here that measured real models, see below. | Rewrites the structure of the text for each model. Does not carry over manual-only settings or tool names. | MIT according to its README, no license file |
| [PRPM](https://github.com/pr-pm/prpm) | A registry with converters for skills, rules, commands and agents in many formats. Marks a conversion as lossy, with warnings and a score. | Works on the format. Does not explain tool names in the text. | MIT |
| [vercel-labs/skills](https://github.com/vercel-labs/skills) | Installs skills for more than 70 agents, with lock files, updates and search. | Copies skills; does not adapt them. | MIT |
| [rulesync](https://github.com/dyoshikawa/rulesync) | Generates rules, commands, MCP, hooks, permissions, subagents and skills for dozens of tools from one source. Detailed knowledge of frontmatter. Warns about features a tool lacks. | Does not translate tool names in skill instructions. | MIT |
| [acplugin](https://github.com/TokenRollAI/acplugin) | Converts whole Claude Code plugins to five platforms, including hooks, MCP and agents. | Claude Code as the only source. Settings a target lacks become HTML comments. | MIT (package.json) |
| [agent-skill-porter](https://github.com/skill-mill/agent-skill-porter) | Two-way sync between six agents. Converts argument placeholders, file references and load-time commands. | Does not translate tool names in instructions. | MIT (package.json) |
| [Ruler](https://github.com/intellectronica/ruler), [ai-rules](https://github.com/block/ai-rules), [dotagents](https://github.com/getsentry/dotagents) | Keep rules, MCP servers and skills of many agents in one place. | Copy or link skills; do not adapt them. | MIT; Apache-2.0; MIT |
| [pstack mirror](https://github.com/backnotprop/pstack) | A Cursor collection made portable by hand, with a mapping document per agent. | Manual work, for one collection. | MIT |
| [superpowers](https://github.com/obra/superpowers) | Skills written in terms of actions, with a tool table per agent. | Needs authors to write portably from the start. | MIT |
| [gstack](https://github.com/garrytan/gstack), [ECC](https://github.com/affaan-m/ECC), [cursor/plugins](https://github.com/cursor/plugins) | Large real collections. | Used here as test material. | MIT; MIT; per plugin |
| [anthropics/skills](https://github.com/anthropics/skills) | Reference skills with scripts and documents. | Used here as test material. | per skill, mostly Apache-2.0 |
| [Agent Skills](https://agentskills.io/specification) | The common format, and a reference validator. | Does not define tools, arguments or invocation policy. | Apache-2.0 |

## Is SkillBridge different enough?

Yes, in one place: **what the instructions depend on**. We found no other converter that reads the text to find which tools it names, which sibling skills it needs, and which files it expects outside its folder, and then explains that to the target. Reporting losses is not unique: PRPM, rulesync and acplugin warn about features that a target lacks. pstack and superpowers show that the need is real, because their maintainers write those mappings by hand.

An earlier version of this page said that no other tool reports what a target would ignore. That was wrong.

Use something else when:

- you want to install or update skills: use `skills`;
- you keep one set of rules, MCP servers and hooks for your own project: use rulesync;
- you are converting a whole Claude Code plugin, including hooks and MCP servers: use acplugin.

### SkCC

SkCC is the closest relative, and the [paper](https://arxiv.org/abs/2605.03353) is worth reading. It asks another question. SkCC rewrites a skill into the form that a model reads best. SkillBridge changes as little of the text as it can, and carries over what the new agent would ignore.

It reports more solved tasks after compiling: from 21.1% to 33.3% in Claude Code and from 35.1% to 48.7% in Kimi CLI. For Codex it is 11 instead of 10 of 26 tasks, without a test of significance, and for Gemini CLI there is next to no difference. Only tasks where both runs finished were compared, for example 22 of 89 in Claude Code. The paper does not mention repeated runs, and its scripts and records are not in the repository. We have not repeated any of it.

**SkillBridge has no such results at all.** Our [pilot](pilot.md) is prepared and has not been run.

## What we adopted

- From pstack and superpowers: explain host names in a short table instead of rewriting every sentence.
- From rulesync and pstack: `disable-model-invocation` belongs in Codex's `agents/openai.yaml`.
- From `skills`: record the exact commit of a source.
- From SkCC: compare against the plain copy, and in pairs.

No code or skill text was copied from these projects.

## Out of scope

Installing, updating, a registry, synchronising configuration, translating hooks or MCP servers, and rewriting scripts.
