// The key of a live pilot. It is typed in when it is needed and stays in the
// memory of this one process. It must never be in a variable or an argument:
// macOS shows both to every program of the same user, also to one in the
// sandbox, and no rule of the sandbox can prevent that.

import { StringDecoder } from 'node:string_decoder';

const FORM = /^sk-[A-Za-z0-9_-]{20,}$/;

/** Variables that look like secrets. The agent could read them, wherever they come from. */
export const secretNames = env => Object.keys(env).filter(name => /key|token|secret|passw|credential/i.test(name)).sort();

/** Ask for the key in a terminal, without showing it. */
export async function readKey({ input = process.stdin, output = process.stderr } = {}) {
  if (!input.isTTY) throw new Error('The key can only be typed into a terminal, so that it is stored nowhere.');
  const before = !!input.isRaw, cancelled = () => new Error('Cancelled. Nothing was sent.');
  let listeners = {}, key;
  // First stop showing what is typed, then ask.
  input.setRawMode(true);
  try {
    key = await new Promise((resolve, reject) => {
      const decoder = new StringDecoder('utf8');
      let typed = '';
      listeners = {
        data(chunk) {
          for (const char of typeof chunk === 'string' ? chunk : decoder.write(chunk)) {
            if (char === '\r' || char === '\n') return resolve(typed);
            if (char === '\x03' || char === '\x04') return reject(cancelled());
            typed = char === '\x7f' || char === '\b' ? typed.slice(0, -1) : typed + char;
          }
        },
        end: () => reject(cancelled()), close: () => reject(cancelled()), error: () => reject(cancelled())
      };
      for (const [name, listener] of Object.entries(listeners)) input.on(name, listener);
      output.write('\nPaste the key and press Return. It is not shown: ');
      input.resume();
    });
  } finally {
    for (const [name, listener] of Object.entries(listeners)) input.off(name, listener);
    input.setRawMode(before);
    input.pause();
    output.write('\n');
  }
  // Terminals can put marks around what is pasted, also in pieces, so they are removed at the end.
  key = key.replace(/\x1b\[20[01]~/g, '').trim();
  if (!FORM.test(key)) throw new Error('This does not look like a key of OpenAI. Nothing was sent.');
  return key;
}

/** The name that the provider gives to an error, and nothing else of its answer, because that can repeat parts of the key. */
export function errorCode(text) {
  try { const { code, type } = JSON.parse(text).error; return [code, type].find(name => /^[a-z_]{3,60}$/.test(name ?? '')) ?? null; } catch { return null; }
}

/** Ask the provider, without costs, whether the key works and may use the model. Returns the other models that it may use. */
export async function checkKey(key, model, provider) {
  let answer, text;
  try {
    answer = await fetch(`${provider}/models`, { headers: { authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(20_000) });
    text = await answer.text();
  } catch { throw new Error('The provider could not be reached. Nothing was spent.'); }
  if (answer.status !== 200) throw new Error(`The provider refused the key: status ${answer.status}${errorCode(text) ? `, ${errorCode(text)}` : ''}. Nothing was spent.`);
  let models;
  try { models = JSON.parse(text).data.map(entry => String(entry.id)); } catch { throw new Error('The provider gave no list of models. Nothing was spent.'); }
  if (!models.includes(model)) throw new Error(`This key may not use ${model}. Nothing was spent.`);
  return models.filter(name => name !== model);
}
