import type { DatabaseSync } from 'node:sqlite';
import { APP_NAME } from './access/auth-settings.ts';
import { createDashboards } from './dashboard/dashboard.ts';
import { createGroups } from './access/groups.ts';
import { createInvitations } from './access/invitations.ts';
import { createImports } from './import/imports.ts';
import { createWpImports } from './import/wordpress/wordpress-imports.ts';
import { createLog } from './log.ts';
import { createNotifications } from './content/notifications.ts';
import { createPreferences } from './utilities/preferences.ts';
import { createReviews } from './content/reviews.ts';
import { createSessions } from './utilities/sessions.ts';
import { createShareLinks } from './visual/share-links.ts';
import { createSignInMethods } from './access/sign-in-methods.ts';
import { createSubmissions } from './forms/submissions.ts';
import { createWorkingCopies } from './visual/working-copies.ts';
import { transactionOn } from './storage/transaction.ts';

export type Stores = ReturnType<typeof createStores>;

/** Everything that lives in the database next to the accounts. Each creates its own tables. */
export function createStores(database: DatabaseSync, origin: string | undefined) {
	const transaction = transactionOn(database);
	const invitations = createInvitations(database);
	const groups = createGroups(database, transaction);
	const reviews = createReviews(database);
	const submissions = createSubmissions(database);
	const copies = createWorkingCopies(database);
	const shares = createShareLinks(database);
	const notifications = createNotifications(database);
	const signInMethods = createSignInMethods(database, APP_NAME, origin);
	const sessions = createSessions(database);
	const preferences = createPreferences(database);
	const dashboards = createDashboards(database);
	const imports = createImports(database);
	const wpImports = createWpImports(database);
	const log = createLog(database);
	return {
		invitations,
		groups,
		reviews,
		submissions,
		copies,
		shares,
		notifications,
		signInMethods,
		sessions,
		preferences,
		dashboards,
		imports,
		wpImports,
		log,
	};
}
