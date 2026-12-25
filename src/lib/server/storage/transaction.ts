import type { DatabaseSync } from 'node:sqlite';

/** The transaction covers a crash: an account without a password or a role is of no use. */
export const transactionOn =
	(database: DatabaseSync) =>
	<T>(action: () => T): T => {
		database.exec('BEGIN IMMEDIATE');
		try {
			const done = action();
			database.exec('COMMIT');
			return done;
		} catch (error) {
			database.exec('ROLLBACK');
			throw error;
		}
	};
