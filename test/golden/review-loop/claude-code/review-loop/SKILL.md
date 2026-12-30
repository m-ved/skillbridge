---
name: review-loop
description: Clarify the requirements and perform an independent review of a proposed change.
---

<!-- skillbridge:begin -->
**Compatibility notes** (converted from Cursor for Claude Code)

- `todolist`: Cursor's task-list tool. Use the equivalent here; if there is none, keep the checklist in your replies.
<!-- skillbridge:end -->

# Review loop

Use AskUserQuestion if the acceptance criteria are unclear.
Use the `Agent` tool for independent review only if delegation is authorized.
Keep each verification step in the todolist tool.
If Bugbot is configured, ask the user whether its feedback should be considered.
Summarize verified findings and unresolved risks.
