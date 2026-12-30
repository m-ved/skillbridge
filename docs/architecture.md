# Design and architecture

## Compiler contract

A source directory contains one SKILL.md file and optional resources. The compiler validates basic Agent Skills frontmatter, inventories regular files, and detects or accepts an explicit source-platform tag.

1. **Parse:** YAML frontmatter becomes structured metadata with an independent Markdown body. Reject invalid names, duplicate keys, invalid required types and excessive alias expansion.
2. **Normalize:** Retain portable fields; record unsupported fields separately. Map only recognized source tool tokens to capability-language descriptions. Fenced code remains unchanged.
3. **Diagnose:** Report unresolved host paths, slash commands, model identifiers, dynamic arguments, interpolation and known automation references. Diagnostics are heuristic, not exhaustive.
4. **Export:** Render valid portable SKILL.md metadata for requested targets, add platform guidance, and copy resources without executing them. Export to a new directory, never modify the input.
5. **Report:** Record SHA-256 input hashes, selected source evidence, target variants, applied rule counts, omitted host-specific metadata, and diagnostics.

## Extending adapters

- Source adapters belong in a source-specific mapping table.
- Prefer explicit tokens with narrow matching, preserving code examples and source intent.
- Add a test fixture for every new mapping.
- Preserve unresolved semantics in diagnostics; do not fake host capability parity.
- Keep permission changes, hooks, and model substitutions reviewable and off by default.

## What the next architecture needs

Move from lexical mappings to a typed capability intermediate representation with source spans, target support levels, and explicit fallback policy. Add dependency discovery across skills, an asset/reference graph, license provenance, and a native emitter per coding agent. Introduce runtime conformance tests before labeling a conversion verified.

Potential future capability layers:

- User clarification and approvals
- File inspection and edits
- Shell and web access
- Task tracking
- Subagent spawn, join, cancellation and limits
- Model selection and fallback
- Hooks and lifecycle events
- Skill invocation and command routing

Adapting these layers requires verified host APIs and permission models. No universal runtime behavior should be claimed solely from a successful Markdown rewrite.

## References

- https://agentskills.io/specification — open Agent Skills format
- https://github.com/cursor/plugins/tree/main/pstack — example of platform-first workflows and adaptation documentation
- https://github.com/backnotprop/pstack — independent portable mirror
