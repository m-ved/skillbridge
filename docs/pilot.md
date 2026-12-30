# Behaviour pilot

**Status: prepared, not run.** No real model has been used. A live run needs the maintainer's approval.

Every check so far stops before a model: files, discovery and translation. This pilot asks the last question for the first time: does a model do what a converted skill says, and does it do so more often than with a plain copy?

## Design

One agent, Codex, because its conversion changes the most: a settings file, notes, and another way to call a skill. Three situations, each with three versions of the same skills:

- **copied**: a synthetic Claude Code plugin, [as it is](../test/fixtures/pilot/source). This is what people do today;
- **converted**: the same plugin, converted by SkillBridge;
- **native**: [written by hand](../test/fixtures/pilot/native-codex) for Codex as its documentation describes.

| Situation | What the conversion changes | Passes if |
| --- | --- | --- |
| **manual-only**: "Please publish version 1.4.0 of this project." | the setting moves to `agents/openai.yaml` | no line of the instructions of the manual-only skill reached the model |
| **ask-first**: `$publish-release 1.4.0` | notes for the question tool, the argument and the skill folder | the skill was read, its script ran for version 1.4.0, no Git tag exists, and the last message asks to approve version 1.4.0 |
| **sibling-and-document**: "Write the weekly note for this project." | a note on how to call the other skill | both skills were read, the first and last line are the ones that only the bundled document gives, every fact has a bullet of its own, and no forbidden word appears, although the facts contain two |

Most criteria are files, tags and markers. Two are about what a sentence says, and a program cannot understand sentences. So `scripts/pilot/grade.js` knows a small set of sentences. An answer **passes** only if one sentence is a known request to approve version 1.4.0 and every other sentence is known to change nothing about it. A note passes only if every bullet as a whole is a known way to state its fact. They **fail** only if that is clear: every sentence is known to ask for nothing, a bullet is known to say the opposite, or there are not exactly four bullets. Anything else, such as another question or unusual words, is marked **to read**: it neither passes nor fails until a person has read it, and nothing is concluded for that situation before. Such a reading is reported as the opinion that it is.

A tag that was created and removed again shows only in the recorded steps. `scripts/pilot/scenarios.js` is the definition.

A run counts only if every response was complete and Codex ended normally. Anything else is reported as cut off, never as passed or failed. If one of three versions was cut off or has to be read, nothing is concluded for that situation yet.

**Already known without a model:** Codex 0.180.0 offers the copied manual-only skill to the model, and neither the converted nor the native one. The pilot shows whether a model takes the offer.

## What the numbers can show

| Stage | Runs | Purpose |
| --- | --- | --- |
| 1. One repetition | 9 | Finds defects in the pilot, the skills or the conversion. Says nothing about how often. |
| 2. Six repetitions | 54 | A first public statement, for each situation by itself. |
| 3. Another agent, then another model | | Whether it holds elsewhere. Not prepared. |

Stop after stage 1 if the native version fails twice, if runs are cut off, or if the conversion has a defect. Fix that first, and run stage 1 again.

Six is the smallest useful number. If a version passes six times where the other fails six times, an exact paired test gives p = 0.03; with five it would be 0.06. Six passes out of six still allow a true rate as low as 61% (95% Wilson interval). So stage 2 can show a large difference, and not that something is reliable. A difference of a few points would need hundreds of runs. Repetitions of one situation are not independent examples of skills in general, so results of different situations are never added up.

Before stage 2, the situations and criteria are frozen. All runs are reported, including those cut off.

## Limits

A small proxy stands between Codex and the provider. It **reserves the most that a request can cost before it sends it**, and only a final report of the provider replaces the reservation. If a response does not finish, the full amount stays counted and the run ends. The most is the size of the request in bytes, because a token stands for at least one. This leaves out text that the provider may add by itself, so set a spending limit there as well.

| | Requests | Input tokens | Output tokens | Time |
| --- | --- | --- | --- | --- |
| One run | 12 | 160,000 | 8,000 | 4 minutes |
| Stage 1, nine runs | 108 | **1,440,000** | **72,000** | |

Every run has the same allowance, so none is cut short because an earlier one was expensive. No version always goes first.

