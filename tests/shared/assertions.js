import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const sourceRoot = new URL('../../src/', import.meta.url);

/**
 * Returns `test` with every name prefixed by `[tag]`, so the runner output shows which area
 * of the extension a test covers. Declare it once per file: `const test = tagged('search');`.
 */
export function tagged(tag) {
  return (name, ...rest) => test(`[${tag}] ${name}`, ...rest);
}

async function readMessages(locale) {
  return JSON.parse(await readFile(new URL(`_locales/${locale}/messages.json`, sourceRoot)));
}

export const messagesByLocale = { en: await readMessages('en'), sv: await readMessages('sv') };
export const englishMessages = messagesByLocale.en;

/**
 * Returns a localized message with `$1`-style substitutions applied.
 * Throws for unknown keys so tests cannot silently assert against an empty string.
 */
export function getMessageText(locale, key, substitutions = []) {
  const message = messagesByLocale[locale]?.[key]?.message;
  assert.equal(typeof message, 'string', `Unknown ${locale} message key: ${key}`);
  return substitutions.reduce(
    (result, substitution, index) => result.replaceAll(`$${index + 1}`, () => String(substitution)),
    message
  );
}

/** Marks a substitution whose value the test does not care about, for `messagePattern`. */
export const ANY = Symbol('any');

/**
 * An anchored pattern for a localized message in which some substitutions are not known
 * in advance, such as an elapsed time.
 */
export function messagePattern(locale, key, substitutions = []) {
  const marker = (index) => `\uE000${index}\uE000`;
  const text = getMessageText(
    locale,
    key,
    substitutions.map((value, index) => (value === ANY ? marker(index) : value))
  );
  const source = text
    .split(/(\uE000\d+\uE000)/)
    .map((part) =>
      /^\uE000\d+\uE000$/.test(part) ? '.+?' : part.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
    )
    .join('');
  return new RegExp(`^${source}$`, 's');
}
