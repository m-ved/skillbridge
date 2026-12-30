// Drives Safari and Firefox through the drivers that come with them. They are
// used in CI only, because Safari has to be told first that it may be driven.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';

const DRIVERS = {
  safari: { program: 'safaridriver', args: port => ['-p', String(port)], capabilities: () => ({ browserName: 'safari' }) },
  firefox: { program: 'geckodriver', args: port => ['--port', String(port)], capabilities: downloads => ({ browserName: 'firefox', 'moz:firefoxOptions': { args: ['-headless'], prefs: { 'browser.download.folderList': 2, 'browser.download.dir': downloads, 'browser.download.useDownloadDir': true, 'browser.helperApps.neverAsk.saveToDisk': 'application/zip' } } }) }
};
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

export async function drive(name, { downloads } = {}) {
  const driver = DRIVERS[name], port = await freePort(), child = spawn(driver.program, driver.args(port), { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', failure = null;
  for (const stream of [child.stdout, child.stderr]) { stream.on('data', data => { output += data; }); stream.unref(); }
  child.once('error', error => { failure = error; });
  child.unref();
  const kill = () => child.kill('SIGKILL');
  process.once('exit', kill);
  async function call(method, path, body) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { method, signal: AbortSignal.timeout(60_000), ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) }), { value } = await response.json();
    if (!response.ok) throw new Error(`${name}: ${value?.error}: ${String(value?.message).slice(0, 600)}`);
    return value;
  }
  try {
    for (const end = Date.now() + 30_000; ;) {
      if (failure) throw new Error(`${driver.program} could not be started: ${failure.message}`);
      if (await call('GET', '/status').then(s => s.ready, () => false)) break;
      if (Date.now() > end) throw new Error(`${driver.program} did not get ready: ${output.slice(-500)}`);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const { sessionId, capabilities } = await call('POST', '/session', { capabilities: { alwaysMatch: driver.capabilities(downloads) } }), at = `/session/${sessionId}`;
    const run = (script, ...args) => call('POST', `${at}/execute/sync`, { script, args });
    return {
      version: `${capabilities.browserName} ${capabilities.browserVersion}`,
      run,
      go: url => call('POST', `${at}/url`, { url }),
      size: (width, height) => call('POST', `${at}/window/rect`, { width, height }),
      async until(expression, milliseconds = 30_000) {
        for (const end = Date.now() + milliseconds; ;) {
          const value = await run(`return ${expression}`).catch(() => null);
          if (value) return value;
          if (Date.now() > end) throw new Error(`${name}: never became true: ${expression}\n${await run('return document.body.innerText.slice(0, 1500)').catch(e => e.message)}`);
          await new Promise(resolve => setTimeout(resolve, 60));
        }
      },
      async screenshot(file) { await fs.writeFile(file, Buffer.from(await call('GET', `${at}/screenshot`), 'base64')); },
      async close() { await call('DELETE', at).catch(() => {}); process.off('exit', kill); kill(); }
    };
  } catch (error) { process.off('exit', kill); kill(); throw error; }
}

/** The answers of `fakeGitHub`, as a server. Also counts who asks for anything else. */
export async function serveGitHub(github) {
  const others = [];
  const server = http.createServer(async (request, response) => {
    const [, kind, rest] = /^\/(api|raw)(\/.*)$/.exec(request.url) ?? [];
    response.setHeader('access-control-allow-origin', '*');
    response.setHeader('access-control-expose-headers', 'X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After');
    if (!kind) { others.push(request.url); return response.end('reached'); }
    const { status, headers = {}, body = '' } = await github.answer(`https://${kind === 'api' ? 'api.github.com' : 'raw.githubusercontent.com'}${rest}`);
    response.writeHead(status, headers);
    response.end(body);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${server.address().port}`, others, close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}
