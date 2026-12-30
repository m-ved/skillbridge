export default {
  id: 'opencode',
  label: 'OpenCode',
  docs: ['https://opencode.ai/docs/skills', 'https://opencode.ai/docs/tools'],
  checked: '2026-12-29',
  skillDirs: { project: '.opencode/skills', user: '~/.config/opencode/skills' },
  tools: {
    // Offered in the terminal interface, but not in "opencode run" or in editors.
    'ask-user': { emit: null, usually: 'question' },
    // V1 calls these task, bash and todowrite; V2 calls the first two subagent and shell. Assert neither.
    delegate: { emit: null, accept: ['task', 'subagent'] },
    shell: { emit: null, accept: ['bash', 'shell'] },
    'track-tasks': { emit: null, accept: ['todowrite'] },
    'invoke-skill': { emit: 'skill' },
    'plan-mode': { emit: null },
    // Offered only when a search provider is set up.
    'web-search': { emit: null, accept: ['websearch'] },
    'web-fetch': { emit: 'webfetch' },
    'read-file': { emit: 'read' },
    'write-file': { emit: 'write' },
    'edit-file': { emit: 'edit' },
    'search-text': { emit: 'grep' },
    'find-files': { emit: 'glob' }
  },
  fields: { manualOnly: 'disable-model-invocation' },
  // Documented for V2 only; V1 ignores the field, so the written guard is kept as well.
  partial: { manualOnly: 'only OpenCode V2 documents this field' },
  // When the user starts a skill as a command. A skill that the model loads is not expanded.
  expands: { arguments: 'when-started', commands: ['opencode'] },
  signals: { dir: '.opencode', manifest: null, fields: [], patterns: [/\bopencode\.jsonc?\b/] }
};
