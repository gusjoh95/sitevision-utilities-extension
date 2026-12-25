/** @typedef {{ id: string, type: string, displayName: string, robotsIndex: boolean }} DiscoveredNode */

/** @typedef {DiscoveredNode & { published?: boolean }} RootNode */

/**
 * @typedef {Object} ReindexQueueOptions
 * @property {boolean} includeRobotsIndexFalse - Reindex eligible nodes even when robotsIndex is false.
 * @property {boolean} includeUnpublished - Discover nodes using the offline model.
 * @property {number | (() => number)} reindexDelayMs - Delay between Edit API reindex calls.
 * @property {number | (() => number)} apiDelayMs - Delay between REST child-list API calls.
 */

export {};
