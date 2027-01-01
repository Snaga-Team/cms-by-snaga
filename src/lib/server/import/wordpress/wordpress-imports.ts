import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { receive } from '../../assets/assets.ts';
import type { Cleanup } from '../../cleanup.ts';
import type { Project } from '../../content/entry-types.ts';
import { errorLog } from '../../log.ts';
import { listFiles } from '../../storage/files.ts';
import { rowAs, rowsAs } from '../../storage/rows.ts';
import { ImportFileError } from '../csv-read.ts';
import { expiresAt, KEEP_DAYS } from '../imports.ts';
import type { Files } from './old-entries.ts';
import { reviewWordPress } from './review.ts';
import type { WpCheck, WpImportRow, WpReview } from './wordpress-types.ts';

const logError = errorLog('Import');

type State = WpImportRow['state'];
export interface StoredWpImport {
	id: string;
	files: string[];
	locale: string;
	user: string;
	/** ISO date. */
	created: string;
	state: State;
	refusal: string | undefined;
	ready: number;
	total: number;
}
interface Row extends Omit<StoredWpImport, 'files' | 'refusal'> {
	files: string;
	refusal: string | null;
}

/** Of one file. The server in Docker takes no more. */
export const MOST_MEGABYTES = 100;
export const MOST_FILES = 50;

/** Next to the content and not in Git: an export has addresses of people in it. */
const folder = (root: string) => join(root, 'data/import-wordpress');
const folderOf = (root: string, id: string) => join(folder(root), id);
const fileOf = (root: string, id: string, index: number) =>
	join(folderOf(root, id), `${index + 1}.xml`);

export type WpImports = ReturnType<typeof createWpImports>;

