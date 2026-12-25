/** @type {WeakMap<HTMLElement, { pending: Array<{ kind: 'entry' | 'append', type: 'info' | 'success' | 'warn' | 'error', text: string, timestamp: string }>, clearPending: boolean }>} */
const containerStates = new WeakMap();

/**
 * Log manager class for appending and updating log messages inside a dedicated container element.
 */
export class Logger {
  /** @param {HTMLElement} container - Target container element for log output. */
  constructor(container) {
    if (!container) throw new Error('Logger requires a valid HTML container element.');
    /** @type {HTMLElement} */
    this.container = container;
    let state = containerStates.get(container);
    if (!state) {
      state = { pending: [], clearPending: false };
      containerStates.set(container, state);
    }
    this._state = state;
    this._boundUpdate = this._updateContainerSize.bind(this);
    this._boundVisibilityChange = () => {
      if (document.hidden) return;
      this._flushPending();
      this._updateContainerSize();
    };
    window.addEventListener('resize', this._boundUpdate, { passive: true });
    document.addEventListener('visibilitychange', this._boundVisibilityChange);
    if (!document.hidden) {
      this._flushPending();
      this._updateContainerSize();
    }
  }

  clear() {
    this._state.pending.length = 0;
    if (document.hidden) {
      this._state.clearPending = true;
      return;
    }
    this._state.clearPending = false;
    this.container.textContent = '';
    this._updateContainerSize();
  }

  /**
   * @param {'info' | 'success' | 'warn' | 'error'} type
   * @param {string} message
   */
  log(type, message) {
    const timestamp = new Date().toLocaleTimeString();
    if (document.hidden) {
      this._state.pending.push({ kind: 'entry', type, text: message, timestamp });
      return;
    }
    this._flushPending();
    this._updateWithAutoScroll(() => {
      const entry = document.createElement('div');
      entry.className = `log-entry log-${type}`;
      entry.textContent = `[${timestamp}] ${message}`;
      this.container.appendChild(entry);
      this._updateContainerSize();
    });
  }

  /** @param {string} message */
  append(message) {
    if (document.hidden) {
      this._state.pending.push({
        kind: 'append',
        type: 'info',
        text: message,
        timestamp: new Date().toLocaleTimeString(),
      });
      return;
    }
    this._flushPending();
    const lastEntry = this.container.lastElementChild;
    if (!lastEntry) {
      this.log('info', message);
      return;
    }
    this._updateWithAutoScroll(() => {
      lastEntry.textContent += ` ${message}`;
    });
  }

  _flushPending() {
    if (document.hidden) return;
    const { pending, clearPending } = this._state;
    if (!clearPending && pending.length === 0) return;

    this._updateWithAutoScroll(() => {
      if (clearPending) this.container.textContent = '';
      let lastEntry = this.container.lastElementChild;
      const fragment = document.createDocumentFragment();
      for (const item of pending) {
        if (item.kind === 'append' && lastEntry) {
          lastEntry.textContent += ` ${item.text}`;
          continue;
        }
        const entry = document.createElement('div');
        entry.className = `log-entry log-${item.type}`;
        entry.textContent = `[${item.timestamp}] ${item.text}`;
        fragment.appendChild(entry);
        lastEntry = entry;
      }
      this.container.appendChild(fragment);
      pending.length = 0;
      this._state.clearPending = false;
      this._updateContainerSize();
    });
  }

  /** @param {() => void} update */
  _updateWithAutoScroll(update) {
    const wasNearBottom =
      this.container.scrollHeight - this.container.scrollTop - this.container.clientHeight <= 48;
    update();
    if (wasNearBottom) this.container.scrollTop = this.container.scrollHeight;
  }

  _updateContainerSize() {
    if (document.hidden) return;
    try {
      const rect = this.container.getBoundingClientRect();
      const bodyStyle = getComputedStyle(document.body);
      const bodyPaddingBottom = parseFloat(bodyStyle.paddingBottom) || 0;
      const available = Math.max(64, window.innerHeight - rect.top - bodyPaddingBottom - 24);
      this.container.style.maxHeight = `${available}px`;
    } catch {
      // Sizing is best-effort.
    }
  }

  destroy() {
    window.removeEventListener('resize', this._boundUpdate);
    document.removeEventListener('visibilitychange', this._boundVisibilityChange);
  }
}

/**
 * Creates an independent logger instance bound to a log container.
 *
 * @param {HTMLElement} container
 * @returns {Logger}
 */
export function create(container) {
  return new Logger(container);
}
