# Contributing

Thank you for helping. Questions and half-finished ideas are welcome as [issues](https://github.com/m-ved/skillbridge/issues/new/choose); [ROADMAP.md](ROADMAP.md) lists good places to start.

## Set up

You need Node.js 20 or later and Git.

```bash
git clone https://github.com/m-ved/skillbridge.git
cd skillbridge
npm ci
npm run check   # syntax
npm test        # well under a minute
```

You do not need any agent installed for this. `src/ir.js` and `src/emit.js` are the heart of the program, and [docs/architecture.md](docs/architecture.md) is a short map.

## Good first contributions

- **Correct a platform file** when a product renames a tool or adds a setting. See [docs/adapters.md](docs/adapters.md).
- **Report a skill that converts badly**, with a link or a minimal copy, and what you expected.
- **Run `npm run verify:hosts`** on another system or agent version, or add an agent. It is free, and on macOS the system keeps the agents away from the internet, your files and your accounts.

## Pull requests

Small ones get merged faster. CI runs on Linux, macOS and Windows. Help from a coding agent is fine if you have read and understood every line, because you will be asked about them.

## Expectations

- Show the problem first: a failing test, a real skill, or a link to documentation.
- Prefer the smallest change. New dependencies need a strong reason.
- A diagnostic must be true, say what to do or what was lost, and not fire on ordinary text. Try it on a few public collections.
- Never weaken a test to make it pass. If expected output changes on purpose, run `npm run test:update-golden` and explain the difference.
- Record choices that are not obvious in [docs/decisions.md](docs/decisions.md).
- Use fixtures that you wrote, or that have a license allowing it, with attribution.

Changes that will be declined: running code from a skill, transferring permission grants, installing into an agent's folders automatically, telemetry, and support claims without a source.

By contributing, you agree that your work is licensed under the [MIT License](LICENSE). Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).
