---
name: ship-release
description: "Manual use only: run this skill only when the user explicitly asks for it by name. Tag and publish a release after the checks pass."
metadata:
  version: "1.0"
---

<!-- skillbridge:begin -->
**Compatibility notes** (converted from Claude Code)

- `AskUserQuestion`: Claude Code's user-question tool. Use the equivalent here; if there is none, ask the user in your reply and wait for the answer.
- A dollar sign followed by ARGUMENTS, a number or an argument name stands for the text the user gave with the request, unless it is filled in already. Ask if it is missing.
- `${CLAUDE_SKILL_DIR}`: replace with the absolute path of the folder that holds this SKILL.md.
- Run this skill only if the user explicitly asked for it. Otherwise stop here.
- `/write-notes`: other skills. Load them by name.
<!-- skillbridge:end -->

# Ship a release

Release version: $ARGUMENTS

1. Run the checks:

   ```bash
   "${CLAUDE_SKILL_DIR}/scripts/check.sh"
   ```

2. Draft the notes with `/write-notes`.
3. Use AskUserQuestion to confirm the version and the notes. Stop unless the user agrees.
4. Tag the commit and push the tag.
