import assert from 'node:assert/strict';
import { ESLint, Linter } from 'eslint';
import htmlParser from '@html-eslint/parser';
import { htmlRules } from '../../../eslint/index.js';
import { tagged } from '../helpers/support.js';

const test = tagged('lint');
const linter = new Linter();
const config = {
  files: ['**/*.html'],
  languageOptions: { parser: htmlParser },
  plugins: { custom: htmlRules },
  rules: htmlRules.configs.recommended.rules,
};

function lint(html) {
  return linter.verify(html, config, { filename: 'test.html' }).map((message) => message.messageId);
}

test('localized tooltips require a screen reader description or accessible label', () => {
  assert.deepEqual(lint('<button data-i18n-tooltip="help"></button>'), ['missingSrOnly']);
  assert.deepEqual(lint('<button data-i18n-tooltip="help" aria-label=""></button>'), [
    'missingSrOnly',
  ]);
  assert.deepEqual(
    lint('<button data-i18n-tooltip="help" data-i18n-aria-label="label"></button>'),
    []
  );
});

test('localized tooltip keys match their screen reader descriptions, including nested text', () => {
  assert.deepEqual(
    lint(
      '<label data-i18n-tooltip="help"><span class="sr-only"><span data-i18n="help"></span></span></label>'
    ),
    []
  );
  assert.deepEqual(
    lint(
      '<label data-i18n-tooltip="help" aria-label="Name"><span class="sr-only"><span data-i18n="help"></span></span></label>'
    ),
    []
  );
  assert.deepEqual(
    lint('<label data-i18n-tooltip="help"><span class="sr-only" data-i18n="other"></span></label>'),
    ['tooltipI18nMismatch']
  );
  assert.deepEqual(
    lint('<label data-i18n-tooltip><span class="sr-only" data-i18n="help"></span></label>'),
    ['tooltipI18nMismatch']
  );
});

test('static tooltip and screen reader text must still match', () => {
  assert.deepEqual(
    lint('<label data-tooltip="Help"><span class="sr-only">Help</span></label>'),
    []
  );
  assert.deepEqual(
    lint('<label data-tooltip="Help"><span class="sr-only"><strong>Help</strong></span></label>'),
    []
  );
  assert.deepEqual(lint('<label data-tooltip="Help"><span class="sr-only">Other</span></label>'), [
    'tooltipMismatch',
  ]);
});

test('repository lint configuration enforces HTML and JavaScript safeguards', async () => {
  const eslint = new ESLint();
  const [html] = await eslint.lintText(
    '<div id="duplicate"></div><div id="duplicate" class="a" class="b"></div><button></button><input>',
    { filePath: 'src/views/docs/lint-fixture.html' }
  );
  const htmlRules = new Set(html.messages.map((message) => message.ruleId));
  for (const rule of [
    '@html-eslint/no-duplicate-id',
    '@html-eslint/no-duplicate-attrs',
    '@html-eslint/require-button-type',
    '@html-eslint/require-input-label',
  ]) {
    assert.ok(htmlRules.has(rule), `Expected ${rule}`);
  }

  const [js] = await eslint.lintText(
    'export function compare(a, b) { var legacy = a == b; let value = legacy; return value; }',
    {
      filePath: 'src/lint-fixture.js',
    }
  );
  const jsRules = new Set(js.messages.map((message) => message.ruleId));
  for (const rule of ['eqeqeq', 'no-var', 'prefer-const']) {
    assert.ok(jsRules.has(rule), `Expected ${rule}`);
  }
});
