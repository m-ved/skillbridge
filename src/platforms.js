// Export targets are staged directories, never automatically installed.
// All outputs intentionally use the open Agent Skills format.
export const PLATFORMS = Object.freeze({
  universal: { label: 'Universal', hints: [] },
  'claude-code': { label: 'Claude Code', hints: ['Use Claude Code’s native skill discovery. Ask the user via its available interaction surface.'] },
  codex: { label: 'Codex', hints: ['Use Codex’s native skill discovery. Delegate only if the active Codex environment explicitly permits subagents.'] },
  cursor: { label: 'Cursor', hints: ['Use the active Cursor agent capabilities. Do not assume a particular model or task tool is available.'] },
  antigravity: { label: 'Antigravity', hints: ['Use the active Antigravity agent capabilities; verify any model or workflow names before invoking them.'] },
  opencode: { label: 'OpenCode', hints: ['Use configured OpenCode tools and agents only. Verify named agents before delegating.'] },
  'gemini-cli': { label: 'Gemini CLI', hints: ['Use the tools enabled in the current Gemini CLI session. Verify extensions and agents before relying on them.'] },
  'github-copilot': { label: 'GitHub Copilot', hints: ['Use the tools enabled for the active Copilot surface; capabilities may differ by surface.'] },
  pi: { label: 'Pi', hints: ['Use tools actually exposed by the Pi session. Do not assume extensions, modes, or subagents are installed.'] }
});
export const TARGETS = Object.keys(PLATFORMS);

export function detectPlatform(sourcePath, attributes, body) {
  const normalized = sourcePath.replaceAll('\\', '/');
  const segments = normalized.split('/');
  const known = [
    ['.claude', 'claude-code'], ['.cursor', 'cursor'], ['.codex', 'codex'],
    ['.opencode', 'opencode'], ['.gemini', 'gemini-cli'], ['.antigravity', 'antigravity'],
    ['.github', 'github-copilot'], ['.pi', 'pi']
  ];
  for (const [dir, name] of known) if (segments.includes(dir)) return { platform: name, evidence: 'directory convention' };
  if (['context', 'allowed-tools', 'disable-model-invocation', 'argument-hint', 'user-invocable', 'agent', 'model', 'hooks'].some(k => Object.hasOwn(attributes, k)) &&
      /AskUserQuestion|\bTask\b|CLAUDE_SESSION_ID|\$ARGUMENTS|\.claude\//.test(body)) return { platform: 'claude-code', evidence: 'frontmatter and body signatures' };
  if (/\bAskQuestion\b|\.cursor\//.test(body)) return { platform: 'cursor', evidence: 'body signature' };
  return { platform: 'unknown', evidence: 'no unambiguous platform signature' };
}
