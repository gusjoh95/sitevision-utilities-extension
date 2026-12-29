import assert from 'node:assert/strict';
import { registerTabWatchers } from '../../../src/background/modules/tabWatchers.js';
import {
  SET_ACTIVE_TARGET_MESSAGE,
  TARGET_LOST_MESSAGE,
} from '../../../src/background/messages.js';
import { createEnvironment } from '../helpers/environment.js';
import { tagged } from '../helpers/support.js';

const test = tagged('target');

function listenerRecorder() {
  const listeners = [];
  return {
    listeners,
    event: { addListener: (listener) => listeners.push(listener) },
    emit: (...args) => listeners.forEach((listener) => listener(...args)),
  };
}

function createHarness(t) {
  const removed = listenerRecorder();
  const updated = listenerRecorder();
  const env = createEnvironment(t, {
    browser: { tabs: { onRemoved: removed.event, onUpdated: updated.event } },
  });
  t.mock.method(console, 'warn', () => {});
  registerTabWatchers();
  env.emitRuntimeMessage({
    type: SET_ACTIVE_TARGET_MESSAGE,
    tabId: 42,
    origin: 'https://example.test',
  });
  return {
    env,
    closeTab: (tabId) => removed.emit(tabId),
    updateTab: (tabId, changeInfo, tab) => updated.emit(tabId, changeInfo, tab),
    lostMessages: () => env.sentMessages.filter((message) => message.type === TARGET_LOST_MESSAGE),
  };
}

test('closing a watched tab reports it lost once', (t) => {
  const h = createHarness(t);

  h.closeTab(7);
  h.closeTab(42);
  h.closeTab(42);

  assert.deepEqual(h.lostMessages(), [{ type: TARGET_LOST_MESSAGE, tabId: 42, reason: 'closed' }]);
});

test('same-origin loads and non-loading updates keep the target watched', (t) => {
  const h = createHarness(t);

  h.updateTab(42, { status: 'complete' }, { url: 'https://other.test/' });
  h.updateTab(42, { status: 'loading' }, { url: 'https://example.test/next' });
  h.updateTab(
    42,
    { status: 'loading' },
    { pendingUrl: 'https://example.test/pending', url: 'https://other.test/' }
  );
  h.updateTab(7, { status: 'loading' }, { url: 'https://other.test/' });

  assert.deepEqual(h.lostMessages(), []);
});

for (const [description, tab] of [
  ['a hidden URL', {}],
  ['a different origin', { url: 'https://other.test/' }],
  [
    'a pending different origin',
    { pendingUrl: 'https://other.test/', url: 'https://example.test/' },
  ],
  ['an unparseable URL', { url: 'not a url' }],
]) {
  test(`loading ${description} reports the target lost once`, (t) => {
    const h = createHarness(t);

    h.updateTab(42, { status: 'loading' }, tab);
    h.updateTab(42, { status: 'loading' }, tab);
    h.closeTab(42);

    assert.deepEqual(h.lostMessages(), [
      { type: TARGET_LOST_MESSAGE, tabId: 42, reason: 'cross-origin' },
    ]);
  });
}