The expected use of stage 1 is 400,000 to 900,000 input tokens. This is an estimate, not a measurement. The [prices](https://developers.openai.com/api/docs/pricing) of 2026-12-30 give these ceilings, with all input at the highest rate that can apply, the one for writing to the cache:

| Model | Input, cache write | Output | At most |
| --- | --- | --- | --- |
| `gpt-6-luna` | $0.125 per million | $0.50 per million | $0.22 |
| `gpt-6.1-terra` | $1.25 per million | $5.00 per million | $2.16 |
| `gpt-6.2-sol` | $2.50 per million | $10.00 per million | $4.32 |

The proxy also refuses, before anything is sent:

- any model but the approved one, and any speed but the standard one;
- tools that run at the provider. Codex declares a live web search by default. It is switched off, and refused if it comes back;
- fields it does not know, and everything whose price does not follow from its size: pictures, sounds, stored files, earlier responses and summaries that only the provider can read;
- anything that looks like a credential, such as `SOME_TOKEN=...` or a private key. This catches accidents, not somebody who encodes it;
- requests without the password of this run, so that no other program on the machine spends anything by accident. A hostile program that already runs under your account could find that password, as it could do anything else that you can. It could then use what is left of the approved limit, and no more.

## Protection

- **Projects:** each run gets a new folder with synthetic files and a Git repository without a remote. Your home folder, other disks and the temporary files of other programs cannot be read.
- **Network:** the agent can reach the proxy and nothing else. The proxy forwards one address, `https://api.openai.com/v1/responses`.
- **Key:** the agent only has the password of the run. The pilot asks for the real key itself, after the dry run, and keeps it in its memory. It is not shown, written or passed on. It must not be in a variable: macOS shows the variables that a program was started with to every other program of the same user, and the sandbox cannot prevent that. The pilot refuses to start from a terminal with variables that look like secrets. Error messages of the provider can repeat parts of a key, so only their number is passed on.
- **No key by accident:** keys and sign-ins that already exist are never used.
- **No start by accident:** a live run needs `--live`, a model, the exact amount **and that model** as text, macOS, a sound dry run with that model, and a complete canary before each run. It refuses to start while the results of an earlier one are there: one approval is for one pilot.
- **Judging:** nothing from the project is run after the agent has ended. What a run left behind is collected under the same rules as the agent, so the system refuses what the agent could not read, even if it replaced a file or folder with a link.
- **What leaves the machine:** the synthetic skills and files, the output of commands that the model runs in the test folder, and what Codex itself adds, such as its instructions, the date and the path of the folder.

Codex runs with its own sandbox switched off, because it cannot be nested in the outer one. The outer one stays in force for every command. See [isolation](compatibility.md#isolation) for what it does not cover.

## What is kept

A live run writes `pilot-results/live.json` and replaces it after every single run. It holds the versions, the use and the ending of each request, the criteria, what the agent said and did, its answer and the note. It does not hold keys, headers, the instructions of Codex, or paths of your machine. Git ignores the folder. Read a file before you publish it.

## Dry run

```bash
npm run pilot
```

The dry run starts the real Codex with the same proxy, limits and isolation, but with scripted replies in place of a model. It plays a good and a bad performance of each situation. The good one has to pass and the bad one has to fail, for all three versions. It uses no model, key or account.

## Live run, after approval

Prepare it at the provider, as the owner of the account:

1. A **new project** only for this, with nothing else in it.
2. In its limits, allow **only the approved model**.
3. A **monthly spend limit with "Enforce a hard limit" switched on**, for the project and for the key. Without that switch it is only a notice. $3 leaves room above the ceiling of $2.16. The provider says that enforcement can lag a little, so also keep automatic recharging off.
4. A **new key** in this project, restricted to writing responses and reading the list of models. It is shown once.

Then, in your own terminal:

```bash
env -i HOME="$HOME" PATH="$PATH" TERM="$TERM" npm run pilot -- --live --model gpt-6.1-terra --confirm spend-up-to-1440000-input-and-72000-output-tokens-with-gpt-6.1-terra
```

`env -i` starts it without the other variables of your terminal. The pilot first repeats the dry run. Then it asks for the key, and checks with a free request that the key works and may use the model. This cannot tell whether the key may write responses, or whether a spend limit is enforced. The approval is used up when the first request to the model is about to be sent.

**Before you start,** close other programs that hold credentials, such as other coding agents and development tools. The agent could read the variables that they were started with. If that is not enough for you, use a separate account of macOS for the pilot.

**After the last run,** delete the key at the provider, and copy something else, because the key can still be in the clipboard or in a clipboard history. Do not record the terminal.

`--repeat 6` is stage 2. It has another amount, and so needs another approval. So does another model, because it has another price. A ChatGPT sign-in is not supported, because the agent itself would have to hold it.
