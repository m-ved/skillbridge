// Running programs with a time limit. Isolation is added by the caller, see isolation.js.
import { execFile, spawn } from 'node:child_process';

const LIMIT = 45_000;

export function run([file, ...args], { input = '', ...options } = {}) {
  return new Promise(resolve => {
    const child = execFile(file, args, { timeout: LIMIT, maxBuffer: 64 * 1024 * 1024, ...options }, (error, stdout, stderr) => resolve({ missing: error?.code === 'ENOENT', code: error ? error.code ?? 1 : 0, stdout, stderr }));
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
  });
}

/** Send one prompt through the Agent Client Protocol, which several agents offer for editors. */
export function promptOverAcp([file, ...args], { cwd, env, prompt, auth }) {
  return new Promise(resolve => {
    const child = spawn(file, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let buffer = '', stderr = '', error = null, commands = [];
    const finish = message => { error ??= message ?? null; clearTimeout(timer); child.kill(); };
    const timer = setTimeout(() => finish('timed out'), LIMIT);
    const send = (id, method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const open = () => send('session', 'session/new', { cwd, mcpServers: [] });
    child.on('error', e => { error = e.message; });
    child.stdin.on('error', () => {});
    child.stderr.on('data', d => { stderr += d; });
    child.on('close', () => { clearTimeout(timer); resolve({ code: error ? 1 : 0, stdout: '', stderr: error ? `${error}\n${stderr}` : stderr, commands }); });
    child.stdout.on('data', data => {
      buffer += data;
      for (let end; (end = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(end + 1)) {
        let message;
        try { message = JSON.parse(buffer.slice(0, end)); } catch { continue; }
        if (message.params?.update?.sessionUpdate === 'available_commands_update') commands = message.params.update.availableCommands;
        if (message.method === 'session/request_permission') {
          // Only the fake model can ask for a tool, and it asks for nothing but loading a skill.
          const option = message.params.options.find(o => o.kind === 'allow_once') ?? message.params.options[0];
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { outcome: { outcome: 'selected', optionId: option.optionId } } }) + '\n');
          continue;
        }
        if (message.id === undefined || message.method) continue;
        if (message.error) return finish(`${message.id}: ${message.error.message}`);
        if (message.id === 'init') { if (auth) send('auth', 'authenticate', { methodId: auth }); else open(); }
        if (message.id === 'auth') open();
        if (message.id === 'session') send('prompt', 'session/prompt', { sessionId: message.result.sessionId, prompt: [{ type: 'text', text: prompt }] });
        if (message.id === 'prompt') finish();
      }
    });
    send('init', 'initialize', { protocolVersion: 1, clientCapabilities: {} });
  });
}
