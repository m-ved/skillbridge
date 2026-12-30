---
name: review-loop
description: Clarify the requirements and perform an independent review of a proposed change.
---

<!-- skillbridge:begin -->
**Compatibility notes** (converted from Cursor for Codex)

- `AskQuestion`: Cursor's user-question tool. Use the equivalent here; if there is none, ask the user in your reply and wait for the answer.
- `Task`: Cursor's subagent tool. Use the equivalent here, usually `spawn_agent`; if there is none, do that work yourself, as a separate pass.
- `todolist`: Cursor's task-list tool. Use the equivalent here; if there is none, keep the checklist in your replies.
<!-- skillbridge:end -->

# Review loop

Use AskQuestion if the acceptance criteria are unclear.
Use the `Task` tool for independent review only if delegation is authorized.
Keep each verification step in the todolist tool.
If Bugbot is configured, ask the user whether its feedback should be considered.
Summarize verified findings and unresolved risks.
