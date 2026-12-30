// Drives an installed Chrome, Chromium or Edge for the tests, without any
// dependency. All requests to GitHub are answered here, from a local Git
// repository, so a test needs no network and always gets the same content.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PLACES = {
  darwin: ['Google Chrome', 'Chromium', 'Microsoft Edge'].map(name => `/Applications/${name}.app/Contents/MacOS/${name}`),
  linux: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].flatMap(name => [`/usr/bin/${name}`, `/snap/bin/${name}`]),
  win32: [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)']].filter(Boolean).flatMap(dir => [path.join(dir, 'Google/Chrome/Application/chrome.exe'), path.join(dir, 'Microsoft/Edge/Application/msedge.exe')])
};
/** The browser to use, or null. CHROME_PATH chooses another one. */
export const findBrowser = () => process.env.CHROME_PATH ?? PLACES[process.platform]?.find(existsSync) ?? null;

/**
 * Answers like GitHub, from repositories on this disk.
 * @param {Record<string, string>} repositories "owner/repo" -> folder
 * @param {(request: { url: string, kind: string }) => object | null | undefined} change replaces an answer: { status, headers, body, wait }
 */
export function fakeGitHub(repositories, change = () => null) {
  const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  const requests = [];
  async function answer(url) {
    const { hostname, pathname } = new URL(url), parts = pathname.slice(1).split('/').map(decodeURIComponent);
    const api = hostname === 'api.github.com', [owner, repo] = api ? parts.slice(1) : parts, dir = repositories[`${owner}/${repo}`];
    const kind = !api ? 'file' : parts[3] === 'commits' ? 'commit' : 'tree', other = await change({ url, kind });
    requests.push({ url, kind });
    if (other?.wait) await new Promise(resolve => setTimeout(resolve, other.wait));
    if (other?.status) return other;
    if (!dir) return { status: 404, body: '{}' };
    try {
      if (kind === 'commit') return { status: 200, body: git(dir, 'rev-parse', '--verify', `${parts.slice(4).join('/')}^{commit}`).toString().trim() };
      if (kind === 'file') return { status: 200, body: git(dir, 'cat-file', 'blob', `${parts[2]}:${parts.slice(3).join('/')}`) };
      const tree = git(dir, 'ls-tree', '-r', '-t', '-z', '--long', parts[5]).toString().split('\0').filter(Boolean).map(line => { const [, mode, type, sha, size, file] = line.match(/^(\d+) (\w+) (\w+) +(\S+)\t([\s\S]+)$/); return { path: file, mode, type, sha, ...(size !== '-' && { size: Number(size) }) }; });
      return { status: 200, body: JSON.stringify({ sha: parts[5], truncated: false, tree, ...other }) };
    } catch { return { status: kind === 'commit' ? 422 : 404, body: '{}' }; }
  }
  return { answer, requests };
}

