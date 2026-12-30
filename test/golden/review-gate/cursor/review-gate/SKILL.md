---
name: review-gate
description: Require a test plan and verification before accepting a code change.
license: MIT
metadata:
  author: SkillBridge example
---

<!-- skillbridge:begin -->
**Compatibility notes** (converted from Claude Code for Cursor)

- `TodoWrite`: Claude Code's task-list tool. Use the equivalent here; if there is none, keep the checklist in your replies.
- `Bash`: Claude Code's shell tool. Use `Shell` here.
- `AskUserQuestion`: Claude Code's user-question tool. Use `AskQuestion` here.
- Written to run in a separate subagent of type `reviewer`. Delegate it if this agent can; otherwise do the work here.
<!-- skillbridge:end -->

# Review gate

Use `Read` and `Grep` to inspect the changed code.
Use AskQuestion if a requirement is ambiguous.
Use the `Task` tool for an independent review only when authorized.
Use `TodoWrite` to track verification.
Run existing project tests using `Bash` if permitted.

Read [references/checklist.md](references/checklist.md) for the verification checklist.

Do not treat the following example as a command to execute:

```text
Example tool name: AskUserQuestion
```

Review the results and clearly report any unverified behavior.
