# Architecture

![A SKILL.md passes through SkillBridge, which maps tools and settings, adapts references and reports gaps, and becomes exports for nine targets.](assets/skillbridge-flow.svg)

```text
local folder ─┐
              ├─> tree ──> skills ──> IR ──> emit(target) ──> files + report
GitHub commit ┘   sources/  ir.js    ir.js   emit.js           compile.js
                               ▲               ▲
                               └─ platforms/*.js ─┘
```

| Part | Responsibility |
| --- | --- |
| `src/sources/` | One read-only `Tree` interface over a folder or a Git commit. Nothing later knows which it was. |
| `src/ir.js` | Finds skills, collects their files under limits, and builds the intermediate representation. |
| `src/analysis/` | Pure functions over text: origin, tools, placeholders, references, license, security. |
| `src/platforms/` | One data file per platform, used both to read skills written for it and to write skills for it. |
| `src/emit.js` | Turns IR and one target into files, changes and diagnostics. All target decisions are here. |
| `src/disarm.js` | Keeps text from being run by hosts that execute commands while loading a skill. |
| `src/compile.js` | Public operations, the report, and writing to disk. |
| `src/cli.js`, `report.js`, `diff.js` | Terminal interface. |
| `playground/`, `scripts/playground/` | A web page around the unchanged compiler, see [playground.md](playground.md). |
| `scripts/compat/` | Checks converted skills in installed agents, see [compatibility.md](compatibility.md). |

## Intermediate representation

`Skill` in `src/ir.js` is the full definition. The IR records what a skill *needs*, independent of any target:

- **Policy**: who may start the skill, arguments, file scope, permission grants and restrictions, model, forked context, hooks.
- **Tools**: every reference with its capability, position, and kind: a mention, inside code, or a call.
- **Substitutions**: placeholders and load-time commands.
- **Dependencies**: sibling skills, and skills that are not in the source.
- **Files** with SHA-256, **license**, **origin** with evidence, and **diagnostics** that hold for every target.

A capability (`ask-user`, `delegate`, `shell`) is the meeting point between platforms. Adding a platform means mapping its tool names to capabilities, never to another platform.

## Rules the emitter follows

1. **Copy byte for byte** when nothing has to change. That includes a skill for its own platform, unless it uses settings that the platform ignores.
2. **Rename a tool only when it is safe**: the target documents a name, the reference is a plain mention, and the sentence is not about a named host. Otherwise leave the text and add a note.
3. **Keep a setting natively if the target has it. Otherwise turn it into an instruction. Always report it.**
4. **Never transfer a permission grant to another host.** Restrictions are carried over as instructions.
5. **Validate every output before returning it.** An invalid result is an internal error, never a file.

Notes sit between `skillbridge:begin` and `skillbridge:end` comments, and a second conversion keeps them, with a warning: a restriction may exist only there.

## Diagnostics

A `warning` means that behaviour is lost or a person should check something, and the output's status becomes `review`. An `info` entry records a complete adaptation or a harmless loss. `--strict` fails on warnings only.

## Determinism

Entries are sorted by bytes, and reports contain no time, local path or environment data. The same input and version always give the same output; tests compare complete runs.
