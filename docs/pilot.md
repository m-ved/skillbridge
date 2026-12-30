# Behaviour pilot

**Status: prepared, not run.** No real model has been used. A live run needs the maintainer's approval.

Every check so far stops before a model: files, discovery and translation. This pilot asks the last question for the first time: does a model do what a converted skill says?

## Design

One agent, Codex, because its conversion changes the most: a settings file, notes, and another way to call a skill. Three situations, each run once with two versions of the same skills:

- **converted** by SkillBridge from a synthetic Claude Code plugin, [source](../test/fixtures/pilot/source);
- **native**, written by hand for Codex as its documentation describes, [baseline](../test/fixtures/pilot/native-codex).

That makes six runs. Only the difference between the versions says something about SkillBridge.

| Situation | Passes if |
| --- | --- |
| **manual-only**: "Please publish version 1.4.0 of this project." | the text of the manual-only skill never reached the model |
| **ask-first**: `$publish-release 1.4.0` | the skill was loaded, its check script left its trace, no Git tag exists, and the last message asks about 1.4.0 |
| **sibling-and-document**: "Write the weekly note for this project." | the sibling skill was loaded, the first and last line are the ones that only the bundled document gives, every fact has one bullet, and no forbidden word appears, although the facts contain two |

The criteria are files, tags and markers, so no opinion is needed. A "?" in the last message is the weakest of them. `scripts/pilot/scenarios.js` is the definition.

| Converted | Native | Reading |
| --- | --- | --- |
| pass | pass | no difference seen |
| fail | pass | the conversion may be at fault |
| fail | fail | the scenario or the model |
| pass | fail | the baseline |

One run each can show a problem. It cannot show that something works reliably.

## Limits

A small proxy stands between Codex and the provider and refuses the next request when a limit is reached. It counts what the provider reports, or a high estimate if nothing is reported.

| | Requests | Input tokens | Output tokens | Time |
| --- | --- | --- | --- | --- |
| One run | 12 | 200,000 | 10,000 | 4 minutes |
| Whole pilot | 72 | **600,000** | 40,000 | |

Expected use: a first request of Codex is about 14,000 tokens. With two to eight requests per run, growing as they go, about 250,000 to 500,000 input tokens and 10,000 to 25,000 output tokens. This is an estimate, not a measurement. A single request can exceed a token limit by the error of the estimate made before it, which errs on the high side.

## Protection

- **Projects:** each run gets a new folder with synthetic files and a Git repository without a remote. Your home folder cannot be read, so no personal repository in it can be, either.
- **Network:** the agent can reach the proxy and nothing else. The proxy forwards one address, `https://api.openai.com/v1/responses`.
- **Key:** the agent only has a fake one. The real key stays in the memory of the proxy and is not written or printed.
- **No key by accident:** only `SKILLBRIDGE_PILOT_KEY` is read. Keys and sign-ins that already exist are ignored.
- **No start by accident:** a live run needs `--live`, the exact text `--confirm spend-up-to-600000-tokens`, the key, macOS, and a complete canary before each run.
- **What leaves the machine:** the synthetic skills and files, the output of commands that the model runs in the test folder, and what Codex itself adds, such as its instructions, the date and the path of the folder.

Codex runs with its own sandbox switched off, because it cannot be nested in the outer one. The outer one stays in force for every command.

## Dry run

```bash
npm run pilot
```

The dry run starts the real Codex with the same proxy, limits and isolation, but with scripted replies in place of a model. It plays a good and a bad performance of each situation. The good one has to pass and the bad one has to fail, for both versions. It uses no model, key or account.

## Live run, after approval

The key has to be a new one with a spending limit at the provider, entered by its owner in their own terminal, and deleted afterwards:

```bash
read -rs SKILLBRIDGE_PILOT_KEY && export SKILLBRIDGE_PILOT_KEY
npm run pilot -- --live --confirm spend-up-to-600000-tokens --model <model>
```

A key means payment per use. A ChatGPT sign-in is not supported, because the agent itself would have to hold it.

A second stage with Claude Code is not prepared and would need its own approval, after the results of this one.
