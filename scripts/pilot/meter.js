// Stands between the agent and the provider. The agent can reach nothing else,
// holds only a fake key, and is cut off when a limit is reached.
import http from 'node:http';

/** Input counts cached tokens in full, as providers report them. */
export const LIMITS = Object.freeze({
  request: { output: 4_000 },
  run: Object.freeze({ requests: 12, input: 200_000, output: 10_000, milliseconds: 240_000 }),
  total: Object.freeze({ requests: 72, input: 600_000, output: 40_000 })
});
const ROUTE = '/v1/responses';
// English text has about four characters per token. Three overestimates, which is the safe side.
const estimate = text => Math.ceil(Buffer.byteLength(text) / 3);

/** Tools that the agent runs itself. Everything else runs at the provider: it costs extra, and reaches places that the isolation does not cover. */
const isLocal = tool => tool?.type === 'function' || tool?.type === 'custom' || tool?.type === 'namespace' || (tool?.type === 'tool_search' && tool.execution === 'client');

/** The first tool in a request that is not run by the agent, or null. Some models get their tools within the input. */
function foreignTool(tools) {
  if (!Array.isArray(tools)) return null;
  for (const tool of tools) {
    if (!isLocal(tool)) return String(tool?.type ?? 'unnamed');
    const inner = foreignTool(tool.tools);
    if (inner) return inner;
  }
  return null;
}

/**
 * @param {{ upstream: string, key: string, total?: { requests: number, input: number, output: number } }} options
 *   `total` is shared by all runs of a pilot.
 */
export async function startMeter({ upstream, key, total = { requests: 0, input: 0, output: 0 } }) {
  const used = { requests: 0, input: 0, output: 0 }, sent = [];
  let stopped = null, last = Promise.resolve();

  /** The limit that a request would break, or null. */
  function broken(input) {
    for (const [scope, count] of [['run', used], ['total', total]]) {
      if (count.requests + 1 > LIMITS[scope].requests) return `requests per ${scope}`;
      if (count.input + input > LIMITS[scope].input) return `input per ${scope}`;
      if (count.output >= LIMITS[scope].output) return `output per ${scope}`;
    }
    return null;
  }

  async function forward(text, response) {
    const body = JSON.parse(text), input = estimate(text);
    const foreign = foreignTool([body, ...(Array.isArray(body.input) ? body.input : [])].flatMap(part => part?.tools ?? []));
    stopped ??= foreign ? `tools: ${foreign} would run at the provider` : broken(input);
    if (stopped) { response.writeHead(429, { 'content-type': 'application/json' }); response.end(JSON.stringify({ error: { message: `The pilot stopped: ${stopped}`, type: 'pilot_limit' } })); return; }
    body.max_output_tokens = Math.min(body.max_output_tokens ?? Infinity, LIMITS.request.output, LIMITS.run.output - used.output, LIMITS.total.output - total.output);
    for (const count of [used, total]) count.requests++;
    sent.push(text);
    let reply = '', status = 502, type = 'application/json', usage = null;
    try {
      const answer = await fetch(upstream + ROUTE.slice('/v1'.length), { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'text/event-stream' }, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(LIMITS.run.milliseconds) });
      ({ status } = answer);
      type = answer.headers.get('content-type') ?? type;
      reply = await answer.text();
      for (const [, data] of reply.matchAll(/^data: (\{.*\})$/gm)) usage = JSON.parse(data).response?.usage ?? usage;
    } catch (error) { reply = JSON.stringify({ error: { message: 'The provider could not be reached: ' + error.name } }); }
    // Without a report, assume the worst that was possible.
    for (const count of [used, total]) {
      count.input += usage?.input_tokens ?? input;
      count.output += usage?.output_tokens ?? body.max_output_tokens;
    }
    response.writeHead(status, { 'content-type': type });
    response.end(reply);
  }

  const server = http.createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    if (request.method !== 'POST' || request.url !== ROUTE) { response.writeHead(403); return response.end(); }
    // One after the other, so that no two requests are checked against the same count.
    last = last.then(() => forward(text, response)).catch(() => { response.destroy(); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    used: () => ({ ...used }),
    stopped: () => stopped,
    sent: () => sent.join('\n'),
    close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); })
  };
}
