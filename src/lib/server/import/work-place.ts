import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import { rowAs } from '../storage/rows.ts';
import type { ImportWork } from './import-types.ts';
import { ImportRefusedError } from './work.ts';

interface Row {
	owner: string;
	host: string;
	pid: number;
	import: string;
	kind: ImportWork['kind'];
	/** In milliseconds. Renewed while the work goes on. */
	seen: number;
	stop: number;
}
interface Work {
	id: string;
	kind: ImportWork['kind'];
	stop: AbortController;
}

const RENEWED_EVERY = 2000;
/** A process on another computer that was silent for so long is taken for a dead one. */
const SILENT_FOR = 60_000;

function isRunning(pid: number) {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === 'EPERM';
	}
}

/**
 * The one place for work with imports. It is in the database, because `cms import` is another
 * process than the server: both would write the same entries.
 */
export function createWorkPlace(database: DatabaseSync) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_import_work (
			place INTEGER PRIMARY KEY CHECK (place = 1),
			owner TEXT NOT NULL,
			host TEXT NOT NULL,
			pid INTEGER NOT NULL,
			import TEXT NOT NULL,
			kind TEXT NOT NULL,
			seen INTEGER NOT NULL,
			stop INTEGER NOT NULL DEFAULT 0
		) STRICT;
	`);
	const read = database.prepare('SELECT * FROM snaga_import_work');
	/** Takes the place from nobody, or from the one that was seen there and is dead. */
	const take = database.prepare(`
		INSERT INTO snaga_import_work (place, owner, host, pid, import, kind, seen)
		VALUES (1, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (place) DO UPDATE SET owner = excluded.owner, host = excluded.host,
			pid = excluded.pid, import = excluded.import, kind = excluded.kind, seen = excluded.seen, stop = 0
		WHERE owner = ?
	`);
	const renew = database.prepare(
		'UPDATE snaga_import_work SET seen = ? WHERE owner = ? RETURNING stop',
	);
	const askToStop = database.prepare(
		'UPDATE snaga_import_work SET stop = 1 WHERE owner = ? AND import = ?',
	);
	const leave = database.prepare('DELETE FROM snaga_import_work WHERE owner = ?');
	const owner = randomUUID();
	let timer: NodeJS.Timeout | undefined;

	const isAlive = (row: Row) => {
		// The number of this process with another owner: it is from before a restart.
		if (row.host === hostname()) return row.pid !== process.pid && isRunning(row.pid);
		return Date.now() - row.seen < SILENT_FOR;
	};
	/** Work of another process. */
	const other = (): Row | undefined => {
		const row = rowAs<Row>(read.get());
		return row && row.owner !== owner && isAlive(row) ? row : undefined;
	};
	return {
		other,
		/** Throws `ImportRefusedError` when another process works. */
		take({ id, kind, stop }: Work) {
			const before = rowAs<Row>(read.get());
			const isFree = !before || before.owner === owner || !isAlive(before);
			const values = [owner, hostname(), process.pid, id, kind, Date.now()] as const;
			if (!isFree || take.run(...values, before?.owner ?? owner).changes === 0) {
				throw new ImportRefusedError('Another import is running. Wait for its end.');
			}
			clearInterval(timer);
			timer = setInterval(() => {
				try {
					if (rowAs<Pick<Row, 'stop'>>(renew.get(Date.now(), owner))?.stop) stop.abort();
				} catch {
					// The database is busy or closed: the next time will do.
				}
			}, RENEWED_EVERY).unref();
		},
		leave() {
			clearInterval(timer);
			try {
				leave.run(owner);
			} catch {
				// The place is free anyway when this process ends, and this owner can take it again.
			}
		},
		/** The other process sees it within seconds. */
		stopOther(id: string) {
			const row = other();
			if (row) askToStop.run(row.owner, id);
		},
	};
}
