---
name: write-notes
description: Write release notes from the commits since the last tag. Use when the user asks for release notes or a changelog entry.
---
# Write release notes

1. List the commits since the last tag with `git log`.
2. Group them into added, changed and fixed. Leave out internal changes.
3. Write one line per change, in terms of what a user will notice.
