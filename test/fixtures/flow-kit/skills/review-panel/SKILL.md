---
name: review-panel
description: Get two independent reviews of a diff and merge the findings.
disable-model-invocation: true
---
# Review panel

REVIEW-PANEL-BODY-MARKER

Launch two reviewers with the `Task` tool, in parallel, each with the diff and nothing else.

```text
Task(subagent_type="generalPurpose", readonly=true, prompt="Review this diff for real bugs.")
```

Keep a finding only if you can reproduce it. Write the result with the tidy-prose skill.
