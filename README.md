# SkillBridge

**Turn platform-specific agent skills into portable workflows.**

Skills should not be trapped in a single coding agent. SkillBridge is a conservative, local-first compiler for translating agent skills into the open [Agent Skills specification](https://agentskills.io/specification), with transparent compatibility diagnostics.

> **Experimental v0.1.** This is a static converter, not a guarantee of runtime equivalence. Review the generated report before using exports.

## Why SkillBridge?

Existing skill installers answer: “Where should this skill be installed?”

SkillBridge is tackling a different problem: “What must change so this skill makes sense on another agent, and what cannot be translated reliably?”

- Parse real YAML frontmatter and validate Agent Skills metadata.
- Map recognized Claude Code and Cursor tool references to portable capabilities.
- Preserve bundled references, scripts and assets byte-for-byte.
- Generate one universal package and optional per-host variants.
- Report omitted permission, invocation and runtime metadata instead of silently granting it.
- Warn when known host-specific paths, commands, argument substitution, model identifiers or automation features remain.
- No hosted service, API key, automatic installation, or execution of input skills.

## Quick start

Requires Node.js 20+ and npm.

```bash
git clone <your-fork-or-local-repository-url>
cd skillbridge
npm ci

# Inspect a sample skill
node src/cli.js inspect examples/cursor/review-loop --source cursor

# Preview conversion (writes nothing)
node src/cli.js convert examples/cursor/review-loop \
  --source cursor --targets universal,codex,claude-code --dry-run

# Export to a NEW directory whose parent already exists
node src/cli.js convert examples/cursor/review-loop \
  --source cursor --targets universal,codex,claude-code --output ./dist

# Verify the generated metadata
node src/cli.js validate dist/universal/review-loop
```

After installing dependencies, `npm link` (optional) exposes the `skillbridge` executable.

## Before / after

Source Cursor instructions:

```md
Use AskQuestion if the acceptance criteria are unclear.
Use the Task tool for independent review only if delegation is authorized.
```

Converted universal instructions:

```md
Use the available user-question mechanism if the acceptance criteria are unclear.
Use the authorized subagent interface for independent review only if delegation is authorized.
```

SkillBridge preserves the skill's purpose without assuming identical tool schemas. It does **not** replace an unavailable capability with an invented API call.

## Output layout

```text
dist/
├── universal/
│   └── review-loop/
│       └── SKILL.md
├── codex/
│   └── review-loop/
│       └── SKILL.md
├── claude-code/
│   └── review-loop/
│       └── SKILL.md
└── conversion-report.json
```

The report includes changes, unresolved constraints, omitted frontmatter, source detection and SHA-256 provenance for input files. Use it to review the conversion. **The report may include sensitive source metadata; keep it private unless reviewed.**

Outputs are staged for manual review and import. SkillBridge does not write to your agent's configuration directories.

## Compatibility matrix

| Agent | Input recognition | Semantic instruction mapping | Export |
| --- | --- | --- | --- |
| Agent Skills (universal) | Explicit source | Already portable | Yes |
| Cursor | Path/signatures or explicit source | Initial tool mapping | Yes |
| Claude Code | Path/signatures or explicit source | Initial tool mapping | Yes |
| OpenAI Codex | Path or explicit source | Metadata normalization only | Yes |
| Google Antigravity | Path or explicit source | Metadata normalization only | Yes |
| OpenCode | Path or explicit source | Metadata normalization only | Yes |
| Gemini CLI | Path or explicit source | Metadata normalization only | Yes |
| GitHub Copilot | Path or explicit source | Metadata normalization only | Yes |
| Pi | Path or explicit source | Metadata normalization only | Yes |

Every export remains an Agent Skills package. Per-host variants add capability guidance, not native plugin manifests. Runtime validation in host agents is not implemented.

## CLI

| Command | Purpose |
| --- | --- |
| `skillbridge inspect <path>` | Detect source platform and list issues |
| `skillbridge convert <path> --output <new-dir>` | Export portable skill variants |
| `skillbridge convert <path> --dry-run` | Preview conversion |
| `skillbridge convert <path> --strict --output <new-dir>` | Refuse exports with diagnostics |
| `skillbridge validate <path>` | Validate required metadata and directory name |
| `skillbridge targets` | List recognized export targets |

Pass `--source` to override auto-detection and `--targets` with a comma-separated list to control output.

## How it works

```text
Input skill + resources
         |
         v
Parse & validate YAML --- inspect resources
         |
         v
Source adapter ---> portable instructions + unresolved diagnostics
         |
         v
Universal package ---> host-specific guidance ---> exports + report
```

The compiler is deliberately rule-based and deterministic. Full semantic equivalence and automated agent-runtime tests are future work.

## Roadmap

- [x] Single-skill local CLI
- [x] Explicit compatibility diagnostics and provenance
- [x] Initial Cursor and Claude Code source adapters
- [x] Portable format exports and resource preservation
- [ ] Batch conversion of skill collections and cross-skill dependencies
- [ ] Native target adapter manifests, commands and subagent schemas
- [ ] Safe hook translation with explicit opt-in
- [ ] GitHub source fetching with license checks and pinned revisions
- [ ] Conversion conformance fixtures for real-world, permissively licensed skills
- [ ] Capability-aware runtime test harness and conversion quality metrics
- [ ] Optional, auditable semantic rewriting using a user-selected model

## Develop

```bash
npm ci
npm run check
npm test
```

We welcome small, tested adapters. See [CONTRIBUTING.md](CONTRIBUTING.md), [architecture](docs/architecture.md) and [security policy](SECURITY.md).

SkillBridge builds on the open Agent Skills specification and the idea that agent-specific workflows can be adapted across hosts. Projects such as pstack's standalone mirror demonstrate why portability matters. SkillBridge is an independent project, not affiliated with any coding agent or skill framework.

## License

MIT for SkillBridge's own code and examples. Source skills retain their own license and attribution requirements; conversion does not grant permission to redistribute them.
