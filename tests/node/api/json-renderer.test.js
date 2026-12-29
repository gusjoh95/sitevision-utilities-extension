import assert from 'node:assert/strict';
import process from 'node:process';
import { i18n, jsonRenderer } from '../../../src/api/index.js';
import { FakeButton, FakeElement } from '../helpers/dom.js';
import { createEnvironment } from '../helpers/environment.js';
import { getMessageText, installGlobals, tagged } from '../helpers/support.js';

const test = tagged('api');

function createDocument() {
  return {
    createDocumentFragment: () => ({
      children: [],
      appendChild(child) {
        this.children.push(child);
      },
    }),
    createElement: (tagName) => ({
      tagName,
      dataset: {},
      attributes: {},
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
    }),
    createTextNode: (text) => ({ textContent: text }),
  };
}

function restoreTimeZone(t) {
  const original = process.env.TZ;
  t.after(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });
}

test('JSON dates use a fixed local format regardless of language and preserve UTC values', async (t) => {
  const env = createEnvironment(t, { globals: { document: createDocument() } });
  restoreTimeZone(t);
  process.env.TZ = 'UTC';

  const json =
    '{"seconds":1700000000,"milliseconds":1700000000000 \t\n,"negative":-1700000000,"fractional":1719837296123,' +
    '"string":"1700000000","fraction":1700000000.5,"exponent":1.7e9,"last":1700000000}';

  for (const locale of ['en', 'sv']) {
    env.setLocale(locale);
    await i18n.initialize();
    const fragment = jsonRenderer.highlight(json);
    const dates = fragment.children.filter((child) => child.className === 'json-date');
    assert.deepEqual(
      dates.map((date) => date.dataset.date),
      [
        '2023-11-14T22:13:20.000Z',
        '2023-11-14T22:13:20.000Z',
        '1916-02-18T01:46:40.000Z',
        '2024-07-01T12:34:56.123Z',
        '2023-11-14T22:13:20.000Z',
      ]
    );
    assert.deepEqual(
      dates.map((date) => date.textContent),
      [
        ' (2023-11-14 22:13:20)',
        ' (2023-11-14 22:13:20)',
        ' (1916-02-18 01:46:40)',
        ' (2024-07-01 12:34:56)',
        ' (2023-11-14 22:13:20)',
      ]
    );
    const datePositions = dates.map((date) => fragment.children.indexOf(date));
    assert.deepEqual(
      datePositions.map((index) => fragment.children[index - 1].textContent),
      [',', ' \t\n,', ',', ',', '1700000000']
    );
    assert.equal(fragment.children[datePositions[4] + 1].textContent, '}');
    for (const date of dates) {
      assert.equal(date.tagName, 'time');
      assert.equal(date.attributes.role, undefined);
      assert.equal(date.attributes['aria-hidden'], undefined);
    }
    assert.equal(dates[0].dateTime, '2023-11-14T22:13:20.000Z');
    assert.equal(
      fragment.children
        .filter((child) => child.className !== 'json-date')
        .map((child) => child.textContent)
        .join(''),
      json
    );
  }
});

test('JSON date text follows the local time zone while ISO values stay in UTC', (t) => {
  installGlobals(t, { document: createDocument() });
  restoreTimeZone(t);
  const expected = {
    UTC: ['2023-11-14 22:13:20', '2024-07-01 12:34:56'],
    'Europe/Stockholm': ['2023-11-14 23:13:20', '2024-07-01 14:34:56'],
    'America/New_York': ['2023-11-14 17:13:20', '2024-07-01 08:34:56'],
    'Asia/Kolkata': ['2023-11-15 03:43:20', '2024-07-01 18:04:56'],
  };
  for (const [zone, localDates] of Object.entries(expected)) {
    process.env.TZ = zone;
    const fragment = jsonRenderer.highlight('[1700000000,1719837296123]');
    const dates = fragment.children.filter((child) => child.className === 'json-date');
    assert.deepEqual(
      dates.map((date) => date.dataset.date),
      ['2023-11-14T22:13:20.000Z', '2024-07-01T12:34:56.123Z']
    );
    assert.deepEqual(
      dates.map((date) => date.textContent.slice(2, -1)),
      localDates
    );
    assert.deepEqual(
      dates.map((date) => date.dateTime),
      ['2023-11-14T22:13:20.000Z', '2024-07-01T12:34:56.123Z']
    );
  }
});