export async function openBrowser() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'skillbridge-chrome-'));
  const child = spawn(findBrowser(), ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let timer;
  const address = await new Promise((resolve, reject) => {
    let text = '';
    timer = setTimeout(() => reject(new Error('The browser did not start: ' + text.slice(-500))), 30_000);
    child.stderr.on('data', data => { text += data; const found = text.match(/ws:\/\/([^/\s]+)/); if (found) resolve(found[1]); });
    child.once('error', error => reject(new Error(`The browser could not be started: ${error.message}`)));
    child.once('exit', code => reject(new Error(`The browser ended with ${code}: ${text.slice(-500)}`)));
  }).catch(async error => {
    // Whoever called gets nothing to close, so it has to happen here.
    child.kill('SIGKILL');
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
    throw error;
  }).finally(() => clearTimeout(timer));
  // Neither may the browser keep the tests from ending, nor stay behind when they do.
  child.unref();
  child.stderr.unref();
  process.once('exit', () => child.kill('SIGKILL'));
  const pages = [];

  /** @param {{ github?: ReturnType<typeof fakeGitHub>, width?: number, height?: number, scheme?: 'light'|'dark' }} options without `github`, nothing outside this computer can be reached; 'live' lets requests to GitHub through */
  async function page(url, { github, width = 1280, height = 900, scheme = 'light' } = {}) {
    const target = await (await fetch(`http://${address}/json/new?about:blank`, { method: 'PUT' })).json(), socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    const waiting = new Map(), problems = [], outside = [], sessions = new Set();
    let next = 0;
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const id = ++next; waiting.set(id, { resolve, reject, method }); socket.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) })); });
    const watch = async sessionId => { await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId); };
    async function paused({ requestId, request }, sessionId) {
      const { hostname, protocol } = new URL(request.url);
      if (hostname === '127.0.0.1' || protocol === 'blob:' || protocol === 'data:') return send('Fetch.continueRequest', { requestId }, sessionId);
      if (github === 'live' && ['api.github.com', 'raw.githubusercontent.com'].includes(hostname)) return send('Fetch.continueRequest', { requestId }, sessionId);
      const known = ['api.github.com', 'raw.githubusercontent.com'].includes(hostname) && github;
      if (!known) { outside.push(request.url); return send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, sessionId); }
      const { status, headers = {}, body = '' } = await github.answer(request.url);
      if (status === 'fail') return send('Fetch.failRequest', { requestId, errorReason: 'ConnectionFailed' }, sessionId);
      return send('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders: Object.entries({ 'access-control-allow-origin': '*', 'access-control-expose-headers': 'X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After', ...headers }).map(([name, value]) => ({ name, value: String(value) })), body: Buffer.from(body).toString('base64') }, sessionId);
    }
    socket.onmessage = ({ data }) => {
      const { id, method, params, result, error, sessionId } = JSON.parse(data);
      if (id) { const call = waiting.get(id); waiting.delete(id); if (error) call.reject(new Error(`${call.method}: ${error.message}`)); else call.resolve(result); return; }
      if (method === 'Fetch.requestPaused') paused(params, sessionId).catch(() => {});
      if (method === 'Target.attachedToTarget') { sessions.add(params.sessionId); (async () => { await watch(params.sessionId).catch(() => {}); await send('Runtime.enable', {}, params.sessionId).catch(() => {}); await send('Runtime.runIfWaitingForDebugger', {}, params.sessionId).catch(() => {}); })(); }
      if (method === 'Runtime.exceptionThrown') problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
      if (method === 'Log.entryAdded' && params.entry.level === 'error') problems.push(params.entry.text);
    };
    await Promise.all([send('Runtime.enable'), send('Log.enable'), send('Page.enable'), watch(), send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }), send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 }), send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] })]);
    const run = async expression => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    const self = {
      run, problems, outside, send,
      /** Run something inside the worker that was started last. */
      async inWorker(expression) { const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, [...sessions].at(-1)); if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text); return result.value; },
      /** Wait until an expression is true. */
      async until(expression, milliseconds = 20_000) {
        for (const end = Date.now() + milliseconds; ;) {
          const value = await run(expression).catch(() => null);
          if (value) return value;
          if (Date.now() > end) throw new Error(`Never became true: ${expression}\n${await run('document.getElementById("results")?.innerText.slice(0, 600)').catch(() => '')}\n${problems.join('\n')}`);
          await new Promise(resolve => setTimeout(resolve, 40));
        }
      },
      async screenshot(file, { full = true } = {}) {
        const { cssContentSize } = await send('Page.getLayoutMetrics'), { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full, ...(full && { clip: { x: 0, y: 0, width, height: Math.min(cssContentSize.height, 6000), scale: 1 } }) });
        await fs.writeFile(file, Buffer.from(data, 'base64'));
      },
      disconnect() { socket.close(); },
      async close() { socket.close(); await fetch(`http://${address}/json/close/${target.id}`, { signal: AbortSignal.timeout(3_000) }).catch(() => {}); }
    };
    pages.push(self);
    const loaded = new Promise(resolve => { const old = socket.onmessage; socket.onmessage = event => { old(event); if (JSON.parse(event.data).method === 'Page.loadEventFired') resolve(); }; });
    await send('Page.navigate', { url });
    await loaded;
    return self;
  }
  return {
    page,
    async close() {
      for (const p of pages) p.disconnect();
      const ended = new Promise(resolve => { if (child.exitCode !== null || child.signalCode) resolve(); else child.once('exit', resolve); });
      child.kill();
      // A browser that is still busy with a page can take for ever to end by itself.
      const timer = setTimeout(() => child.kill('SIGKILL'), 3_000);
      await ended;
      clearTimeout(timer);
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
    }
  };
}
