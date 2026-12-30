// What one check may use. A repository is somebody else's, and so is the computer that shows it.
export const LIMITS = Object.freeze({
  files: 1_500,
  bytes: 25 * 1024 * 1024,
  listed: 100_000,
  listingBytes: 40 * 1024 * 1024,
  parallel: 16,
  requestMs: 20_000,
  outputFiles: 15_000,
  outputBytes: 100 * 1024 * 1024,
  rows: 3_000,
  rowLength: 1_000,
  shownCharacters: 400_000,
  shownSkills: 200,
  messageLength: 600,
  findings: 25,
  openMs: 90_000,
  workMs: 30_000
});

/** A problem that the page can explain. `code` chooses the explanation, `data` fills it in. */
export class Problem extends Error {
  constructor(code, message, data = {}) { super(message); this.code = code; this.data = data; }
}
export const megabytes = bytes => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
