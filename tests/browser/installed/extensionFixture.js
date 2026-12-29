import { copyFile, cp, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const sourceRoot = fileURLToPath(new URL('../../../src', import.meta.url));
export const siteId = '2.abc';
export const rootId = '19.abc';
export const childId = '19.def';
export const excludedId = '19.aaa';

const childNodes = {
  [rootId]: [
    { id: childId, type: 'sv:page', properties: { displayName: 'Child', robotsIndex: true } },
    {
      id: excludedId,
      type: 'sv:page',
      properties: { displayName: 'Excluded', robotsIndex: false },
    },
  ],
  [childId]: [],
  [excludedId]: [],
};

/**
 * Applies the type and property selection of a `nodes` request like the Sitevision REST API.
 * @param {URL} url
 * @param {typeof childNodes[string]} nodes
 */
function selectChildNodes(url, nodes) {
  const { includes, properties } = JSON.parse(url.searchParams.get('json') ?? '{}');
  if (!Array.isArray(includes) || !Array.isArray(properties)) return null;
  return nodes
    .filter((node) => includes.includes(node.type))
    .map((node) => ({
      ...node,
      properties: Object.fromEntries(
        Object.entries(node.properties).filter(([name]) => properties.includes(name))
      ),
    }));
}

export async function createExtensionFixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'sitevision-browser-test-'));
  const extensionDir = path.join(root, 'extension');
  const requests = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    requests.push({ method: request.method, pathname: url.pathname });
    if (request.method !== 'GET') {
      response.writeHead(405);
      response.end();
      return;
    }

    if (url.pathname === '/') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(`<!doctype html><title>Sitevision fixture</title><script>
        window.sv = { PageContext: ${JSON.stringify({
          siteId,
          pageId: rootId,
          userIdentityId: '4.abc',
          csrfToken: 'fixture-token',
        })} };
      </script>`);
      return;
    }

    let data;
    if (url.pathname.endsWith(`/${siteId}_indexRepository/nodes`)) {
      data = [{ id: '303.online', name: 'Online', type: 'sv:nodeIndex' }];
    } else if (url.pathname.endsWith('/303.online/search')) {
      data = [{ id: rootId }];
    } else if (url.pathname.endsWith(`/${rootId}/properties`)) {
      data = {
        'jcr:uuid': rootId,
        'jcr:primaryType': 'sv:page',
        displayName: 'Root',
        published: true,
        robotsIndex: true,
        relatedNode: childId,
      };
    } else if (url.pathname.endsWith(`/${childId}/properties`)) {
      data = { 'jcr:uuid': childId, 'jcr:primaryType': 'sv:page', displayName: 'Child' };
    } else if (url.pathname.endsWith('/nodes')) {
      const nodeId = Object.keys(childNodes).find((id) => url.pathname.endsWith(`/${id}/nodes`));
      data = nodeId ? selectChildNodes(url, childNodes[nodeId]) : null;
      if (!data) {
        response.writeHead(400);
        response.end();
        return;
      }
    } else {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(data));
  });
  let context = null;
  t.after(async () => {
    await context?.close();
    if (server.listening) {
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      );
    }
    await rm(root, { recursive: true, force: true });
  });

  await cp(sourceRoot, extensionDir, { recursive: true });
  await copyFile(
    path.join(extensionDir, 'manifest.chrome.json'),
    path.join(extensionDir, 'manifest.json')
  );
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  context = await chromium.launchPersistentContext(path.join(root, 'profile'), {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      '--enable-unsafe-extension-debugging',
    ],
  });
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker', { timeout: 10000 }));
  await worker.evaluate(() => browser.storage.sync.set({ locale: 'en' }));
  const extensionId = new URL(worker.url()).hostname;
  const target = await context.newPage();
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Local server did not start');
  const origin = `http://127.0.0.1:${address.port}`;
  const targetUrl = `${origin}/`;
  await target.goto(targetUrl);

  const session = await context.browser().newBrowserCDPSession();
  const { targetInfos } = await session.send('Target.getTargets', {
    filter: [{ type: 'tab' }],
  });
  const tabTarget = targetInfos.find((item) => item.url === targetUrl);
  if (!tabTarget) throw new Error('Target tab not found');
  await session.send('Extensions.triggerAction', {
    id: extensionId,
    targetId: tabTarget.targetId,
  });
  const tabs = await worker.evaluate(() => browser.tabs.query({}));
  const tab = tabs.find((item) => item.url === targetUrl);
  if (!tab?.id) throw new Error('Target tab is not accessible to the extension');

  return {
    context,
    target,
    origin,
    tabId: tab.id,
    requests,
    async openView(view, params) {
      const query = new URLSearchParams({ origin, anchorTabId: String(tab.id), ...params });
      const page = await context.newPage();
      await page.goto(`chrome-extension://${extensionId}/views/${view}/${view}.html?${query}`);
      return page;
    },
    async openPopup() {
      const page = await context.newPage();
      await target.bringToFront();
      await page.goto(`chrome-extension://${extensionId}/views/popup/popup.html`);
      return page;
    },
  };
}
