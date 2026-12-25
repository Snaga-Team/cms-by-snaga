import type { ApiContext } from '../api-context.ts';
import type { DatabaseSync } from 'node:sqlite';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { notFound, readBody } from '../responses.ts';

const preferencesSchema = z
	.strictObject({
		theme: z.enum(['light', 'dark', 'system']),
		/** Pointers of other people on the canvas. */
		cursors: z.boolean(),
	})
	.partial();
/** What the person has chosen. The rest is up to the browser or the default. */
export type SavedPreferences = z.infer<typeof preferencesSchema>;
export type Preferences = Required<SavedPreferences>;

/** How the admin looks for one person, on every device. */
export function createPreferences(database: DatabaseSync) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_preferences (
			userId TEXT PRIMARY KEY REFERENCES user (id) ON DELETE CASCADE,
			theme TEXT,
			cursors INTEGER
		) STRICT
	`);
	const find = database.prepare('SELECT theme, cursors FROM snaga_preferences WHERE userId = ?');
	const store = database.prepare(`
		INSERT INTO snaga_preferences (userId, theme, cursors) VALUES (?, ?, ?)
		ON CONFLICT (userId) DO UPDATE SET
			theme = coalesce(excluded.theme, theme), cursors = coalesce(excluded.cursors, cursors)
	`);
	return {
		of(userId: string): SavedPreferences {
			const { theme, cursors } = find.get(userId) ?? {};
			return {
				...(theme != null && { theme: theme as Preferences['theme'] }),
				...(cursors != null && { cursors: cursors === 1 }),
			};
		},
		save(userId: string, { theme, cursors }: SavedPreferences): void {
			store.run(userId, theme ?? null, cursors === undefined ? null : Number(cursors));
		},
	};
}

/** Answers `/admin/api/profile/preferences`. Everyone may change their own. */
export async function handlePreferencesApi({
	auth: { preferences },
	userId,
	request,
}: Pick<ApiContext, 'userId' | 'request'> & {
	auth: Pick<ApiContext['auth'], 'preferences'>;
}): Promise<Response> {
	if (request.method !== 'PUT') return notFound();
	const body = await readBody(request, preferencesSchema);
	if (body.response) return body.response;
	preferences.save(userId, body.data);
	return json({ saved: true });
}
