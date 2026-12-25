import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

const LIFETIME = 7 * 24 * 60 * 60 * 1000;

export interface Invitation {
	id: string;
	email: string;
	role: string;
	/** ISO date. */
	expires: string;
}

/** The database keeps only this: a stolen copy of it opens no invitation. */
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

/** Pending invitations. An accepted or revoked one is deleted, an expired one waits for renewal. */
export function createInvitations(database: DatabaseSync) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_invitation (
			id TEXT PRIMARY KEY,
			email TEXT NOT NULL UNIQUE,
			role TEXT NOT NULL,
			tokenHash TEXT NOT NULL UNIQUE,
			expires TEXT NOT NULL
		) STRICT
	`);
	const columns = 'id, email, role, expires';
	const all = database.prepare(`SELECT ${columns} FROM snaga_invitation ORDER BY email`);
	const byId = database.prepare(`SELECT ${columns} FROM snaga_invitation WHERE id = ?`);
	const byToken = database.prepare(
		`SELECT ${columns} FROM snaga_invitation WHERE tokenHash = ? AND expires > ?`,
	);
	const byEmail = database.prepare(
		`SELECT ${columns} FROM snaga_invitation WHERE email = ? AND expires > ?`,
	);
	const save = database.prepare(`
		INSERT INTO snaga_invitation (id, email, role, tokenHash, expires) VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (email) DO UPDATE
		SET role = excluded.role, tokenHash = excluded.tokenHash, expires = excluded.expires
	`);
	const remove = database.prepare('DELETE FROM snaga_invitation WHERE id = ?');

	return {
		// SQLite types a row as a record of values; the query names the columns.
		list: () => all.all() as unknown as Invitation[],
		get: (id: string) => byId.get(id) as Invitation | undefined,

		/** One invitation per address: the new link replaces the old one. The token is not kept. */
		create(email: string, role: string): { token: string; expires: string } {
			const token = randomBytes(32).toString('base64url');
			const expires = new Date(Date.now() + LIFETIME).toISOString();
			save.run(randomUUID(), email, role, hashOf(token), expires);
			return { token, expires };
		},

		/** Undefined for a link that was used, replaced, revoked, expired or never existed. */
		find: (token: string) =>
			byToken.get(hashOf(token), new Date().toISOString()) as Invitation | undefined,

		findByEmail: (email: string) =>
			byEmail.get(email, new Date().toISOString()) as Invitation | undefined,

		remove: (id: string) => remove.run(id).changes > 0,
	};
}
