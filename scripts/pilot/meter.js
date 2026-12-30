// Stands between the agent and the provider. The agent can reach nothing else,
// holds only a password for this meter, and is cut off when a limit is reached.
//
// Money is reserved before a request is sent: the most that it can cost. Only a
// final report of the provider replaces the reservation. Whatever is uncertain,
// such as a broken connection, stays counted in full.
import http from 'node:http';
import { errorCode } from './key.js';

/** Input counts cached tokens in full, and output counts reasoning, as the provider reports them. */
export const LIMITS = Object.freeze({
  request: Object.freeze({ output: 4_000 }),
  run: Object.freeze({ requests: 12, input: 160_000, output: 8_000, milliseconds: 240_000 })
});
const ROUTE = '/v1/responses';
const LEAST_OUTPUT = 16; // The provider accepts no smaller limit.

/** All that Codex sends. Anything else could change the price, or refer to something that is not in the request. */
const FIELDS = new Set(['model', 'instructions', 'input', 'tools', 'tool_choice', 'parallel_tool_calls', 'reasoning', 'store', 'stream', 'include', 'service_tier', 'prompt_cache_key', 'text', 'client_metadata', 'max_output_tokens']);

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

/** Content whose price does not follow from its size: pictures, sounds, summaries that only the provider can read, and all that is only referred to. */
function unpriced(value) {
  if (Array.isArray(value)) { for (const part of value) { const found = unpriced(part); if (found) return found; } return null; }
  if (!value || typeof value !== 'object') return null;
  if (typeof value.type === 'string' && /^(?:item_reference|input_(?:image|file|audio|video)|computer_screenshot|compaction\w*)$/.test(value.type)) return value.type;
  return ['file_id', 'file_url', 'file_data', 'image_url'].find(name => value[name]) ?? unpriced(Object.values(value));
}

// A variable with a value, or a key in one of the common forms. The agent can read the variables of other programs.
const CREDENTIAL = /\b[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?)[A-Z0-9_]*=[^\s"'\\$<]{8,}|\bsk-[A-Za-z0-9_-]{20,}|\bgh[opsu]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bAKIA[A-Z0-9]{16}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/i;

/** Why a request must not be sent, whatever the limits say, or null. */
function objection(body, model) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'request: not an object';
  const field = Object.keys(body).find(name => !FIELDS.has(name));
  if (field) return `request: the field ${field} is not known`;
  if ('max_output_tokens' in body && !(Number.isInteger(body.max_output_tokens) && body.max_output_tokens > 0)) return 'request: max_output_tokens is not a limit';
  if (body.model !== model) return `model: ${body.model} was not approved`;
  if (CREDENTIAL.test(JSON.stringify(body.input ?? ''))) return 'request: it contains what looks like a credential, which has not been sent';
  const input = Array.isArray(body.input) ? body.input : [];
  const tool = foreignTool([body, ...input].flatMap(part => part?.tools ?? []));
  if (tool) return `tools: ${tool} would run at the provider`;
  const found = unpriced(input);
  return found ? `request: the price of ${found} cannot be told from its size` : null;
}

const size = value => Buffer.byteLength(JSON.stringify(value));
/** Everything that is charged besides the input. */
const frame = ({ input, prompt_cache_key, client_metadata, ...rest }) => JSON.stringify(rest);

/**
 * The most that a request can count as input. A token stands for at least one
 * byte, so its size is a limit. If a request only adds to an earlier one, that
 * part has been counted by the provider, except for reasoning, which can be left
 * out at first. A tool that is held back at first could appear later, so then
 * only the size counts.
 */
function most(body, bytes, before) {
  if (!before || !Array.isArray(body.input) || !Array.isArray(before.body.input) || frame(body) !== frame(before.body) || /"defer_loading":true/.test(JSON.stringify(body))) return bytes;
  const known = before.body.input;
  if (body.input.length < known.length || !known.every((item, i) => JSON.stringify(item) === JSON.stringify(body.input[i]))) return bytes;
  return Math.min(bytes, before.input + size(body.input.slice(known.length)) + size(known.filter(item => item?.type === 'reasoning')));
}

/** The last word of the provider on a response: how it ended and what it cost. Reports in between do not count. */
function finalReport(reply) {
  let report = { finished: null, usage: null };
  for (const [, data] of reply.matchAll(/^data: (\{.*\})\r?$/gm)) {
    let event;
    try { event = JSON.parse(data); } catch { continue; }
    const ending = /^response\.(completed|incomplete|failed)$/.exec(event.type)?.[1];
    if (!ending) continue;
    const { input_tokens: input, output_tokens: output } = event.response?.usage ?? {};
    report = { finished: ending, usage: [input, output].every(n => Number.isInteger(n) && n >= 0) ? { input, output } : null };
  }
  return report;
}

