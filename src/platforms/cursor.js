export default {
  id: 'cursor',
  label: 'Cursor',
  // On the date below cursor.com/docs/skills redirected to docs.grok.com/build/agents-window/skills.
  docs: ['https://cursor.com/docs/skills', 'https://cursor.com/docs/hooks', 'https://github.com/cursor/plugins'],
  checked: '2026-12-29',
  skillDirs: { project: '.cursor/skills', user: '~/.cursor/skills' },
  invoke: name => '/' + name,
  tools: {
    'ask-user': { emit: 'AskQuestion' },
    delegate: { emit: 'Task' },
    'track-tasks': { emit: null, accept: ['todolist'] },
    'invoke-skill': { emit: null },
    'plan-mode': { emit: null },
    'web-search': { emit: null },
    'web-fetch': { emit: null },
    'read-file': { emit: 'Read' },
    'write-file': { emit: 'Write' },
    'edit-file': { emit: null, accept: ['StrReplace'] },
    'search-text': { emit: 'Grep' },
    'find-files': { emit: null },
    shell: { emit: 'Shell' }
  },
  // user-invocable and argument-hint are not documented; the skill loader of version 3.36.17 reads them.
  fields: { manualOnly: 'disable-model-invocation', userInvocable: 'user-invocable', argumentHint: 'argument-hint', paths: 'paths', icon: 'icon', color: 'color' },
  signals: {
    dir: '.cursor',
    manifest: '.cursor-plugin/plugin.json',
    fields: ['globs', 'icon', 'color'],
    patterns: [/\bAskQuestion\b/, /\btodolist tool\b/i, /\bgeneralPurpose\b/, /\bBugbot\b/i]
  }
};
