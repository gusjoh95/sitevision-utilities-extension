export function installBrowserMock({
  locale,
  theme,
  origin,
  pageContext,
  version,
  cookiePermission,
}) {
  localStorage.setItem('sitevision-utilities-color-scheme', theme);
  const stored = { locale };
  const session = {};
  const event = { addListener() {}, removeListener() {} };
  const tab = { id: 42, url: `${origin}/welcome.html` };
  const storage = (values) => ({
    async get(defaults) {
      if (typeof defaults === 'string') return { [defaults]: values[defaults] };
      return { ...defaults, ...values };
    },
    async set(items) {
      Object.assign(values, items);
    },
  });

  window.browser = {
    i18n: { getUILanguage: () => locale, getMessage: () => '' },
    storage: { sync: storage(stored), session: storage(session) },
    runtime: {
      getURL: (path) => new URL(path.replace(/^\//, ''), 'https://extension.test/').href,
      getManifest: () => ({ version }),
      sendMessage: async () => ({ installed: true, removed: true }),
      onMessage: event,
    },
    tabs: {
      query: async () => [tab],
      get: async (id) => {
        if (id !== tab.id) throw new Error(`Unexpected tab ID: ${id}`);
        return tab;
      },
      onUpdated: event,
    },
    permissions: { contains: (_permissions, callback) => callback(cookiePermission) },
    cookies: {
      get: (_details, callback) =>
        callback({ value: `${btoa('necessary,analytics')}.${btoa('marketing')}` }),
    },
    scripting: {
      async executeScript({ target, func, args = [] }) {
        if (target.tabId !== tab.id) throw new Error(`Unexpected tab ID: ${target.tabId}`);
        const source = func.toString();
        let result;
        if (source.includes('PageContext')) {
          result = { pageContext, source: 'window' };
        } else if (source.includes('Profiling results')) {
          result = { profiling: true, jsdebug: false, slimrender: false };
        } else if (args.length === 3 && source.includes('globalThis.fetch')) {
          result = await func(...args);
        } else {
          throw new Error('Unexpected injected script in screenshot fixture');
        }
        return [{ result }];
      },
    },
  };
}
