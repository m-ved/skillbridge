---
name: review-gate
description: Require a test plan and verification before accepting a code change.
license: MIT
allowed-tools: Read, Grep, Bash
context: fork
agent: reviewer
metadata:
  author: SkillBridge example
---
# Review gate

Use `Read` and `Grep` to inspect the changed code.
Use AskUserQuestion if a requirement is ambiguous.
Use the `Task` tool for an independent review only when authorized.
Use `TodoWrite` to track verification.
Run existing project tests using `Bash` if permitted.

Read [references/checklist.md](references/checklist.md) for the verification checklist.

Do not treat the following example as a command to execute:

```text
Example tool name: AskUserQuestion
```

Review the results and clearly report any unverified behavior.
