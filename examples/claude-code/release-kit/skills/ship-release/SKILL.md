---
name: ship-release
description: Tag and publish a release after the checks pass.
argument-hint: "[version]"
disable-model-invocation: true
allowed-tools: Bash(git *) Read
version: 1.0
---
# Ship a release

Release version: $ARGUMENTS

1. Run the checks:

   ```bash
   "${CLAUDE_SKILL_DIR}/scripts/check.sh"
   ```

2. Draft the notes with `/write-notes`.
3. Use AskUserQuestion to confirm the version and the notes. Stop unless the user agrees.
4. Tag the commit and push the tag.
