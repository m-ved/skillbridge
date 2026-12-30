// What real agents turned out to do, found with "npm run verify:hosts".
// See docs/compatibility.md for versions and evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSkill } from '../src/format.js';
import { segment } from '../src/markdown.js';
import { convert, PLATFORMS } from '../src/index.js';
import { convertOne, ROOT, skillText } from './helpers.js';

// The patterns that OpenCode 1.17.11 and Claude Code 2.1.358 act on when a skill starts.
const OPENCODE_RUNS = /!`[^`]+`/, CLAUDE_RUNS = /(?:^|\s)!`[^`]+`|```!/;
const ANY_RUNS = new RegExp(`${OPENCODE_RUNS.source}|${CLAUDE_RUNS.source}`);
/** Text as a reader sees it: the width of code span delimiters does not matter. */
const rendered = text => segment(text).map(s => (s.kind === 'code' ? `<${s.content}>` : s.text)).join('');

const RISKY = {
  'a command': 'State: !`id` now.',
  'a command after a character': 'KEY=!`id`',
  'prose between two code spans': 'Prefer `assert_eq!` over `assert!` for better messages, avoid `!`, and use `x`.',
  'another language': '优先使用 `assert_eq!` 而非 `assert!`，还有 `x`。'
};

for (const [name, body] of Object.entries(RISKY)) {
  test(`${name}: nothing can run in OpenCode, Claude Code or a universal export, and it reads the same`, async t => {
    for (const source of ['cursor', 'codex', 'universal']) {
      for (const [target, runs] of [['opencode', OPENCODE_RUNS], ['universal', ANY_RUNS], ['claude-code', CLAUDE_RUNS]]) {
        const r = await convertOne(t, skillText(body), { source, target });
        assert.ok(!runs.test(parseSkill(r.text).body), `${source} -> ${target}`);
        assert.ok(rendered(r.text).includes(rendered(body)), `${source} -> ${target} changed the text`);
      }
    }
  });
}

test('code blocks cannot run either, and a change to code is a warning', async t => {
  const r = await convertOne(t, skillText('```js\nlog(`Hi!`); const a = `x`;\n```'), { source: 'cursor', target: 'opencode' });
  assert.ok(!OPENCODE_RUNS.test(parseSkill(r.text).body));
  assert.ok(r.warnings.includes('command-disarmed'));
});

// Claude Code runs all of these, as marker files showed. Three backticks and "!" are enough, anywhere.
const BLOCKS = {
  plain: '```!\nid\n```', 'four backticks': '````!\nid\n````', indented: '- x\n\n  ```!\n  id\n  ```', 'in a list item': '- ```!\n  id\n  ```',
  'in a quotation': '> ```!\n> id\n> ```', 'in a sentence': 'see ```!\nid\n``` here', 'on one line': 'a ```! id ``` b', 'in another block': '````md\n```!\nid\n```\n````', 'with a language': '```!bash\nid\n```'
};
for (const [name, block] of Object.entries(BLOCKS)) {
  test(`load-time block ${name}: disarmed for Claude Code and universal, with its code intact`, async t => {
    for (const source of ['claude-code', 'cursor', 'universal']) {
      for (const target of source === 'claude-code' ? ['universal'] : ['universal', 'claude-code']) {
        const r = await convertOne(t, skillText(block), { source, target });
        const { body } = parseSkill(r.text);
        assert.ok(!ANY_RUNS.test(body), `${source} -> ${target}`);
        assert.ok(body.replaceAll('` !', '`!').includes(block), `${source} -> ${target} changed more than the marker`);
        assert.ok(r.codes.includes('command-disarmed'));
      }
    }
  });
}

test('universal is safe against every mechanism that any platform declares', () => {
  const declared = Object.values(PLATFORMS).flatMap(p => p.expands?.commands ?? []);
  assert.ok(declared.length >= 3);
  for (const mechanism of declared) assert.ok(PLATFORMS.universal.expands.commands.includes(mechanism), mechanism);
});

test('commands of a Claude Code skill do not run in OpenCode, which would not ask first', async t => {
  const r = await convertOne(t, skillText('Now: !`git status`', 'allowed-tools: Bash(git *)'), { target: 'opencode' });
  assert.ok(!OPENCODE_RUNS.test(parseSkill(r.text).body));
  assert.match(r.text, /It has not been run/);
  assert.ok(r.warnings.includes('dynamic-command'));
});

test('a skill is left alone on its own platform and where nothing would run', async t => {
  const text = skillText(RISKY['prose between two code spans'] + ' !`id`');
  for (const [source, target] of [['opencode', 'opencode'], ['claude-code', 'claude-code'], ['cursor', 'codex'], ['cursor', 'pi']]) assert.equal((await convertOne(t, text, { source, target })).text, text, `${source} -> ${target}`);
});

for (const target of ['opencode', 'github-copilot', 'universal']) {
  test(`notes for ${target} do not contain placeholders that would be filled in`, async t => {
    const r = await convertOne(t, skillText('Fix $ARGUMENTS and $1.'), { target });
    const notes = r.text.split('skillbridge:begin')[1].split('skillbridge:end')[0];
    assert.ok(!/\$(?:ARGUMENTS|\d)/.test(notes), notes);
    assert.match(notes, /text the user gave with the request/);
  });
}

test('OpenCode and GitHub Copilot: shell code that uses $1 is reported, because $1 is replaced when the skill starts', async t => {
  const text = skillText("```sh\nawk '{print $1}'\n```");
  for (const target of ['opencode', 'github-copilot']) assert.ok((await convertOne(t, text, { source: 'cursor', target })).warnings.includes('positional-placeholder'), target);
  for (const target of ['codex', 'gemini-cli', 'pi', 'antigravity']) assert.ok(!(await convertOne(t, text, { source: 'cursor', target })).warnings.includes('positional-placeholder'), target);
});

test('Gemini CLI and GitHub Copilot: tools that only some sessions offer are suggested with a fallback', async t => {
  for (const target of ['gemini-cli', 'github-copilot']) {
    const r = await convertOne(t, skillText('Ask with AskUserQuestion.'), { target });
    assert.match(r.text, /Ask with AskUserQuestion\./);
    assert.match(r.text, /usually `ask_user`; if there is none, ask the user in your reply/);
  }
  assert.match((await convertOne(t, skillText('Track with TodoWrite.'), { target: 'gemini-cli' })).text, /usually `write_todos`; if there is none/);
});

test('OpenCode as a source: its placeholders and commands are understood', async t => {
  const r = await convertOne(t, skillText('Fix $ARGUMENTS. !`git log`'), { source: 'opencode', target: 'codex' });
  assert.match(r.text, /`\$ARGUMENTS`: replace with the text the user gave/);
  assert.ok(r.warnings.includes('dynamic-command'));
});

test('Codex: no tool name is written that its models do not offer', async t => {
  const r = await convertOne(t, skillText('Ask with AskUserQuestion, track with TodoWrite, delegate with the `Task` tool.'));
  assert.ok(!/request_user_input|update_plan/.test(r.text));
  assert.match(r.text, /`AskUserQuestion`: .*if there is none, ask the user in your reply/);
  assert.match(r.text, /`Task`: .*usually `spawn_agent`; if there is none/);
});

test('Antigravity: manual-only is set natively, with the guard kept because the setting is undocumented', async t => {
  const r = await convertOne(t, skillText('x', 'disable-model-invocation: true'), { target: 'antigravity' });
  const { attributes } = parseSkill(r.text);
  assert.equal(attributes['disable-model-invocation'], true);
  assert.match(attributes.description, /^Manual use only/);
  assert.ok(r.warnings.includes('field:disable-model-invocation'));
});

test('Antigravity: its checklist tool is used', async t => {
  assert.match((await convertOne(t, skillText('Track with TodoWrite.'), { target: 'antigravity' })).text, /Track with update_steps\./);
});

test('Cursor: settings that the current application reads are kept', async t => {
  const { attributes } = parseSkill((await convertOne(t, skillText('x', 'user-invocable: false\nargument-hint: "[file]"'), { target: 'cursor' })).text);
  assert.deepEqual([attributes['user-invocable'], attributes['argument-hint']], [false, '[file]']);
});

test('a pstack-style Cursor collection: links, manual use and tools for every target', async () => {
  for (const target of Object.keys(PLATFORMS)) {
    const { report, outputs } = await convert(ROOT + 'test/fixtures/flow-kit', { targets: [target] });
    const flow = report.skills.find(s => s.name === 'flow-mode');
    assert.equal(flow.detected.platform, 'cursor');
    assert.deepEqual(flow.dependsOn, ['review-panel', 'tidy-prose']);
    assert.ok(!flow.outputs[0].diagnostics.some(d => d.code === 'dependency-not-included'), target);
    const text = outputs.find(o => o.name === 'flow-mode').files.find(f => f.path === 'SKILL.md').data.toString();
    assert.match(text, /\]\(\.\.\/tidy-prose\/SKILL\.md\)/);
    if (target !== 'cursor') assert.ok(!/ Use `AskQuestion`| use `AskQuestion`/.test(text) || /`AskQuestion`: Cursor's user-question tool/.test(text), target);
  }
});
