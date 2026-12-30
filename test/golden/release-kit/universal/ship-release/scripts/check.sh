#!/bin/sh
# Refuse to release from a dirty working tree.
set -eu
test -z "$(git status --porcelain)" || { echo "Commit or stash your changes first." >&2; exit 1; }