/** The exports that were uploaded, and what was found in them. */
export function createWpImports(database: DatabaseSync) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_import_wordpress (
			id TEXT PRIMARY KEY,
			files TEXT NOT NULL,
			locale TEXT NOT NULL,
			user TEXT NOT NULL,
			created TEXT NOT NULL,
			state TEXT NOT NULL,
			refusal TEXT,
			ready INTEGER NOT NULL DEFAULT 0,
			total INTEGER NOT NULL DEFAULT 0,
			review TEXT
		) STRICT;
	`);
	const table = 'snaga_import_wordpress';
	const columns = 'id, files, locale, user, created, state, refusal, ready, total';
	const insert = database.prepare(
		`INSERT INTO ${table} (id, files, locale, user, created, state) VALUES (?, '[]', ?, ?, ?, 'uploading')`,
	);
	const list = database.prepare(
		`SELECT ${columns} FROM ${table} WHERE created > ? ORDER BY created DESC, rowid DESC`,
	);
	const byId = database.prepare(`SELECT ${columns} FROM ${table} WHERE id = ? AND created > ?`);
	const reviewById = database.prepare(`SELECT review FROM ${table} WHERE id = ?`);
	const setFiles = database.prepare(`UPDATE ${table} SET files = ? WHERE id = ?`);
	const setState = database.prepare(`UPDATE ${table} SET state = ?, refusal = ? WHERE id = ?`);
	const setReview = database.prepare(
		`UPDATE ${table} SET state = 'read', refusal = NULL, ready = ?, total = ?, review = ? WHERE id = ?`,
	);
	const remove = database.prepare(`DELETE FROM ${table} WHERE id = ?`);
	const old = database.prepare(`DELETE FROM ${table} WHERE created <= ?`);
	const oldest = () => new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();

	/** Only in memory: after a restart nothing is read. */
	let active: { id: string; finished: Promise<void> } | undefined;
	/** Of the last look at what was chosen. Only in memory too: it is quick to ask again. */
	const checks = new Map<string, WpCheck>();
	/** Uploads that the disk is taking now. */
	const receiving = new Set<string>();

	const readRow = (row: Row): StoredWpImport => {
		const { files, refusal, ...rest } = row;
		const isLost = row.state === 'reading' && active?.id !== row.id;
		return {
			...rest,
			files: JSON.parse(files) as string[],
			state: isLost ? 'refused' : row.state,
			refusal: isLost
				? 'The server was restarted while it read the files. Upload them again.'
				: (refusal ?? undefined),
		};
	};
	const get = (id: string) => {
		const row = rowAs<Row>(byId.get(id, oldest()));
		return row && readRow(row);
	};

	return {
		get active() {
			return active;
		},
		isReceiving: (id: string) => receiving.has(id),
		checkOf: (id: string) => checks.get(id),
		/** Goes on after it returns, like `read`. `work` returns the id of the import. */
		check(id: string, work: () => Promise<string>): void {
			checks.set(id, { state: 'running' });
			const finish = async () => {
				try {
					checks.set(id, { state: 'done', import: await work() });
				} catch (error) {
					const isTheirs = error instanceof ImportFileError;
					if (!isTheirs) logError(error);
					const message = isTheirs ? error.message : 'Something went wrong on the server.';
					checks.set(id, { state: 'refused', message });
				} finally {
					active = undefined;
				}
			};
			active = { id, finished: finish() };
		},
		/** Its files, to read them again. */
		open: (root: string, id: string): Files[] =>
			get(id)!.files.map((_, index) => () => createReadStream(fileOf(root, id, index))),
		list: () => rowsAs<Row>(list.all(oldest())).map(readRow),
		get,
		review(id: string): WpReview | undefined {
			const row = rowAs<{ review: string | null }>(reviewById.get(id));
			return row?.review ? (JSON.parse(row.review) as WpReview) : undefined;
		},
		create({ locale, user }: { locale: string; user: string }): string {
			const id = randomUUID();
			insert.run(id, locale, user, new Date().toISOString());
			return id;
		},
		/** Writes the file as it comes. Throws `UploadError` for one that is empty or too large. */
		async addFile(root: string, id: string, name: string, body: Request['body']): Promise<void> {
			const { files } = get(id)!;
			const path = fileOf(root, id, files.length);
			receiving.add(id);
			try {
				await mkdir(folderOf(root, id), { recursive: true });
				await receive(body, path, MOST_MEGABYTES * 1024 * 1024);
				setFiles.run(JSON.stringify([...files, name]), id);
			} catch (error) {
				await rm(path, { force: true });
				throw error;
			} finally {
				receiving.delete(id);
			}
		},
		/** Goes on after it returns. `active.finished` is its end, and it never fails. */
		read(root: string, id: string): void {
			const files = this.open(root, id);
			setState.run('reading', null, id);
			const work = async () => {
				try {
					const review = await reviewWordPress(files);
					const { whole, noted, left } = review.counts;
					setReview.run(whole + noted, whole + noted + left, JSON.stringify(review), id);
				} catch (error) {
					const isTheirs = error instanceof ImportFileError;
					if (!isTheirs) logError(error);
					const reason = isTheirs ? error.message : 'Something went wrong on the server.';
					setState.run('refused', reason, id);
					// Nothing can be done with them.
					await rm(folderOf(root, id), { recursive: true, force: true }).catch(logError);
				} finally {
					active = undefined;
				}
			};
			active = { id, finished: work() };
		},
		async remove(root: string, id: string): Promise<void> {
			await rm(folderOf(root, id), { recursive: true, force: true });
			remove.run(id);
			checks.delete(id);
		},
		/** Old exports, and files that lost theirs. */
		async clean(root: string): Promise<void> {
			old.run(oldest());
			const kept = new Set(rowsAs<Row>(list.all(oldest())).map(({ id }) => id));
			for (const name of await listFiles(folder(root))) {
				if (!kept.has(name)) await rm(folderOf(root, name), { force: true, recursive: true });
			}
		},
		expires: ({ created }: Pick<StoredWpImport, 'created'>) => expiresAt(created),
	};
}

export const registerWpImportsCleanup = (cleanup: Cleanup, { root }: Project, imports: WpImports) =>
	cleanup.hourly(() => imports.clean(root));
