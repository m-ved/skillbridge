export default {
  id: 'pi',
  label: 'Pi',
  docs: ['https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/skills.md', 'https://github.com/earendil-works/pi/blob/main/packages/coding-agent/src/core/tools/index.ts'],
  checked: '2026-12-29',
  skillDirs: { project: '.pi/skills', user: '~/.pi/agent/skills' },
  invoke: name => '/skill:' + name,
  // Pi core ships no question, subagent, task-list or web tool; extensions may add them.
  tools: {
    'read-file': { emit: 'read' },
    'write-file': { emit: 'write' },
    'edit-file': { emit: 'edit' },
    shell: { emit: 'bash' }
  },
  fields: { manualOnly: 'disable-model-invocation' },
  signals: { dir: '.pi', manifest: null, fields: [], patterns: [] }
};
