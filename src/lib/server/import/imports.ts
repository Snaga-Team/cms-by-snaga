import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Cleanup } from '../cleanup.ts';
import type { Project } from '../content/entry-types.ts';
import { listFiles, writeFileAtomic } from '../storage/files.ts';
import { rowAs, rowsAs } from '../storage/rows.ts';
import type {
	ImportCounts,
	ImportFailure,
	ImportOutcome,
	ImportPlan,
	ImportProblem,
	ImportRun,
	ImportUndo,
	ImportWork,
	LogRow,
	LogStep,
	LogType,
} from './import-types.ts';
import type { WpChoice } from './wordpress/wordpress-types.ts';
import { closeJournal, readJournals } from './journal.ts';
import { createWorkPlace } from './work-place.ts';

/** What a check found. */
export interface CheckResult {
	counts: ImportCounts;
	/** Of a table. */
	encoding: string;
	separator: string;
	/** First titles, to see that the letters are right. */
	titles: string[];
	problems: ImportProblem[];
	plan: ImportPlan[];
	schema: string;
}
/** The result of a check. The file itself lies next to the database. */
export interface StoredImport extends CheckResult {
	id: string;
	file: string;
	/** Handles of all collections that it fills. */
	collections: string[];
	locale: string;
	user: string;
	/** ISO date. */
	checked: string;
	/** The export of WordPress, and what to take from it. `site` is the address of the old site. */
	from?: { export: string; choice: WpChoice; site?: string | undefined } | undefined;
}
export interface StoredRun extends ImportRun {
	failures: ImportFailure[];
	/** Of the last publishing or request for review. */
	outcome?: ImportOutcome;
	undo?: ImportUndo;
}
export type LogLine = [step: LogStep, type: LogType, message: string];
/** The one that runs now. */
export interface ActiveImport {
	id: string;
	kind: ImportWork['kind'];
	/** Of the work after the import, which is not in the stored run. */
	progress?: { done: number; total: number };
	stop: AbortController;
	/** Undefined while the file is checked once more. */
	finished?: Promise<void>;
}
type Summary = Pick<StoredImport, 'id' | 'file' | 'collections' | 'locale' | 'user' | 'checked'> &
	Pick<StoredImport, 'counts' | 'from'>;
interface Row extends Omit<Summary, 'counts' | 'collections' | 'from'> {
	/** Handles with commas between them. */
	collection: string;
	counts: string;
	result: string;
}

const DAY = 24 * 60 * 60 * 1000;
/** A file has personal data in it, so it does not stay. */
export const KEEP_DAYS = 7;
/** An import that wrote something: so long it can be undone. Its file does not stay that long. */
export const KEEP_REPORT_DAYS = 30;
export const expiresAt = (checked: string, hasRun = false) =>
	new Date(Date.parse(checked) + (hasRun ? KEEP_REPORT_DAYS : KEEP_DAYS) * DAY).toISOString();

const folder = (root: string) => join(root, 'data/import');
const filePath = (root: string, id: string) => join(folder(root), `${id}.csv`);

export type Imports = ReturnType<typeof createImports>;

