import { readFile } from 'node:fs/promises';

export const englishMessages = JSON.parse(
  await readFile(new URL('../../src/_locales/en/messages.json', import.meta.url))
);

export function preserveGlobals(t, names, beforeRestore) {
  const originals = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  t.after(() => {
    try {
      beforeRestore?.();
    } finally {
      for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
      }
    }
  });
}
