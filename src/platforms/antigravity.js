export default {
  id: 'antigravity',
  label: 'Antigravity',
  docs: ['https://antigravity.google/docs/skills', 'https://antigravity.google/docs/hooks'],
  checked: '2026-12-29',
  skillDirs: { project: '.agents/skills', user: '~/.gemini/config/skills' },
  invoke: name => '/' + name,
  tools: {
    'ask-user': { emit: 'ask_question' },
    delegate: { emit: 'invoke_subagent' },
    'track-tasks': { emit: 'update_steps' },
    'invoke-skill': { emit: null },
    'plan-mode': { emit: null },
    'web-search': { emit: 'search_web' },
    'web-fetch': { emit: null },
    'read-file': { emit: 'read_file', accept: ['view_file'] },
    'write-file': { emit: 'write_file', accept: ['write_to_file'] },
    'edit-file': { emit: 'edit_file', accept: ['replace_file_content'] },
    shell: { emit: 'run_command' }
  },
  fields: { manualOnly: 'disable-model-invocation' },
  // Seen to work in Antigravity CLI 1.6.4, so the guard stays until it is documented.
  partial: { manualOnly: 'Antigravity CLI 1.6.4 honours this field, but does not document it' },
  // Same meaning, opposite polarity: hides the skill from the / menu.
  hideFromUserField: 'disable-slash-command',
  signals: {
    dir: '.antigravity',
    manifest: '.antigravity-plugin/plugin.json',
    fields: ['disable-slash-command'],
    patterns: [/\binvoke_subagent\b/, /\bask_question\b/]
  }
};
