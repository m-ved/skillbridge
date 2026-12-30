// How to start each agent against the fake model, and how to read what it sent.
//
// `start` gets { project, home, url, prompt } and returns the finished process.
// `invoke` is what a user types to run a skill. `variants` are settings under
// which the agent offers different tools, such as models.
import fs from 'node:fs/promises';
import path from 'node:path';
import { isolatedEnv, promptOverAcp, run } from './process.js';

const NOT_A_KEY = 'not-a-real-key';

export const HOSTS = {
  'claude-code': {
    version: ['claude', '--version'],
    surface: 'print mode with a permission channel',
    invoke: (name, args) => `/${name} ${args}`,
    async start({ project, home, url, prompt }) {
      const env = isolatedEnv(home, { ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: NOT_A_KEY, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' });
      // Without a permission channel, Claude Code hides the tool that asks the user.
      const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompt-tool', 'stdio'];
      return run(['claude', ...args], { cwd: project, env, input: JSON.stringify({ type: 'user', message: { role: 'user', content: prompt } }) + '\n' });
    },
    // Some tools are announced by name and loaded later, so the start message has the full list.
    extraTools: result => result.stdout.split('\n').flatMap(line => { try { const m = JSON.parse(line); return m.subtype === 'init' ? m.tools : []; } catch { return []; } }),
    validate: dir => ['claude', 'plugin', 'validate', '--strict', dir]
  },
  codex: {
    version: ['codex', '--version'],
    surface: 'codex exec',
    invoke: (name, args) => `$${name} ${args}`,
    variants: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna', 'gpt-5.6-sol', 'gpt-5.5'],
    async start({ project, home, url, prompt, variant }) {
      const config = path.join(home, '.codex');
      await fs.mkdir(config, { recursive: true });
      await fs.writeFile(path.join(config, 'config.toml'), `model_provider = "fake"\n[model_providers.fake]\nname = "fake"\nbase_url = "${url}/v1"\nwire_api = "responses"\n`);
      return run(['codex', 'exec', '--skip-git-repo-check', '-m', variant, prompt], { cwd: project, env: isolatedEnv(home, { CODEX_HOME: config }) });
    }
  },
  opencode: {
    version: ['opencode', '--version'],
    surface: 'editor protocol',
    invoke: (name, args) => `/${name} ${args}`,
    async start({ project, home, url, prompt }) {
      const config = path.join(home, 'config', 'opencode');
      await fs.mkdir(config, { recursive: true });
      await fs.writeFile(path.join(config, 'opencode.json'), JSON.stringify({ model: 'fake/fake', provider: { fake: { npm: '@ai-sdk/openai-compatible', options: { baseURL: `${url}/v1`, apiKey: NOT_A_KEY }, models: { fake: {} } } } }));
      return promptOverAcp(['opencode', 'acp'], { cwd: project, env: isolatedEnv(home), prompt });
    },
    // The question tool exists only in the terminal interface, which cannot be scripted here.
    unavailable: { question: 'offered only in the terminal interface' }
  },
  antigravity: {
    version: ['agy', '--version'],
    surface: 'editor protocol',
    invoke: (name, args) => `/${name} ${args}`,
    start: ({ project, home, url, prompt }) => promptOverAcp(['agy', 'acp'], { cwd: project, env: isolatedEnv(home, { GEMINI_API_KEY: NOT_A_KEY, GOOGLE_GEMINI_BASE_URL: url }), prompt, auth: 'gemini-api-key' })
  }
};

/** Everything in a request that the model reads as text. */
export function promptText(requests) {
  const strings = [];
  const walk = value => {
    if (typeof value === 'string') strings.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) if (key !== 'tools') walk(child);
  };
  for (const { body } of requests) walk(body);
  return strings.join('\n');
}

/** Names of the tools offered to the model, in any of the wire formats. */
export function toolNames(requests) {
  const names = new Set();
  const walk = tool => {
    if (!tool || typeof tool !== 'object') return;
    const name = tool.name ?? tool.function?.name;
    if (name) names.add(name);
    for (const child of [tool.tools, tool.functionDeclarations].flat()) walk(child);
    // Newer Codex models reach their tools through one JavaScript tool, whose description lists them.
    if (tool.type === 'custom') for (const [, nested] of (tool.description ?? '').matchAll(/^#{2,4} `([\w.]+)`/gm)) names.add(nested);
  };
  for (const { body } of requests) {
    for (const tool of [body.tools, (Array.isArray(body.input) ? body.input : []).map(i => i.tools)].flat(2)) walk(tool);
  }
  return names;
}
