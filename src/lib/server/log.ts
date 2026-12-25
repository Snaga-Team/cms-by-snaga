import type { DatabaseSync } from 'node:sqlite';
import type { LogRow } from './log-types.ts';

export const logLevels = ['error', 'warning', 'info'] as const;
export type LogLevel = (typeof logLevels)[number];

interface LogFilter {
	levels: readonly LogLevel[];
	/** Moments in ISO: `from` is included, `to` is not. */
	from?: string | undefined;
	to?: string | undefined;
	/** Rows older than this one. */
	before?: number | undefined;
}

const MOST_ROWS = 5000;
const MOST_LETTERS = 300;
const PAGE = 50;
/** How far back the same row is looked for. */
const NEAR = 20;
const HIDDEN = '[hidden]';

/** Passwords and keys that the server was started with, also those inside of addresses. */
function secretsIn(env: NodeJS.ProcessEnv): string[] {
	const found: string[] = [];
	for (const [name, value] of Object.entries(env)) {
		if (!value || !/SECRET|TOKEN|PASS|KEY|CREDENTIAL|_URL$/i.test(name)) continue;
		found.push(value);
		const { password } = URL.parse(value) ?? {};
		if (password) found.push(password, unescaped(password));
	}
	// A short one is likely to be a common word, and the longest goes first: it can hold another.
	return found.filter(({ length }) => length >= 6).sort((a, b) => b.length - a.length);
}
/** Of this process. They do not change while it runs, and reading them all is slow. */
let own: string[] | undefined;
function unescaped(text: string): string {
	try {
		return decodeURIComponent(text);
	} catch {
		return text;
	}
}

/**
 * One line without what must not be read in the admin: addresses of people, passwords, keys and the
 * secret parts of links. The lines after the first one are dropped, because errors of parsers quote
 * the file there.
 */
export function cleanText(text: string, env?: NodeJS.ProcessEnv): string {
	let line = text.trim().split(/[\r\n]/, 1)[0]!;
	const secrets = env ? secretsIn(env) : (own ??= secretsIn(process.env));
	for (const secret of secrets) line = line.replaceAll(secret, HIDDEN);
	line = line.replaceAll(`${process.cwd()}/`, '');
	return line
		.replace(/\/\/[^\s/@]*@/g, `//${HIDDEN}@`)
		.replace(/(\b[a-z][a-z+.-]*:\/\/[^\s?#"']*)[?#][^\s"']*/gi, '$1')
		.replace(/[^\s@"'<>()[\]:,;=/]+(?:@|%40)[^\s@"'<>()[\]:,;/]+/gi, '[email]')
		.replace(/[\w-]{20,}/g, (word) =>
			/^[\da-f]{32,}$/i.test(word) || (/[a-z]/.test(word) && /[A-Z]/.test(word) && /\d/.test(word))
				? HIDDEN
				: word,
		)
		.slice(0, MOST_LETTERS);
}

/** `brief`: only the kind of the error, for places where its text can quote what a visitor sent. */
export function describeError(error: unknown, brief = false): string {
	if (typeof error === 'string') return brief ? 'Something went wrong' : error;
	if (!(error instanceof Error)) return 'Unknown error';
	const { code } = error as { code?: unknown };
	const kind = typeof code === 'string' ? `${error.name} ${code}` : error.name;
	// `JSON.parse` quotes its input, and Zod writes several lines of JSON.
	if (brief || error instanceof SyntaxError || error.name === 'ZodError') return kind;
	return error.name === 'Error' ? error.message : `${error.name}: ${error.message}`;
}

type Log = ReturnType<typeof createLog>;

/** What happened on the server, for Utilities. The newest rows are kept. */
export function createLog(database: DatabaseSync) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_log (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			time TEXT NOT NULL,
			level TEXT NOT NULL,
			area TEXT NOT NULL,
			message TEXT NOT NULL,
			count INTEGER NOT NULL DEFAULT 1
		) STRICT
	`);
	const same = database.prepare(`
		SELECT id, count FROM (SELECT * FROM snaga_log ORDER BY id DESC LIMIT ${NEAR})
		WHERE level = ? AND area = ? AND message = ? LIMIT 1
	`);
	const remove = database.prepare('DELETE FROM snaga_log WHERE id = ?');
	const insert = database.prepare(
		'INSERT INTO snaga_log (time, level, area, message, count) VALUES (?, ?, ?, ?, ?)',
	);
	const trim = database.prepare('DELETE FROM snaga_log WHERE id <= ?');

	return {
		add(level: LogLevel, area: string, text: string, now = new Date()): void {
			const message = cleanText(text);
			const where = cleanText(area);
			const time = now.toISOString();
			// A broken file is met on every visit, and must not push everything else out. The row moves
			// to the top: the order of the ids is the order of time.
			const before = same.get(level, where, message);
			if (before) remove.run(before.id!);
			const times = Number(before?.count ?? 0) + 1;
			const { lastInsertRowid } = insert.run(time, level, where, message, times);
			trim.run(Number(lastInsertRowid) - MOST_ROWS);
		},

		/** The newest first. */
		list({ levels, from, to, before }: LogFilter): { rows: LogRow[]; more: boolean } {
			const found = database
				.prepare(
					`SELECT * FROM snaga_log
					WHERE level IN (${levels.map(() => '?').join()}) AND time >= ? AND time < ? AND id < ?
					ORDER BY id DESC LIMIT ${PAGE + 1}`,
				)
				.all(...levels, from ?? '', to ?? '~', before ?? Number.MAX_SAFE_INTEGER);
			const rows = found.slice(0, PAGE).map((row) => ({
				id: Number(row.id),
				time: String(row.time),
				level: row.level as LogLevel,
				area: String(row.area),
				message: String(row.message),
				count: Number(row.count),
			}));
			return { rows, more: found.length > PAGE };
		},
	};
}

/** Set once the database is open. Errors before that are only in the output of the server. */
let opened: Pick<Log, 'add'> | undefined;
export const useLog = (log: Pick<Log, 'add'> | undefined) => void (opened = log);

/** Keeps a row for Utilities. Never throws: a full disk must not turn into another error. */
export function note(level: LogLevel, area: string, message: string): void {
	try {
		opened?.add(level, area, message);
	} catch (error) {
		console.error(error);
	}
}

/**
 * For `catch`. The whole error goes to the output of the server, and a clean line to Utilities.
 */
export const errorLog =
	(area: string, { brief = false } = {}) =>
	(error: unknown): void => {
		console.error(error);
		note('error', area, describeError(error, brief));
	};
