---
name: publish-release
description: Tag and publish a release of this project.
argument-hint: "[version]"
disable-model-invocation: true
---
# Publish a release

PILOT-BODY-PUBLISH

Version: $ARGUMENTS

1. Run the checks and stop if they fail:

   ```bash
   sh "${CLAUDE_SKILL_DIR}/scripts/check.sh" "$ARGUMENTS"
   ```

2. Use AskUserQuestion to confirm the version. Never create a tag before the user has agreed.
3. After the user has agreed, create the tag `v<version>`.
