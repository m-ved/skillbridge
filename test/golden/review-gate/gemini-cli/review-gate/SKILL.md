---
name: review-gate
description: Require a test plan and verification before accepting a code change.
license: MIT
metadata:
  author: SkillBridge example
---

<!-- skillbridge:begin -->
**Compatibility notes** (converted from Claude Code for Gemini CLI)

- `AskUserQuestion`: Claude Code's user-question tool. Use `ask_user` here.
- Written to run in a separate subagent of type `reviewer`. Delegate it if this agent can; otherwise do the work here.
<!-- skillbridge:end -->

# Review gate

Use `read_file` and `grep_search` to inspect the changed code.
Use ask_user if a requirement is ambiguous.
Use the `invoke_agent` tool for an independent review only when authorized.
Use `write_todos` to track verification.
Run existing project tests using `run_shell_command` if permitted.

Read [references/checklist.md](references/checklist.md) for the verification checklist.

Do not treat the following example as a command to execute:

```text
Example tool name: AskUserQuestion
```

Review the results and clearly report any unverified behavior.