test('highlighting preserves mixed tokens and does not move a timestamp past a closing bracket', (t) => {
  installGlobals(t, { document: createDocument() });
  const json = String.raw`["19.abc", {"escaped\"key":"line\nnext","ok":true,"missing":null,"nested":[1700000000]}, -2.5e2]`;
  const { children } = jsonRenderer.highlight(json);
  const dateIndex = children.findIndex((child) => child.className === 'json-date');

  assert.deepEqual(
    children.filter((child) => child.className).map((child) => child.className),
    [
      'json-id',
      'json-key',
      'json-string',
      'json-key',
      'json-boolean',
      'json-key',
      'json-null',
      'json-key',
      'json-number',
      'json-date',
      'json-number',
    ]
  );
  assert.equal(children[dateIndex - 1].textContent, '1700000000');
  assert.equal(children[dateIndex + 1].textContent, ']}, ');
  assert.equal(
    children
      .filter((child) => child.className !== 'json-date')
      .map((child) => child.textContent)
      .join(''),
    json
  );
});

test('copy buttons retain their values, localized labels and placement', async (t) => {
  const env = createEnvironment(t, { locale: 'sv' });
  await i18n.initialize();
  let nodeButton;
  installGlobals(t, {
    Text: class {
      constructor(data) {
        this.data = data;
        this.parentNode = {
          insertBefore(button, afterComma) {
            nodeButton = button;
            assert.equal(afterComma.data, '\n');
          },
        };
      }

      splitText(offset) {
        return new Text(this.data.slice(offset));
      }
    },
  });
  let dateButton;
  const node = { textContent: '"19.abc"', nextSibling: new Text(',\n') };
  const date = {
    dataset: { date: '2023-11-14T22:13:20.000Z' },
    nextSibling: null,
    after(button) {
      dateButton = button;
    },
  };
  const pre = {
    querySelectorAll: (selector) => (selector === '.json-id' ? [node] : [date]),
  };
  const template = {
    cloneNode() {
      return {
        dataset: {},
        attributes: {},
        removeAttribute(name) {
          this.attributes[name] = null;
        },
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
      };
    },
  };
  jsonRenderer.addCopyButtons(pre, template);
  assert.equal(nodeButton.dataset.copyId, '19.abc');
  assert.equal(nodeButton.attributes['aria-label'], env.message('common_copyNodeId'));
  assert.notEqual(nodeButton.attributes['aria-label'], getMessageText('en', 'common_copyNodeId'));
  assert.equal(dateButton.dataset.copyDate, date.dataset.date);
  assert.equal(dateButton.attributes['aria-label'], env.message('common_copyDateTime'));
  assert.notEqual(dateButton.attributes['aria-label'], getMessageText('en', 'common_copyDateTime'));
  assert.equal(dateButton.attributes['data-i18n-aria-label'], null);
});

test('copy clicks copy node IDs without treating other clicks as copies', (t) => {
  const env = createEnvironment(t);
  const button = new FakeButton();
  button.dataset = { copyId: '19.abc' };
  const icon = new FakeElement();
  icon.closestTargets = { '.json-id-copy[data-copy-id]': button };

  assert.equal(jsonRenderer.handleCopyClick({ target: icon }), true);
  assert.deepEqual(env.clipboard.writes, ['19.abc']);
  icon.closestTargets = {};
  assert.equal(jsonRenderer.handleCopyClick({ target: icon }), false);
});
