// The key of a live pilot. It is typed in when it is needed and stays in the
// memory of this one process. It must never be in a variable or an argument:
// macOS shows both to every program of the same user, also to one in the
// sandbox, and no rule of the sandbox can prevent that.

const FORM = /^sk-[A-Za-z0-9_-]{20,}$/;

/** Ask for the key in a terminal, without showing it. */
export async function readKey({ input = process.stdin, output = process.stderr } = {}) {
  if (!input.isTTY) throw new Error('The key can only be typed into a terminal, so that it is stored nowhere.');
  output.write('\nPaste the key and press Return. It is not shown: ');
  input.setRawMode(true);
  input.setEncoding('utf8');
  let key = '';
  try {
    key = await new Promise((resolve, reject) => {
      let typed = '';
      input.on('data', chunk => {
        // Terminals can put marks around what is pasted.
        for (const char of chunk.replace(/\x1b\[20[01]~/g, '')) {
          if (char === '\r' || char === '\n') return resolve(typed);
          if (char === '\x03' || char === '\x04') return reject(new Error('Cancelled. Nothing was sent.'));
          if (char === '\x7f' || char === '\b') typed = typed.slice(0, -1);
          else if (char >= ' ') typed += char;
        }
      });
      input.once('end', () => reject(new Error('Cancelled. Nothing was sent.')));
      input.resume();
    });
  } finally {
    input.removeAllListeners('data');
    input.setRawMode(false);
    input.pause();
    output.write('\n');
  }
  key = key.trim();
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