/**
 * @param {{ upstream: string, key: string, model: string, password: string, approve?: () => Promise<unknown>, total?: { requests: number, input: number, output: number } }} options
 *   `password` is what the agent has to show, so that no other program on this machine can spend anything.
 *   `approve` is awaited before anything is sent, and stops the run if it fails.
 *   `total` adds up all runs of a pilot.
 */
export async function startMeter({ upstream, key, model, password, approve = async () => {}, total = { requests: 0, input: 0, output: 0 } }) {
  const used = { requests: 0, input: 0, output: 0 }, requests = [], sent = [];
  const closing = new AbortController(), deadline = AbortSignal.timeout(LIMITS.run.milliseconds);
  let stopped = null, last = Promise.resolve(), before = null;
  const add = (input, output) => { for (const count of [used, total]) { count.input += input; count.output += output; } };

  /** The limit that a request would break, or null. */
  function broken(input) {
    if (used.requests + 1 > LIMITS.run.requests) return 'limit: requests per run';
    if (used.input + input > LIMITS.run.input) return 'limit: input per run';
    if (used.output + LEAST_OUTPUT > LIMITS.run.output) return 'limit: output per run';
    return null;
  }

  async function forward(text, response) {
    const refuse = (status, message) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify({ error: { message, type: 'pilot' } })); };
    if (closing.signal.aborted) return refuse(503, 'The run is over');
    let body = null;
    try { body = JSON.parse(text); } catch { /* Answered below. */ }
    stopped ??= objection(body, model);
    const input = stopped ? 0 : most(body, Buffer.byteLength(text), before);
    stopped ??= broken(input);
    if (!stopped) await approve().catch(error => { stopped = error.message; });
    // The reason is for the owner. It can name a limit or an account.
    if (stopped) return refuse(429, 'The pilot has stopped');
    if (closing.signal.aborted) return refuse(503, 'The run is over');
    const output = Math.min(body.max_output_tokens ?? Infinity, LIMITS.request.output, LIMITS.run.output - used.output);
    const entry = { status: null, finished: null, reported: false, input, output };
    for (const count of [used, total]) count.requests++;
    requests.push(entry);
    sent.push(text);
    add(input, output);
    let reply;
    try {
      const answer = await fetch(upstream + ROUTE.slice('/v1'.length), {
        method: 'POST', redirect: 'error', signal: AbortSignal.any([closing.signal, deadline]),
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify({ ...body, max_output_tokens: output, service_tier: 'default', store: false })
      });
      entry.status = answer.status;
      reply = await answer.text();
    } catch { stopped ??= 'a response did not arrive'; return refuse(502, 'The provider could not be reached'); }
    // An error of the provider can repeat parts of the key, so only its number is passed on.
    if (entry.status !== 200) stopped ??= `the provider answered with status ${entry.status}${errorCode(reply) ? `, ${errorCode(reply)}` : ''}`;
    if (entry.status !== 200) return refuse(entry.status, `The provider answered with status ${entry.status}`);
    const { finished, usage } = finalReport(reply);
    entry.finished = finished;
    // The run says nothing any more, so nothing more is spent on it, and the reservation stays.
    if (finished !== 'completed') { stopped ??= `a response did not finish (${finished ?? 'no report'})`; return refuse(502, 'The response did not finish'); }
    if (usage) {
      add(usage.input - input, usage.output - output);
      Object.assign(entry, usage, { reported: true });
      before = { body, input: usage.input };
    }
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.end(reply.replaceAll(key, '[removed]'));
  }

  const server = http.createServer(async (request, response) => {
    let text = '';
    request.setEncoding('utf8');
    for await (const chunk of request) text += chunk;
    if (request.method !== 'POST' || request.url !== ROUTE || request.headers.authorization !== `Bearer ${password}`) { response.writeHead(403); return response.end(); }
    // One after the other, so that no two requests are checked against the same count.
    last = last.then(() => forward(text, response)).catch(() => { response.destroy(); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    used: () => ({ ...used }),
    stopped: () => stopped,
    requests: () => requests.map(entry => ({ ...entry })),
    sent: () => [...sent],
    /** Nothing is sent or counted after this has resolved. */
    async close() {
      closing.abort();
      await last;
      await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    }
  };
}
