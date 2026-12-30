// Every supported platform. To add one, write a definition file and list it here.
// docs/adapters.md describes each property.
import universal from './universal.js';
import cursor from './cursor.js';
import claudeCode from './claude-code.js';
import codex from './codex.js';
import antigravity from './antigravity.js';
import opencode from './opencode.js';
import geminiCli from './gemini-cli.js';
import githubCopilot from './github-copilot.js';
import pi from './pi.js';

export const PLATFORMS = Object.freeze(Object.fromEntries(
  [universal, cursor, claudeCode, codex, antigravity, opencode, geminiCli, githubCopilot, pi].map(p => [p.id, Object.freeze(p)])
));
export const TARGETS = Object.freeze(Object.keys(PLATFORMS));

/** @returns {Map<string, string>} tool name -> capability, for text written for this platform. */
export function sourceTokens(platform) {
  const tokens = new Map();
  for (const [capability, { emit, usually, accept = [] }] of Object.entries(platform.tools)) {
    for (const token of [emit, usually, ...accept]) if (token && !tokens.has(token)) tokens.set(token, capability);
  }
  return tokens;
}

/** `Read` and `task` are also English words; `AskUserQuestion` and `spawn_agent` are not. */
export function isAmbiguous(token) { return /^[A-Z]?[a-z]+$/.test(token); }
