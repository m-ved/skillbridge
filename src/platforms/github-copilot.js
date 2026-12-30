export default {
  id: 'github-copilot',
  label: 'GitHub Copilot',
  docs: ['https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference', 'https://docs.github.com/en/copilot/concepts/agents/about-agent-skills'],
  checked: '2026-12-29',
  skillDirs: { project: '.github/skills', user: '~/.copilot/skills' },
  invoke: name => '/' + name,
  tools: {
    // Documented, but not offered in headless mode or in editors.
    'ask-user': { emit: null, usually: 'ask_user' },
    delegate: { emit: 'task' },
    'track-tasks': { emit: null },
    'invoke-skill': { emit: 'skill' },
    'plan-mode': { emit: null },
    'web-search': { emit: null },
    'web-fetch': { emit: 'web_fetch' },
    'read-file': { emit: 'view' },
    'write-file': { emit: 'create' },
    'edit-file': { emit: 'edit' },
    'search-text': { emit: 'grep' },
    'find-files': { emit: 'glob' },
    // bash or powershell, depending on the operating system.
    shell: { emit: null, accept: ['bash', 'powershell'] }
  },
  fields: { manualOnly: 'disable-model-invocation', userInvocable: 'user-invocable', argumentHint: 'argument-hint' },
  // When the user starts a skill as a command. $0, $1 and so on are replaced too, with nothing if there are no arguments.
  expands: { arguments: 'when-started' },
  signals: { dir: '.github', manifest: null, fields: [], patterns: [] }
};
