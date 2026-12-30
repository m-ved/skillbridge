import { stringify } from 'yaml';

export default {
  id: 'codex',
  label: 'Codex',
  docs: ['https://developers.openai.com/codex/skills', 'https://github.com/openai/codex/tree/main/codex-rs/core/src/tools/handlers'],
  checked: '2026-12-29',
  skillDirs: { project: '.agents/skills', user: '~/.agents/skills' },
  invoke: name => '$' + name,
  tools: {
    // The source code defines all three, but what a session offers depends on the model and mode.
    // In 0.180.0, request_user_input works only in Plan mode and update_plan was never offered.
    'ask-user': { emit: null, accept: ['request_user_input', 'request_user_input_async'] },
    delegate: { emit: null, usually: 'spawn_agent' },
    'track-tasks': { emit: null, accept: ['update_plan'] },
    'invoke-skill': { emit: null },
    'plan-mode': { emit: null },
    'web-search': { emit: null },
    'web-fetch': { emit: null },
    'read-file': { emit: null },
    'write-file': { emit: 'apply_patch' },
    'edit-file': { emit: 'apply_patch' },
    // Named exec_command or shell depending on configuration.
    shell: { emit: null, accept: ['exec_command'] }
  },
  // Codex reads only name and description from SKILL.md. Invocation policy lives in a sidecar.
  fields: {},
  sidecar: {
    path: 'agents/openai.yaml',
    handles: ['manualOnly'],
    isManualOnly: settings => settings?.policy?.allow_implicit_invocation === false,
    /** @returns merged file text; the author's own settings are kept. */
    render: existing => stringify({ ...existing, policy: { ...existing?.policy, allow_implicit_invocation: false } })
  },
  signals: {
    dir: '.codex',
    manifest: '.codex-plugin/plugin.json',
    fields: [],
    patterns: [/\brequest_user_input\b/, /\bspawn_agent\b/, /\bupdate_plan\b/]
  }
};
