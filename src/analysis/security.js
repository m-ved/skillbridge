// Static checks on untrusted input. Findings are for a person to review; an
// empty list does not mean that a skill is safe.
import path from 'node:path';

const CREDENTIAL_FILE = /^(?:\.env(?:\.(?!example$|sample$|template$|dist$)[\w-]+)?|\.npmrc|\.netrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519)|.*\.(?:pem|p12|pfx|keystore|jks)|credentials(?:\.json)?)$/i;
const SECRETS = [
  ['private key', /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----/],
  ['AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/],
  ['Anthropic key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI key', /\bsk-(?:(?:proj|svcacct|admin)-[A-Za-z0-9_-]{32,}|[A-Za-z0-9]{32,}\b)/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{20,}/]
];
const PLACEHOLDER = /example|placeholder|your[-_]|x{6}/i;
const PRIVATE_KEY = /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g;
// Zero-width, bidirectional, tag and variation characters: visible to a model, not to a reviewer.
// U+200D joins emoji and U+FE0F styles them, so neither is listed.
const INVISIBLE = /[\u061C\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u{E0000}-\u{E01EF}]|(?!^)\uFEFF/u;
const DOWNLOAD = /\b(?:curl|wget|iwr)\b/, INTERPRETER = /^\s*(?:sudo\s+)?(?:(?:ba|z|da)?sh\b|iex\b|(?:python3?|node|perl|ruby)\s*(?:-\s*)?(?:$|[`)"';&]))/;
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function isCredentialFile(file) { return CREDENTIAL_FILE.test(path.posix.basename(file)); }

/** @returns {{ rule: 'secret'|'invisible'|'remote-code', detail: string, line: number }[]} */
export function scanText(text, { binary = false } = {}) {
  const found = [];
  text.split('\n').forEach((row, index) => {
    for (const [detail, pattern] of SECRETS) if (pattern.test(row) && !PLACEHOLDER.test(row.match(pattern)[0])) found.push({ rule: 'secret', detail, line: index + 1 });
    const hidden = !binary && row.match(INVISIBLE);
    if (hidden) found.push({ rule: 'invisible', detail: 'U+' + hidden[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0'), line: index + 1 });
    if (pipesDownload(row)) found.push({ rule: 'remote-code', detail: 'download piped to an interpreter', line: index + 1 });
  });
  return found;
}

/** `curl … | sh`. Split instead of matched in one regex, which would be quadratic on a long line. */
function pipesDownload(row) {
  const parts = row.split('|');
  return parts.some((part, i) => i > 0 && INTERPRETER.test(part) && DOWNLOAD.test(parts[i - 1].split(';').at(-1)));
}

/** Replace recognised secrets before a value goes into a report that people share. */
export function redact(value) {
  if (typeof value === 'string') return SECRETS.slice(1).reduce((text, [name, pattern]) => text.replace(new RegExp(pattern, 'g'), `[redacted ${name}]`), value.replace(PRIVATE_KEY, '[redacted private key]'));
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)]));
  return value;
}

/** Why a path from an untrusted repository cannot be written safely everywhere, or null. */
export function unsafePath(file) {
  if (/[\0-\x1f\x7f\\]/.test(file)) return 'contains a control character or backslash';
  for (const part of file.split('/')) {
    if (part === '' || part === '.' || part === '..') return 'escapes its folder';
    if (part.toLowerCase() === '.git') return 'writes into a .git folder';
    if (/[<>:"|?*]|[. ]$/.test(part) || RESERVED.test(part)) return 'is not a valid file name on Windows';
  }
  return null;
}
