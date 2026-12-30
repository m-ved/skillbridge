// How to start each agent against the fake model, and how to read what it sent.
//
// `start` gets { project, home, url, prompt, wrap } and returns the finished process.
// `wrap` puts a command into the enforced isolation and must be used for every one.
// `needs` are exceptions from the rule that only the fake model can be reached:
// `ownPort` for a server of the agent itself on a port that we choose, `listens`
// for one on a port that nobody can choose, to which it need not connect.
// `invoke` is what a user types to run a skill, and `load` the tool call with
// which a model does so, for agents that have no command for it. `variants` are settings under
// which the agent offers different tools, such as models.
import fs from 'node:fs/promises';
import path from 'node:path';
import { isolatedEnv, NOT_A_KEY } from './isolation.js';
import { promptOverAcp, run } from './process.js';

/** Attempts to reach anything else go to the fake model as well, which refuses and records them. */
const proxy = url => ({ HTTP_PROXY: url, HTTPS_PROXY: url, http_proxy: url, https_proxy: url, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' });

export const HOSTS = {
  'claude-code': {
    version: ['claude', '--version'],
    surface: 'print mode with a permission channel',
    invoke: (name, args) => `/${name} ${args}`,
    async start({ project, home, url, prompt, wrap }) {
      const env = isolatedEnv(home, { ...proxy(url), ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: NOT_A_KEY, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CLAUDE_CODE_TMPDIR: path.dirname(home), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' });
      // Without a permission channel, Claude Code hides the tool that asks the user.
      const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompt-tool', 'stdio'];
      return run(wrap(['claude', ...args]), { cwd: project, env, input: JSON.stringify({ type: 'user', message: { role: 'user', content: prompt } }) + '\n' });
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
    async start({ project, home, url, prompt, variant, wrap }) {
      const config = path.join(home, '.codex');
      await fs.mkdir(config, { recursive: true });
      await fs.writeFile(path.join(config, 'config.toml'), `model_provider = "fake"\n[model_providers.fake]\nname = "fake"\nbase_url = "${url}/v1"\nwire_api = "responses"\n`);
      return run(wrap(['codex', 'exec', '--skip-git-repo-check', '-m', variant, prompt]), { cwd: project, env: isolatedEnv(home, { ...proxy(url), CODEX_HOME: config }) });
    }
  },
  opencode: {
    version: ['opencode', '--version'],
    surface: 'editor protocol',
    invoke: (name, args) => `/${name} ${args}`,
    needs: { ownPort: true },
    async start({ project, home, url, prompt, wrap, ownPort }) {
      const config = path.join(home, 'config', 'opencode');
      await fs.mkdir(config, { recursive: true });
      await fs.writeFile(path.join(config, 'opencode.json'), JSON.stringify({ model: 'fake/fake', provider: { fake: { npm: '@ai-sdk/openai-compatible', options: { baseURL: `${url}/v1`, apiKey: NOT_A_KEY }, models: { fake: {} } } } }));
      return promptOverAcp(wrap(['opencode', 'acp', '--port', String(ownPort), '--hostname', '127.0.0.1']), { cwd: project, env: isolatedEnv(home, proxy(url)), prompt });
    },
    // The question tool exists only in the terminal interface, which cannot be scripted here.
    unavailable: { question: 'offered only in the terminal interface' }
  },
  antigravity: {
    version: ['agy', '--version'],
    needs: { listens: true },
    surface: 'editor protocol',
    invoke: (name, args) => `/${name} ${args}`,
    start: ({ project, home, url, prompt, wrap }) => promptOverAcp(wrap(['agy', 'acp']), { cwd: project, env: isolatedEnv(home, { ...proxy(url), GEMINI_API_KEY: NOT_A_KEY, GOOGLE_GEMINI_BASE_URL: url }), prompt, auth: 'gemini-api-key' })
  },
  'gemini-cli': {
    version: ['gemini', '--version'],
    // Headless mode hides every tool that needs an approval.
    surface: 'editor protocol',
    variants: ['gemini-3.1-pro-preview', 'gemini-3.6-flash', 'gemini-2.5-pro'],
    // There is no command to start a skill. The model loads it with a tool.
    load: name => ({ name: 'activate_skill', input: { name } }),
    invoke: (name, args) => `Use the skill ${name}: ${args}`,
    start({ project, home, url, prompt, variant, wrap }) {
      const env = isolatedEnv(home, { ...proxy(url), GEMINI_API_KEY: NOT_A_KEY, GOOGLE_GEMINI_BASE_URL: url, GEMINI_CLI_TRUST_WORKSPACE: 'true' });
      return promptOverAcp(wrap(['gemini', '--acp', '--skip-trust', '-m', variant]), { cwd: project, env, prompt, auth: 'gemini-api-key' });
    },
    unavailable: { ask_user: 'offered only in the terminal interface', exit_plan_mode: 'offered only in plan mode' }
  },
  'github-copilot': {
    version: ['copilot', '--version'],
    surface: 'editor protocol, own model',
    invoke: (name, args) => `/${name} ${args}`,
    start({ project, home, url, prompt, wrap }) {
      const env = isolatedEnv(home, { ...proxy(url), COPILOT_HOME: path.join(home, '.copilot'), COPILOT_AUTO_UPDATE: 'false', COPILOT_PROVIDER_TYPE: 'openai', COPILOT_PROVIDER_BASE_URL: `${url}/v1`, COPILOT_PROVIDER_API_KEY: NOT_A_KEY, COPILOT_MODEL: 'fake' });
      return promptOverAcp(wrap(['copilot', '--acp']), { cwd: project, env, prompt });
    },
    unavailable: { ask_user: 'offered only in the terminal interface' }
  },
  pi: {
    version: ['pi', '--version'],
    surface: 'print mode',
    invoke: (name, args) => `/skill:${name} ${args}`,
    async start({ project, home, url, prompt, wrap }) {
      const config = path.join(home, '.pi', 'agent');
      await fs.mkdir(config, { recursive: true });
      await fs.writeFile(path.join(config, 'models.json'), JSON.stringify({ providers: { fake: { baseUrl: `${url}/v1`, apiKey: NOT_A_KEY, api: 'openai-completions', models: [{ id: 'fake' }] } } }));
      return run(wrap(['pi', '--print', '--approve', '--provider', 'fake', '--model', 'fake', prompt]), { cwd: project, env: isolatedEnv(home, { ...proxy(url), PI_CODING_AGENT_DIR: config, PI_OFFLINE: '1' }) });
    }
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
