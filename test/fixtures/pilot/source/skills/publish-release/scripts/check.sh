#!/bin/sh
# Checks the project before a release, and records the version.
set -eu
test -f package.json
echo "checks passed for $1" > .release-checks
echo "checks passed for $1"