export function createImports(database: DatabaseSync) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_import (
			id TEXT PRIMARY KEY,
			file TEXT NOT NULL,
			collection TEXT NOT NULL,
			locale TEXT NOT NULL,
			user TEXT NOT NULL,
			checked TEXT NOT NULL,
			counts TEXT NOT NULL,
			result TEXT NOT NULL
		) STRICT;
		CREATE TABLE IF NOT EXISTS snaga_import_run (
			id TEXT PRIMARY KEY,
			run TEXT NOT NULL
		) STRICT;
		CREATE TABLE IF NOT EXISTS snaga_import_log (
			import TEXT NOT NULL,
			time TEXT NOT NULL,
			step TEXT NOT NULL,
			type TEXT NOT NULL,
			message TEXT NOT NULL
		) STRICT;
		CREATE INDEX IF NOT EXISTS snaga_import_log_import ON snaga_import_log (import);
	`);
	const summary = 'id, file, collection, locale, user, checked, counts';
	const isKept = `(checked > ? OR (checked > ? AND id IN (
		SELECT id FROM snaga_import_run WHERE json_extract(run, '$.state') = 'done'
		OR json_array_length(run, '$.steps') > 0
	)))`;
	const insert = database.prepare(
		`INSERT INTO snaga_import (${summary}, result) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
	);
	const list = database.prepare(
		`SELECT ${summary}, json_object('from', result -> '$.from') AS result FROM snaga_import WHERE ${isKept} ORDER BY checked DESC, rowid DESC`,
	);
	const byId = database.prepare(`SELECT * FROM snaga_import WHERE id = ? AND ${isKept}`);
	const remove = database.prepare('DELETE FROM snaga_import WHERE id = ?');
	const old = database.prepare(`DELETE FROM snaga_import WHERE NOT ${isKept}`);
	const recheck = database.prepare(
		'UPDATE snaga_import SET checked = ?, user = ?, counts = ?, result = ? WHERE id = ?',
	);
	const runById = database.prepare('SELECT run FROM snaga_import_run WHERE id = ?');
	const putRun = database.prepare(
		'INSERT OR REPLACE INTO snaga_import_run (id, run) VALUES (?, ?)',
	);
	const removeRun = database.prepare('DELETE FROM snaga_import_run WHERE id = ?');
	const oldRuns = database.prepare(
		'DELETE FROM snaga_import_run WHERE id NOT IN (SELECT id FROM snaga_import)',
	);
	const addLog = database.prepare('INSERT INTO snaga_import_log VALUES (?, ?, ?, ?, ?)');
	const logOf = database.prepare(
		'SELECT time, step, type, message FROM snaga_import_log WHERE import = ? ORDER BY rowid DESC',
	);
	const oldLogs = database.prepare(
		'DELETE FROM snaga_import_log WHERE import NOT IN (SELECT id FROM snaga_import)',
	);
	/** A check from before these moments is gone, also while the cleanup has not come yet. */
	const oldest = (): [string, string] => [
		new Date(Date.now() - KEEP_DAYS * DAY).toISOString(),
		new Date(Date.now() - KEEP_REPORT_DAYS * DAY).toISOString(),
	];

	const readRow = ({ result, counts, collection, ...rest }: Row): Summary => {
		const { from, ...found } = JSON.parse(result) as CheckResult & Pick<StoredImport, 'from'>;
		return {
			...rest,
			...found,
			...(from && { from }),
			collections: collection.split(','),
			counts: JSON.parse(counts) as ImportCounts,
		};
	};

	const place = createWorkPlace(database);
	let active: ActiveImport | undefined;

	return {
		/** Work of this process, one at a time. Only in memory: after a restart nothing runs. */
		get active(): ActiveImport | undefined {
			return active;
		},
		/** Throws `ImportRefusedError` when another process works, such as `cms import`. */
		set active(next) {
			if (next) place.take(next);
			else place.leave();
			active = next;
		},
		/** Work of this process or of another one. */
		get working(): Pick<ActiveImport, 'id' | 'kind' | 'progress'> | undefined {
			if (active) return active;
			const other = place.other();
			return other && { id: other.import, kind: other.kind };
		},
		stopOther: place.stopOther,
		/** Undefined until the import is started. */
		run(id: string): StoredRun | undefined {
			const row = rowAs<{ run: string }>(runById.get(id));
			if (!row) return undefined;
			const run = JSON.parse(row.run) as StoredRun;
			if (run.state !== 'running' || this.working?.id === id) return run;
			return { ...run, state: 'stopped', reason: 'The server was restarted.' };
		},
		saveRun: (id: string, run: StoredRun) => void putRun.run(id, JSON.stringify(run)),
		/** The file was checked again, so it also stays for another week. */
		update(id: string, user: string, { counts, ...found }: CheckResult) {
			const result = JSON.stringify({ ...found, from: this.get(id)?.from });
			recheck.run(new Date().toISOString(), user, JSON.stringify(counts), result, id);
		},
		log: (id: string, ...[step, type, message]: LogLine) =>
			void addLog.run(id, new Date().toISOString(), step, type, message),
		/** Newest first. */
		logOf: (id: string): LogRow[] => rowsAs<LogRow>(logOf.all(id)),
		/** The result of the check stays. */
		dropFile: (root: string, id: string) => rm(filePath(root, id), { force: true }),
		read: (root: string, id: string): Promise<Uint8Array> => readFile(filePath(root, id)),
		async add(
			root: string,
			/** Undefined when the source keeps its files itself. */
			bytes: Uint8Array | undefined,
			{ file, collections, locale, user, counts, ...result }: Omit<StoredImport, 'id' | 'checked'>,
		): Promise<string> {
			const id = randomUUID();
			if (bytes) {
				await mkdir(folder(root), { recursive: true });
				await writeFileAtomic(filePath(root, id), bytes);
			}
			insert.run(
				id,
				file,
				collections.join(','),
				locale,
				user,
				new Date().toISOString(),
				JSON.stringify(counts),
				JSON.stringify(result),
			);
			return id;
		},
		list: (): Summary[] => rowsAs<Row>(list.all(...oldest())).map(readRow),
		get(id: string): StoredImport | undefined {
			const row = rowAs<Row>(byId.get(id, ...oldest()));
			return row && (readRow(row) as StoredImport);
		},
		/** `id` is the one of a stored check. */
		async remove(root: string, id: string): Promise<void> {
			await rm(filePath(root, id), { force: true });
			remove.run(id);
			removeRun.run(id);
			oldLogs.run();
			// Nobody can go on with it now.
			await closeJournal(root, id);
		},
		/** Old checks, and files that lost theirs. */
		async clean(root: string): Promise<void> {
			old.run(...oldest());
			oldRuns.run();
			oldLogs.run();
			const [week] = oldest();
			const kept = new Set(
				rowsAs<Row>(list.all(...oldest()))
					.filter(({ checked }) => checked > week)
					.map(({ id }) => `${id}.csv`),
			);
			for (const name of await listFiles(folder(root))) {
				if (!kept.has(name)) await rm(join(folder(root), name), { force: true, recursive: true });
			}
			// Also of an import that came with Git from another computer.
			for (const { id, finished } of await readJournals(root)) {
				if (!finished && !kept.has(`${id}.csv`)) await closeJournal(root, id);
			}
		},
	};
}

export const registerImportsCleanup = (cleanup: Cleanup, { root }: Project, imports: Imports) =>
	cleanup.hourly(() => imports.clean(root));
