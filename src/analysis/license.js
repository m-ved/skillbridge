// Identify the license that applies to a skill. This is a lookup, not legal advice.
import path from 'node:path';

const FILE = /^(?:licen[cs]e|copying|unlicense)(?:-(?:mit|apache|apache-2\.0|bsd|isc|mpl|a?gpl|lgpl|cc0|unlicense))?(?:\.(?:txt|md|rst))?$/i;
// Tested in order; the first match wins.
const TEXTS = [
  ['Apache-2.0', /Apache License,?\s+Version 2\.0/i],
  ['MIT', /Permission is hereby granted, free of charge, to any person obtaining a copy/i],
  ['ISC', /Permission to use, copy, modify, and\/or distribute this software for any purpose/i],
  ['AGPL-3.0', /GNU AFFERO GENERAL PUBLIC LICENSE/i],
  ['LGPL', /GNU LESSER GENERAL PUBLIC LICENSE/i],
  ['GPL', /GNU GENERAL PUBLIC LICENSE/i],
  ['MPL-2.0', /Mozilla Public License,?\s+(?:Version|v\.?)\s*2\.0/i],
  ['CC-BY-NC', /Attribution-NonCommercial/i],
  ['CC-BY-4.0', /Creative Commons Attribution 4\.0/i],
  ['CC0-1.0', /CC0 1\.0 Universal/i],
  ['BSD', /Redistribution and use in source and binary forms/i],
  ['Unlicense', /This is free and unencumbered software released into the public domain/i],
  ['proprietary', /All rights reserved|proprietary/i]
];
const RESTRICTED = /proprietary|all rights reserved|noncommercial|\bCC-BY-(?:NC|ND)|UNLICENSED|source.available|\bBUSL?\b/i;

export function isLicenseFile(file) { return FILE.test(path.posix.basename(file)); }

export function identify(text) { return TEXTS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'unrecognized'; }

/**
 * @param {{ declared?: string, own?: { path: string, text: string }, inherited?: { path: string, text: string } }} input
 * @returns {{ id: string | null, source: string | null, restricted: boolean, inheritedFile: string | null }}
 */
export function resolveLicense({ declared, own, inherited }) {
  const file = own ?? inherited;
  const found = file ? identify(file.text) : null;
  // "Complete terms in LICENSE.txt" points at the license; it does not name one.
  const pointer = declared !== undefined && file && /\blicen[cs]e\.(?:txt|md)\b|\bsee\b|\bterms in\b/i.test(declared);
  const named = declared !== undefined && !pointer;
  const id = named ? declared : found;
  return {
    id,
    source: named ? 'frontmatter' : file?.path ?? null,
    restricted: RESTRICTED.test(declared ?? '') || (!!own || !named) && RESTRICTED.test(found ?? ''),
    inheritedFile: own ? null : inherited?.path ?? null
  };
}
