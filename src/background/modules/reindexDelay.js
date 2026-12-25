import { REINDEX_DELAY_MESSAGE } from '../messages.js';

export function registerReindexDelay() {
  browser.runtime.onMessage.addListener((message) => {
    if (message?.type !== REINDEX_DELAY_MESSAGE) return undefined;
    if (
      typeof message.delayMs !== 'number' ||
      !Number.isFinite(message.delayMs) ||
      message.delayMs <= 0 ||
      message.delayMs > 50
    ) {
      return Promise.resolve({ waited: false });
    }

    return new Promise((resolve) => setTimeout(() => resolve({ waited: true }), message.delayMs));
  });
}
