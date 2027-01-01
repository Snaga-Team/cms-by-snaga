import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { EntryRef } from './entry-types.ts';
import type { ImportNews, NotificationKind } from './notifications-types.ts';

interface Notification extends EntryRef {
	id: string;
	kind: NotificationKind;
	/** Who did it. Undefined after the account was deleted. */
	actor: string | undefined;
	unread: boolean;
	/** ISO date. */
	created: string;
}

const LIMIT = 50;
/** Such a key no entry can have. */
export const IMPORT_KEY = 'import:';

export type Notifications = ReturnType<typeof createNotifications>;

/**
 * One notification for each person, entry and locale: news replaces what it makes old. The title of
 * the entry is not kept, because the recipient can lose the right to see it.
 */
export function createNotifications(database: DatabaseSync) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_notification (
			id TEXT PRIMARY KEY,
			recipient TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
			kind TEXT NOT NULL,
			collection TEXT NOT NULL,
			entryKey TEXT NOT NULL,
			locale TEXT NOT NULL,
			actor TEXT REFERENCES user (id) ON DELETE SET NULL,
			unread INTEGER NOT NULL DEFAULT 1,
			created TEXT NOT NULL,
			UNIQUE (recipient, collection, entryKey, locale)
		) STRICT
	`);
	const latest = database.prepare(
		`SELECT * FROM snaga_notification WHERE recipient = ? ORDER BY created DESC LIMIT ${LIMIT}`,
	);
	const save = database.prepare(`
		INSERT OR REPLACE INTO snaga_notification
			(id, recipient, kind, collection, entryKey, locale, actor, created)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`);
	const endRequest = database.prepare(`
		DELETE FROM snaga_notification
		WHERE kind = 'request' AND collection = ? AND entryKey = ? AND locale = ?
	`);
	const remove = database.prepare(
		'DELETE FROM snaga_notification WHERE collection = ? AND entryKey = ? AND locale = ?',
	);
	const read = database.prepare(
		'UPDATE snaga_notification SET unread = 0 WHERE id = ? AND recipient = ?',
	);

	return {
		latest: (recipient: string) =>
			latest.all(recipient).map(
				({ entryKey, actor, unread, recipient: _, ...rest }) =>
					({
						...rest,
						key: entryKey,
						actor: actor ?? undefined,
						unread: unread === 1,
					}) as Notification,
			),

		/** Nobody is told about what they did themselves. */
		add(
			{ collection, key, locale }: EntryRef,
			kind: NotificationKind,
			recipient: string | undefined,
			actor: string,
		): void {
			if (!recipient || recipient === actor) return;
			const created = new Date().toISOString();
			save.run(randomUUID(), recipient, kind, collection, key, locale, actor, created);
		},

		/** News of a whole import. Without `actor` it is the server that tells. */
		addImport(
			kind: ImportNews,
			{ id, collections, locale }: { id: string; collections: readonly string[]; locale: string },
			recipient: string,
			actor?: string,
		): void {
			const created = new Date().toISOString();
			const key = `${IMPORT_KEY}${id}`;
			const collection = collections.join(',');
			save.run(randomUUID(), recipient, kind, collection, key, locale, actor ?? null, created);
		},

		/** The request was decided, withdrawn or given to someone else. */
		endRequest: ({ collection, key, locale }: EntryRef) =>
			void endRequest.run(collection, key, locale),

		/** The entry is gone. */
		remove: ({ collection, key, locale }: EntryRef) => void remove.run(collection, key, locale),

		read(recipient: string, ids: string[]): void {
			for (const id of ids) read.run(id, recipient);
		},
	};
}
