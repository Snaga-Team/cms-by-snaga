import type { DatabaseSync } from 'node:sqlite';
import type { OpenSession } from './sessions-types.ts';

const MINUTE = 60_000;

/** Who is signed in, and where. The sessions themselves belong to Better Auth. */
export function createSessions(database: DatabaseSync) {
	// Better Auth touches a session once a day, which says little about when it was used.
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_session_seen (
			sessionId TEXT PRIMARY KEY REFERENCES session (id) ON DELETE CASCADE,
			seen TEXT NOT NULL
		) STRICT
	`);
	// The session could have ended a moment ago, and then there is nothing to select.
	const touch = database.prepare(`
		INSERT INTO snaga_session_seen (sessionId, seen) SELECT id, ? FROM session WHERE id = ?
		ON CONFLICT (sessionId) DO UPDATE SET seen = excluded.seen
	`);
	const columns = `
		SELECT session.id, userId, user.name AS userName, userAgent,
			coalesce(seen, session.updatedAt) AS seen
		FROM session JOIN user ON user.id = userId
		LEFT JOIN snaga_session_seen ON sessionId = session.id
		WHERE expiresAt > ?
	`;
	const open = database.prepare(`${columns} ORDER BY seen DESC, session.id`);
	const one = database.prepare(`${columns} AND session.id = ?`);
	const end = database.prepare('DELETE FROM session WHERE id = ?');
	const touched = new Map<string, number>();

	const toSession = (row: Record<string, unknown>): OpenSession => ({
		id: String(row.id),
		userId: String(row.userId),
		userName: String(row.userName),
		userAgent: String(row.userAgent ?? ''),
		seen: String(row.seen),
	});
	return {
		touch(id: string, now = Date.now()): void {
			if (now - (touched.get(id) ?? 0) < MINUTE) return;
			for (const [other, time] of touched) if (now - time >= MINUTE) touched.delete(other);
			touched.set(id, now);
			touch.run(new Date(now).toISOString(), id);
		},
		list: () => open.all(new Date().toISOString()).map(toSession),
		get(id: string): OpenSession | undefined {
			const row = one.get(new Date().toISOString(), id);
			return row && toSession(row);
		},
		/** It is looked up on every request, so the next one is already refused. */
		end: (id: string): boolean => end.run(id).changes > 0,
	};
}
