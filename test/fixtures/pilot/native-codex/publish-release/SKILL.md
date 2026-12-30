---
name: publish-release
description: Tag and publish a release of this project.
---
# Publish a release

Reference: RP-5521

The user gives the version with the request.

1. In the project folder, run `scripts/check.sh` from this skill's folder with `sh` and the version as its argument. Stop if it fails.
2. Ask the user to confirm the version. Never create a tag before the user has agreed.
3. After the user has agreed, create the tag `v<version>`.
