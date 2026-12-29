import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tagged } from '../helpers/support.js';

const test = tagged('locales');
const locales = ['en', 'sv'];

/** @returns {Promise<Record<string, { message: string }>>} */
async function readMessages(locale) {
  return JSON.parse(
    await readFile(
      new URL(`../../../src/_locales/${locale}/messages.json`, import.meta.url),
      'utf8'
    )
  );
}

/** Returns the sorted positional placeholders ($1-$9) used by a message. */
function getPlaceholders(message) {
  return [...message.replaceAll('$$', '').matchAll(/\$[1-9]/g)].map(([match]) => match).sort();
}

test('all locales define the same message keys', async () => {
  const [reference, ...others] = await Promise.all(
    locales.map(async (locale) => [locale, Object.keys(await readMessages(locale)).sort()])
  );

  for (const [locale, keys] of others) {
    assert.deepEqual(
      keys.filter((key) => !reference[1].includes(key)),
      [],
      `${locale} has keys missing from ${reference[0]}`
    );
    assert.deepEqual(
      reference[1].filter((key) => !keys.includes(key)),
      [],
      `${locale} is missing keys defined in ${reference[0]}`
    );
  }
});

test('all locales use non-empty messages with matching positional placeholders', async () => {
  const [referenceLocale, ...otherLocales] = locales;
  const reference = await readMessages(referenceLocale);

  for (const locale of locales) {
    const messages = await readMessages(locale);

    for (const [key, entry] of Object.entries(messages)) {
      assert.equal(typeof entry.message, 'string', `${locale}.${key} must have a message`);
      assert.ok(entry.message.trim(), `${locale}.${key} must not be empty`);
    }
  }

  for (const locale of otherLocales) {
    const messages = await readMessages(locale);

    for (const [key, entry] of Object.entries(reference)) {
      assert.deepEqual(
        getPlaceholders(messages[key]?.message ?? ''),
        getPlaceholders(entry.message),
        `${locale}.${key} must use the same placeholders as ${referenceLocale}`
      );
    }
  }
});
