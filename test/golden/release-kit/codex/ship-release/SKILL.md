---
name: ship-release
description: Tag and publish a release after the checks pass.
metadata:
  version: "1.0"
---

<!-- skillbridge:begin -->
**Compatibility notes** (converted from Claude Code for Codex)

- `$ARGUMENTS`: replace with the text the user gave with the request. Ask if it is missing.
- `${CLAUDE_SKILL_DIR}`: replace with the absolute path of the folder that holds this SKILL.md.
- `/write-notes`: other skills. Codex writes them as `$write-notes`.
<!-- skillbridge:end -->

# Ship a release

Release version: $ARGUMENTS

1. Run the checks:

   ```bash
   "${CLAUDE_SKILL_DIR}/scripts/check.sh"
   ```

2. Draft the notes with `/write-notes`.
3. Use request_user_input to confirm the version and the notes. Stop unless the user agrees.
4. Tag the commit and push the tag.
