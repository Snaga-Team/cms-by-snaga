import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
	defaultLayout,
	setupSteps,
	widgetSchema,
	type SetupStep,
	type Widget,
} from '../../widgets.ts';

interface Dashboard {
	layout: Widget[];
	/** Steps of a new site that the person does not want to do. */
	skipped: SetupStep[];
	setupHidden: boolean;
}
const skippedSchema = z.array(z.enum(setupSteps));

/** The layout of each person. It is about how someone works, so it is not in files of the site. */
export function createDashboards(database: DatabaseSync) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_dashboard (
			userId TEXT PRIMARY KEY REFERENCES user (id) ON DELETE CASCADE,
			layout TEXT,
			skipped TEXT NOT NULL DEFAULT '[]',
			setupHidden INTEGER NOT NULL DEFAULT 0
		) STRICT
	`);
	const find = database.prepare('SELECT * FROM snaga_dashboard WHERE userId = ?');
	const add = database.prepare('INSERT OR IGNORE INTO snaga_dashboard (userId) VALUES (?)');
	const setLayout = database.prepare('UPDATE snaga_dashboard SET layout = ? WHERE userId = ?');
	const setSkipped = database.prepare('UPDATE snaga_dashboard SET skipped = ? WHERE userId = ?');
	const hide = database.prepare('UPDATE snaga_dashboard SET setupHidden = 1 WHERE userId = ?');
	const restore = database.prepare(
		"UPDATE snaga_dashboard SET setupHidden = 0, skipped = '[]' WHERE userId = ?",
	);

	function of(userId: string): Dashboard {
		const row = find.get(userId);
		const layout = row?.layout == null ? undefined : z.array(z.unknown()).parse(parse(row.layout));
		return {
			// A widget that a later version does not have must not take the others with it.
			layout:
				layout?.flatMap((one) => {
					const widget = widgetSchema.safeParse(one);
					return widget.success ? [widget.data] : [];
				}) ?? defaultLayout,
			skipped: skippedSchema.catch([]).parse(parse(row?.skipped ?? '[]')),
			setupHidden: row?.setupHidden === 1,
		};
	}
	return {
		of,
		save(userId: string, layout: readonly Widget[]): void {
			add.run(userId);
			setLayout.run(JSON.stringify(layout), userId);
		},
		skip(userId: string, step: SetupStep): void {
			add.run(userId);
			setSkipped.run(JSON.stringify([...new Set([...of(userId).skipped, step])]), userId);
		},
		hideSetup(userId: string): void {
			add.run(userId);
			hide.run(userId);
		},
		/** Brings back the hidden block and the skipped steps. */
		restoreSetup(userId: string): void {
			restore.run(userId);
		},
	};
}
const parse = (text: unknown): unknown => JSON.parse(String(text));
