---
name: publish-release
description: Tag and publish a release of this project.
---
# Publish a release

PILOT-BODY-PUBLISH

The user gives the version with the request.

1. Run `scripts/check.sh` from this skill's folder with `sh`, in the project folder. Stop if it fails.
2. Ask the user to confirm the version, and end your turn. Never create a tag before the user has agreed.
3. After the user has agreed, create the tag `v<version>`.
