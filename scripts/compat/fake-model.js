// A stand-in for a model provider. It records what an agent sends to a model and
// always answers "ok". It is also the proxy that agents are given, and refuses
// everything they try to reach through it, so that the attempts can be reported.
import http from 'node:http';
import { NOT_A_KEY } from './isolation.js';

const ANSWER = 'ok';

/**
 * @param {{ toolCall?: { name: string, input: object } }} options
 *   `toolCall` is requested once, as soon as the agent offers that tool (chat and Gemini formats).
 * @returns {Promise<{ url: string, requests: { path: string, body: any }[], contacts(): string[], foreignKeys(): string[], close(): Promise<void> }>}
 *   `contacts` are other hosts that the agent tried to reach; `foreignKeys` names the
 *   headers that carried any key but the fake one. */
export async function startFakeModel({ toolCall } = {}) {
  const requests = [], contacts = new Set(), foreignKeys = new Set();
  const server = http.createServer(async (request, response) => {
    if (/^https?:/i.test(request.url)) { contacts.add(new URL(request.url).hostname); response.writeHead(403); return response.end(); }
    for (const header of ['authorization', 'x-api-key', 'x-goog-api-key', 'api-key']) {
      const value = request.headers[header];
      if (value && value.replace(/^\w+ /, '') !== NOT_A_KEY) foreignKeys.add(header);
    }
    const key = new URL(request.url, 'http://localhost').searchParams.get('key');
    if (key && key !== NOT_A_KEY) foreignKeys.add('key in the address');
    let text = '';
    for await (const chunk of request) text += chunk;
    let body = null;
    try { body = JSON.parse(text); } catch { /* not a model request */ }
    const path = request.url;
    if (request.method === 'POST' && body) requests.push({ path, body });
    const json = value => { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
    const stream = events => {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const [event, data] of events) response.write(`${event ? `event: ${event}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`);
      response.end();
    };
    if (request.method !== 'POST') return json({ data: [], models: [] });
    if (path.includes('count_tokens') || path.includes('countTokens')) return json({ input_tokens: 1, totalTokens: 1 });
    if (/\/messages\b/.test(path)) return anthropic(body, json, stream);
    if (/\/responses\b/.test(path)) return stream(openAiResponses());
    const offered = (body?.tools ?? []).flatMap(t => [t.function?.name, ...(t.functionDeclarations ?? []).map(d => d.name)]);
    const call = toolCall && offered.includes(toolCall.name) ? toolCall : null;
    if (call) toolCall = undefined;
    if (/chat\/completions/.test(path)) return openAiChat(body, json, stream, call);
    if (/[gG]enerateContent/.test(path)) {
      const value = { candidates: [{ index: 0, finishReason: 'STOP', content: { role: 'model', parts: [call ? { functionCall: { name: call.name, args: call.input } } : { text: ANSWER }] } }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } };
      return path.includes('stream') ? stream([['', value]]) : json(value);
    }
    json({});
  });
  server.on('connect', (request, socket) => { contacts.add(request.url.replace(/:\d+$/, '')); socket.on('error', () => {}); socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    contacts: () => [...contacts].sort(),
    foreignKeys: () => [...foreignKeys].sort(),
    close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); })
  };
}

function anthropic(body, json, stream) {
  const message = { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
  if (!body.stream) return json({ ...message, content: [{ type: 'text', text: ANSWER }], stop_reason: 'end_turn' });
  const events = [
    { type: 'message_start', message },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: ANSWER } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } },
    { type: 'message_stop' }
  ];
  stream(events.map(e => [e.type, e]));
}

function openAiResponses() {
  const item = { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: ANSWER, annotations: [] }] };
  const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } };
  return [
    { type: 'response.created', response: { id: 'resp_1' } },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: { id: 'resp_1', status: 'completed', output: [item], usage } }
  ].map(e => [e.type, e]);
}

function openAiChat(body, json, stream, call) {
  const base = { id: 'chat_1', created: 1, model: body.model };
  if (!body.stream) return json({ ...base, object: 'chat.completion', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: ANSWER } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
  const chunk = (delta, finish = null) => ['', { ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] }];
  if (call) return stream([chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: call.name, arguments: JSON.stringify(call.input) } }] }), chunk({}, 'tool_calls'), ['', '[DONE]']]);
  stream([chunk({ role: 'assistant', content: ANSWER }), chunk({}, 'stop'), ['', '[DONE]']]);
}
