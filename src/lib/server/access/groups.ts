import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { slugify } from '../../slug.ts';

export interface Group {
	/** Made from the first name, stays when the name changes. */
	handle: string;
	name: string;
	description: string;
	/** ISO date. */
	updated: string;
}

/** Changes with the name, the description and the members, whoever changed them. */
export const versionOf = ({ name, description }: Group, members: string[]) =>
	createHash('sha256')
		.update(JSON.stringify([name, description, [...members].sort()]))
		.digest('hex');

/**
 * Groups organise people and never give rights. A member is an account or a pending invitation,
 * and leaves with it. `transaction` must not be running already when a function here is called,
 * except for `moveTo`.
 */
export function createGroups(database: DatabaseSync, transaction: <T>(action: () => T) => T) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_group (
			handle TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			description TEXT NOT NULL,
			updated TEXT NOT NULL
		) STRICT;
		CREATE TABLE IF NOT EXISTS snaga_group_member (
			groupHandle TEXT NOT NULL REFERENCES snaga_group (handle) ON DELETE CASCADE,
			userId TEXT REFERENCES user (id) ON DELETE CASCADE,
			invitationId TEXT REFERENCES snaga_invitation (id) ON DELETE CASCADE,
			CHECK ((userId IS NULL) <> (invitationId IS NULL)),
			UNIQUE (groupHandle, userId),
			UNIQUE (groupHandle, invitationId)
		) STRICT
	`);
	const all = database.prepare('SELECT * FROM snaga_group ORDER BY name COLLATE NOCASE');
	const byHandle = database.prepare('SELECT * FROM snaga_group WHERE handle = ?');
	const add = database.prepare(
		'INSERT INTO snaga_group (handle, name, description, updated) VALUES (?, ?, ?, ?)',
	);
	const update = database.prepare(
		'UPDATE snaga_group SET name = ?, description = ?, updated = ? WHERE handle = ?',
	);
	const touch = database.prepare('UPDATE snaga_group SET updated = ? WHERE handle = ?');
	const remove = database.prepare('DELETE FROM snaga_group WHERE handle = ?');
	const members = database.prepare(
		'SELECT coalesce(userId, invitationId) AS id FROM snaga_group_member WHERE groupHandle = ?',
	);
	const groups = database.prepare(`
		SELECT snaga_group.* FROM snaga_group JOIN snaga_group_member ON groupHandle = handle
		WHERE userId = ?1 OR invitationId = ?1 ORDER BY name COLLATE NOCASE
	`);
	// An id that is neither an account nor an invitation adds nothing.
	const joinUser = database.prepare(`
		INSERT OR IGNORE INTO snaga_group_member (groupHandle, userId)
		SELECT ?, id FROM user WHERE id = ?
	`);
	const joinInvited = database.prepare(`
		INSERT OR IGNORE INTO snaga_group_member (groupHandle, invitationId)
		SELECT ?, id FROM snaga_invitation WHERE id = ?
	`);
	const leave = database.prepare(
		'DELETE FROM snaga_group_member WHERE groupHandle = ?1 AND (userId = ?2 OR invitationId = ?2)',
	);
	const move = database.prepare(
		'UPDATE snaga_group_member SET userId = ?, invitationId = NULL WHERE invitationId = ?',
	);

	// SQLite types a row as a record of values; the queries here name the columns of `Group`.
	const list = () => all.all() as unknown as Group[];
	const membersOf = (handle: string) => members.all(handle).map(({ id }) => String(id));
	function setMember(handle: string, id: string, isMember: boolean): void {
		if (!isMember) return void leave.run(handle, id);
		joinUser.run(handle, id);
		joinInvited.run(handle, id);
	}

	return {
		list,
		get: (handle: string) => byHandle.get(handle) as unknown as Group | undefined,
		/** Ids of accounts and invitations. */
		membersOf,
		/** Of an account or an invitation. */
		groupsOf: (id: string) => groups.all(id) as unknown as Group[],

		create(name: string, description: string): string {
			const base =
				slugify(name)
					.replace(/[^a-z0-9]+/g, '-')
					.replace(/^-|-$/g, '') || 'group';
			let handle = base;
			for (let n = 2; byHandle.get(handle); n++) handle = `${base}-${n}`;
			add.run(handle, name, description, new Date().toISOString());
			return handle;
		},

		/** `next` replaces the members. Undefined leaves them as they are. */
		save(handle: string, name: string, description: string, next: string[] | undefined): void {
			transaction(() => {
				update.run(name, description, new Date().toISOString(), handle);
				if (!next) return;
				const before = membersOf(handle);
				for (const id of before) if (!next.includes(id)) setMember(handle, id, false);
				for (const id of next) if (!before.includes(id)) setMember(handle, id, true);
			});
		},

		/** Changes the groups of one person and leaves all others alone. */
		change(id: string, joins: string[], leaves: string[]): void {
			transaction(() => {
				for (const handle of [...joins, ...leaves]) {
					setMember(handle, id, joins.includes(handle));
					touch.run(new Date().toISOString(), handle);
				}
			});
		},

		/** The invitation became an account. */
		moveTo: (userId: string, invitationId: string) => void move.run(userId, invitationId),

		remove: (handle: string) => remove.run(handle).changes > 0,
	};
}
