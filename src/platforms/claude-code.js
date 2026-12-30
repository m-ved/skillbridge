export default {
  id: 'claude-code',
  label: 'Claude Code',
  docs: ['https://code.claude.com/docs/en/skills', 'https://code.claude.com/docs/en/tools-reference'],
  checked: '2026-12-29',
  skillDirs: { project: '.claude/skills', user: '~/.claude/skills' },
  invoke: name => '/' + name,
  tools: {
    'ask-user': { emit: 'AskUserQuestion' },
    delegate: { emit: 'Agent', accept: ['Task'] },
    // TodoWrite is off by default and the Task* tools depend on the model, so neither name is safe to assert.
    'track-tasks': { emit: null, accept: ['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList'] },
    'invoke-skill': { emit: 'Skill' },
    'plan-mode': { emit: 'ExitPlanMode', accept: ['EnterPlanMode'] },
    'web-search': { emit: 'WebSearch' },
    'web-fetch': { emit: 'WebFetch' },
    'read-file': { emit: 'Read' },
    'write-file': { emit: 'Write' },
    'edit-file': { emit: 'Edit' },
    'edit-notebook': { emit: 'NotebookEdit' },
    // Absent by default on macOS, Linux and WSL.
    'search-text': { emit: null, accept: ['Grep'] },
    'find-files': { emit: null, accept: ['Glob'] },
    shell: { emit: 'Bash' }
  },
  fields: {
    manualOnly: 'disable-model-invocation', userInvocable: 'user-invocable', argumentHint: 'argument-hint',
    argumentNames: 'arguments', whenToUse: 'when_to_use', paths: 'paths', disallowedTools: 'disallowed-tools',
    model: 'model', effort: 'effort', context: 'context', agent: 'agent', background: 'background',
    hooks: 'hooks', shell: 'shell'
  },
  expands: { arguments: 'always', 'skill-dir': 'always', 'project-dir': 'always', session: 'always', 'plugin-dir': 'always', commands: ['claude-inline', 'claude-block'] },
  signals: {
    dir: '.claude',
    manifest: '.claude-plugin/plugin.json',
    fields: ['when_to_use', 'context', 'agent', 'disallowed-tools', 'hooks', 'background', 'effort'],
    patterns: [/\b(?:AskUserQuestion|TodoWrite|ExitPlanMode|NotebookEdit)\b/, /\$\{?CLAUDE_[A-Z_]+\}?/, /\$ARGUMENTS\b/, /^[ \t]*!`[^`\n]+`/m]
  }
};
