export default {
  id: 'gemini-cli',
  label: 'Gemini CLI',
  docs: ['https://geminicli.com/docs/cli/skills/', 'https://github.com/google-gemini/gemini-cli/blob/main/docs/reference/tools.md'],
  checked: '2026-12-29',
  skillDirs: { project: '.gemini/skills', user: '~/.gemini/skills' },
  tools: {
    // Documented, but not offered in headless mode or in editors.
    'ask-user': { emit: null, usually: 'ask_user' },
    delegate: { emit: 'invoke_agent' },
    // Of four models tried, only gemini-2.5-pro had it.
    'track-tasks': { emit: null, usually: 'write_todos' },
    'invoke-skill': { emit: 'activate_skill' },
    // Offered once plan mode is on; outside it there is enter_plan_mode.
    'plan-mode': { emit: null, usually: 'exit_plan_mode', accept: ['enter_plan_mode'] },
    'web-search': { emit: 'google_web_search' },
    'web-fetch': { emit: 'web_fetch' },
    'read-file': { emit: 'read_file', accept: ['read_many_files'] },
    'write-file': { emit: 'write_file' },
    'edit-file': { emit: 'replace' },
    'search-text': { emit: 'grep_search' },
    'find-files': { emit: 'glob' },
    shell: { emit: 'run_shell_command' }
  },
  fields: {},
  signals: {
    dir: '.gemini',
    manifest: 'gemini-extension.json',
    fields: [],
    patterns: [/\brun_shell_command\b/, /\bgoogle_web_search\b/, /\bactivate_skill\b/, /\bwrite_todos\b/]
  }
};
