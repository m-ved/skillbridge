export default {
  id: 'opencode',
  label: 'OpenCode',
  docs: ['https://opencode.ai/docs/skills', 'https://opencode.ai/docs/tools'],
  checked: '2026-12-29',
  skillDirs: { project: '.opencode/skills', user: '~/.config/opencode/skills' },
  tools: {
    'ask-user': { emit: 'question' },
    // V1 calls these task, bash and todowrite; V2 calls the first two subagent and shell. Assert neither.
    delegate: { emit: null, accept: ['task', 'subagent'] },
    shell: { emit: null, accept: ['bash', 'shell'] },
    'track-tasks': { emit: null, accept: ['todowrite'] },
    'invoke-skill': { emit: 'skill' },
    'plan-mode': { emit: null },
    'web-search': { emit: 'websearch' },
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
  signals: { dir: '.opencode', manifest: null, fields: [], patterns: [/\bopencode\.jsonc?\b/] }
};
