# Adding or updating a platform

A platform is one file in `src/platforms/`, listed in `src/platforms/index.js`. It is data, not logic.

```js
export default {
  id: 'example',                       // used on the command line
  label: 'Example Agent',              // used in messages
  docs: ['https://…'],                 // where every fact below comes from
  checked: '2026-12-29',               // when you last compared this file with them
  skillDirs: { project: '.example/skills', user: '~/.example/skills' },
  invoke: name => '/' + name,          // how a user starts a skill; leave out if undocumented
  tools: {
    'ask-user': { emit: 'ask' },                      // written to, and recognised in, skills
    delegate: { emit: null, usually: 'spawn' },       // depends on the session: suggested, not asserted
    shell: { emit: null, accept: ['sh', 'bash'] }     // recognised, never written
  },
  fields: { manualOnly: 'disable-model-invocation' }, // settings the platform really supports
  signals: { dir: '.example', manifest: null, fields: [], patterns: [/\bspawn_example\b/] }
};
```

| Property | Meaning |
| --- | --- |
| `tools` | Capability (from `src/capabilities.js`) to tool name. |
| `emit` | The name to write into converted skills. |
| `usually` | A name that most sessions offer. The note suggests it together with a fallback. |
| `accept` | Other names to recognise: aliases, old names, names that vary. |
| `fields` | Policy setting to frontmatter field. Keys are those of `Policy` in `src/ir.js`; `manualOnly` and `userInvocable` are the two inverted ones. |
| `partial` | Settings that only some versions honour, with the reason. Guard text is added as well. |
| `hideFromUserField` | A field that hides a skill from the user's command list when true. |
| `sidecar` | A settings file outside `SKILL.md`: which settings it handles, how to read them, and how to write them. See `codex.js`. |
| `expands` | What the platform replaces or runs in a skill while loading it: `arguments` (`always` or `when-started`), other placeholders, and `commands`, a list of mechanisms from `src/disarm.js`. A new mechanism goes there first. Getting this wrong is a security problem. |
| `signals` | Evidence that a skill was written for this platform. Each entry must be distinctive on its own. |

## Rules

1. **Cite it.** Every name and field needs a source in `docs`: official documentation or the product's source code.
2. **If you are not sure, use `emit: null`.** A wrong tool name is worse than a note that says "use the equivalent". Use it too when the name depends on the version, model or operating system, and say so in a comment.
3. **Unknown fields are not harmless.** List a field only if the platform acts on it, because listing it stops the warning that the setting was lost.
4. **Test it.** Tests in `test/convert.test.js` already run over every platform. Add one for anything special.
5. **Try it.** If the agent accepts another model address, add it to `scripts/compat/hosts.js` and run `npm run verify:hosts`. What a session really offers beats documentation and source code.

Then run `npm run check && npm test`, update [compatibility.md](compatibility.md), and note the change in `CHANGELOG.md`. If example output changes, run `npm run test:update-golden` and review the diff.
