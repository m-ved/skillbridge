// The Agent Skills specification itself: no host, so no tool names and no extensions.
export default {
  id: 'universal',
  label: 'Agent Skills (universal)',
  docs: ['https://agentskills.io/specification'],
  checked: '2026-12-29',
  skillDirs: { project: '.agents/skills', user: '~/.agents/skills' },
  tools: {},
  fields: {},
  signals: { dir: '.agents', manifest: null, fields: [], patterns: [] }
};
