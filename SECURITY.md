# Security

SkillBridge does not execute imported skills, scripts or hooks. However, imported skill instructions and bundled files are untrusted, and downstream agents may execute their contents. Inspect all exports before installing or using them.

Current protections include rejection of symlinks and non-regular resources, bounded input size/count, YAML validation and alias limits, no automatic installation, no grant of source allowed-tools, refusal to overwrite existing outputs, and reporting host dependencies.

These are not a sandbox, malware scanner, or complete security audit. Do not convert sensitive repositories wholesale, use only trusted sources, and review diagnostics and reports for secrets before sharing.

For security concerns, open a GitHub security advisory on the published repository if that feature is enabled; otherwise contact the maintainer privately.
