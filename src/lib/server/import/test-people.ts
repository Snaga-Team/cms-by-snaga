import { DatabaseSync } from 'node:sqlite';
import type { Account } from '../access/access-types.ts';
import { createNotifications } from '../content/notifications.ts';
import type { People } from '../content/review-api.ts';
import { createReviews } from '../content/reviews.ts';
import { createShareLinks } from '../visual/share-links.ts';
import { createWorkingCopies } from '../visual/working-copies.ts';
import { createWpImports, type WpImports } from './wordpress/wordpress-imports.ts';

/** For tests: what an import needs of the accounts, in memory. */
export function testPeople(accounts: () => Account[]): People & { wpImports: WpImports } {
	const memory = () => new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
	return {
		users: accounts,
		account: (id) => accounts().find((one) => one.id === id),
		reviews: createReviews(memory()),
		copies: createWorkingCopies(memory()),
		shares: createShareLinks(memory()),
		notifications: createNotifications(memory()),
		wpImports: createWpImports(memory()),
	};
}
