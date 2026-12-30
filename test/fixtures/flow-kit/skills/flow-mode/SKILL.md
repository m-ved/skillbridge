---
name: flow-mode
description: Run a change from request to reviewed result in fixed phases.
disable-model-invocation: true
---
# Flow mode

FLOW-MODE-BODY-MARKER

Copy these phases into the todolist tool and update it after each one.

1. **Clarify.** If the goal or the limits are unclear, use `AskQuestion`. Do not guess.
2. **Build.** Make the smallest change that meets the goal.
3. **Review.** Run the **review-panel** skill on the diff.
4. **Report.** Write the summary through [`/tidy-prose`](../tidy-prose/SKILL.md).

Never push, merge or release from this skill.
