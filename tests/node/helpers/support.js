import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';

export {
  ANY,
  englishMessages,
  getMessageText,
  messagePattern,
  messagesByLocale,
  tagged,
} from '../../shared/assertions.js';

const sourceRoot = new URL('../../../src/', import.meta.url);

function captureGlobals(names) {
  return new Map(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
}

function restoreGlobals(originals) {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
}

/**
 * Replaces globals for the duration of a test. A value of `undefined` removes the global.
 * `beforeRestore` runs once the test has finished, while the replaced globals are still in place.
 */
export function installGlobals(t, values, { beforeRestore } = {}) {
  const originals = captureGlobals(Object.keys(values));
  t.after(() => {
    try {
      beforeRestore?.();
    } finally {
      restoreGlobals(originals);
    }
  });

  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) {
      delete globalThis[name];
      continue;
    }
    Object.defineProperty(globalThis, name, {
      configurable: true,
      enumerable: true,
      writable: true,
      value,
    });
  }
}

/** Restores the named globals after a test, for tests that assign them directly. */
export function preserveGlobals(t, names, beforeRestore) {
  const originals = captureGlobals(names);
  t.after(() => {
    try {
      beforeRestore?.();
    } finally {
      restoreGlobals(originals);
    }
  });
}

/** Polls until `predicate` is truthy, yielding to the event loop between attempts. */
export async function waitFor(predicate, description = 'the expected state') {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (predicate()) return;
    await setImmediate();
  }
  assert.fail(`Did not reach ${description}`);
}

/** A promise that is settled from outside, for holding an operation in flight. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, resolve, reject };
}

/**
 * Resolves once `started` settles while `operation` is still pending.
 * Fails if the operation finishes first, which would mean the awaited step never happened.
 */
export async function startedBefore(started, operation) {
  await Promise.race([
    started,
    operation.then(() => {
      throw new Error('The operation completed without reaching the expected step');
    }),
  ]);
}

let importCounter = 0;

/**
 * Imports a module from `src/` as a fresh instance, so entrypoints that run on import
 * can be exercised repeatedly with different globals.
 *
 * @param {string} specifier Path relative to `src/`, for example `views/popup/popup.js`.
 */
export function importFresh(specifier) {
  return import(new URL(`${specifier}?fresh=${++importCounter}`, sourceRoot).href);
}

/** Imports a module from `src/` using the shared module cache. */
export function importSource(specifier) {
  return import(new URL(specifier, sourceRoot).href);
}

/**
 * Replaces timers with ones that never wait but advance a virtual clock, so delay
 * behavior can be asserted without real time passing.
 *
 * @param {(delay: number, clock: { now: number }) => void} [beforeTimeout]
 *   Runs just before each timer callback, for example to cancel an operation mid-wait.
 */
export function installFakeClock(t, { beforeTimeout } = {}) {
  const clock = { now: 0, delays: [] };
  installGlobals(t, {
    performance: { now: () => clock.now },
    setTimeout(callback, delay = 0) {
      clock.delays.push(delay);
      clock.now += delay;
      queueMicrotask(() => {
        beforeTimeout?.(delay, clock);
        callback();
      });
      return 0;
    },
  });
  return clock;
}

/**
 * Replaces `setTimeout` and `clearTimeout` with timers that fire on the next event-loop turn
 * regardless of their delay. Unlike `installFakeClock`, cleared timers never fire, so
 * debounced work can still be cancelled or coalesced by an action that follows synchronously.
 */
export function installImmediateTimers(t) {
  const timers = { delays: [] };
  installGlobals(t, {
    setTimeout(callback, delay = 0, ...args) {
      timers.delays.push(delay);
      return globalThis.setImmediate(callback, ...args);
    },
    clearTimeout(handle) {
      globalThis.clearImmediate(handle);
    },
  });
  return timers;
}
