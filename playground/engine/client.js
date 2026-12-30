// The page's side of the worker: one call, one answer, and an end to everything that takes too long.
import { LIMITS, Problem } from './limits.js';

// The worker starts from a script that the page made, because only then do the
// rules of the page for network and scripts hold for it as well.
const policy = globalThis.trustedTypes?.createPolicy('skillbridge-worker', { createScriptURL: value => { if (!value.startsWith(`blob:${location.origin}/`)) throw new Error('Not the worker'); return value; } });

function start() {
  const code = `import ${JSON.stringify(new URL('./worker.js', import.meta.url).href)};`;
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  const worker = new Worker(policy ? policy.createScriptURL(url) : url, { type: 'module' });
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return worker;
}

export class Engine {
  #worker = null; #ready = null; #calls = new Map(); #next = 0;

  #open() {
    this.#worker = start();
    this.#ready = new Promise((resolve, reject) => {
      const worker = this.#worker;
      worker.onerror = event => { event.preventDefault?.(); const problem = new Problem('compiler', event.message || 'The compiler could not be started.'); reject(problem); if (worker === this.#worker) this.stop(problem); };
      worker.onmessage = ({ data }) => {
        if (data.ready) return resolve();
        const call = this.#calls.get(data.id);
        if (!call) return;
        if (data.progress) return call.onProgress?.(data.progress);
        this.#calls.delete(data.id);
        clearTimeout(call.timer);
        if (data.problem) call.reject(new Problem(data.problem.code, data.problem.message, data.problem.data)); else call.resolve(data.value);
      };
    });
    this.#ready.catch(() => {});
  }

  /** End the worker and everything it was doing. */
  stop(reason = new Problem('stopped', 'Stopped.')) {
    this.#worker?.terminate();
    this.#worker = null;
    for (const { reject, timer } of this.#calls.values()) { clearTimeout(timer); reject(reason); }
    this.#calls.clear();
  }

  run(task, input = {}, { onProgress, limit = task === 'open' ? LIMITS.openMs : LIMITS.workMs } = {}) {
    // A new source gets a new worker, so that nothing of the last one is left.
    if (task === 'open') { this.stop(); this.#open(); }
    if (!this.#worker) return Promise.reject(new Problem('stopped', 'Nothing is open.'));
    const worker = this.#worker, id = ++this.#next;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop(new Problem('timeout', `This took longer than ${limit / 1000} seconds and was ended.`)), limit);
      this.#calls.set(id, { resolve, reject, onProgress, timer });
      this.#ready.then(() => { if (worker === this.#worker) worker.postMessage({ id, task, input }); }, () => {});
    });
  }
}
