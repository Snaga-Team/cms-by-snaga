import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { EntryData, EntryRef } from './entry-files.ts';
import type { ReviewStatus } from './reviews-types.ts';

interface Review extends EntryRef {
	/** New for every request, so a decision cannot reach a version the reviewer did not see. */
	id: string;
	status: ReviewStatus;
	/** Hash of the draft file that was sent to review. */
	version: string;
	/** What the draft said then. The draft moves on, and this version can still be published. */
	data: EntryData;
	reviewer: string;
	/** Undefined after the account was deleted. */
	requester: string | undefined;
	note: string;
	feedback: string;
	/** ISO date. */
	requested: string;
}

/** How the reviews of a collection follow a change of its blueprint. */
export interface ReviewChange {
	collection: string;
	change: (review: Pick<Review, 'version' | 'data' | 'locale'>) => Pick<Review, 'version' | 'data'>;
}

const isSame = 'collection = ? AND entryKey = ? AND locale = ?';

export type Reviews = ReturnType<typeof createReviews>;

/** The last request for each entry and locale. Publishing ends it. */
export function createReviews(database: DatabaseSync) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_review (
			id TEXT PRIMARY KEY,
			collection TEXT NOT NULL,
			entryKey TEXT NOT NULL,
			locale TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'pending',
			version TEXT NOT NULL,
			data TEXT NOT NULL,
			reviewer TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
			requester TEXT REFERENCES user (id) ON DELETE SET NULL,
			note TEXT NOT NULL,
			feedback TEXT NOT NULL DEFAULT '',
			requested TEXT NOT NULL,
			UNIQUE (collection, entryKey, locale)
		) STRICT
	`);
	const one = database.prepare(`SELECT * FROM snaga_review WHERE ${isSame}`);
	const pending = database.prepare(
		`SELECT entryKey, locale, reviewer FROM snaga_review WHERE collection = ? AND status = 'pending'`,
	);
	const save = database.prepare(`
		INSERT OR REPLACE INTO snaga_review
			(id, collection, entryKey, locale, version, data, reviewer, requester, note, requested)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`);
	const decide = database.prepare(
		`UPDATE snaga_review SET status = ?, feedback = ? WHERE id = ? AND status = 'pending'`,
	);
	const all = database.prepare(
		'SELECT id, version, data, locale FROM snaga_review WHERE collection = ?',
	);
	const rewrite = database.prepare('UPDATE snaga_review SET version = ?, data = ? WHERE id = ?');
	const remove = database.prepare(`DELETE FROM snaga_review WHERE ${isSame}`);

	return {
		get({ collection, key, locale }: EntryRef): Review | undefined {
			const row = one.get(collection, key, locale);
			if (!row) return undefined;
			const { entryKey, data, requester, ...rest } = row;
			return {
				...rest,
				key: entryKey,
				data: JSON.parse(String(data)),
				requester: requester ?? undefined,
			} as Review;
		},

		pendingIn: (collection: string) =>
			pending.all(collection).map(({ entryKey, locale, reviewer }) => ({
				key: String(entryKey),
				locale: String(locale),
				reviewer: String(reviewer),
			})),

		/** Replaces the previous request for the same entry and locale. */
		request(
			{ collection, key, locale }: EntryRef,
			review: Pick<Review, 'version' | 'data' | 'reviewer' | 'requester' | 'note'>,
		): void {
			save.run(
				randomUUID(),
				collection,
				key,
				locale,
				review.version,
				JSON.stringify(review.data),
				review.reviewer,
				review.requester ?? null,
				review.note,
				new Date().toISOString(),
			);
		},

		/** False when there is no such request any more, or it is already decided. */
		decide: (id: string, status: 'approved' | 'changes', feedback: string) =>
			decide.run(status, feedback, id).changes > 0,

		/** What was sent to review follows a change of the blueprint, as the drafts do. All or none. */
		rewrite(changes: readonly ReviewChange[]): void {
			database.exec('BEGIN');
			try {
				for (const { collection, change } of changes) {
					for (const { id, version, data, locale } of all.all(collection)) {
						const next = change({
							version: String(version),
							data: JSON.parse(String(data)),
							locale: String(locale),
						});
						rewrite.run(next.version, JSON.stringify(next.data), id!);
					}
				}
				database.exec('COMMIT');
			} catch (error) {
				database.exec('ROLLBACK');
				throw error;
			}
		},

		remove: ({ collection, key, locale }: EntryRef) => void remove.run(collection, key, locale),
	};
}
