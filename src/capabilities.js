// What a tool lets an agent do, independent of what any host calls it.
//
//   noun      used in prose when the target has no documented tool name
//   fallback  what to do when the target may not offer the capability at all

export const CAPABILITIES = Object.freeze({
  'ask-user': { noun: 'user-question tool', fallback: 'ask the user in your reply and wait for the answer' },
  delegate: { noun: 'subagent tool', fallback: 'do that work yourself, as a separate pass' },
  'track-tasks': { noun: 'task-list tool', fallback: 'keep the checklist in your replies' },
  'invoke-skill': { noun: 'skill tool', fallback: "open the named skill's SKILL.md and follow it" },
  'plan-mode': { noun: 'plan-mode tool', fallback: 'write the plan in your reply and wait for approval before changing anything' },
  'web-search': { noun: 'web search tool', fallback: 'tell the user that you cannot search the web' },
  'web-fetch': { noun: 'web page retrieval tool', fallback: 'tell the user that you cannot open the page' },
  'read-file': { noun: 'file reading tool' },
  'write-file': { noun: 'file writing tool' },
  'edit-file': { noun: 'file editing tool' },
  'edit-notebook': { noun: 'notebook editing tool' },
  'search-text': { noun: 'text search tool' },
  'find-files': { noun: 'file search tool' },
  shell: { noun: 'shell tool' }
});
