import { registerTabWatchers } from './modules/tabWatchers.js';
import { registerChangelogOnUpdate } from './modules/openChangelogOnUpdate.js';
import { registerBeforeUnloadGuard } from './modules/beforeUnloadGuard.js';
import { registerWordWrapPreferenceMigration } from './modules/migrateWordWrapPreference.js';
import { registerNotificationClicks } from './modules/notificationClicks.js';

registerTabWatchers();
registerWordWrapPreferenceMigration();
registerChangelogOnUpdate();
registerBeforeUnloadGuard();
registerNotificationClicks();
