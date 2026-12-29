import { i18n } from '../../../src/api/index.js';
import { FakeElement } from './dom.js';
import { createEnvironment } from './environment.js';

export const origin = 'https://example.test';
export const root = { id: '2.abc', type: 'sv:site', displayName: 'Site', robotsIndex: true };

/** Child lists by parent node ID, as the REST API would return them. */
export function createReindexTree() {
  return {
    '2.abc': [
      { id: '20.abc', type: 'sv:folder', properties: { displayName: 'Folder' } },
      { id: '22.abc', type: 'sv:file', properties: { displayName: 'File' } },
    ],
    '20.abc': [
      {
        id: '19.def',
        type: 'sv:page',
        properties: { displayName: 'Hidden', robotsIndex: false },
      },
    ],
    '19.def': [],
    '2.def': [],
  };
}

/**
 * Sets up the re-index view's environment around a node tree. Child requests are answered
 * from `children` and reindex (`PUT`) requests succeed; any other request fails the test.
 *
 * @param {import('node:test').TestContext} t
 * @param {object} [options]
 * @param {Record<string, unknown>} [options.children] Response by parent node ID.
 * @param {(request: object, respond: (request: object) => unknown) => unknown} [options.respond]
 *   Wraps the default answer, for example to fail a request or act once it is served.
 *   Other options are passed to `createEnvironment`.
 */
export async function createReindexHarness(
  t,
  { children = createReindexTree(), respond, ...environment } = {}
) {
  const defaultRespond = ({ method, url }) =>
    method === 'PUT' ? [] : children[url.pathname.split('/')[4]];

  const env = createEnvironment(t, {
    ...environment,
    elements: { '#status-wrapper .badge': new FakeElement('span') },
    respond: (request) => (respond ? respond(request, defaultRespond) : defaultRespond(request)),
  });
  await i18n.initialize();

  const previewSummary = (counts, includeRobotsIndexFalse = false) =>
    env.message(
      'reindex_previewSummary',
      ...counts,
      env.message(
        includeRobotsIndexFalse
          ? 'reindex_includingRobotsIndexFalse'
          : 'reindex_respectingRobotsIndex'
      )
    );

  return {
    env,
    children,
    logger: { log() {}, append() {} },
    get badge() {
      return env.$('#status-wrapper .badge');
    },
    get summary() {
      return env.$('#summary-text');
    },
    /** The short status message and its details row, as displayed. */
    get status() {
      return {
        summary: env.$('#summary-text').textContent,
        details: env.$('#summary-details').textContent,
      };
    },
    get container() {
      return env.$('#log-container');
    },
    get gets() {
      return env.requests.filter((request) => request.method === 'GET');
    },
    get puts() {
      return env.requests.filter((request) => request.method === 'PUT');
    },
    /** The summary for `[discovered, toReindex, skippedByRobotsIndex, notIndexable]`. */
    previewSummary,
    previewStatus: (counts, includeRobotsIndexFalse) => ({
      summary: env.message('reindex_statusPreviewReady'),
      details: previewSummary(counts, includeRobotsIndexFalse),
    }),
  };
}
