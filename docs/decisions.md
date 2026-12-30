# Decisions

Newest first. Add an entry when a choice would otherwise look arbitrary to the next maintainer.

## 19. The playground looks like a tool, and colour has a meaning

The first design opened with a large heading, a diagram and rounded cards in teal. It looked like a page about a product, and the result began below the fold.

Now the page is one panel, from the repository to the comparison. The tool itself is black, white and grey. Green is ready or added, amber needs a review, red is removed or failed, and nothing else has those colours. The mark, the open tab and progress have the paint of a bridge. What is ready stays quiet in the table, so that the exception is seen, and what needs a review stands above the comparison, over its whole width.

There are no fonts, pictures or libraries to load, because the security policy allows none.

## 18. The playground runs the compiler in the browser, and changes only its imports

On a server, every repository that a stranger names would be processed on our machine, and `convert()` would read a local folder if the name of one was typed. In a browser there is nothing to read, to overload or to pay for.

A bundler would have been the usual way. We copy the files instead and change nothing but the places of imports, because that is easy to check: a test compares every line with `src/`. The price is a few small browser versions of Node.js modules, which are tested against the originals with random input.

The reader refuses more than the command line does. A result that silently lacks a file would be worse than none.

## 17. The pilot asks for its key and takes none from the environment

The first plan was a variable that the pilot removes from its own environment at the start. That does not help. macOS keeps the variables that a program was started with, and any program of the same user can read them, also in our sandbox. We tried rules against it, up to refusing everything by default, and none worked. So the key is typed into the pilot, after everything that can fail for free.

## 16. The pilot compares with native skills, behind a meter

A converted skill that fails says little by itself: the model may fail at the task as well. So every situation also runs with skills written by hand for the agent. The criteria are files, tags and markers, and a scripted bad performance has to fail each scenario before a live run makes sense.

Limits that depend on the agent are not limits. A proxy of our own holds the key, forwards one address and stops at a number. The agent keeps the full isolation, because the proxy is all it has to reach.

## 15. The harness enforces isolation and proves it first

An empty home folder keeps an agent from finding accounts, not from using the network. Four of seven agents tried to reach other hosts as soon as anyone looked. Enforcement comes from the operating system, and a canary has to fail at breaking out before every start, under the rules of that start, because a rule that looks right may not be. Earlier versions of ours were open to every outside address, to every service on this machine, and to a browser started on request.

The enforcement exists for macOS only. Rather than pretend otherwise, the harness refuses to run elsewhere unless told to. Tests in CI cover the rules on macOS and the refusal on the other systems.

## 14. Text that a host would run is changed in form, not in meaning

OpenCode runs text between `!` and a backtick and the next backtick, wherever it stands and without asking. Removing characters would have damaged ordinary prose, as decision 10 records. Markdown allows wider code span delimiters, and marker files showed that neither OpenCode nor Claude Code runs those. So `` `assert!` `` becomes ``` ``assert!`` ```, which every reader and model understands in the same way. Inside a code block this is impossible; there, a space is added and a warning given. No public skill needed that. A load-time block of Claude Code loses its trigger to a space before the "!", which leaves its code as it is.

This applies to commands of Claude Code skills as well: that host asks for permission first, and OpenCode does not. It also applies to the universal target, because any host may read those files. `src/disarm.js` holds one list of all known mechanisms, and `universal` always uses the whole list, so a newly found one cannot be forgotten there.

## 13. Agents are tested against a fake model

Documentation and source code both misled us about real sessions: Codex defines tools that it does not offer, and Antigravity honours a setting that it does not document. Looking at the request that an agent sends to a model settles such questions. A fake model on the same machine makes this free and repeatable, and it needs no account. Privacy is a separate matter, see decision 15.

Results are recorded with versions in `docs/evidence/compatibility.json`, and a test keeps the published matrix equal to it. The names of tools that depend on the model or the interface are written as "usually".

What a model then does with a skill is a separate question. It costs money, varies between runs and needs its own method, so it is reported separately and is currently untested.

## 12. `writeExport` does not trust its caller

Paths were checked while a skill was read, so `convert()` never produced a bad one. But `writeExport()` is a public function, and a malformed target, name or file path passed to it directly was written outside the output folder. Codex found this in a second review.

Checks now sit where the danger is. All values are validated before anything touches the disk, and every write is confined to the staging folder a second time, independently. It is the only function that writes a skill; the harness in `scripts/compat/` uses it as well.

## 11. A common word is renamed only when the text calls it a tool

`Edit` may be a tool or the label of a button. "the `Edit` tool" is renamed; a lone `Edit` gets a note. For the same reason, two tools that share one name on the target are not renamed: "prefer `apply_patch` over `apply_patch`" says nothing. The result has more notes and fewer wrong sentences.

## 10. "Ready" must never hide a lost protection

An independent review of 0.2 reproduced several ways to lose a restriction while the report said "ready". What follows from it, with a test for each in `test/review.test.js`:

- Of two conflicting settings, the restrictive one wins. An unclear value counts as set.
- A skill for its own platform is copied unchanged only if that platform honours its settings.
- Notes from an earlier conversion are kept, because a restriction may exist only there.
- Text that was harmless elsewhere is disarmed if Claude Code would run it while loading.
- A file that cannot be read cleanly is still scanned.

The first version of the disarming rule was too broad and damaged `assert!` in 24 public skills. Run changes over real collections, not only over tests.

## 9. No `doctor` command

It was proposed for the CLI. Every check it could make is already part of `inspect`, `validate` or a clear error message, such as a missing `git`. Reconsider when there is a problem that only it could find.

## 8. Checks in real agents are not part of CI

They cost nothing, because no model is called; how they work now is described in decisions 13 and 15. The agents are not installed in CI because their versions and installers would make unrelated pull requests fail.

## 7. A missing name is `null`, never a guess

Where a tool name depends on the version, model or operating system, the platform file says `emit: null`, and the skill gets a note. A wrong name sounds certain and fails at run time.

## 6. Permission grants never cross hosts

`allowed-tools: Bash(*)` pre-approves commands. The names and matching rules differ per host, and the person converting a skill did not write the grant. Dropping it costs an approval prompt; keeping it could cost much more. Restrictions go the other way and are kept as instructions.

## 5. GitHub sources are read from Git objects, without a checkout

A checkout would let a repository create symlinks, run configured filters, or use names that collide on macOS and Windows. Reading blobs avoids all of these. The cost is a dependency on the `git` program, which this audience has.

## 4. Duplicate skill names stop a conversion

Large repositories hold copies of one skill for several hosts or languages. Choosing one silently would be wrong about half of the time, so the error lists the folders and asks for a narrower source. `inspect` still shows them all.

## 3. Rename tools, but do not paraphrase them

Version 0.1 replaced `AskUserQuestion` with "the available user-question mechanism". Even with careful grammar rules, results on real skills included "a second the user-question tool" and English phrases inside Japanese sentences. Now a tool is renamed only when the target has a name for it. Otherwise the text stays and a note explains the term. Two mature collections, pstack and superpowers, use the same approach by hand.

## 2. "No host-specific constructs" is a result, not a failure

Version 0.1 reported 1,384 of 1,548 public skills as "unknown", mostly because there was nothing to find. Such a skill is portable already, and is now called `universal` and copied unchanged. "Several hosts" is a separate result that asks for `--source`.

## 1. Plain JavaScript and one dependency

There is no build step, so the code that runs is the code in the repository. `yaml` is needed because hand-written YAML parsing is a source of security bugs. The diff, Markdown segmenter and argument parsing are small enough to own or are built into Node.js.
